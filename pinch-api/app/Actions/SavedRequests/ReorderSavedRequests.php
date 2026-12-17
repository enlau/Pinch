<?php

declare(strict_types=1);

namespace App\Actions\SavedRequests;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Collection;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ReorderSavedRequests
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    /** @param list<string> $ids */
    public function handle(Workspace $workspace, User $actor, Collection $collection, array $ids, int $revision): Collection
    {
        return $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($ids, $revision, $collection): Collection {
            $parent = $locked->collections()->lockForUpdate()->findOrFail($collection->id);
            $this->revisions->check($parent, $revision);
            $records = $parent->savedRequests()->select('id')->orderBy('id')->limit(5001)->lockForUpdate()->get();
            if (count($ids) !== $records->count() || count(array_unique($ids)) !== count($ids) || array_diff($ids, $records->modelKeys())) {
                throw ValidationException::withMessages(['ordered_ids' => 'Supply every child ID exactly once, from this parent.']);
            }
            $ordering = [];
            foreach ($ids as $index => $id) {
                $ordering[] = ['id' => $id, 'position' => ($index + 1) * 1024];
            }
            DB::update('UPDATE saved_requests AS target SET position = ordering.position, lock_version = target.lock_version + 1, updated_at = ? FROM jsonb_to_recordset(?::jsonb) AS ordering(id uuid, position bigint) WHERE target.workspace_id = ? AND target.id = ordering.id AND target.collection_id = ?', [now(), json_encode($ordering, JSON_THROW_ON_ERROR), $locked->id, $parent->id]);
            $this->revisions->handle($parent, $revision);

            return $parent;
        });
    }
}
