<?php

declare(strict_types=1);

use App\Actions\Runner\CancelCollectionRun;
use App\Actions\Runner\ClaimRunItem;
use App\Actions\Runner\CompleteRunItem;
use App\Actions\Runner\ExecuteCollectionRunner;
use App\Actions\Runner\ExecuteRunItem;
use App\Actions\Runner\PublishOutboxMessages;
use App\Actions\Runner\PurgeCollectionRuns;
use App\Actions\Runner\ReconcileCollectionRuns;
use App\Actions\Runner\StartCollectionRun;
use App\Contracts\DnsResolver;
use App\Data\ExecutionResult;
use App\Exceptions\ExecutionFailure;
use App\Infrastructure\Network\PublicDestinationPolicy;
use App\Infrastructure\Secrets\RunSnapshotCipher;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\Collection;
use App\Models\CollectionRun;
use App\Models\EnvironmentVariable;
use App\Models\ExecutionArtifact;
use App\Models\ExecutionAttempt;
use App\Models\OutboxMessage;
use App\Models\SavedRequest;
use App\Models\User;
use App\Models\Workspace;
use Database\Seeders\CollectionRunnerSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Support\FixtureDestinationPolicy;
use Tests\Support\HttpFixture;

beforeEach(function (): void {
    $fixture = HttpFixture::instance();
    config(['execution.allowed_ports' => [80, 443, $fixture->httpPort, $fixture->httpsPort]]);
    $this->app->bind(PublicDestinationPolicy::class, FixtureDestinationPolicy::class);
    $this->app->bind(DnsResolver::class, fn () => new class implements DnsResolver
    {
        public function resolve(string $hostname, int $deadlineNs): array
        {
            throw new ExecutionFailure('dns_failed');
        }
    });
    Storage::fake('execution');
});

function runnerSetup(int $count = 1, array $definition = [], string $role = 'owner', array $abilities = ['*']): array
{
    $workspace = Workspace::factory()->create();
    $user = $role === 'owner' ? $workspace->owner : User::factory()->create();
    if ($role !== 'owner') {
        $workspace->members()->attach($user, ['role' => $role]);
    }
    $token = $user->createToken('runner', $abilities);
    $user->withAccessToken($token->accessToken);
    $collection = Collection::factory()->create(['workspace_id' => $workspace->id]);
    for ($i = 0; $i < $count; $i++) {
        SavedRequest::factory()->create(['collection_id' => $collection->id, 'url_template' => HttpFixture::instance()->url(), 'position' => $i, ...$definition]);
    }

    return [$workspace, $user, $collection, $token->plainTextToken, '/api/v1/workspaces/'.$workspace->id];
}

function submitRun(Workspace $workspace, User $user, Collection $collection, array $input = []): CollectionRun
{
    return app(StartCollectionRun::class)->handle($workspace, $user, $collection, (string) Str::uuid7(), ['environment_id' => null, 'variables' => [], 'iterations' => 1, 'execution_mode' => 'sequential', 'concurrency' => 1, 'stop_on_failure' => true, ...$input]);
}

function drainRun(CollectionRun $run): void
{
    for ($i = 0; $i <= $run->total_count; $i++) {
        app(ExecuteCollectionRunner::class)->handle($run->id);
        $items = $run->items()->where('state', 'queued')->whereNotNull('dispatched_at')->get();
        if ($items->isEmpty()) {
            break;
        }
        foreach ($items as $item) {
            app(ExecuteRunItem::class)->handle($run->id, $item->id);
        }
    }
    app(ExecuteCollectionRunner::class)->handle($run->id);
}

it('enforces the runner role matrix at every endpoint', function (string $role): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup(role: $role);
    $response = $this->withToken($token)->withHeader('Idempotency-Key', 'role-check')->postJson($base.'/collections/'.$collection->id.'/runs');
    if ($role === 'viewer') {
        $response->assertForbidden();
        $this->getJson($base.'/runs')->assertForbidden();

        return;
    }
    $id = $response->assertAccepted()->json('data.id');
    $this->getJson($base.'/runs')->assertOk()->assertJsonCount(1, 'data');
    $this->getJson($base.'/runs/'.$id)->assertOk();
    $this->getJson($base.'/runs/'.$id.'/items')->assertOk();
    $this->postJson($base.'/runs/'.$id.'/cancel')->assertOk();
})->with(['owner', 'admin', 'editor', 'viewer']);

