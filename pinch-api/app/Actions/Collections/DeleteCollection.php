<?php

declare(strict_types=1);

namespace App\Actions\Collections;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Collection;
use App\Models\CollectionRun;
use App\Models\User;
use App\Models\Workspace;

final class DeleteCollection
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    public function handle(Workspace $workspace, User $actor, Collection $record, int $revision): void
    {
        $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($record, $revision): void {
            $current = Collection::query()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($record->id);
            $this->revisions->check($current, $revision);

            abort_if(CollectionRun::query()->where('workspace_id', $locked->id)->where('collection_id', $current->id)->whereIn('state', ['queued', 'running'])->exists(), 409, 'Cancel active collection runs before deleting the collection.');
            $current->delete();
            $this->revisions->handle($locked, $locked->lock_version);
        });
    }
}
