<?php

declare(strict_types=1);

namespace Tests\Feature\Api\V1;

use App\Models\User;
use Illuminate\Foundation\Testing\LazilyRefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

final class AuthControllerTest extends TestCase
{
    use LazilyRefreshDatabase;

    public function test_registration_creates_a_personal_workspace_and_bearer_session(): void
    {
        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'Ada Lovelace',
            'email' => 'ADA@Example.test',
            'password' => 'correct-horse-123',
        ])->assertCreated()->assertJsonPath('data.user.email', 'ada@example.test');

        $token = $response->json('data.token');
        $user = User::query()->where('email', 'ada@example.test')->firstOrFail();
        $this->assertTrue(Hash::check('correct-horse-123', $user->password));
        $this->assertSame(1, $user->ownedWorkspaces()->count());
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertOk()
            ->assertJsonPath('data.user', null)->assertJsonPath('data.id', $user->id);
        $this->getJson('/api/v1/workspaces')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_login_rejects_bad_credentials_and_revokes_a_logged_out_token(): void
    {
        $user = User::factory()->create(['password' => Hash::make('correct-horse-123')]);
        $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'wrong-password',
        ])->assertUnprocessable()->assertJsonPath('errors.email.0', 'The provided credentials are incorrect.');

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => strtoupper($user->email),
            'password' => 'correct-horse-123',
        ])->assertOk();
        $token = $response->json('data.token');
        $this->withToken($token)->postJson('/api/v1/auth/logout')->assertOk();
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_registration_reports_duplicate_email_and_short_password(): void
    {
        User::factory()->create(['email' => 'taken@example.test']);
        $this->postJson('/api/v1/auth/register', [
            'name' => 'Ada', 'email' => 'taken@example.test', 'password' => 'short',
        ])->assertUnprocessable()->assertJsonValidationErrors(['email', 'password']);
    }

    public function test_stateful_spa_registration_uses_a_cookie_session_without_bearer_token(): void
    {
        $this->withHeaders(['Origin' => 'http://localhost:5173', 'Referer' => 'http://localhost:5173/']);
        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'Grace Hopper', 'email' => 'grace@example.test', 'password' => 'correct-horse-123',
        ])->assertCreated();
        $response->assertJsonMissingPath('data.token');
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.email', 'grace@example.test');
    }
}
