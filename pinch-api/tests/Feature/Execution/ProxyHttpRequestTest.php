<?php

declare(strict_types=1);

use App\Contracts\DnsResolver;
use App\Contracts\SecretCipher;
use App\Exceptions\ExecutionFailure;
use App\Infrastructure\Network\PublicDestinationPolicy;
use App\Models\Collection;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\SavedRequest;
use App\Models\Upload;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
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

function executionSetup(): array
{
    $user = User::factory()->create();
    $workspace = Workspace::factory()->create(['owner_id' => $user->id]);
    $token = $user->createToken('execution', ['executions:run', 'uploads:write'])->plainTextToken;

    return [$workspace, $token, '/api/v1/workspaces/'.$workspace->id.'/executions'];
}

function inlineRequest(array $extra = []): array
{
    return ['request' => array_replace(['method' => 'GET', 'url_template' => HttpFixture::instance()->url()], $extra)];
}

it('executes duplicate query and header values without forwarding API credentials', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $payload = inlineRequest([
        'query_params' => [['name' => 'tag', 'value' => 'a'], ['name' => 'tag', 'value' => 'b'], ['name' => 'disabled', 'value' => 'no', 'enabled' => false]],
        'headers' => [['name' => 'X-Custom', 'value' => 'one'], ['name' => 'x-custom', 'value' => 'two']],
    ]);
    $response = $this->withToken($token)->postJson($url, $payload)->assertOk()->assertJsonPath('data.outcome', 'response_received');
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['path'])->toBe('/echo?tag=a&tag=b')->and($echo['headers']['x-custom'])->toBe(['one', 'two'])
        ->and($echo['headers'])->not->toHaveKey('authorization');
    expect($response->headers->has('Set-Cookie'))->toBeFalse();
});

it('supports body variants and preserves empty and whitespace variable values', function (array $body, string $expected): void {
    [$workspace, $token, $url] = executionSetup();
    $payload = inlineRequest(['method' => 'POST', 'body' => $body]);
    $payload['variables'] = ['message' => ' hello ', 'empty' => ''];
    $response = $this->withToken($token)->postJson($url, $payload)->assertOk()->assertJsonPath('data.error', null);
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['body'])->toBe($expected);
})->with([
    [['mode' => 'raw', 'text' => '{{message}}{{empty}}'], ' hello '],
    [['mode' => 'json', 'text' => '{"message":"{{message}}"}'], '{"message":" hello "}'],
    [['mode' => 'urlencoded', 'fields' => [['name' => 'a', 'value' => 'one'], ['name' => 'a', 'value' => '{{message}}']]], 'a=one&a=%20hello%20'],
    [['mode' => 'none'], ''],
]);

it('executes a saved definition in its workspace', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $saved = SavedRequest::factory()->create(['collection_id' => Collection::factory()->create(['workspace_id' => $workspace->id])->id, 'url_template' => HttpFixture::instance()->url()]);
    $this->withToken($token)->postJson($url, ['saved_request_id' => $saved->id])->assertOk()->assertJsonPath('data.outcome', 'response_received');
});

it('applies environment precedence and auth while keeping variables unchanged', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $selected = Environment::factory()->create(['workspace_id' => $workspace->id]);
    EnvironmentVariable::factory()->create(['workspace_id' => $workspace->id, 'environment_id' => $workspace->defaultEnvironment->id]);
    EnvironmentVariable::factory()->create(['workspace_id' => $workspace->id, 'environment_id' => $selected->id]);
    $payload = inlineRequest(['auth' => ['type' => 'bearer', 'token_variable' => 'api_token']]);
    $payload['environment_id'] = $selected->id;
    $payload['variables'] = ['api_token' => 'target-secret'];
    $response = $this->withToken($token)->postJson($url, $payload)->assertOk();
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['headers']['authorization'])->toBe(['Bearer target-secret']);
    $this->assertDatabaseCount('environment_variables', 2);
});

it('allows explicitly supplied custom authorization headers', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $response = $this->withToken($token)->postJson($url, inlineRequest(['headers' => [['name' => 'Authorization', 'value' => 'Custom target-credential']]]))->assertOk();
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['headers']['authorization'])->toBe(['Custom target-credential']);
});

