<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\User;
use App\Models\Workspace;

final class DeleteVariable
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, Environment $environment, EnvironmentVariable $variable, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'manageEnvironments', function (Workspace $locked) use ($environment, $variable, $revision): void {
            $current = $locked->environments()->findOrFail($environment->id)->variables()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($variable->id);
            $this->revisions->check($current, $revision);
            $current->delete();
        });
    }
}
