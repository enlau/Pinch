<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Actions\Runner\PublishOutboxMessages;
use Illuminate\Console\Command;

final class PublishRunnerOutbox extends Command
{
    protected $signature = 'runner:publish-outbox';

    protected $description = 'Maintain durable collection runner state';

    public function handle(PublishOutboxMessages $action): int
    {
        $action->handle();

        return self::SUCCESS;
    }
}
