<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Actions\Execution\ProxyHttpRequest;
use App\Actions\Execution\ValidateRequestDefinition;
use App\Data\ExecutionContext;
use App\Data\ExecutionResult;
use App\Infrastructure\Concurrency\RedisRunClaim;
use App\Infrastructure\Secrets\RunSnapshotCipher;
use App\Models\CollectionRun;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class ExecuteRunItem
{
    public function __construct(
        private readonly RedisRunClaim $claims,
        private readonly ClaimRunItem $claim,
        private readonly CheckpointRunItem $checkpoint,
        private readonly CompleteRunItem $complete,
        private readonly DeferRunItem $defer,
        private readonly RunSnapshotCipher $cipher,
        private readonly ValidateRequestDefinition $definitions,
        private readonly ProxyHttpRequest $proxy,
    ) {}

    public function handle(string $runId, string $itemId): void
    {
        $token = $this->claims->acquire($itemId);
        if ($token === null) {
            return;
        }
        try {
            $attempt = $this->claim->handle($runId, $itemId, $token);
            if ($attempt === null) {
                return;
            }
            $result = null;
            $sending = false;
            try {
                $run = CollectionRun::query()->findOrFail($runId);
                $item = $run->items()->where('workspace_id', $run->workspace_id)->findOrFail($itemId);
                $snapshot = $this->cipher->decrypt($run->workspace_id, $run->id, $run->id, $run->snapshot_ciphertext, $run->key_version);
                $definition = $this->definitions->handle($this->cipher->decrypt($run->workspace_id, $run->id, $item->id, $item->definition_ciphertext, $item->key_version));
                $context = new ExecutionContext($run->workspace_id, $run->requested_by, variables: $snapshot['variables'], variablesResolved: true,
                    snapshotUploads: $snapshot['uploads'], capacityPool: 'runner', retainResponse: true,
                    beforeSend: function () use ($attempt, $token, &$sending): void {
                        $this->checkpoint->handle($attempt, $token);
                        $sending = true;
                    });
                $result = $this->proxy->handle($definition, $context);
            } catch (Throwable $exception) {
                if (! $sending && $exception instanceof HttpExceptionInterface
                    && in_array($exception->getStatusCode(), [429, 503], true) && $this->defer->handle($attempt, $token)) {
                    return;
                }
                Log::warning('runner.execution_interrupted', ['run_id' => $runId, 'item_id' => $itemId, 'exception_type' => $exception::class]);
                if (! $sending) {
                    $result = new ExecutionResult($attempt->id, 'failed', null, ['assertion_outcome' => 'not_evaluated', 'assertions' => []], 'preflight_failed');
                }
                /* Once sending starts, an exception is never evidence that no side effect happened. */
            }
            $this->complete->handle($attempt, $token, $result);
        } catch (Throwable) {
            /* Queue failure payloads must not retain decrypted configuration or transport exceptions. */
            throw new RuntimeException('Runner execution requires reconciliation.');
        } finally {
            $this->claims->release($itemId, $token);
        }
    }
}
