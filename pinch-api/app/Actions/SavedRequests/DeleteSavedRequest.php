<?php

declare(strict_types=1);

namespace App\Actions\SavedRequests;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Collection;
use App\Models\SavedRequest;
use App\Models\User;
use App\Models\Workspace;

final class DeleteSavedRequest
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, Collection $collection, SavedRequest $savedRequest, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($collection, $savedRequest, $revision): void {
            $parent = $locked->collections()->lockForUpdate()->findOrFail($collection->id);
            $record = $parent->savedRequests()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($savedRequest->id);
            $this->revisions->check($record, $revision);
            $record->delete();
            $this->revisions->handle($parent, $parent->lock_version);
        });
    }
}
