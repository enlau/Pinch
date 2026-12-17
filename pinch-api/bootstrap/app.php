<?php

declare(strict_types=1);

use App\Http\Responses\ProblemDetails;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->statefulApi();
        $middleware->trimStrings(except: [fn (Request $request): bool => $request->is('api/v1/auth/register', 'api/v1/studio/snapshot', 'api/v1/workspaces/*/executions', 'api/v1/workspaces/*/collections/*/runs', 'api/v1/workspaces/*/collections/*/requests*', 'api/v1/workspaces/*/environments/*/variables*')]);
        $middleware->convertEmptyStringsToNull(except: [fn (Request $request): bool => $request->is('api/v1/auth/register', 'api/v1/studio/snapshot', 'api/v1/workspaces/*/executions', 'api/v1/workspaces/*/collections/*/runs', 'api/v1/workspaces/*/collections/*/requests*', 'api/v1/workspaces/*/environments/*/variables*')]);
        $middleware->redirectGuestsTo(fn (Request $request): ?string => null);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontFlash(['password', 'password_confirmation', 'value', 'variables']);
        $exceptions->respond(ProblemDetails::render(...));
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
