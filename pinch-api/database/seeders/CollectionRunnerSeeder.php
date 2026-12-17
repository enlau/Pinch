<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\ExecutionAttempt;
use App\Models\OutboxMessage;
use Illuminate\Database\Seeder;

/** Optional UI-development history; never publishes network work. */
final class CollectionRunnerSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment(['local', 'testing'])) {
            return;
        }
        $attempt = ExecutionAttempt::factory()->create(['transport_outcome' => 'failed', 'error_code' => 'development_fixture', 'finished_at' => now()]);
        $item = $attempt->item;
        $run = $item->run;
        $item->state = 'failed';
        $item->lease_token = null;
        $item->lease_expires_at = null;
        $item->save();
        $run->state = 'failed';
        $run->counts = ['failed' => 1];
        $run->finished_at = now()->toImmutable();
        $run->save();
        OutboxMessage::factory()->create(['workspace_id' => $run->workspace_id, 'run_id' => $run->id, 'published_at' => now()]);
    }
}
