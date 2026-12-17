<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Enums\WorkspaceRole;
use App\Models\Environment;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class CreateWorkspace
{
    public function handle(User $owner, string $name, string $slug): Workspace
    {
        return DB::transaction(function () use ($owner, $name, $slug): Workspace {
            User::query()->whereKey($owner->id)->lockForUpdate()->firstOrFail();
            if ($owner->ownedWorkspaces()->where('slug', $slug)->exists()) {
                throw ValidationException::withMessages(['slug' => 'You already own a workspace with this slug.']);
            }

            $workspace = new Workspace(['name' => $name, 'slug' => $slug]);
            $workspace->owner()->associate($owner);
            $workspace->save();
            $workspace->members()->attach($owner->id, ['role' => WorkspaceRole::Owner->value]);

            $environment = new Environment(['name' => 'Default']);
            $environment->is_default = true;
            $workspace->environments()->save($environment);

            return $workspace->refresh()->load('defaultEnvironment');
        });
    }
}
