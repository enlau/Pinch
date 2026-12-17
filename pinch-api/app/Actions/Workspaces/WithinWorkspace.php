<?php

declare(strict_types=1);

namespace App\Actions\Workspaces;

use App\Models\User;
use App\Models\Workspace;
use Closure;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

final class WithinWorkspace
{
    /**
     * @template T
     *
     * @param  Closure(Workspace): T  $operation
     * @return T
     */
    public function handle(Workspace $workspace, User $actor, string $ability, Closure $operation): mixed
    {
        try {
            return DB::transaction(function () use ($workspace, $actor, $ability, $operation): mixed {
                $locked = Workspace::query()->whereKey($workspace->id)->lockForUpdate()->firstOrFail();
                Gate::forUser($actor)->authorize($ability, $locked);

                return $operation($locked);
            }, 3);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['name' => 'A name, slug, or variable key already exists in this scope.']);
        }
    }
}
