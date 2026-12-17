<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

final class ExecuteCollectionRunner
{
    public function __construct(private readonly RecordOutboxMessage $outbox) {}

    public function handle(string $runId): void
    {
        DB::transaction(function () use ($runId): void {
            $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($runId);
            if ($run === null || ! in_array($run->state, ['queued', 'running'], true)) {
                return;
            }
            $authorized = Workspace::query()->whereKey($run->workspace_id)->whereNull('deactivated_at')->whereHas('members', fn ($q) => $q->where('users.id', $run->requested_by)->whereIn('workspace_members.role', ['owner', 'admin', 'editor']))->exists();
            if (! $authorized && $run->cancel_requested_at === null) {
                $run->cancel_requested_at = now()->toImmutable();
            }
            $failed = $run->items()->whereIn('state', ['failed', 'unknown'])->exists();
            $expired = $run->deadline_at->isPast();
            if ($run->cancel_requested_at !== null || $expired || ($run->stop_on_failure && $failed)) {
                $run->items()->where('state', 'queued')->update(['state' => $run->cancel_requested_at !== null ? 'cancelled' : 'skipped', 'updated_at' => now()]);
            }
            $counts = $run->items()->selectRaw('state, count(*) as total')->groupBy('state')->pluck('total', 'state')->map(fn ($count): int => (int) $count)->all();
            $run->counts = $counts;
            if (($counts['queued'] ?? 0) + ($counts['running'] ?? 0) === 0) {
                $run->state = $run->cancel_requested_at !== null ? 'cancelled' : (($failed || $expired) ? 'failed' : 'completed');
                $run->finished_at = now()->toImmutable();
                $run->expires_at = now()->toImmutable()->addDays(config('runner.retention_days'));
                $run->save();

                return;
            }
            $run->state = 'running';
            $run->started_at ??= now()->toImmutable();
            $run->save();
            $inFlight = $run->items()->where(fn ($query) => $query->where('state', 'running')->orWhere(fn ($query) => $query->where('state', 'queued')->whereNotNull('dispatched_at')))->count();
            $slots = max(0, $run->concurrency - $inFlight);
            foreach ($run->items()->where('state', 'queued')->whereNull('dispatched_at')->orderBy('iteration')->orderBy('sequence')->limit($slots)->get(CollectionRunItem::coordinationColumns()) as $item) {
                $item->dispatched_at = now()->toImmutable();
                $item->dispatch_generation++;
                $item->save();
                $this->outbox->handle($run, 'item:'.$item->id.':'.$item->dispatch_generation, $item->id);
            }
        }, 3);
    }
}
