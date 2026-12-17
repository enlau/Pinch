<?php

declare(strict_types=1);

namespace App\Actions\Environments;

use App\Actions\Workspaces\PersistRevision;
use App\Actions\Workspaces\WithinWorkspace;
use App\Models\Environment;
use App\Models\User;
use App\Models\Workspace;

final class SaveEnvironment
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly PersistRevision $revisions) {}

    /** @param array<string, mixed> $data */
    public function handle(Workspace $workspace, User $actor, array $data, ?Environment $existing = null, ?int $revision = null): Environment
    {
        return $this->scope->handle($workspace, $actor, 'manageEnvironments', function (Workspace $locked) use ($data, $existing, $revision): Environment {
            $record = $existing === null ? new Environment : Environment::query()->where('workspace_id', $locked->id)->lockForUpdate()->findOrFail($existing->id);
            $record->fill($data);
            if ($existing === null) {
                $record->workspace_id = $locked->id;

                $record->save();

            } else {
                $this->revisions->handle($record, $revision);
                if ($record->is_default) {
                    $this->revisions->handle($locked, $locked->lock_version);
                }
            }

            return $record->refresh();
        });
    }
}
