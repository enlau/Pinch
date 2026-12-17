<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use App\Models\CollectionRun;
use Illuminate\Support\Facades\DB;

final class PurgeCollectionRuns
{
    public function handle(): void
    {
        foreach (CollectionRun::query()->whereNotIn('state', ['queued', 'running'])->where(fn ($q) => $q->where('expires_at', '<=', now()->format('Y-m-d H:i:s.u'))->orWhere(fn ($q) => $q->where('snapshot_expires_at', '<=', now()->format('Y-m-d H:i:s.u'))->whereNotNull('snapshot_ciphertext')))->orderBy('expires_at')->limit(500)->pluck('id') as $id) {
            DB::transaction(function () use ($id): void {
                $run = CollectionRun::query()->select([...CollectionRun::metadataColumns(), 'snapshot_expires_at'])->lockForUpdate()->find($id);
                if ($run === null || in_array($run->state, ['queued', 'running'], true)) {
                    return;
                }
                if ($run->expires_at->isPast()) {
                    $run->delete();

                    return;
                }
                if ($run->snapshot_expires_at->isPast()) {
                    $run->snapshot_ciphertext = null;
                    $run->key_version = null;
                    $run->save();
                    $run->items()->update(['definition_ciphertext' => null, 'key_version' => null]);
                }
            }, 3);
        }
    }
}
