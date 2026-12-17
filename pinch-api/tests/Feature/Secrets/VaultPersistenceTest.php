<?php

declare(strict_types=1);

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use App\Http\Resources\EnvironmentVariableResource;
use App\Models\EnvironmentVariable;
use Database\Seeders\DevelopmentSeeder;
use Illuminate\Support\Facades\DB;

it('persists only ciphertext and serializes metadata for secret and ordinary values', function (bool $isSecret): void {
    $variable = EnvironmentVariable::factory()->create(['is_secret' => $isSecret]);
    $row = DB::table('environment_variables')->where('id', $variable->id)->first();
    $resource = (new EnvironmentVariableResource($variable->refresh()))->resolve();

    expect($row->value_ciphertext)->not->toContain('local-example-value')
        ->and($variable->toArray())->not->toHaveKey('value_ciphertext')
        ->and($resource)->toHaveKeys(['id', 'key', 'has_value', 'enabled', 'is_secret'])
        ->not->toHaveKey('value')->not->toHaveKey('value_ciphertext')
        ->and($resource['has_value'])->toBeTrue()
        ->and(app(SecretCipher::class)->decrypt(new EncryptedSecret($row->value_ciphertext, $row->key_version), $variable->secretContext()))
        ->toBe('local-example-value');
})->with([true, false]);

it('seeds an isolated idempotent development workspace with encrypted values', function (): void {
    $this->seed(DevelopmentSeeder::class);
    $this->seed(DevelopmentSeeder::class);

    $this->assertDatabaseCount('workspaces', 1);
    $this->assertDatabaseCount('workspace_members', 1);
    $this->assertDatabaseCount('environment_variables', 1);
    expect(DB::table('environment_variables')->value('value_ciphertext'))->not->toContain('https://example.com');
});

it('refuses the local cipher in production', function (): void {
    $this->app->instance('env', 'production');
    $this->app->forgetInstance(SecretCipher::class);

    expect(fn () => $this->app->make(SecretCipher::class))->toThrow(LogicException::class);
});

it('uses an owner-only private key file for the self-hosted production vault', function (): void {
    $keyFile = storage_path('app/private/vault-test-'.bin2hex(random_bytes(8)).'.json');
    file_put_contents($keyFile, json_encode(['test-v1' => base64_encode(random_bytes(32))], JSON_THROW_ON_ERROR));

    try {
        chmod($keyFile, 0600);
        config(['vault.driver' => 'self_hosted', 'vault.active_key_version' => 'test-v1', 'vault.self_hosted_key_file' => $keyFile]);
        $this->app->instance('env', 'production');
        $this->app->forgetInstance(SecretCipher::class);

        $cipher = app(SecretCipher::class);
        $context = new SecretContext('workspace', 'environment', 'variable');
        expect($cipher->decrypt($cipher->encrypt('private value', $context), $context))->toBe('private value');

        chmod($keyFile, 0644);
        $this->app->forgetInstance(SecretCipher::class);
        expect(fn () => app(SecretCipher::class))->toThrow(LogicException::class);
    } finally {
        unlink($keyFile);
    }
});
