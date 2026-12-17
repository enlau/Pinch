<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\ExecutionArtifact;
use App\Models\Upload;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

final class PurgeExecutionArtifacts extends Command
{
    protected $signature = 'execution:purge';

    protected $description = 'Delete expired execution artifacts and uploads from private storage.';

    public function handle(): int
    {
        foreach ([Upload::class, ExecutionArtifact::class] as $model) {
            $model::query()->where('expires_at', '<=', now())->chunkById(100, function ($records): void {
                foreach ($records as $record) {
                    Storage::disk(config('execution.disk'))->delete($record->object_key);
                    $record->delete();
                }
            });
        }

        return self::SUCCESS;
    }
}
