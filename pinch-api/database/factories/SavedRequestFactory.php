<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Enums\HttpMethod;
use App\Models\Collection;
use App\Models\SavedRequest;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<SavedRequest> */
class SavedRequestFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'collection_id' => Collection::factory(),
            'workspace_id' => fn (array $attributes): string => Collection::query()->findOrFail($attributes['collection_id'])->workspace_id,
            'name' => 'Example request',
            'method' => HttpMethod::Get,
            'url_template' => '{{base_url}}/status',
            'headers' => [],
            'body' => ['mode' => 'none'],
        ];
    }
}
