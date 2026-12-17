<?php

declare(strict_types=1);

use App\Models\User;
use App\Models\Workspace;
use Symfony\Component\Process\Process;

it('allows only one matching revision across independent PHP processes', function (): void {
    $user = User::factory()->create();
    $workspace = Workspace::factory()->create(['owner_id' => $user->id]);
    $token = $user->createToken('concurrency', ['workspaces:write'])->plainTextToken;
    $environment = ['APP_ENV' => 'testing', 'DB_CONNECTION' => 'pgsql_testing', 'CACHE_STORE' => 'array'];
    foreach (['host', 'port', 'database', 'username', 'password'] as $key) {
        $environment['DB_TEST_'.strtoupper($key)] = (string) config('database.connections.pgsql_testing.'.$key);
    }
    $processes = [];
    try {
        foreach (['First writer', 'Second writer'] as $name) {
            $process = new Process([PHP_BINARY, base_path('tests/Fixtures/Management/update-worker.php')], base_path(), $environment, timeout: 15);
            $process->setInput(json_encode(['path' => '/api/v1/workspaces/'.$workspace->id, 'token' => $token, 'name' => $name], JSON_THROW_ON_ERROR));
            $process->start();
            $processes[] = $process;
        }
        $statuses = [];
        foreach ($processes as $process) {
            $process->wait();
            expect($process->isSuccessful())->toBeTrue($process->getErrorOutput());
            $statuses[] = json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR)['status'];
        }
        sort($statuses);
        expect($statuses)->toBe([200, 412])->and($workspace->fresh()->lock_version)->toBe(2);
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
        $workspace->delete();
        $user->tokens()->delete();
        $user->delete();
    }
});
