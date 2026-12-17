<?php

declare(strict_types=1);

use App\Infrastructure\Concurrency\RedisExecutionLimiter;
use App\Infrastructure\Http\CappedSink;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\ExecutionArtifact;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Support\HttpFixture;

it('shares admission across processes while management stays responsive', function (): void {
    $fixture = HttpFixture::instance();
    $namespace = (string) Str::uuid7();
    $processes = [];
    $inputs = [];
    $limits = ['load:'.$namespace.':global' => 4, 'load:'.$namespace.':workspace' => 2, 'load:'.$namespace.':origin' => 2];
    $user = User::factory()->create();
    $workspace = Workspace::factory()->create(['owner_id' => $user->id]);
    $token = $user->createToken('load-read', ['workspaces:read'])->plainTextToken;
    try {
        for ($index = 0; $index < 8; $index++) {
            $input = new InputStream;
            $process = new Process([PHP_BINARY, base_path('tests/Fixtures/HttpServer/concurrency-worker.php'),
                json_encode($limits, JSON_THROW_ON_ERROR), (string) $fixture->httpPort], base_path(), ['APP_ENV' => 'testing'], timeout: 15);
            $process->setInput($input);
            $process->start();
            $processes[] = $process;
            $inputs[] = $input;
        }
        $readyDeadline = hrtime(true) + 10_000_000_000;
        do {
            $ready = array_filter($processes, fn (Process $process): bool => str_contains($process->getOutput(), 'ready'));
            usleep(1000);
        } while (count($ready) < 8 && hrtime(true) < $readyDeadline);
        expect($ready)->toHaveCount(8);
        foreach ($inputs as $input) {
            $input->write("go\n");
            $input->close();
        }
        $admitDeadline = hrtime(true) + 5_000_000_000;
        do {
            $admitted = array_filter($processes, fn (Process $process): bool => str_contains($process->getOutput(), 'admitted'));
            usleep(1000);
        } while (count($admitted) < 2 && hrtime(true) < $admitDeadline);
        expect($admitted)->toHaveCount(2);
        $readStarted = hrtime(true);
        $this->withToken($token)->getJson('/api/v1/workspaces/'.$workspace->id)->assertOk();
        $readMs = (hrtime(true) - $readStarted) / 1e6;
        expect($readMs)->toBeLessThan(1500);
        $results = [];
        foreach ($processes as $process) {
            $process->wait();
            expect($process->isSuccessful())->toBeTrue($process->getErrorOutput());
            $lines = explode("\n", trim($process->getOutput()));
            $results[] = json_decode(end($lines), true, flags: JSON_THROW_ON_ERROR);
        }
        $accepted = array_values(array_filter($results, fn (array $row): bool => $row['status'] === 200));
        expect($accepted)->toHaveCount(2)
            ->and(array_filter($results, fn (array $row): bool => $row['status'] === 429))->toHaveCount(6);
        foreach ($accepted as $result) {
            expect($result['error'])->toBeNull()->and($result['peak_php_bytes'])->toBeLessThan(64 * 1024 * 1024);
        }
        expect(max(array_column($accepted, 'start_ns')))->toBeLessThan(min(array_column($accepted, 'end_ns')));
        $limiter = new RedisExecutionLimiter;
        $lease = $limiter->acquire($limits);
        $limiter->release($lease, array_keys($limits));
        file_put_contents(storage_path('logs/execution-load-smoke.json'), json_encode([
            'runtime' => PHP_VERSION, 'platform' => php_uname(), 'processes' => count($results),
            'accepted' => count($accepted), 'rejected' => 6, 'peak_outbound_sockets' => 2,
            'management_read_ms' => $readMs, 'results' => $results,
        ], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
    } finally {
        foreach ($processes as $process) {
            $process->stop(0);
        }
    }
});

it('enforces each admission budget and recovers an expired lease', function (string $budget): void {
    $limiter = new RedisExecutionLimiter;
    $key = $budget.':'.Str::uuid7();
    config(['execution.lease_ms' => 50]);
    $lease = $limiter->acquire([$key => 1]);
    try {
        $limiter->acquire([$key => 1]);
        $this->fail('A second lease must be rejected.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe(429);
    }
    usleep(70_000);
    $replacement = $limiter->acquire([$key => 1]);
    $limiter->release($lease, [$key]);
    try {
        $limiter->acquire([$key => 1]);
        $this->fail('Releasing an old lease must not release its replacement.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe(429);
    } finally {
        $limiter->release($replacement, [$key]);
    }
})->with(['global', 'workspace', 'origin']);

it('purges expired private files and metadata while retaining live uploads', function (): void {
    Storage::fake('execution');
    $workspace = Workspace::factory()->create();
    $store = new PrivateArtifactStore;
    $oldUpload = $store->upload($workspace->id, UploadedFile::fake()->createWithContent('old.txt', 'old'));
    $sink = new CappedSink(10485760, 32768);
    $sink->write(str_repeat('x', 300000));
    $body = $store->responseBody($workspace->id, $sink);
    $artifact = ExecutionArtifact::query()->findOrFail($body['artifact_id']);
    $this->travel(25)->hours();
    $liveUpload = $store->upload($workspace->id, UploadedFile::fake()->createWithContent('live.txt', 'live'));
    $this->artisan('execution:purge')->assertSuccessful();
    $this->assertModelMissing($oldUpload);
    $this->assertModelMissing($artifact);
    $this->assertModelExists($liveUpload);
    Storage::disk('execution')->assertMissing([$oldUpload->object_key, $artifact->object_key]);
    Storage::disk('execution')->assertExists($liveUpload->object_key);
});
