<?php

declare(strict_types=1);

namespace App\Actions\Collections;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ReorderCollections
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    /** @param list<string> $ids */
    public function handle(Workspace $workspace, User $actor, array $ids, int $revision): Workspace
    {
        return $this->scope->handle($workspace, $actor, 'manageCollections', function (Workspace $locked) use ($ids, $revision): Workspace {
            $parent = $locked;
            $this->revisions->check($parent, $revision);
            $records = $parent->collections()->select('id')->orderBy('id')->limit(5001)->lockForUpdate()->get();
            if (count($ids) !== $records->count() || count(array_unique($ids)) !== count($ids) || array_diff($ids, $records->modelKeys())) {
                throw ValidationException::withMessages(['ordered_ids' => 'Supply every child ID exactly once, from this parent.']);
            }
            $ordering = [];
            foreach ($ids as $index => $id) {
                $ordering[] = ['id' => $id, 'position' => ($index + 1) * 1024];
            }
            DB::update('UPDATE collections AS target SET position = ordering.position, lock_version = target.lock_version + 1, updated_at = ? FROM jsonb_to_recordset(?::jsonb) AS ordering(id uuid, position bigint) WHERE target.workspace_id = ? AND target.id = ordering.id', [now(), json_encode($ordering, JSON_THROW_ON_ERROR), $locked->id]);
            $this->revisions->handle($parent, $revision);

            return $parent;
        });
    }
}