it('streams authorized multipart and binary uploads', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $upload = $this->withToken($token)->postJson('/api/v1/workspaces/'.$workspace->id.'/uploads', [
        'file' => UploadedFile::fake()->createWithContent('payload.bin', "binary\0payload"),
    ])->assertCreated()->assertJsonMissingPath('data.object_key');
    $id = $upload->json('data.id');
    $multipart = $this->withToken($token)->postJson($url, inlineRequest(['method' => 'POST', 'body' => [
        'mode' => 'multipart', 'parts' => [['name' => 'message', 'value' => 'hello'], ['name' => 'file', 'upload_id' => $id, 'filename' => 'payload.bin']],
    ]]))->assertOk();
    $echo = json_decode($multipart->json('data.upstream.body.data'), true);
    expect(base64_decode($echo['body_base64']))->toContain('name="message"')->toContain('filename="payload.bin"')->toContain("binary\0payload");
    $binary = $this->withToken($token)->postJson($url, inlineRequest(['method' => 'PUT', 'body' => ['mode' => 'binary', 'upload_id' => $id]]))->assertOk();
    expect(json_decode($binary->json('data.upstream.body.data'), true)['body_base64'])->toBe(base64_encode("binary\0payload"));
});

it('enforces redirect method semantics', function (int $status, string $expected): void {
    [$workspace, $token, $url] = executionSetup();
    $response = $this->withToken($token)->postJson($url, inlineRequest([
        'method' => 'POST', 'url_template' => HttpFixture::instance()->url('/redirect/'.$status),
        'body' => ['mode' => 'raw', 'text' => 'preserved'], 'options' => ['follow_redirects' => true],
    ]))->assertOk()->assertJsonPath('data.error', null);
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['method'])->toBe($expected)->and($echo['body'])->toBe($expected === 'POST' ? 'preserved' : '')
        ->and($response->json('data.hops'))->toHaveCount(2);
})->with([[301, 'GET'], [302, 'GET'], [303, 'GET'], [307, 'POST'], [308, 'POST']]);

it('does not follow redirects by default', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $this->withToken($token)->postJson($url, inlineRequest(['url_template' => HttpFixture::instance()->url('/redirect/302')]))
        ->assertOk()->assertJsonPath('data.upstream.status', 302)->assertJsonCount(1, 'data.hops');
});

it('strips custom credentials when a redirect changes origin', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $response = $this->withToken($token)->postJson($url, inlineRequest([
        'url_template' => HttpFixture::instance()->url('/redirect/302'),
        'query_params' => [['name' => 'to', 'value' => HttpFixture::instance()->url(host: 'fixture-alt.test')]],
        'headers' => [['name' => 'X-Api-Key', 'value' => 'secret'], ['name' => 'Authorization', 'value' => 'Bearer secret'], ['name' => 'Cookie', 'value' => 'session=secret']],
        'options' => ['follow_redirects' => true],
    ]))->assertOk();
    $echo = json_decode($response->json('data.upstream.body.data'), true);
    expect($echo['headers'])->not->toHaveKey('authorization')->not->toHaveKey('x-api-key')->not->toHaveKey('cookie');
});

it('rechecks redirect destinations and releases capacity after policy rejection', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $this->withToken($token)->postJson($url, inlineRequest([
        'url_template' => HttpFixture::instance()->url('/redirect/302'),
        'query_params' => [['name' => 'to', 'value' => 'http://127.0.0.1/']], 'options' => ['follow_redirects' => true],
    ]))->assertUnprocessable();
    $this->withToken($token)->postJson($url, inlineRequest())->assertOk()->assertJsonPath('data.error', null);
});

it('returns upstream errors and transport failures as execution outcomes', function (string $path, ?string $error, ?int $status): void {
    [$workspace, $token, $url] = executionSetup();
    $response = $this->withToken($token)->postJson($url, inlineRequest(['url_template' => HttpFixture::instance()->url($path), 'options' => ['timeout_ms' => 100]]))->assertOk();
    expect($response->json('data.error.code'))->toBe($error)->and($response->json('data.upstream.status'))->toBe($status)
        ->and($response->json('data.timings_us.execution_wall'))->toBeInt();
})->with([['/status/500', null, 500], ['/slow', 'timeout', null], ['/overflow', 'response_body_too_large', null]]);