it('requires token abilities and conceals foreign run bindings', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    $foreign = Workspace::factory()->create();
    $foreignToken = $foreign->owner->createToken('foreign', ['*'])->plainTextToken;
    $this->withToken($foreignToken)->getJson('/api/v1/workspaces/'.$foreign->id.'/runs/'.$run->id)->assertNotFound();
    $this->getJson($base.'/runs/'.$run->id)->assertNotFound();
    Auth::forgetGuards();
    $readToken = $user->createToken('read', ['runs:read'])->plainTextToken;
    $this->withToken($readToken)->getJson($base.'/runs/'.$run->id)->assertOk();
    $this->postJson($base.'/runs/'.$run->id.'/cancel')->assertForbidden();
    $this->postJson($base.'/collections/'.$collection->id.'/runs')->assertForbidden();
});

it('commits snapshots and outbox once and rejects idempotency variants', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $path = $base.'/collections/'.$collection->id.'/runs';
    $this->withToken($token)->postJson($path)->assertUnprocessable();
    $first = $this->withHeader('Idempotency-Key', 'same')->postJson($path, ['variables' => ['secret' => ' private-value ', 'empty' => '']])->assertAccepted();
    $this->postJson($path, ['variables' => ['empty' => '', 'secret' => ' private-value '], 'iterations' => 1])->assertAccepted()->assertJsonPath('data.id', $first->json('data.id'));
    $this->postJson($path, ['variables' => ['secret' => 'changed']])->assertConflict()->assertHeader('Content-Type', 'application/problem+json');
    expect(CollectionRun::query()->count())->toBe(1)->and(OutboxMessage::query()->count())->toBe(1);
    $run = CollectionRun::query()->firstOrFail();
    expect($run->snapshot_ciphertext)->not->toContain('private-value');
    $snapshot = app(RunSnapshotCipher::class)->decrypt($workspace->id, $run->id, $run->id, $run->snapshot_ciphertext, $run->key_version);
    expect($snapshot['variables']['secret'])->toBe(' private-value ')->and($snapshot['variables']['empty'])->toBe('');
    expect($first->getContent())->not->toContain('private-value', 'ciphertext', 'input_hash', 'idempotency_key');
});

it('validates runner bounds without persisting partial work', function (array $input): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $this->withToken($token)->withHeader('Idempotency-Key', 'invalid')->postJson($base.'/collections/'.$collection->id.'/runs', $input)->assertUnprocessable();
    expect(CollectionRun::query()->count())->toBe(0)->and(OutboxMessage::query()->count())->toBe(0);
})->with([[['iterations' => 0]], [['iterations' => 101]], [['execution_mode' => 'script']], [['concurrency' => 2]], [['execution_mode' => 'parallel', 'concurrency' => 5]], [['variables' => ['invalid key' => 'value']]], [['script' => 'doEvil()']]]);

it('rolls back submission when an immutable upload cannot be snapshotted', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup(definition: ['body' => ['mode' => 'binary', 'upload_id' => (string) Str::uuid7()]]);
    $this->withToken($token)->withHeader('Idempotency-Key', 'missing-upload')->postJson($base.'/collections/'.$collection->id.'/runs')->assertNotFound();
    expect(CollectionRun::query()->count())->toBe(0)->and(OutboxMessage::query()->count())->toBe(0);
});

it('executes immutable definitions variables and upload bytes with real cURL', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $upload = app(PrivateArtifactStore::class)->upload($workspace->id, UploadedFile::fake()->createWithContent('part.txt', 'snapshot-file'));
    $saved = $collection->savedRequests()->firstOrFail();
    $saved->method = 'POST';
    $saved->body = ['mode' => 'multipart', 'parts' => [['name' => 'attachment', 'upload_id' => $upload->id, 'filename' => 'part.txt']]];
    $saved->headers = [['name' => 'X-Secret', 'value' => '{{secret}}']];
    $saved->assertions = [
        ['type' => 'status', 'operator' => 'equals', 'expected' => 200],
        ['type' => 'header', 'name' => 'CONTENT-TYPE', 'operator' => 'contains', 'expected' => 'json'],
        ['type' => 'json_path', 'path' => '$.headers.x', 'operator' => 'exists'],
    ];
    $saved->assertions = array_slice($saved->assertions, 0, 2);
    $saved->save();
    $run = submitRun($workspace, $user, $collection, ['variables' => ['secret' => 'original-secret']]);
    $saved->url_template = 'https://unreachable.invalid';
    $saved->save();
    Storage::disk('execution')->delete($upload->object_key);
    $upload->delete();
    drainRun($run);
    expect($run->fresh()->state)->toBe('completed');
    $attempt = ExecutionAttempt::query()->firstOrFail();
    expect($attempt->transport_outcome)->toBe('response_received')->and($attempt->assertion_outcome)->toBe('passed')->and($attempt->ttfb_us)->toBeInt()->and($attempt->execution_wall_us)->toBeGreaterThan(0);
    $body = Storage::disk('execution')->get(ExecutionArtifact::query()->findOrFail($attempt->artifact_id)->object_key);
    expect($body)->toContain('snapshot-file', 'original-secret')->and(json_encode($attempt->toArray()))->not->toContain('original-secret', 'snapshot-file');
});

