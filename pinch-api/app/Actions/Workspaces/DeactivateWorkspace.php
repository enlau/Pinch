<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;

final class DeactivateWorkspace
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'delete', function (Workspace $locked) use ($revision): void {
            $locked->deactivated_at = now()->toImmutable();
            $this->revisions->handle($locked, $revision);
            $locked->runs()->whereIn('state', ['queued', 'running'])->update(['cancel_requested_at' => now()]);
        });
    }
}
