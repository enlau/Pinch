<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Infrastructure\Secrets\RunSnapshotCipher;
use App\Models\Collection;
use App\Models\CollectionRun;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<CollectionRun> */
final class CollectionRunFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['id' => (string) Str::uuid7(), 'collection_id' => Collection::factory(),
            'workspace_id' => fn (array $a): string => Collection::query()->findOrFail($a['collection_id'])->workspace_id,
            'requested_by' => fn (array $a): string => Workspace::query()->findOrFail($a['workspace_id'])->owner_id,
            'state' => 'queued', 'execution_mode' => 'sequential', 'concurrency' => 1, 'stop_on_failure' => true,
            'idempotency_key' => (string) Str::uuid7(), 'input_hash' => hash('sha256', 'fixture'), 'total_count' => 1,
            'counts' => ['queued' => 1], 'snapshot_expires_at' => now()->addDay(), 'deadline_at' => now()->addHour(), 'expires_at' => now()->addDays(30)];
    }

    public function configure(): static
    {
        return $this->afterMaking(function (CollectionRun $run): void {
            $secret = app(RunSnapshotCipher::class)->encrypt($run->workspace_id, $run->id, $run->id, ['variables' => [], 'uploads' => []]);
            $run->snapshot_ciphertext = $secret->ciphertext;
            $run->key_version = $secret->keyVersion;
        });
    }
}