it('evaluates JSON paths and separates transport success from assertion failure', function (array $assertion, string $state): void {
    [$workspace, $user, $collection] = runnerSetup(definition: ['assertions' => [$assertion]]);
    $run = submitRun($workspace, $user, $collection);
    drainRun($run);
    expect($run->fresh()->state)->toBe($state)->and(ExecutionAttempt::query()->firstOrFail()->transport_outcome)->toBe('response_received');
})->with([
    [['type' => 'json_path', 'path' => '$.method', 'operator' => 'equals', 'expected' => 'GET'], 'completed'],
    [['type' => 'json_path', 'path' => '$.headers.host[0]', 'operator' => 'exists'], 'completed'],
    [['type' => 'json_path', 'path' => '$.missing', 'operator' => 'not_equals', 'expected' => null], 'failed'],
    [['type' => 'status', 'operator' => 'equals', 'expected' => 201], 'failed'],
]);

it('stops or continues sequential execution according to failure policy', function (bool $stop): void {
    [$workspace, $user, $collection] = runnerSetup(3);
    $collection->savedRequests()->orderBy('position')->firstOrFail()->update(['url_template' => HttpFixture::instance()->url('/status/500'), 'assertions' => [['type' => 'status', 'operator' => 'equals', 'expected' => 200]]]);
    $run = submitRun($workspace, $user, $collection, ['stop_on_failure' => $stop]);
    drainRun($run);
    expect($run->fresh()->state)->toBe('failed')->and(ExecutionAttempt::query()->count())->toBe($stop ? 1 : 3)->and($run->items()->where('state', 'skipped')->count())->toBe($stop ? 2 : 0);
})->with([true, false]);

it('caps parallel admission and rejects duplicate claims', function (): void {
    [$workspace, $user, $collection] = runnerSetup(6);
    $run = submitRun($workspace, $user, $collection, ['execution_mode' => 'parallel', 'concurrency' => 4]);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $items = $run->items()->whereNotNull('dispatched_at')->get();
    expect($items)->toHaveCount(4);
    foreach ($items as $item) {
        expect(app(ClaimRunItem::class)->handle($run->id, $item->id, (string) Str::uuid7()))->not->toBeNull();
        expect(app(ClaimRunItem::class)->handle($run->id, $item->id, (string) Str::uuid7()))->toBeNull();
    }
    app(ExecuteCollectionRunner::class)->handle($run->id);
    expect($run->items()->whereNotNull('dispatched_at')->count())->toBe(4)->and(ExecutionAttempt::query()->count())->toBe(4);
});

it('fences stale completion and marks expired claims unknown without replay', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $item = $run->items()->firstOrFail();
    $token = (string) Str::uuid7();
    $attempt = app(ClaimRunItem::class)->handle($run->id, $item->id, $token);
    $item->refresh();
    $item->lease_expires_at = now()->toImmutable()->subSecond();
    $item->save();
    app(ReconcileCollectionRuns::class)->handle();
    expect(app(CompleteRunItem::class)->handle($attempt, $token, new ExecutionResult('ignored', 'response_received', null, [])))->toBeFalse();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    expect($item->fresh()->state)->toBe('unknown')->and($run->fresh()->state)->toBe('failed')->and($attempt->fresh()->error_code)->toBe('worker_lost')->and(ExecutionAttempt::query()->count())->toBe(1);
});

