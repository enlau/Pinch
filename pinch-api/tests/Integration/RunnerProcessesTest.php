<?php

declare(strict_types=1);

use App\Actions\Runner\ExecuteCollectionRunner;
use App\Actions\Runner\PublishOutboxMessages;
use App\Actions\Runner\ReconcileCollectionRuns;
use App\Actions\Runner\StartCollectionRun;
use App\Infrastructure\Concurrency\RedisRunClaim;
use App\Jobs\ExecuteRunItem;
use App\Models\Collection;
use App\Models\ExecutionArtifact;
use App\Models\ExecutionAttempt;
use App\Models\OutboxMessage;
use App\Models\SavedRequest;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;
use Tests\Support\HttpFixture;

function processRun(int $count, string $mode, string $track): array
{
    $workspace = Workspace::factory()->create();
    $user = $workspace->owner;
    $user->withAccessToken($user->createToken('runner-test', ['*'])->accessToken);
    $collection = Collection::factory()->create(['workspace_id' => $workspace->id]);
    for ($i = 0; $i < $count; $i++) {
        SavedRequest::factory()->create(['collection_id' => $collection->id, 'position' => $i, 'url_template' => HttpFixture::instance()->url('/slow'), 'query_params' => [['name' => 'track', 'value' => $track], ['name' => 'sequence', 'value' => (string) $i]]]);
    }
    $run = app(StartCollectionRun::class)->handle($workspace, $user, $collection, $track, ['environment_id' => null, 'variables' => [], 'iterations' => 1, 'execution_mode' => $mode, 'concurrency' => $mode === 'parallel' ? 4 : 1, 'stop_on_failure' => true]);

    return [$workspace, $user, $run];
}

function runWorker(array $input): Process
{
    $environment = ['APP_ENV' => 'testing', 'DB_CONNECTION' => 'pgsql_testing', 'CACHE_STORE' => 'array', 'APP_KEY' => config('app.key'),
        'VAULT_DRIVER' => 'local', 'VAULT_KEY_VERSION' => config('vault.active_key_version'), 'VAULT_LOCAL_KEY' => config('vault.local_keys.'.config('vault.active_key_version'))];
    foreach (['host', 'port', 'database', 'username', 'password'] as $key) {
        $environment['DB_TEST_'.strtoupper($key)] = (string) config('database.connections.pgsql_testing.'.$key);
    }
    $process = new Process([PHP_BINARY, base_path('tests/Fixtures/Runner/worker.php')], base_path(), $environment, timeout: 50);
    $process->setInput(json_encode(['port' => HttpFixture::instance()->httpPort, ...$input], JSON_THROW_ON_ERROR));
    $process->start();

    return $process;
}

function upstreamMetrics(string $track): array
{
    return json_decode(file_get_contents('http://127.0.0.1:'.HttpFixture::instance()->httpPort.'/metrics?id='.$track), true, flags: JSON_THROW_ON_ERROR);
}

function cleanupProcessRun(Workspace $workspace): void
{
    foreach (ExecutionArtifact::query()->where('workspace_id', $workspace->id)->get() as $artifact) {
        Storage::disk('execution')->delete($artifact->object_key);
    }
    $user = $workspace->owner;
    $workspace->delete();
    $user->tokens()->delete();
    $user->delete();
}

