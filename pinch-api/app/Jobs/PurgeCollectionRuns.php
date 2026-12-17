<?php

declare(strict_types=1);

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

final class PurgeCollectionRuns implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 45;

    public function __construct()
    {
        $this->onConnection(config('runner.queue_connection'));
        $this->onQueue(config('runner.maintenance_queue'));
    }

    /** @return list<int> */
    public function backoff(): array
    {
        return [5, 15, 30];
    }

    public function handle(\App\Actions\Runner\PurgeCollectionRuns $action): void
    {
        $action->handle();
    }
}
