<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Actions\Workspaces\PurgeWorkspace;
use App\Models\Workspace;
use Illuminate\Console\Command;

final class PurgeWorkspaces extends Command
{
    protected $signature = 'workspaces:purge';

    protected $description = 'Purge deactivated workspaces after the execution grace period.';

    public function handle(PurgeWorkspace $purge): int
    {
        $deadline = hrtime(true) + 60_000_000_000;
        foreach (Workspace::query()->where('deactivated_at', '<=', now()->subMinutes(5))->lazyById(100) as $workspace) {
            $purge->handle($workspace->id);
            if (hrtime(true) >= $deadline) {
                break;
            }
        }

        return self::SUCCESS;
    }
}
