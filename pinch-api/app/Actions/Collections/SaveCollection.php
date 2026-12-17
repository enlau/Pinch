<?php

declare(strict_types=1);

namespace App\Actions\Collections;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Collection;
use App\Models\User;
use App\Models\Workspace;

final class SaveCollection
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    /** @param array<string, mixed> $data */
    public function handle(Workspace $workspace, User $actor, array $data, ?Collection $existing = null, ?int $revision = null): Collection
    {
        return $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($data, $existing, $revision): Collection {
            $record = $existing === null ? new Collection : Collection::query()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($existing->id);
            $record->fill($data);
            if ($existing === null) {
                $record->workspace_id = $locked->id;
                $record->position = ((int) $locked->collections()->max('position')) + 1024;
                $record->save();
                $this->revisions->handle($locked, $locked->lock_version);
            } else {
                $this->revisions->handle($record, $revision);
            }

            return $record->refresh();
        });
    }
}
