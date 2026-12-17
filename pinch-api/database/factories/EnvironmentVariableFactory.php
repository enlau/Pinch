<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Contracts\SecretCipher;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<EnvironmentVariable> */
class EnvironmentVariableFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'id' => (string) Str::uuid7(),
            'environment_id' => Environment::factory(),
            'workspace_id' => fn (array $attributes): string => Environment::query()->findOrFail($attributes['environment_id'])->workspace_id,
            'key' => 'api_token',
            'is_secret' => true,
            'enabled' => true,
        ];
    }

    public function configure(): static
    {
        return $this->afterMaking(function (EnvironmentVariable $variable): void {
            $variable->setEncryptedValue(app(SecretCipher::class)->encrypt('local-example-value', $variable->secretContext()));
        });
    }
}
