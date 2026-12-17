<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\CollectionRun;
use App\Models\OutboxMessage;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<OutboxMessage> */
final class OutboxMessageFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return ['run_id' => CollectionRun::factory(), 'workspace_id' => fn (array $a): string => CollectionRun::query()->findOrFail($a['run_id'])->workspace_id,
            'event_type' => 'schedule_run', 'event_key' => 'fixture:'.Str::uuid7(), 'available_at' => now()];
    }
}
