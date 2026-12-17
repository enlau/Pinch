<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Auth\Access\Response;

final class WorkspacePolicy
{
    public function viewAny(User $user): bool
    {
        return $user->tokenCan('workspaces:read');
    }

    public function create(User $user): bool
    {
        return $user->tokenCan('workspaces:write');
    }

    public function view(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('workspaces:read') ? Response::allow() : Response::deny();
    }

    public function execute(User $user, Workspace $workspace): Response
    {
        return $this->operate($user, $workspace, 'executions:run');
    }

    public function upload(User $user, Workspace $workspace): Response
    {
        return $this->operate($user, $workspace, 'uploads:write');
    }

    public function update(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('workspaces:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin'])->exists() ? Response::allow() : Response::deny();
    }

    public function delete(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('workspaces:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner'])->exists() ? Response::allow() : Response::deny();
    }

    public function transferOwnership(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('members:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner'])->exists() ? Response::allow() : Response::deny();
    }

    public function manageMembers(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('members:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin'])->exists() ? Response::allow() : Response::deny();
    }

    public function viewMembers(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('members:read') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor', 'viewer'])->exists() ? Response::allow() : Response::deny();
    }

    public function manageCollections(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('collections:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor'])->exists() ? Response::allow() : Response::deny();
    }

    public function viewCollections(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('collections:read') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor', 'viewer'])->exists() ? Response::allow() : Response::deny();
    }

    public function manageEnvironments(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('environments:write') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor'])->exists() ? Response::allow() : Response::deny();
    }

    public function viewEnvironments(User $user, Workspace $workspace): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan('environments:read') && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor', 'viewer'])->exists() ? Response::allow() : Response::deny();
    }

    public function startRun(User $user, Workspace $workspace): Response
    {
        return $this->operate($user, $workspace, 'runs:write');
    }

    public function cancelRun(User $user, Workspace $workspace): Response
    {
        return $this->operate($user, $workspace, 'runs:write');
    }

    public function viewRuns(User $user, Workspace $workspace): Response
    {
        return $this->operate($user, $workspace, 'runs:read');
    }

    private function operate(User $user, Workspace $workspace, string $ability): Response
    {
        if ($workspace->deactivated_at !== null || ! $workspace->members()->whereKey($user->id)->exists()) {
            return Response::denyAsNotFound();
        }

        return $user->tokenCan($ability) && $workspace->members()->whereKey($user->id)->wherePivotIn('role', ['owner', 'admin', 'editor'])->exists()
            ? Response::allow() : Response::deny();
    }
}
