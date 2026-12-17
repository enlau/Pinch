<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Environment;
use App\Models\User;
use App\Models\Workspace;

final class SetDefaultEnvironment
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, Environment $environment, int $revision): Workspace
    {
        return $this->scope->handle($workspace, $actor, 'manageEnvironments', function (Workspace $locked) use ($environment, $revision): Workspace {
            $this->revisions->check($locked, $revision);
            $target = $locked->environments()->findOrFail($environment->id);
            if (! $target->is_default) {
                $current = $locked->environments()->where('is_default', true)->firstOrFail();
                $current->is_default = false;
                $this->revisions->handle($current, $current->lock_version);
                $target->is_default = true;
                $this->revisions->handle($target, $target->lock_version);
            }
            $this->revisions->handle($locked, $revision);

            return $locked->load('defaultEnvironment');
        });
    }
}
