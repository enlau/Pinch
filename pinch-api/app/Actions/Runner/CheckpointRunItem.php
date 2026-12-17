<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Infrastructure\Concurrency\RedisRunClaim;
use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\ExecutionAttempt;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final class CheckpointRunItem
{
    public function __construct(private readonly RedisRunClaim $claims) {}

    public function handle(ExecutionAttempt $attempt, string $token): void
    {
        if (! $this->claims->renew($attempt->run_item_id, $token)) {
            throw new RuntimeException('Runner claim expired.');
        }
        DB::transaction(function () use ($attempt, $token): void {
            $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($attempt->run_id);
            if ($run === null || ! in_array($run->state, ['queued', 'running'], true) || $run->cancel_requested_at !== null || $run->deadline_at->isPast()) {
                throw new RuntimeException('Runner permit revoked.');
            }
            $item = $run->items()->where('workspace_id', $attempt->workspace_id)->where('state', 'running')->where('lease_token', $token)->where('fence', $attempt->fence)->where('lease_expires_at', '>', now()->format('Y-m-d H:i:s.u'))->select(CollectionRunItem::coordinationColumns())->lockForUpdate()->find($attempt->run_item_id);
            if ($item === null) {
                throw new RuntimeException('Runner claim expired.');
            }
            $item->lease_expires_at = now()->toImmutable()->addSeconds(config('runner.claim_seconds'));
            $item->send_started_at ??= now()->toImmutable();
            $item->save();
            ExecutionAttempt::query()->whereKey($attempt->id)->where('fence', $attempt->fence)->update(['transport_outcome' => 'sending']);
        }, 3);
    }
}