it('delivers real Redis jobs with bounded parallelism and records a controlled workload profile', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(4, 'parallel', $track);
    $queue = 'runner-test-'.$track;
    config(['runner.queue' => $queue]);
    $processes = [];
    $barrier = sys_get_temp_dir().'/'.$track;
    try {
        app(ExecuteCollectionRunner::class)->handle($run->id);
        foreach ($run->items()->get() as $item) {
            Queue::connection('runner')->push(new ExecuteRunItem($run->id, $item->id), '', $queue);
        }
        for ($i = 0; $i < 4; $i++) {
            $processes[] = runWorker(['queue' => $queue, 'barrier' => $barrier]);
        }
        touch($barrier);
        $workers = [];
        foreach ($processes as $process) {
            $process->wait();
            expect($process->isSuccessful())->toBeTrue($process->getErrorOutput());
            $workers[] = json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR);
        }
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $metrics = upstreamMetrics($track);
        expect($run->fresh()->state)->toBe('completed')->and($metrics['count'])->toBe(4)->and($metrics['peak'])->toBeGreaterThan(1)->toBeLessThanOrEqual(4);
        $attempts = ExecutionAttempt::query()->where('run_id', $run->id)->get();
        expect($attempts)->toHaveCount(4);
        $overhead = $attempts->map(fn ($a) => $a->execution_wall_us - $a->transfer_total_us)->sort()->values()->all();
        $ages = $attempts->pluck('queue_age_us')->sort()->values()->all();
        $percentiles = fn (array $values): array => ['p50' => $values[(int) ceil(count($values) * .50) - 1], 'p95' => $values[(int) ceil(count($values) * .95) - 1], 'p99' => $values[(int) ceil(count($values) * .99) - 1]];
        file_put_contents(storage_path('logs/runner-load-smoke.json'), json_encode(['sample_count' => 4, 'workload' => 'four independent PHP queue workers, four GET requests, 350ms loopback upstream', 'engine_overhead_us' => $percentiles($overhead), 'queue_age_us' => $percentiles($ages), 'upstream' => $metrics, 'workers' => $workers], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
        @unlink($barrier);
        Queue::connection('runner')->clear($queue);
        cleanupProcessRun($workspace);
    }
});

it('fences concurrent duplicate deliveries across independent worker processes', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(1, 'sequential', $track);
    $queue = 'runner-test-'.$track;
    $processes = [];
    try {
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $item = $run->items()->firstOrFail();
        for ($i = 0; $i < 4; $i++) {
            Queue::connection('runner')->push(new ExecuteRunItem($run->id, $item->id), '', $queue);
            $processes[] = runWorker(['queue' => $queue]);
        }
        foreach ($processes as $process) {
            $process->wait();
            expect($process->isSuccessful())->toBeTrue($process->getErrorOutput());
        }
        expect(upstreamMetrics($track)['count'])->toBe(1)->and($item->fresh()->state)->toBe('completed')->and(ExecutionAttempt::query()->where('run_id', $run->id)->count())->toBe(1);
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
        Queue::connection('runner')->clear($queue);
        cleanupProcessRun($workspace);
    }
});

it('never silently replays a worker killed after sending an HTTP request', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(1, 'sequential', $track);
    $queue = 'runner-test-'.$track;
    $processes = [];
    try {
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $item = $run->items()->firstOrFail();
        $worker = runWorker(['queue' => $queue, 'mode' => 'direct', 'run_id' => $run->id, 'item_id' => $item->id, 'crash_after_send' => true]);
        $processes[] = $worker;
        $worker->waitUntil(fn (string $type, string $output): bool => str_contains($output, 'SENT'));
        expect(upstreamMetrics($track)['count'])->toBe(1);
        $worker->signal(SIGKILL);
        $worker->wait();
        $item->refresh();
        $item->lease_expires_at = now()->toImmutable()->subSecond();
        $item->save();
        app(ReconcileCollectionRuns::class)->handle();
        app(RedisRunClaim::class)->release($item->id, $item->lease_token);
        $retry = runWorker(['queue' => $queue, 'mode' => 'direct', 'run_id' => $run->id, 'item_id' => $item->id]);
        $processes[] = $retry;
        $retry->wait();
        expect($retry->isSuccessful())->toBeTrue($retry->getErrorOutput());
        expect($item->fresh()->state)->toBe('unknown')->and($run->fresh()->state)->toBe('failed')->and(upstreamMetrics($track)['count'])->toBe(1);
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
        cleanupProcessRun($workspace);
    }
});

