<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;

final class UpdateWorkspace
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    /** @param array<string, mixed> $data */
    public function handle(Workspace $workspace, User $actor, array $data, int $revision): Workspace
    {
        return $this->scope->handle($workspace, $actor, 'update', function (Workspace $locked) use ($data, $revision): Workspace {
            $locked->fill($data);
            $this->revisions->handle($locked, $revision);

            return $locked->load('defaultEnvironment');
        });
    }
}
