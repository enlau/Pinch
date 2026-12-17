<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\CollectionRunItem;
use App\Models\ExecutionAttempt;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<ExecutionAttempt> */
final class ExecutionAttemptFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['run_item_id' => CollectionRunItem::factory()->running(),
            'run_id' => fn (array $a): string => CollectionRunItem::query()->findOrFail($a['run_item_id'])->run_id,
            'workspace_id' => fn (array $a): string => CollectionRunItem::query()->findOrFail($a['run_item_id'])->workspace_id,
            'attempt_number' => 1, 'fence' => 1, 'started_at' => now()];
    }
}