it('recovers committed outbox intent and preserves sequential order across separate workers', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(3, 'sequential', $track);
    $queue = 'runner-test-'.$track;
    config(['runner.queue' => $queue]);
    $processes = [];
    try {
        for ($i = 0; $i < 7; $i++) {
            app(PublishOutboxMessages::class)->handle();
            $worker = runWorker(['queue' => $queue]);
            $processes[] = $worker;
            $worker->wait();
            expect($worker->isSuccessful())->toBeTrue($worker->getErrorOutput());
        }
        expect($run->fresh()->state)->toBe('completed');
        $metrics = upstreamMetrics($track);
        expect($metrics['count'])->toBe(3)->and($metrics['peak'])->toBe(1)->and($metrics['paths'])->toBe(array_map(fn ($i) => '/slow?track='.$track.'&sequence='.$i, [0, 1, 2]));
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
        Queue::connection('runner')->clear($queue);
        cleanupProcessRun($workspace);
    }
});

it('fails closed during a PostgreSQL outage and executes once after recovery', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(1, 'sequential', $track);
    $queue = 'runner-test-'.$track;
    $worker = null;
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) explode(':', stream_socket_get_name($socket, false))[1];
    fclose($socket);
    try {
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $item = $run->items()->firstOrFail();
        config(['database.connections.runner_unavailable' => [...config('database.connections.pgsql_testing'), 'host' => '127.0.0.1', 'port' => $port]]);
        DB::setDefaultConnection('runner_unavailable');
        try {
            expect(fn () => app(App\Actions\Runner\ExecuteRunItem::class)->handle($run->id, $item->id))->toThrow(RuntimeException::class, 'Runner execution requires reconciliation.');
        } finally {
            DB::setDefaultConnection('pgsql_testing');
        }
        expect(upstreamMetrics($track)['count'])->toBe(0)->and($item->fresh()->state)->toBe('queued')->and(ExecutionAttempt::query()->where('run_id', $run->id)->count())->toBe(0);
        $worker = runWorker(['queue' => $queue, 'mode' => 'direct', 'run_id' => $run->id, 'item_id' => $item->id]);
        $worker->wait();
        expect($worker->isSuccessful())->toBeTrue($worker->getErrorOutput());
        expect($item->fresh()->state)->toBe('completed')->and(upstreamMetrics($track)['count'])->toBe(1);
    } finally {
        DB::setDefaultConnection('pgsql_testing');
        $worker?->stop(0);
        cleanupProcessRun($workspace);
    }
});

it('retains outbox intent during a real Redis connection outage and publishes after recovery', function (): void {
    $track = (string) Str::uuid7();
    [$workspace, $user, $run] = processRun(1, 'sequential', $track);
    $queue = 'runner-test-'.$track;
    config(['runner.queue' => $queue]);
    $worker = null;
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) explode(':', stream_socket_get_name($socket, false))[1];
    fclose($socket);
    try {
        config(['database.redis.runner_unavailable' => [...config('database.redis.execution'), 'host' => '127.0.0.1', 'port' => $port],
            'queue.connections.runner_unavailable' => [...config('queue.connections.runner'), 'connection' => 'runner_unavailable'],
            'runner.queue_connection' => 'runner_unavailable', 'runner.redis_connection' => 'runner_unavailable']);
        expect(app(PublishOutboxMessages::class)->handle())->toBe(0);
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $item = $run->items()->firstOrFail();
        expect(fn () => app(App\Actions\Runner\ExecuteRunItem::class)->handle($run->id, $item->id))->toThrow(RuntimeException::class);
        expect(upstreamMetrics($track)['count'])->toBe(0)->and(OutboxMessage::query()->where('run_id', $run->id)->whereNull('published_at')->count())->toBe(2);
        config(['runner.queue_connection' => 'runner', 'runner.redis_connection' => 'execution']);
        OutboxMessage::query()->where('run_id', $run->id)->update(['available_at' => now()]);
        expect(app(PublishOutboxMessages::class)->handle())->toBe(2);
        for ($i = 0; $i < 2; $i++) {
            $worker = runWorker(['queue' => $queue]);
            $worker->wait();
            expect($worker->isSuccessful())->toBeTrue($worker->getErrorOutput());
        }
        expect($item->fresh()->state)->toBe('completed')->and(upstreamMetrics($track)['count'])->toBe(1);
    } finally {
        $worker?->stop(0);
        config(['runner.queue_connection' => 'runner', 'runner.redis_connection' => 'execution']);
        Queue::connection('runner')->clear($queue);
        cleanupProcessRun($workspace);
    }
});