it('cancels unsent work after cancellation revocation or run expiry', function (string $reason): void {
    [$workspace, $user, $collection] = runnerSetup(role: 'editor');
    $run = submitRun($workspace, $user, $collection);
    if ($reason === 'cancel') {
        app(CancelCollectionRun::class)->handle($workspace, $user, $run);
    } elseif ($reason === 'revoked') {
        $workspace->members()->detach($user);
    } else {
        $run->deadline_at = now()->toImmutable()->subSecond();
        $run->save();
    }
    drainRun($run);
    expect($run->fresh()->state)->toBe($reason === 'expired' ? 'failed' : 'cancelled')->and(ExecutionAttempt::query()->count())->toBe(0);
})->with(['cancel', 'revoked', 'expired']);

it('publishes duplicate outbox deliveries without repeating an execution', function (): void {
    Queue::fake();
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    expect(app(PublishOutboxMessages::class)->handle())->toBe(1);
    $message = OutboxMessage::query()->firstOrFail();
    $message->published_at = null;
    $message->save();
    expect(app(PublishOutboxMessages::class)->handle())->toBe(1);
    Queue::assertPushed(App\Jobs\ExecuteCollectionRunner::class, 2);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $item = $run->items()->firstOrFail();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    expect(ExecutionAttempt::query()->count())->toBe(1)->and($item->fresh()->state)->toBe('completed');
});

it('recovers pending publication after Redis failure without losing durable intent', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    Queue::shouldReceive('connection')->once()->andThrow(new RuntimeException('unavailable'));
    expect(app(PublishOutboxMessages::class)->handle())->toBe(0)->and(OutboxMessage::query()->firstOrFail()->published_at)->toBeNull();
    Queue::fake();
    $this->travel(6)->seconds();
    expect(app(PublishOutboxMessages::class)->handle())->toBe(1);
    Queue::assertPushed(App\Jobs\ExecuteCollectionRunner::class);
});

it('fails closed before a claim when Redis is unreachable', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    config(['runner.redis_connection' => 'nonexistent']);
    expect(fn () => app(ExecuteRunItem::class)->handle($run->id, $run->items()->firstOrFail()->id))->toThrow(RuntimeException::class);
    expect(ExecutionAttempt::query()->count())->toBe(0)->and($run->items()->firstOrFail()->state)->toBe('queued');
});

it('expires secrets after a day and history after thirty days', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    drainRun($run);
    $this->travel(25)->hours();
    app(PurgeCollectionRuns::class)->handle();
    expect($run->fresh()->snapshot_ciphertext)->toBeNull()->and($run->items()->firstOrFail()->definition_ciphertext)->toBeNull()->and(ExecutionAttempt::query()->count())->toBe(1);
    $this->travel(30)->days();
    app(PurgeCollectionRuns::class)->handle();
    expect(CollectionRun::query()->count())->toBe(0)->and(ExecutionAttempt::query()->count())->toBe(0)->and(OutboxMessage::query()->count())->toBe(0);
});

it('protects active collections but preserves completed history when definitions are deleted', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    $this->withToken($token)->withHeader('If-Match', '"1"')->deleteJson($base.'/collections/'.$collection->id)->assertConflict();
    drainRun($run);
    $this->deleteJson($base.'/collections/'.$collection->id)->assertNoContent();
    expect($run->fresh()->collection_id)->toBeNull()->and($run->items()->count())->toBe(1);
});

it('rejects cross-tenant attempt and outbox links in PostgreSQL', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    $foreign = Workspace::factory()->create();
    expect(fn () => DB::transaction(fn () => DB::table('collection_run_items')->where('run_id', $run->id)->update(['workspace_id' => $foreign->id])))->toThrow(QueryException::class);
    expect(fn () => DB::transaction(fn () => DB::table('outbox_messages')->where('run_id', $run->id)->update(['workspace_id' => $foreign->id])))->toThrow(QueryException::class);
});

it('denies the Horizon dashboard without an explicitly permitted operator', function (): void {
    $this->get('/horizon')->assertForbidden();
});

