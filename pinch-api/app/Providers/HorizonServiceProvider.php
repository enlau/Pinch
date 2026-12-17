<?php

declare(strict_types=1);

namespace App\Providers;

use Illuminate\Http\Request;
use Laravel\Horizon\Horizon;
use Laravel\Horizon\HorizonApplicationServiceProvider;

final class HorizonServiceProvider extends HorizonApplicationServiceProvider
{
    public function boot(): void
    {
        parent::boot();
        Horizon::auth(function (Request $request): bool {
            $user = $request->user('sanctum');

            return $user !== null && $user->tokenCan('horizon:read') && in_array($user->id, config('horizon.operators'), true);
        });
    }
}
