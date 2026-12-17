<?php

declare(strict_types=1);

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\Collection;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\SavedRequest;
use App\Models\Upload;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;

function managementSetup(string $role = 'owner', array $abilities = ['*']): array
{
    $workspace = Workspace::factory()->create();
    $user = $role === 'owner' ? $workspace->owner : User::factory()->create();
    if ($role !== 'owner') {
        $workspace->members()->attach($user->id, ['role' => $role]);
    }
    $token = $user->createToken('management', $abilities);
    $user->withAccessToken($token->accessToken);

    return [$workspace, $user, $token->plainTextToken, '/api/v1/workspaces/'.$workspace->id];
}

it('maps every workspace permission to its role', function (string $role): void {
    [$workspace, $user] = managementSetup($role);
    $expected = [
        'view' => true, 'viewCollections' => true, 'viewEnvironments' => true, 'viewMembers' => true,
        'manageCollections' => $role !== 'viewer', 'manageEnvironments' => $role !== 'viewer',
        'execute' => $role !== 'viewer', 'upload' => $role !== 'viewer',
        'update' => in_array($role, ['owner', 'admin']), 'manageMembers' => in_array($role, ['owner', 'admin']),
        'delete' => $role === 'owner', 'transferOwnership' => $role === 'owner',
    ];
    foreach ($expected as $ability => $allowed) {
        expect(Gate::forUser($user)->allows($ability, $workspace))->toBe($allowed, $role.':'.$ability);
    }
})->with(['owner', 'admin', 'editor', 'viewer']);

it('enforces read and write roles through management endpoints', function (string $role): void {
    [$workspace, $user, $token, $base] = managementSetup($role);
    $this->withToken($token)->getJson($base.'/collections')->assertOk();
    $this->getJson($base.'/environments')->assertOk();
    $this->getJson($base.'/environments/'.$workspace->defaultEnvironment->id.'/variables')->assertOk();
    $response = $this->postJson($base.'/collections', ['name' => 'API']);
    if ($role === 'viewer') {
        $response->assertForbidden();
    } else {
        $response->assertCreated();
    }
    $response = $this->withHeader('If-Match', '"'.$workspace->fresh()->lock_version.'"')->patchJson($base, ['name' => 'Renamed']);
    if (in_array($role, ['owner', 'admin'])) {
        $response->assertOk();
    } else {
        $response->assertForbidden();
    }
})->with(['owner', 'admin', 'editor', 'viewer']);

it('requires distinct token abilities and conceals foreign nested resources', function (): void {
    [$workspace, $user, $token, $base] = managementSetup('owner', ['workspaces:read']);
    $this->withToken($token)->getJson($base.'/collections')->assertForbidden();
    $this->postJson($base.'/environments', ['name' => 'Denied'])->assertForbidden();
    $token = $user->createToken('full', ['*'])->plainTextToken;
    $foreign = Collection::factory()->create();
    $this->withToken($token)->getJson($base.'/collections/'.$foreign->id)->assertNotFound();
    $own = Collection::factory()->create(['workspace_id' => $workspace->id]);
    $request = SavedRequest::factory()->create(['collection_id' => $foreign->id]);
    $this->getJson($base.'/collections/'.$own->id.'/requests/'.$request->id)->assertNotFound();
    $variable = EnvironmentVariable::factory()->create();
    $this->getJson($base.'/environments/'.$workspace->defaultEnvironment->id.'/variables/'.$variable->id)->assertNotFound();
    $this->assertDatabaseHas('saved_requests', ['id' => $request->id, 'workspace_id' => $foreign->workspace_id]);
});

