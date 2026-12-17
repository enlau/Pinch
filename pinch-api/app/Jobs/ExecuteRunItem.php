<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Actions\Runner\ExecuteCollectionRunner;
use App\Actions\Runner\PublishOutboxMessages;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;
use Throwable;

final class ExecuteRunItem implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 45;

    public bool $failOnTimeout = true;

    public function __construct(public readonly string $runId, public readonly string $itemId)
    {
        $this->onConnection(config('runner.queue_connection'));
        $this->onQueue(config('runner.queue'));
    }

    /** @return list<int> */
    public function backoff(): array
    {
        return [5, 15, 30];
    }

    /** @return list<string> */
    public function tags(): array
    {
        return ['collection-run:'.$this->runId];
    }

    public function handle(\App\Actions\Runner\ExecuteRunItem $action, PublishOutboxMessages $publisher, ExecuteCollectionRunner $coordinator): void
    {
        try {
            $action->handle($this->runId, $this->itemId);
            $coordinator->handle($this->runId);
            $publisher->handle(8, 1);
        } catch (Throwable) {
            throw new RuntimeException('Runner coordination failed; reconciliation will recover durable state.');
        }
    }
}
