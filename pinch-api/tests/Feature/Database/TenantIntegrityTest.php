<?php

declare(strict_types=1);

use App\Models\Collection;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\SavedRequest;
use App\Models\Upload;
use App\Models\Workspace;
use App\Models\WorkspaceMember;
use Illuminate\Database\Eloquent\MassAssignmentException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

it('rejects a saved request assigned to a collection in another workspace', function (): void {
    $collection = Collection::factory()->create();
    $other = Workspace::factory()->create();

    expect(fn () => DB::transaction(fn () => SavedRequest::factory()->create([
        'workspace_id' => $other->id, 'collection_id' => $collection->id,
    ])))->toThrow(QueryException::class);
    $this->assertDatabaseCount('saved_requests', 0);
});

it('rejects variables assigned to an environment in another workspace', function (): void {
    $environment = Environment::factory()->create();
    $other = Workspace::factory()->create();

    expect(fn () => DB::transaction(fn () => EnvironmentVariable::factory()->create([
        'workspace_id' => $other->id, 'environment_id' => $environment->id,
    ])))->toThrow(QueryException::class);
    $this->assertDatabaseCount('environment_variables', 0);
});

it('allows only one default environment per workspace', function (): void {
    $workspace = Workspace::factory()->create();

    expect(fn () => DB::transaction(fn () => Environment::factory()->create([
        'workspace_id' => $workspace->id, 'is_default' => true,
    ])))->toThrow(QueryException::class);
    $this->assertDatabaseCount('environments', 1);
});

it('keeps variable keys unique within an environment and case sensitive', function (): void {
    $variable = EnvironmentVariable::factory()->create(['key' => 'token']);
    EnvironmentVariable::factory()->create(['environment_id' => $variable->environment_id, 'key' => 'TOKEN']);

    expect(fn () => DB::transaction(fn () => EnvironmentVariable::factory()->create([
        'environment_id' => $variable->environment_id, 'key' => 'token',
    ])))->toThrow(QueryException::class);
    $this->assertDatabaseCount('environment_variables', 2);
});

it('enforces saved request JSON shape and method constraints on direct writes', function (string $column, string $value): void {
    $request = SavedRequest::factory()->create();

    expect(fn () => DB::transaction(fn () => DB::table('saved_requests')->where('id', $request->id)->update([$column => $value])))
        ->toThrow(QueryException::class);
})->with([
    'headers must be an array' => ['headers', '{}'],
    'options must be an object' => ['options', '[]'],
    'body mode is required' => ['body', '{}'],
    'body mode cannot be null' => ['body', '{"mode":null}'],
    'unsupported body mode' => ['body', '{"mode":"code"}'],
    'method allowlist' => ['method', 'CONNECT'],
]);

it('guards identity ownership encrypted material and storage paths', function (string $class, array $attributes): void {
    expect(fn () => (new $class)->fill($attributes))->toThrow(MassAssignmentException::class);
})->with([
    [Workspace::class, ['owner_id' => 'untrusted']],
    [Collection::class, ['workspace_id' => 'untrusted']],
    [SavedRequest::class, ['collection_id' => 'untrusted']],
    [Environment::class, ['is_default' => true]],
    [EnvironmentVariable::class, ['value_ciphertext' => 'plaintext']],
    [Upload::class, ['object_key' => '/etc/passwd']],
    [WorkspaceMember::class, ['user_id' => 'untrusted']],
]);

it('deletes tenant descendants without removing other workspaces', function (): void {
    $request = SavedRequest::factory()->create();
    $variable = EnvironmentVariable::factory()->create(['workspace_id' => $request->workspace_id, 'environment_id' => $request->workspace->defaultEnvironment->id]);
    $upload = Upload::factory()->create(['workspace_id' => $request->workspace_id]);
    $other = Workspace::factory()->create();

    $request->workspace->delete();

    $this->assertModelMissing($request);
    $this->assertModelMissing($variable);
    $this->assertModelMissing($upload);
    $this->assertModelExists($other);
});
