<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Actions\Runner\PurgeCollectionRuns;
use Illuminate\Console\Command;

final class PurgeRunner extends Command
{
    protected $signature = 'runner:purge';

    protected $description = 'Maintain durable collection runner state';

    public function handle(PurgeCollectionRuns $action): int
    {
        $action->handle();

        return self::SUCCESS;
    }
}