it('returns binary bodies as base64 and large responses as expiring authorized artifacts', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $this->withToken($token)->postJson($url, inlineRequest(['url_template' => HttpFixture::instance()->url('/binary')]))->assertOk()
        ->assertJsonPath('data.upstream.body.encoding', 'base64')->assertJsonPath('data.upstream.body.data', base64_encode("\0\xff\x80binary"));
    $large = $this->withToken($token)->postJson($url, inlineRequest(['url_template' => HttpFixture::instance()->url('/artifact')]))->assertOk()
        ->assertJsonPath('data.upstream.body.encoding', 'artifact');
    $id = $large->json('data.upstream.body.artifact_id');
    $this->withToken($token)->get('/api/v1/workspaces/'.$workspace->id.'/artifacts/'.$id)->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
    $this->travel(25)->hours();
    $this->withToken($token)->get('/api/v1/workspaces/'.$workspace->id.'/artifacts/'.$id)->assertNotFound();
});

it('rejects foreign references', function (string $reference): void {
    [$workspace, $token, $url] = executionSetup();
    $payload = inlineRequest();
    if ($reference === 'environment') {
        $payload['environment_id'] = Environment::factory()->create()->id;
    } elseif ($reference === 'saved_request') {
        $payload = ['saved_request_id' => SavedRequest::factory()->create()->id];
    } else {
        $payload['request']['body'] = ['mode' => 'binary', 'upload_id' => Upload::factory()->create()->id];
    }
    $this->withToken($token)->postJson($url, $payload)->assertNotFound();
})->with(['environment', 'saved_request', 'upload']);

it('rejects unsafe definitions before sending', function (array $definition): void {
    [$workspace, $token, $url] = executionSetup();
    $this->withToken($token)->postJson($url, inlineRequest($definition))->assertUnprocessable();
})->with([
    [['headers' => [['name' => 'Host', 'value' => 'internal']]]],
    [['headers' => [['name' => 'X-Bad', 'value' => "ok\r\nHost: internal"]]]],
    [['headers' => [['name' => 'Authorization', 'value' => 'x']], 'auth' => ['type' => 'bearer', 'token_variable' => 'token']]],
    [['url_template' => '{{missing}}/test']],
    [['body' => ['mode' => 'json', 'text' => 'not json']]],
    [['body' => ['mode' => 'raw', 'text' => 'x', 'upload_id' => 'not-allowed']]],
    [['options' => ['verify' => false]]],
    [['method' => 'CONNECT']],
    [['body' => []]],
    [['auth' => []]],
    [['options.timeout_ms' => 100]],
    [['url_template' => 'http://169.254.169.254/']],
]);

it('requires an execution ability and refuses viewer roles', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $viewer = User::factory()->create();
    $workspace->members()->attach($viewer->id, ['role' => 'viewer']);
    $viewerToken = $viewer->createToken('viewer', ['executions:run'])->plainTextToken;
    $this->withToken($viewerToken)->postJson($url, inlineRequest())->assertForbidden();
});

it('fails closed when distributed admission is unavailable', function (): void {
    [$workspace, $token, $url] = executionSetup();
    config(['execution.redis_connection' => 'nonexistent']);
    $this->withToken($token)->postJson($url, inlineRequest())->assertServiceUnavailable();
});

it('refuses execution and upload access when token abilities are missing', function (): void {
    $user = User::factory()->create();
    $workspace = Workspace::factory()->create(['owner_id' => $user->id]);
    $token = $user->createToken('read-only', ['workspaces:read'])->plainTextToken;
    $this->withToken($token)->postJson('/api/v1/workspaces/'.$workspace->id.'/executions', inlineRequest())->assertForbidden();
    $this->withToken($token)->postJson('/api/v1/workspaces/'.$workspace->id.'/uploads', ['file' => UploadedFile::fake()->createWithContent('file', 'x')])->assertForbidden();
});

