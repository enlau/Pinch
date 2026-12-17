<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\ExecutionAttempt;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

final class ClaimRunItem
{
    public function handle(string $runId, string $itemId, string $token): ?ExecutionAttempt
    {
        return DB::transaction(function () use ($runId, $itemId, $token): ?ExecutionAttempt {
            $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($runId);
            if ($run === null || ! in_array($run->state, ['queued', 'running'], true) || $run->cancel_requested_at !== null || $run->deadline_at->isPast()) {
                return null;
            }
            if (! Workspace::query()->whereKey($run->workspace_id)->whereNull('deactivated_at')->whereHas('members', fn ($q) => $q->where('users.id', $run->requested_by)->whereIn('workspace_members.role', ['owner', 'admin', 'editor']))->exists()) {
                return null;
            }
            $item = $run->items()->where('state', 'queued')->where('dispatched_at', '<=', now()->format('Y-m-d H:i:s.u'))->select(CollectionRunItem::coordinationColumns())->lockForUpdate()->find($itemId);
            if ($item === null || $run->items()->where('state', 'running')->count() >= $run->concurrency) {
                return null;
            }
            if ($run->stop_on_failure && $run->items()->whereIn('state', ['failed', 'unknown'])->exists()) {
                return null;
            }
            if ($run->execution_mode === 'sequential' && $run->items()->whereIn('state', ['queued', 'running'])->where(fn ($q) => $q->where('iteration', '<', $item->iteration)->orWhere(fn ($q) => $q->where('iteration', $item->iteration)->where('sequence', '<', $item->sequence)))->exists()) {
                return null;
            }
            $item->state = 'running';
            $item->lease_token = $token;
            $item->fence++;
            $item->attempt_count++;
            $item->lease_expires_at = now()->toImmutable()->addSeconds(config('runner.claim_seconds'));
            $item->save();
            $attempt = new ExecutionAttempt;
            $attempt->workspace_id = $run->workspace_id;
            $attempt->run_id = $run->id;
            $attempt->run_item_id = $item->id;
            $attempt->attempt_number = $item->attempt_count;
            $attempt->fence = $item->fence;
            $attempt->started_at = now()->toImmutable();
            $attempt->queue_age_us = max(0, (int) round($item->dispatched_at->diffInMicroseconds(now())));
            $attempt->save();

            return $attempt->refresh();
        }, 3);
    }
}
