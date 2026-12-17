<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;

final class TransferWorkspaceOwnership
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, string $newOwnerId, int $revision): Workspace
    {
        return $this->scope->handle($workspace, $actor, 'transferOwnership', function (Workspace $locked) use ($newOwnerId, $revision): Workspace {
            $this->revisions->check($locked, $revision);
            abort_if($locked->owner_id === $newOwnerId, 422, 'The user already owns this workspace.');
            $locked->members()->whereKey($newOwnerId)->firstOrFail();
            User::query()->whereKey($newOwnerId)->lockForUpdate()->firstOrFail();
            $locked->members()->updateExistingPivot($locked->owner_id, ['role' => 'admin']);
            $locked->members()->updateExistingPivot($newOwnerId, ['role' => 'owner']);
            $locked->owner_id = $newOwnerId;
            $this->revisions->handle($locked, $revision);

            return $locked->load('defaultEnvironment');
        });
    }
}
