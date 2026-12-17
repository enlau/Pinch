<?php

declare(strict_types=1);

use App\Actions\Workspaces\CreateWorkspace;
use App\Enums\WorkspaceRole;
use App\Models\Environment;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Event;

it('requires bearer authentication and returns problem details without content negotiation', function (): void {
    $this->get('/api/v1/workspaces')->assertUnauthorized()
        ->assertHeader('Content-Type', 'application/problem+json')
        ->assertHeader('WWW-Authenticate', 'Bearer')
        ->assertJsonPath('type', 'about:blank')->assertJsonPath('status', 401);
});

it('atomically creates a workspace owner membership and default environment', function (): void {
    $user = User::factory()->create();
    $token = $user->createToken('test', ['workspaces:write', 'workspaces:read'])->plainTextToken;

    $response = $this->withToken($token)->postJson('/api/v1/workspaces', ['name' => 'Engineering', 'slug' => 'engineering']);

    $response->assertCreated()->assertHeader('ETag', '"1"')
        ->assertJsonPath('data.owner_id', $user->id)
        ->assertJsonPath('data.default_environment.name', 'Default')
        ->assertJsonPath('data.default_environment.is_default', true);
    $id = $response->json('data.id');
    expect($id[14])->toBe('7');
    $this->assertDatabaseHas('workspace_members', ['workspace_id' => $id, 'user_id' => $user->id, 'role' => 'owner']);
    $this->assertDatabaseCount('workspaces', 1);
    $this->assertDatabaseCount('environments', 1);
    $this->withToken($token)->getJson('/api/v1/workspaces/'.$id)->assertOk()->assertHeader('ETag', '"1"');
});

it('lists only memberships and conceals foreign workspaces', function (): void {
    $user = User::factory()->create();
    $owned = Workspace::factory()->create(['owner_id' => $user->id]);
    $foreign = Workspace::factory()->create();
    $token = $user->createToken('read', ['workspaces:read'])->plainTextToken;

    $this->withToken($token)->getJson('/api/v1/workspaces')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $owned->id);
    $this->withToken($token)->getJson('/api/v1/workspaces/'.$foreign->id)->assertNotFound()->assertJsonPath('status', 404);
});

it('allows each workspace role to read with the read ability', function (WorkspaceRole $role): void {
    $workspace = Workspace::factory()->create();
    $user = $role === WorkspaceRole::Owner ? $workspace->owner : User::factory()->create();
    if ($role !== WorkspaceRole::Owner) {
        $workspace->members()->attach($user->id, ['role' => $role->value]);
    }
    $token = $user->createToken('read', ['workspaces:read'])->plainTextToken;

    $this->withToken($token)->getJson('/api/v1/workspaces/'.$workspace->id)->assertOk();
})->with(WorkspaceRole::cases());

it('enforces token abilities for writes and reads', function (): void {
    $user = User::factory()->create();
    $token = $user->createToken('restricted', [])->plainTextToken;

    $this->withToken($token)->postJson('/api/v1/workspaces', ['name' => 'Denied', 'slug' => 'denied'])->assertForbidden();
    $this->withToken($token)->getJson('/api/v1/workspaces')->assertForbidden();
    $this->assertDatabaseCount('workspaces', 0);
});

it('rejects invalid workspace payloads and writes no records', function (array $payload, string $field): void {
    $user = User::factory()->create();
    $token = $user->createToken('write', ['workspaces:write'])->plainTextToken;

    $this->withToken($token)->postJson('/api/v1/workspaces', $payload)
        ->assertUnprocessable()->assertHeader('Content-Type', 'application/problem+json')
        ->assertJsonStructure(['type', 'title', 'status', 'detail', 'instance', 'trace_id', 'errors' => [$field]]);
    $this->assertDatabaseCount('workspaces', 0);
})->with([
    'missing name' => [['slug' => 'valid'], 'name'],
    'bad slug' => [['name' => 'Valid', 'slug' => 'Not Valid'], 'slug'],
    'long name' => [['name' => str_repeat('a', 121), 'slug' => 'valid'], 'name'],
    'owner spoofing' => [['name' => 'Valid', 'slug' => 'valid', 'owner_id' => 'spoofed'], 'request'],
    'settings injection' => [['name' => 'Valid', 'slug' => 'valid', 'settings' => ['admin' => true]], 'request'],
]);

it('enforces slug uniqueness per owner and allows the same slug for another owner', function (): void {
    $user = User::factory()->create();
    Workspace::factory()->create(['owner_id' => $user->id, 'slug' => 'same']);
    $token = $user->createToken('write', ['workspaces:write'])->plainTextToken;

    $this->withToken($token)->postJson('/api/v1/workspaces', ['name' => 'Duplicate', 'slug' => 'same'])
        ->assertUnprocessable()->assertJsonPath('errors.slug.0', 'You already own a workspace with this slug.');
    $this->app['auth']->forgetGuards();
    $otherToken = User::factory()->create()->createToken('write', ['workspaces:write'])->plainTextToken;
    $this->withToken($otherToken)->postJson('/api/v1/workspaces', ['name' => 'Other', 'slug' => 'same'])->assertCreated();
    $this->assertDatabaseCount('workspaces', 2);
});

it('rolls back owner membership when default environment creation fails', function (): void {
    $owner = User::factory()->create();
    $event = 'eloquent.creating: '.Environment::class;
    Event::listen($event, function (): never {
        throw new RuntimeException('Simulated storage failure');
    });

    try {
        expect(fn () => app(CreateWorkspace::class)->handle($owner, 'Rollback', 'rollback'))->toThrow(RuntimeException::class, 'Simulated storage failure');
    } finally {
        Event::forget($event);
    }
    $this->assertDatabaseCount('workspaces', 0);
    $this->assertDatabaseCount('workspace_members', 0);
    $this->assertDatabaseCount('environments', 0);
});

it('paginates deterministically without repeating workspaces', function (): void {
    $user = User::factory()->create();
    Workspace::factory()->count(3)->create(['owner_id' => $user->id]);
    $token = $user->createToken('read', ['workspaces:read'])->plainTextToken;

    $first = $this->withToken($token)->getJson('/api/v1/workspaces?per_page=2')->assertOk()->assertJsonCount(2, 'data');
    $second = $this->withToken($token)->getJson($first->json('links.next'))->assertOk()->assertJsonCount(1, 'data');
    expect(array_intersect(array_column($first->json('data'), 'id'), array_column($second->json('data'), 'id')))->toBe([]);
});

it('returns problem details for malformed workspace identifiers', function (): void {
    $token = User::factory()->create()->createToken('read', ['workspaces:read'])->plainTextToken;

    $this->withToken($token)->getJson('/api/v1/workspaces/not-a-uuid')->assertNotFound()->assertJsonPath('status', 404);
});