it('implements conditional CRUD for collections environments requests and variables', function (string $kind): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $this->withToken($token);
    [$path, $payload, $change] = match ($kind) {
        'collections' => [$base.'/collections', ['name' => 'A'], ['name' => 'B']],
        'environments' => [$base.'/environments', ['name' => 'A'], ['name' => 'B']],
        'requests' => [$base.'/collections/'.Collection::factory()->create(['workspace_id' => $workspace->id])->id.'/requests', ['name' => 'A', 'definition' => ['method' => 'GET', 'url_template' => 'https://example.com']], ['name' => 'B']],
        'variables' => [$base.'/environments/'.$workspace->defaultEnvironment->id.'/variables', ['key' => 'key', 'value' => 'secret'], ['enabled' => false]],
    };
    $created = $this->postJson($path, $payload)->assertCreated()->assertHeader('ETag', '"1"');
    $id = $created->json('data.id');
    $this->getJson($path.'/'.$id)->assertOk()->assertHeader('ETag', '"1"');
    $this->patchJson($path.'/'.$id, $change)->assertStatus(428)->assertHeader('Content-Type', 'application/problem+json');
    $this->withHeader('If-Match', '"1"')->patchJson($path.'/'.$id, $change)->assertOk()->assertHeader('ETag', '"2"');
    $this->patchJson($path.'/'.$id, $payload)->assertStatus(412);
    $this->deleteJson($path.'/'.$id)->assertStatus(412);
    $this->withHeader('If-Match', '"2"')->deleteJson($path.'/'.$id)->assertNoContent();
    $this->getJson($path.'/'.$id)->assertNotFound();
})->with(['collections', 'environments', 'requests', 'variables']);

it('rejects non-strong or ambiguous ETags', function (string $etag): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $this->withToken($token)->withHeader('If-Match', $etag)->patchJson($base, ['name' => 'Changed'])->assertStatus(412);
    expect($workspace->fresh()->name)->not->toBe('Changed');
})->with(['*', '1', 'W/"1"', '"1", "2"', '"0"', '"99999999999999999999999999999"']);

it('preserves omitted secrets and replaces values without exposing plaintext or ciphertext', function (): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $path = $base.'/environments/'.$workspace->defaultEnvironment->id.'/variables';
    $response = $this->withToken($token)->postJson($path, ['key' => 'api_key', 'value' => ' secret ', 'is_secret' => false])->assertCreated()
        ->assertJsonPath('data.has_value', true)->assertJsonMissingPath('data.value')->assertJsonMissingPath('data.value_ciphertext');
    $variable = EnvironmentVariable::query()->findOrFail($response->json('data.id'));
    $old = $variable->value_ciphertext;
    expect($old)->not->toContain(' secret ');
    $this->withHeader('If-Match', '"1"')->patchJson($path.'/'.$variable->id, ['enabled' => false])->assertOk();
    expect($variable->fresh()->value_ciphertext)->toBe($old);
    $this->withHeader('If-Match', '"2"')->patchJson($path.'/'.$variable->id, ['value' => ''])->assertOk()->assertJsonPath('data.has_value', true);
    $variable->refresh();
    expect(app(SecretCipher::class)->decrypt(new EncryptedSecret($variable->value_ciphertext, $variable->key_version), $variable->secretContext()))->toBe('');
    DB::enableQueryLog();
    $this->getJson($path)->assertOk()->assertJsonPath('data.0.has_value', true)->assertJsonMissingPath('data.0.value');
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    $list = array_values(array_filter($queries, fn (array $q): bool => str_contains($q['query'], 'environment_variables')));
    expect($list)->toHaveCount(1)->and($list[0]['query'])->not->toContain('value_ciphertext');
});

it('rejects client-controlled tenancy revisions storage and ciphertext', function (array $extra): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $this->withToken($token)->postJson($base.'/environments/'.$workspace->defaultEnvironment->id.'/variables', ['key' => 'key', 'value' => 'secret', ...$extra])->assertUnprocessable();
    $this->assertDatabaseCount('environment_variables', 0);
})->with([[['workspace_id' => '00000000-0000-0000-0000-000000000001']], [['lock_version' => 99]], [['value_ciphertext' => 'injected']], [['key_version' => 'other']]]);

it('orders collections atomically and rejects incomplete foreign or stale orderings', function (): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $a = Collection::factory()->create(['workspace_id' => $workspace->id, 'position' => 1024]);
    $b = Collection::factory()->create(['workspace_id' => $workspace->id, 'position' => 2048]);
    $this->withToken($token)->withHeader('If-Match', '"1"')->postJson($base.'/collections/reorder', ['ordered_ids' => [$b->id, $a->id]])->assertOk()->assertHeader('ETag', '"2"');
    expect($a->fresh()->position)->toBe(2048)->and($b->fresh()->position)->toBe(1024);
    $this->postJson($base.'/collections/reorder', ['ordered_ids' => [$a->id, $b->id]])->assertStatus(412);
    $this->withHeader('If-Match', '"2"')->postJson($base.'/collections/reorder', ['ordered_ids' => [$a->id]])->assertUnprocessable();
    $this->getJson($base.'/collections?per_page=1')->assertOk()->assertJsonPath('data.0.id', $b->id)->assertJsonCount(1, 'data');
    expect($workspace->fresh()->lock_version)->toBe(2);
});

