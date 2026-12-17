<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\LazilyRefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class StudioSnapshotTest extends TestCase
{
    use LazilyRefreshDatabase;

    /** @return array<string, mixed> */
    private function snapshot(string $label): array
    {
        return ['version' => 2, 'tabs' => [], 'activeTabId' => null, 'catalog' => ['revision' => 0, 'defaultId' => null, 'globals' => [], 'environments' => []], 'collections' => ['rootIds' => [], 'nodes' => []], 'layout' => ['splitRatio' => 0.55, 'sidebarOpen' => $label === 'Alice secret']];
    }

    public function test_snapshot_is_encrypted_tenant_scoped_and_versioned(): void
    {
        $alice = User::factory()->create();
        $bob = User::factory()->create();
        $this->actingAs($alice)->getJson('/api/v1/studio/snapshot')->assertOk()->assertHeader('ETag', '"0"')->assertJsonPath('data.snapshot', null);
        $this->putJson('/api/v1/studio/snapshot', ['snapshot' => $this->snapshot('Alice secret')])->assertStatus(428);
        $this->withHeader('If-Match', '"0"')->putJson('/api/v1/studio/snapshot', ['snapshot' => $this->snapshot('Alice secret')])->assertOk()->assertHeader('ETag', '"1"');
        $this->assertStringNotContainsString('sidebarOpen', DB::table('studio_snapshots')->where('user_id', $alice->id)->value('encrypted_snapshot'));
        $this->withHeader('If-Match', '"0"')->putJson('/api/v1/studio/snapshot', ['snapshot' => $this->snapshot('stale')])->assertStatus(412);
        $this->actingAs($bob)->getJson('/api/v1/studio/snapshot')->assertOk()->assertJsonPath('data.snapshot', null);
        $this->actingAs($alice)->getJson('/api/v1/studio/snapshot')->assertOk()->assertJsonPath('data.snapshot.layout.sidebarOpen', true);
    }

    public function test_registration_imports_draft_in_same_transaction(): void
    {
        $draft = $this->snapshot('Guest draft');
        $draft['catalog']['globals'] = [['id' => 'variable-1', 'name' => '', 'value' => '  ', 'enabled' => true, 'secret' => false]];
        $response = $this->postJson('/api/v1/auth/register', ['name' => 'Ada', 'email' => 'ada@example.test', 'password' => 'correct-horse-123', 'draft_snapshot' => $draft]);
        $response->assertCreated();
        $user = User::query()->where('email', 'ada@example.test')->firstOrFail();
        $this->assertSame(1, $user->ownedWorkspaces()->count());
        $this->assertSame(1, DB::table('studio_snapshots')->where('user_id', $user->id)->count());
        $restored = $this->withToken($response->json('data.token'))->getJson('/api/v1/studio/snapshot')->assertJsonPath('data.snapshot.layout.sidebarOpen', false)
            ->assertJsonPath('data.snapshot.catalog.globals.0.name', '')
            ->assertJsonPath('data.snapshot.catalog.globals.0.value', '  ');
        $this->assertStringContainsString('"nodes":{}', $restored->getContent());
    }

    public function test_legacy_empty_strings_and_node_maps_are_repaired_on_read(): void
    {
        $user = User::factory()->create();
        $legacy = $this->snapshot('legacy');
        $legacy['tabs'] = [['draft' => ['url' => null, 'bodyDrafts' => ['json' => ['text' => null]]]]];
        $legacy['catalog']['globals'] = [['name' => null, 'value' => null]];
        DB::table('studio_snapshots')->insert(['user_id' => $user->id, 'encrypted_snapshot' => Crypt::encryptString(json_encode($legacy, JSON_THROW_ON_ERROR)), 'lock_version' => 1, 'created_at' => now(), 'updated_at' => now()]);

        $restored = $this->actingAs($user)->getJson('/api/v1/studio/snapshot')->assertOk()
            ->assertJsonPath('data.snapshot.tabs.0.draft.url', '')
            ->assertJsonPath('data.snapshot.tabs.0.draft.bodyDrafts.json.text', '')
            ->assertJsonPath('data.snapshot.catalog.globals.0.value', '');
        $this->assertStringContainsString('"nodes":{}', $restored->getContent());
    }
}
