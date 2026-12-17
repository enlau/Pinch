<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;

final class PutWorkspaceMember
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, string $userId, string $role, int $revision): Workspace
    {
        return $this->scope->handle($workspace, $actor, 'manageMembers', function (Workspace $locked) use ($userId, $role, $revision): Workspace {
            $this->revisions->check($locked, $revision);
            abort_if($locked->owner_id === $userId, 409, 'Change the owner through ownership transfer.');
            abort_unless(in_array($role, ['admin', 'editor', 'viewer'], true), 422);
            User::query()->findOrFail($userId);
            $locked->members()->syncWithoutDetaching([$userId => ['role' => $role]]);
            $this->revisions->handle($locked, $revision);

            return $locked->load('defaultEnvironment');
        });
    }
}
