<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Infrastructure\Secrets\RunSnapshotCipher;
use App\Models\CollectionRun;
use App\Models\CollectionRunItem;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<CollectionRunItem> */
final class CollectionRunItemFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['id' => (string) Str::uuid7(), 'run_id' => CollectionRun::factory(),
            'workspace_id' => fn (array $a): string => CollectionRun::query()->findOrFail($a['run_id'])->workspace_id,
            'source_request_id' => (string) Str::uuid7(), 'source_revision' => 1, 'sequence' => 0, 'iteration' => 0, 'state' => 'queued'];
    }

    public function configure(): static
    {
        return $this->afterMaking(function (CollectionRunItem $item): void {
            $secret = app(RunSnapshotCipher::class)->encrypt($item->workspace_id, $item->run_id, $item->id, ['method' => 'GET', 'url_template' => 'https://example.com']);
            $item->definition_ciphertext = $secret->ciphertext;
            $item->key_version = $secret->keyVersion;
        });
    }

    public function running(): static
    {
        return $this->state(fn (): array => ['state' => 'running', 'fence' => 1, 'attempt_count' => 1, 'lease_token' => (string) Str::uuid7(), 'lease_expires_at' => now()->addMinute(), 'dispatched_at' => now()]);
    }
}