it('conceals foreign artifacts and isolates upload deletion', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $large = $this->withToken($token)->postJson($url, inlineRequest(['url_template' => HttpFixture::instance()->url('/artifact')]))->assertOk();
    $upload = $this->withToken($token)->postJson('/api/v1/workspaces/'.$workspace->id.'/uploads', ['file' => UploadedFile::fake()->createWithContent('file', 'x')])->assertCreated();
    [$other, $otherToken] = executionSetup();
    $this->withToken($otherToken)->get('/api/v1/workspaces/'.$other->id.'/artifacts/'.$large->json('data.upstream.body.artifact_id'))->assertNotFound();
    $uploadId = $upload->json('data.id');
    $this->withToken($otherToken)->deleteJson('/api/v1/workspaces/'.$other->id.'/uploads/'.$uploadId)->assertNotFound();
    $this->withToken($token)->deleteJson('/api/v1/workspaces/'.$workspace->id.'/uploads/'.$uploadId)->assertNoContent();
    $this->withToken($token)->postJson($url, inlineRequest(['body' => ['mode' => 'binary', 'upload_id' => $uploadId]]))->assertNotFound();
});

it('uses selected environment values over defaults and encodes basic auth explicitly', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $selected = Environment::factory()->create(['workspace_id' => $workspace->id]);
    foreach ([[$workspace->defaultEnvironment->id, 'default-secret'], [$selected->id, 'selected-secret']] as [$environmentId, $plaintext]) {
        $variable = EnvironmentVariable::factory()->create(['environment_id' => $environmentId]);
        $variable->setEncryptedValue(app(SecretCipher::class)->encrypt($plaintext, $variable->secretContext()));
        $variable->save();
    }
    $payload = inlineRequest(['auth' => ['type' => 'basic', 'username_variable' => 'username', 'password_variable' => 'api_token']]);
    $payload['variables'] = ['username' => 'user'];
    $payload['environment_id'] = $selected->id;
    $response = $this->withToken($token)->postJson($url, $payload)->assertOk();
    expect(json_decode($response->json('data.upstream.body.data'), true)['headers']['authorization'])->toBe(['Basic '.base64_encode('user:selected-secret')]);
});

it('reports failed DNS as an execution outcome', function (): void {
    [$workspace, $token, $url] = executionSetup();
    $this->app->bind(DnsResolver::class, fn () => new class implements DnsResolver
    {
        public function resolve(string $hostname, int $deadlineNs): array
        {
            throw new ExecutionFailure('dns_timeout');
        }
    });
    $this->withToken($token)->postJson($url, inlineRequest(['url_template' => 'https://example.com']))->assertOk()
        ->assertJsonPath('data.error.code', 'dns_timeout')->assertJsonPath('data.upstream', null)->assertJsonPath('data.timings_us.tcp', null);
});

it('rejects aggregate expansion before a form or multipart request can grow without bound', function (string $mode): void {
    [$workspace, $token, $url] = executionSetup();
    $parts = array_fill(0, 20, ['name' => 'value', 'value' => '{{large}}{{large}}']);
    $payload = inlineRequest(['method' => 'POST', 'body' => ['mode' => $mode, $mode === 'multipart' ? 'parts' : 'fields' => $parts]]);
    $payload['variables'] = ['large' => str_repeat('a', 1000)];
    config(['execution.max_body_bytes' => 10000]);
    $this->withToken($token)->postJson($url, $payload)->assertUnprocessable();
})->with(['urlencoded', 'multipart']);

it('executes a definition created through the management API using the same proxy', function (): void {
    $workspace = Workspace::factory()->create();
    $token = $workspace->owner->createToken('management-and-execution', ['*'])->plainTextToken;
    $base = '/api/v1/workspaces/'.$workspace->id;
    $collection = $this->withToken($token)->postJson($base.'/collections', ['name' => 'Created through API'])->assertCreated();
    $saved = $this->postJson($base.'/collections/'.$collection->json('data.id').'/requests', [
        'name' => 'Echo', 'definition' => ['method' => 'POST', 'url_template' => HttpFixture::instance()->url(), 'body' => ['mode' => 'raw', 'text' => '{{message}}']],
    ])->assertCreated();
    $response = $this->postJson($base.'/executions', ['saved_request_id' => $saved->json('data.id'), 'variables' => ['message' => ' saved definition ']])
        ->assertOk()->assertJsonPath('data.outcome', 'response_received');
    expect(json_decode($response->json('data.upstream.body.data'), true)['body'])->toBe(' saved definition ');
});
