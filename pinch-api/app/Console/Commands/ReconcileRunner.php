<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Actions\Runner\ReconcileCollectionRuns;
use Illuminate\Console\Command;

final class ReconcileRunner extends Command
{
    protected $signature = 'runner:reconcile';

    protected $description = 'Maintain durable collection runner state';

    public function handle(ReconcileCollectionRuns $action): int
    {
        $action->handle();

        return self::SUCCESS;
    }
}
