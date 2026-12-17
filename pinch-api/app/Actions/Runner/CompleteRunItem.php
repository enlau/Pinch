<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Data\ExecutionResult;
use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use App\Models\ExecutionAttempt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

final class CompleteRunItem
{
    public function __construct(private readonly RecordOutboxMessage $outbox) {}

    public function handle(ExecutionAttempt $attempt, string $token, ?ExecutionResult $result): bool
    {
        return DB::transaction(function () use ($attempt, $token, $result): bool {
            $run = CollectionRun::query()->select(CollectionRun::metadataColumns())->lockForUpdate()->find($attempt->run_id);
            if ($run === null) {
                return false;
            }
            $item = $run->items()->where('workspace_id', $attempt->workspace_id)->where('state', 'running')->where('lease_token', $token)->where('fence', $attempt->fence)->where('lease_expires_at', '>', now()->format('Y-m-d H:i:s.u'))->select(CollectionRunItem::coordinationColumns())->lockForUpdate()->find($attempt->run_item_id);
            if ($item === null) {
                return false;
            }
            $current = $item->attempts()->findOrFail($attempt->id);
            $current->transport_outcome = $result->outcome ?? 'unknown';
            $current->assertion_outcome = $result->diagnostics['assertion_outcome'] ?? 'not_evaluated';
            $current->assertions = $result->diagnostics['assertions'] ?? [];
            $current->diagnostics = ($result->diagnostics ?? []) + ['assertion_outcome' => $current->assertion_outcome, 'assertions' => $current->assertions];
            $current->upstream_status = $result->upstream['status'] ?? null;
            $current->error_code = $result === null ? 'execution_interrupted' : $result->errorCode;
            $current->artifact_id = $result->upstream['body']['artifact_id'] ?? null;
            $current->bytes_received = $result->upstream['body']['size_bytes'] ?? 0;
            foreach (['dns_resolution', 'tcp', 'tls', 'ttfb', 'download', 'transfer_total', 'execution_wall'] as $phase) {
                $current->{$phase.'_us'} = $result->diagnostics['timings_us'][$phase] ?? null;
            }
            $current->finished_at = now()->toImmutable();
            $current->save();
            $item->state = $result === null ? 'unknown' : (($result->outcome === 'response_received' && $current->assertion_outcome === 'passed') ? 'completed' : 'failed');
            $item->lease_token = null;
            $item->lease_expires_at = null;
            $item->save();
            $this->outbox->handle($run, 'complete:'.$current->id);
            Log::info('runner.item_completed', ['run_id' => $run->id, 'item_id' => $item->id, 'attempt_id' => $current->id, 'outcome' => $item->state]);

            return true;
        }, 3);
    }
}