it('orders request children and makes their previous ETags stale', function (): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $collection = Collection::factory()->create(['workspace_id' => $workspace->id]);
    $a = SavedRequest::factory()->create(['collection_id' => $collection->id]);
    $b = SavedRequest::factory()->create(['collection_id' => $collection->id]);
    $path = $base.'/collections/'.$collection->id.'/requests';
    $this->withToken($token)->withHeader('If-Match', '"1"')->postJson($path.'/reorder', ['ordered_ids' => [$b->id, $a->id]])->assertOk();
    $this->patchJson($path.'/'.$a->id, ['name' => 'Stale'])->assertStatus(412);
    DB::enableQueryLog();
    $page = $this->getJson($path.'?per_page=1')->assertOk()->assertJsonPath('data.0.id', $b->id)->assertJsonMissingPath('data.0.definition');
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    $list = array_values(array_filter($queries, fn (array $q): bool => str_contains($q['query'], 'from "saved_requests"')));
    expect($list)->toHaveCount(1)->and($list[0]['query'])->not->toContain('"body"');
    $this->getJson($page->json('links.next'))->assertOk()->assertJsonPath('data.0.id', $a->id);
});

it('keeps one default environment and protects its deletion', function (): void {
    [$workspace, $user, $token, $base] = managementSetup();
    $default = $workspace->defaultEnvironment;
    $other = Environment::factory()->create(['workspace_id' => $workspace->id]);
    $this->withToken($token)->withHeader('If-Match', '"1"')->deleteJson($base.'/environments/'.$default->id)->assertConflict();
    $this->postJson($base.'/environments/'.$other->id.'/default')->assertOk();
    expect($default->fresh()->is_default)->toBeFalse()->and($other->fresh()->is_default)->toBeTrue();
    $this->withHeader('If-Match', '"2"')->deleteJson($base.'/environments/'.$default->id)->assertNoContent();
    $this->assertDatabaseCount('environments', 1);
});

it('changes memberships and transfers ownership without breaking the owner invariant', function (): void {
    [$workspace, $owner, $token, $base] = managementSetup();
    $member = User::factory()->create();
    $this->withToken($token)->withHeader('If-Match', '"1"')->postJson($base.'/members', ['user_id' => $member->id, 'role' => 'editor'])->assertOk()->assertHeader('ETag', '"2"');
    $this->withHeader('If-Match', '"2"')->postJson($base.'/ownership', ['user_id' => $member->id])->assertOk()->assertHeader('ETag', '"3"');
    expect($workspace->fresh()->owner_id)->toBe($member->id);
    $this->assertDatabaseHas('workspace_members', ['workspace_id' => $workspace->id, 'user_id' => $owner->id, 'role' => 'admin']);
    $this->assertDatabaseHas('workspace_members', ['workspace_id' => $workspace->id, 'user_id' => $member->id, 'role' => 'owner']);
    $this->withHeader('If-Match', '"3"')->deleteJson($base.'/members/'.$member->id)->assertConflict();
    $this->postJson($base.'/ownership', ['user_id' => $owner->id])->assertForbidden();
});

it('deactivates before purging and rejects subsequent execution or management', function (): void {
    Storage::fake('execution');
    [$workspace, $user, $token, $base] = managementSetup();
    $upload = app(PrivateArtifactStore::class)->upload($workspace->id, UploadedFile::fake()->createWithContent('file', 'x'));
    $this->withToken($token)->withHeader('If-Match', '"1"')->deleteJson($base)->assertAccepted();
    $this->getJson($base)->assertNotFound();
    $this->postJson($base.'/executions', ['request' => ['method' => 'GET', 'url_template' => 'https://example.com']])->assertNotFound();
    $this->getJson('/api/v1/workspaces')->assertOk()->assertJsonCount(0, 'data');
    $this->artisan('workspaces:purge')->assertSuccessful();
    $this->assertModelExists($workspace);
    $this->travel(6)->minutes();
    $this->artisan('workspaces:purge')->assertSuccessful();
    $this->assertModelMissing($workspace);
    Storage::disk('execution')->assertMissing($upload->object_key);
});

