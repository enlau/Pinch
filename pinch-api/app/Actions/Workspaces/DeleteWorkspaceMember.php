<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;

final class DeleteWorkspaceMember
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, string $userId, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'manageMembers', function (Workspace $locked) use ($userId, $revision): void {
            $this->revisions->check($locked, $revision);
            abort_if($locked->owner_id === $userId, 409, 'The owner cannot be removed.');
            $locked->members()->whereKey($userId)->firstOrFail();
            $locked->members()->detach($userId);
            $this->revisions->handle($locked, $revision);
        });
    }
}
