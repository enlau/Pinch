<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Actions\Workspaces\WithinWorkspace;
use App\Models\CollectionRun;
use App\Models\User;
use App\Models\Workspace;

final class CancelCollectionRun
{
    public function __construct(private readonly WithinWorkspace $scope, private readonly RecordOutboxMessage $outbox) {}

    public function handle(Workspace $workspace, User $actor, CollectionRun $run): CollectionRun
    {
        return $this->scope->handle($workspace, $actor, 'cancelRun', function (Workspace $locked) use ($run): CollectionRun {
            $current = $locked->runs()->select(CollectionRun::metadataColumns())->lockForUpdate()->findOrFail($run->id);
            if (in_array($current->state, ['queued', 'running'], true) && $current->cancel_requested_at === null) {
                $current->cancel_requested_at = now()->toImmutable();
                $current->save();
                $current->items()->where('state', 'queued')->update(['state' => 'cancelled']);
                $this->outbox->handle($current, 'cancel:'.$current->id);
            }

            return $current;
        });
    }
}