it('keeps submitted environment values when variables are replaced or deleted', function (): void {
    [$workspace, $user, $collection] = runnerSetup(definition: ['headers' => [['name' => 'X-Token', 'value' => '{{api_token}}']]]);
    $variable = EnvironmentVariable::factory()->create(['workspace_id' => $workspace->id, 'environment_id' => $workspace->defaultEnvironment->id]);
    $run = submitRun($workspace, $user, $collection);
    $snapshot = app(RunSnapshotCipher::class)->decrypt($workspace->id, $run->id, $run->id, $run->snapshot_ciphertext, $run->key_version);
    $variable->delete();
    drainRun($run);
    expect($run->fresh()->state)->toBe('completed');
    $attempt = ExecutionAttempt::query()->firstOrFail();
    $body = json_decode(Storage::disk('execution')->get(ExecutionArtifact::query()->findOrFail($attempt->artifact_id)->object_key), true);
    expect($body['headers']['x-token'])->toBe([$snapshot['variables']['api_token']]);
});

it('records timeout chunked and connection failure outcomes without retrying', function (string $path, array $options, string $outcome, ?string $error): void {
    [$workspace, $user, $collection] = runnerSetup(definition: ['url_template' => HttpFixture::instance()->url($path), 'options' => (object) $options]);
    $run = submitRun($workspace, $user, $collection);
    drainRun($run);
    $attempt = ExecutionAttempt::query()->firstOrFail();
    expect($attempt->transport_outcome)->toBe($outcome)->and($attempt->error_code)->toBe($error)->and(ExecutionAttempt::query()->count())->toBe(1);
    if ($path === '/chunked') {
        expect($attempt->bytes_received)->toBe(36);
    }
})->with([
    ['/slow', ['timeout_ms' => 100], 'failed', 'timeout'],
    ['/close', [], 'failed', 'transport_failed'],
    ['/chunked', [], 'response_received', null],
]);

it('rejects malformed assertion definitions instead of running arbitrary programs', function (array $assertion): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $this->withToken($token)->postJson($base.'/collections/'.$collection->id.'/requests', ['name' => 'bad assertion', 'definition' => ['method' => 'GET', 'url_template' => 'https://example.com', 'assertions' => [$assertion]]])->assertUnprocessable();
})->with([
    [['type' => 'script', 'operator' => 'equals', 'expected' => 'run()']],
    [['type' => 'status', 'operator' => 'equals', 'expected' => 200, 'name' => 'unexpected']],
    [['type' => 'header', 'operator' => 'equals', 'name' => "bad\r\nheader", 'expected' => 'x']],
    [['type' => 'json_path', 'operator' => 'exists', 'path' => '$..wildcard[*]']],
]);

it('recovers an undispatched queued item without duplicating its durable attempt', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $run->items()->update(['dispatched_at' => now()->subMinutes(3)]);
    app(ReconcileCollectionRuns::class)->handle();
    expect($run->items()->firstOrFail()->dispatch_generation)->toBe(2);
    drainRun($run);
    expect(ExecutionAttempt::query()->count())->toBe(1)->and($run->fresh()->state)->toBe('completed');
});

it('rejects attempts attached to a different run and prevents invalid state values', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    $other = submitRun($workspace, $user, $collection);
    drainRun($run);
    $attempt = ExecutionAttempt::query()->firstOrFail();
    expect(fn () => DB::transaction(fn () => DB::table('execution_attempts')->where('id', $attempt->id)->update(['run_id' => $other->id])))->toThrow(QueryException::class);
    expect(fn () => DB::transaction(fn () => DB::table('collection_runs')->where('id', $run->id)->update(['state' => 'invented'])))->toThrow(QueryException::class);
});

it('allows already claimed work to finish while cancellation stops unsent items', function (): void {
    [$workspace, $user, $collection] = runnerSetup(2);
    $run = submitRun($workspace, $user, $collection, ['execution_mode' => 'parallel', 'concurrency' => 2]);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $item = $run->items()->firstOrFail();
    $token = (string) Str::uuid7();
    $attempt = app(ClaimRunItem::class)->handle($run->id, $item->id, $token);
    app(CancelCollectionRun::class)->handle($workspace, $user, $run);
    expect(app(CompleteRunItem::class)->handle($attempt, $token, new ExecutionResult('fixture', 'response_received', ['status' => 200], ['assertion_outcome' => 'passed'])))->toBeTrue();
    app(ExecuteCollectionRunner::class)->handle($run->id);
    expect($run->fresh()->state)->toBe('cancelled')->and($run->items()->where('state', 'cancelled')->count())->toBe(1)->and($item->fresh()->state)->toBe('completed');
});

