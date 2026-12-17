<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\CollectionRunItem;
use App\Models\ExecutionArtifact;
use App\Models\Upload;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class PurgeWorkspace
{
    public function handle(string $id): void
    {
        $workspace = Workspace::query()->whereNotNull('deactivated_at')->where('deactivated_at', '<=', now()->subMinutes(5))->find($id);
        if ($workspace === null) {
            return;
        }
        if (CollectionRunItem::query()->where('workspace_id', $id)->where('state', 'running')->where('lease_expires_at', '>', now())->exists()) {
            return;
        }
        foreach ([Upload::class, ExecutionArtifact::class] as $model) {
            foreach ($model::query()->where('workspace_id', $id)->lazyById(100) as $file) {
                if (! Storage::disk(config('execution.disk'))->delete($file->object_key)) {
                    throw new RuntimeException('Private workspace object deletion failed; purge will retry.');
                }
            }
        }
        DB::transaction(function () use ($id): void {
            $workspace = Workspace::query()->whereNotNull('deactivated_at')->lockForUpdate()->find($id);
            $workspace?->delete();
        });
    }
}