it('rolls back an ownership transfer when the new owner already owns the slug', function (): void {
    [$workspace, $owner, $token, $base] = managementSetup();
    $other = User::factory()->create();
    Workspace::factory()->create(['owner_id' => $other->id, 'slug' => $workspace->slug]);
    $workspace->members()->attach($other->id, ['role' => 'editor']);
    $this->withToken($token)->withHeader('If-Match', '"1"')->postJson($base.'/ownership', ['user_id' => $other->id])->assertUnprocessable();
    expect($workspace->fresh()->owner_id)->toBe($owner->id)->and($workspace->fresh()->lock_version)->toBe(1);
    $this->assertDatabaseHas('workspace_members', ['workspace_id' => $workspace->id, 'user_id' => $owner->id, 'role' => 'owner']);
});

it('rotates authenticated vault envelopes without exposing or losing values', function (): void {
    $variable = EnvironmentVariable::factory()->create();
    $oldCiphertext = $variable->value_ciphertext;
    $oldKeys = config('vault.local_keys');
    $newKey = base64_encode(random_bytes(32));
    config(['vault.active_key_version' => 'rotated-v2', 'vault.local_keys' => $oldKeys + ['rotated-v2' => $newKey]]);
    $this->app->forgetInstance(SecretCipher::class);
    $this->artisan('vault:rotate')->assertSuccessful();
    $variable->refresh();
    expect($variable->key_version)->toBe('rotated-v2')->and($variable->value_ciphertext)->not->toBe($oldCiphertext)
        ->and($variable->lock_version)->toBe(2);
    expect(app(SecretCipher::class)->decrypt(new EncryptedSecret($variable->value_ciphertext, $variable->key_version), $variable->secretContext()))->toBe('local-example-value');
    $this->artisan('vault:rotate')->assertSuccessful();
    expect($variable->fresh()->lock_version)->toBe(2);
});

it('conceals foreign workspace lists and refuses viewer mutations on every child API', function (string $path, array $payload): void {
    [$workspace, $viewer, $token, $base] = managementSetup('viewer');
    $collection = Collection::factory()->create(['workspace_id' => $workspace->id]);
    $suffix = str_replace(['{collection}', '{environment}'], [$collection->id, $workspace->defaultEnvironment->id], $path);
    $this->withToken($token)->postJson($base.$suffix, $payload)->assertForbidden();
    $foreign = Workspace::factory()->create();
    $this->getJson('/api/v1/workspaces/'.$foreign->id.'/collections')->assertNotFound();
})->with([
    ['/collections', ['name' => 'Denied']],
    ['/collections/{collection}/requests', ['name' => 'Denied', 'definition' => ['method' => 'GET', 'url_template' => 'https://example.com']]],
    ['/environments', ['name' => 'Denied']],
    ['/environments/{environment}/variables', ['key' => 'key', 'value' => 'secret']],
    ['/members', ['user_id' => '00000000-0000-0000-0000-000000000001', 'role' => 'admin']],
]);

it('prevents stale and foreign request definitions or upload references from being saved', function (): void {
    [$workspace, $owner, $token, $base] = managementSetup();
    $collection = Collection::factory()->create(['workspace_id' => $workspace->id]);
    $path = $base.'/collections/'.$collection->id.'/requests';
    $upload = Upload::factory()->create();
    $this->withToken($token)->postJson($path, ['name' => 'Foreign file', 'definition' => ['method' => 'POST', 'url_template' => 'https://example.com', 'body' => ['mode' => 'binary', 'upload_id' => $upload->id]]])->assertNotFound();
    $this->postJson($path, ['name' => 'Invalid', 'definition' => ['method' => 'CONNECT', 'url_template' => 'https://example.com']])->assertUnprocessable();
    $this->assertDatabaseCount('saved_requests', 0);
});

it('deletes member access immediately and protects the owner membership', function (): void {
    [$workspace, $owner, $token, $base] = managementSetup();
    $member = User::factory()->create();
    $workspace->members()->attach($member->id, ['role' => 'editor']);
    $memberToken = $member->createToken('member', ['*'])->plainTextToken;
    $this->withToken($token)->withHeader('If-Match', '"1"')->deleteJson($base.'/members/'.$member->id)->assertNoContent();
    $this->app['auth']->forgetGuards();
    $this->withToken($memberToken)->getJson($base.'/collections')->assertNotFound();
    $this->app['auth']->forgetGuards();
    $this->withToken($token)->withHeader('If-Match', '"2"')->deleteJson($base.'/members/'.$owner->id)->assertConflict();
});