it('does not allow a later sequential item to claim ahead of its predecessor', function (): void {
    [$workspace, $user, $collection] = runnerSetup(2);
    $run = submitRun($workspace, $user, $collection);
    $last = $run->items()->orderByDesc('sequence')->firstOrFail();
    $last->dispatched_at = now()->toImmutable();
    $last->save();
    expect(app(ClaimRunItem::class)->handle($run->id, $last->id, (string) Str::uuid7()))->toBeNull();
    expect(ExecutionAttempt::query()->count())->toBe(0);
});

it('keeps active snapshots intact and seeds history without scheduling network requests', function (): void {
    $active = CollectionRun::factory()->create(['snapshot_expires_at' => now()->subDay(), 'expires_at' => now()->subDay()]);
    app(PurgeCollectionRuns::class)->handle();
    expect($active->fresh()->snapshot_ciphertext)->not->toBeNull();
    $this->seed(CollectionRunnerSeeder::class);
    expect(ExecutionAttempt::query()->count())->toBe(1)->and(OutboxMessage::query()->whereNull('published_at')->count())->toBe(0);
});

it('keeps encrypted snapshot columns out of metadata and scheduling queries', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    $queries = [];
    DB::listen(function ($event) use (&$queries): void {
        if (str_starts_with($event->sql, 'select') && (str_contains($event->sql, '"collection_runs"') || str_contains($event->sql, '"collection_run_items"'))) {
            $queries[] = $event->sql;
        }
    });
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $this->withToken($token)->getJson($base.'/runs')->assertOk();
    $this->getJson($base.'/runs/'.$run->id)->assertOk();
    $this->getJson($base.'/runs/'.$run->id.'/items')->assertOk();
    expect($queries)->not->toBeEmpty();
    foreach ($queries as $query) {
        expect(str_starts_with($query, 'select *'))->toBeFalse();
        expect($query)->not->toContain('snapshot_ciphertext', 'definition_ciphertext');
    }
});

it('returns an idempotent run after its live collection is deleted and still scopes new submissions', function (): void {
    [$workspace, $user, $collection, $token, $base] = runnerSetup();
    $path = $base.'/collections/'.$collection->id.'/runs';
    $id = $this->withToken($token)->withHeader('Idempotency-Key', 'retained')->postJson($path)->assertAccepted()->json('data.id');
    drainRun(CollectionRun::query()->findOrFail($id));
    $this->withHeader('If-Match', '"1"')->deleteJson($base.'/collections/'.$collection->id)->assertNoContent();
    $this->postJson($path)->assertAccepted()->assertJsonPath('data.id', $id)->assertJsonPath('data.collection_id', null);
    $foreign = Collection::factory()->create();
    $this->withHeader('Idempotency-Key', 'new')->postJson($base.'/collections/'.$foreign->id.'/runs')->assertNotFound();
    expect(CollectionRun::query()->count())->toBe(1);
});

it('defers unsent requests at shared capacity and completes after capacity recovers', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $item = $run->items()->firstOrFail();
    config(['execution.origin_concurrency' => 0]);
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    expect($item->fresh()->state)->toBe('queued')->and($item->attempts()->firstOrFail()->error_code)->toBe('admission_deferred');
    $deferred = OutboxMessage::query()->where('item_id', $item->id)->orderByDesc('created_at')->firstOrFail();
    expect($deferred->available_at->isFuture())->toBeTrue();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    expect($item->attempts()->count())->toBe(1);
    config(['execution.origin_concurrency' => 2]);
    $this->travel(6)->seconds();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    expect($run->fresh()->state)->toBe('completed')->and($item->attempts()->count())->toBe(2)->and($item->attempts()->where('transport_outcome', 'response_received')->count())->toBe(1);
});

it('bounds safe admission retries instead of growing attempt history indefinitely', function (): void {
    [$workspace, $user, $collection] = runnerSetup();
    $run = submitRun($workspace, $user, $collection);
    config(['runner.max_admission_attempts' => 2, 'execution.origin_concurrency' => 0]);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    $item = $run->items()->firstOrFail();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    $this->travel(6)->seconds();
    app(ExecuteRunItem::class)->handle($run->id, $item->id);
    app(ExecuteCollectionRunner::class)->handle($run->id);
    expect($run->fresh()->state)->toBe('failed')->and($item->attempts()->count())->toBe(2)->and($item->attempts()->where('transport_outcome', 'response_received')->count())->toBe(0);
});
