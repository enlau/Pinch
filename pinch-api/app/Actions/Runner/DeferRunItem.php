<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\ExecutionAttempt;
use Illuminate\Support\Facades\DB;

/** Requeue only when the engine has positively confirmed that no hop was sent. */
final class DeferRunItem
{
    public function __construct(private readonly RecordOutboxMessage $outbox) {}

    public function handle(ExecutionAttempt $attempt, string $token): bool
    {
        return DB::transaction(function () use ($attempt, $token): bool {
            $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($attempt->run_id);
            if ($run === null || ! in_array($run->state, ['queued', 'running'], true) || $run->cancel_requested_at !== null || $run->deadline_at->isPast()) {
                return false;
            }
            $item = $run->items()->select(CollectionRunItem::coordinationColumns())->where('workspace_id', $attempt->workspace_id)
                ->where('state', 'running')->where('lease_token', $token)->where('fence', $attempt->fence)
                ->where('lease_expires_at', '>', now()->format('Y-m-d H:i:s.u'))->lockForUpdate()->find($attempt->run_item_id);
            if ($item === null || $item->attempt_count >= config('runner.max_admission_attempts')) {
                return false;
            }
            $current = $item->attempts()->findOrFail($attempt->id);
            $current->transport_outcome = 'failed';
            $current->error_code = 'admission_deferred';
            $current->finished_at = now()->toImmutable();
            $current->save();
            $item->state = 'queued';
            $item->lease_token = null;
            $item->lease_expires_at = null;
            $item->dispatched_at = now()->toImmutable()->addSeconds(config('runner.admission_delay_seconds'));
            $item->dispatch_generation++;
            $item->save();
            $this->outbox->handle($run, 'item:'.$item->id.':'.$item->dispatch_generation, $item->id, config('runner.admission_delay_seconds'));

            return true;
        }, 3);
    }
}
