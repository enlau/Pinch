<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Workspaces\CreateWorkspace;
use App\Actions\Workspaces\SaveStudioSnapshot;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\LoginUserRequest;
use App\Http\Requests\Api\V1\RegisterUserRequest;
use App\Http\Resources\AuthUserResource;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

final class AuthController extends Controller
{
    public function register(RegisterUserRequest $request, CreateWorkspace $createWorkspace, SaveStudioSnapshot $saveSnapshot): JsonResponse
    {
        $values = $request->validated();

        try {
            $user = DB::transaction(function () use ($values, $createWorkspace, $saveSnapshot): User {
                $user = User::query()->create([
                    'name' => $values['name'],
                    'email' => $values['email'],
                    'password' => Hash::make($values['password']),
                ]);
                $createWorkspace->handle($user, 'Personal workspace', 'personal-'.Str::uuid());
                if (isset($values['draft_snapshot'])) {
                    $saveSnapshot->handle($user, $values['draft_snapshot'], 0);
                }

                return $user;
            });

            return $this->authenticated($request, $user, 201);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['email' => ['This email address is already registered.']]);
        }
    }

    public function login(LoginUserRequest $request): JsonResponse
    {
        $values = $request->validated();
        $user = User::query()->where('email', $values['email'])->first();
        if (! $user || ! Hash::check($values['password'], $user->password)) {
            throw ValidationException::withMessages(['email' => ['The provided credentials are incorrect.']]);
        }

        return $this->authenticated($request, $user);
    }

    public function me(Request $request): AuthUserResource
    {
        /** @var User $user */
        $user = $request->user();

        return new AuthUserResource($user);
    }

    public function logout(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        if ($request->hasSession()) {
            $bearer = $request->bearerToken();
            if ($bearer !== null) {
                $accessToken = PersonalAccessToken::findToken($bearer);
                if ($accessToken !== null && $accessToken->tokenable_type === $user->getMorphClass() && (string) $accessToken->tokenable_id === (string) $user->getKey()) {
                    $accessToken->delete();
                }
            }
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        } else {
            $user->currentAccessToken()->delete();
        }

        return response()->json(['data' => ['status' => 'signed_out']]);
    }

    private function authenticated(Request $request, User $user, int $status = 200): JsonResponse
    {
        if ($request->hasSession()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
            $token = null;
        } else {
            $token = $user->createToken('pinch-studio', ['*'], now()->addDays(30))->plainTextToken;
        }

        return response()->json([
            'data' => [
                'user' => (new AuthUserResource($user))->resolve(),
                ...($token === null ? [] : ['token' => $token]),
            ],
        ], $status)->header('Cache-Control', 'private, no-store');
    }
}
