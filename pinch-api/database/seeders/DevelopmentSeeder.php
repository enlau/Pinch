<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Actions\Workspaces\CreateWorkspace;
use App\Contracts\SecretCipher;
use App\Models\EnvironmentVariable;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use LogicException;

class DevelopmentSeeder extends Seeder
{
    public function run(CreateWorkspace $create, SecretCipher $cipher): void
    {
        if (! app()->environment(['local', 'testing'])) {
            throw new LogicException('Development seeds are restricted to local and testing environments.');
        }

        DB::transaction(function () use ($create, $cipher): void {
            $user = User::query()->firstOrCreate(['email' => 'developer@pinch.test'], [
                'name' => 'Pinch Developer',
                'password' => Str::random(64),
            ]);
            $workspace = $user->ownedWorkspaces()->where('slug', 'sandbox')->first()
                ?? $create->handle($user, 'Sandbox', 'sandbox');
            $environment = $workspace->defaultEnvironment()->firstOrFail();
            if ($environment->variables()->where('key', 'base_url')->exists()) {
                return;
            }

            $variable = new EnvironmentVariable(['key' => 'base_url', 'is_secret' => false]);
            $variable->id = (string) Str::uuid7();
            $variable->workspace_id = $workspace->id;
            $variable->environment_id = $environment->id;
            $variable->setEncryptedValue($cipher->encrypt('https://example.com', $variable->secretContext()));
            $variable->save();
        });
    }
}
