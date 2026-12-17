<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Environment;
use App\Models\User;
use App\Models\Workspace;

final class DeleteEnvironment
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, Environment $record, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'manageEnvironments', function (Workspace $locked) use ($record, $revision): void {
            $current = Environment::query()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($record->id);
            $this->revisions->check($current, $revision);
            abort_if($current->is_default, 409, 'Select another default environment before deleting this one.');
            $current->delete();

        });
    }
}
