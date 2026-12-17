<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use Illuminate\Support\Facades\DB;

final class ReconcileCollectionRuns
{
    public function __construct(private readonly ExecuteCollectionRunner $runner) {}

    public function handle(): void
    {
        foreach (CollectionRun::query()->whereIn('state', ['queued', 'running'])->orderBy('updated_at')->limit(100)->pluck('id') as $id) {
            DB::transaction(function () use ($id): void {
                $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($id);
                if ($run === null || ! in_array($run->state, ['queued', 'running'], true)) {
                    return;
                }
                foreach ($run->items()->where('state', 'running')->where('lease_expires_at', '<=', now()->format('Y-m-d H:i:s.u'))->lockForUpdate()->get(CollectionRunItem::coordinationColumns()) as $item) {
                    $item->attempts()->where('fence', $item->fence)->whereNull('finished_at')->update(['transport_outcome' => 'unknown', 'error_code' => 'worker_lost', 'finished_at' => now()]);
                    $item->state = 'unknown';
                    $item->fence++;
                    $item->lease_token = null;
                    $item->lease_expires_at = null;
                    $item->save();
                }
                $run->items()->where('state', 'queued')->where('dispatched_at', '<=', now()->subSeconds(config('runner.retry_after') + 30)->format('Y-m-d H:i:s.u'))->update(['dispatched_at' => null]);
                $run->touch();
            }, 3);
            $this->runner->handle($id);
        }
    }
}
