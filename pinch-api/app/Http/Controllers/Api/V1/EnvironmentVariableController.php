<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Environments\DeleteVariable;
use App\Actions\Environments\PutVariable;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DeleteVariableRequest;
use App\Http\Requests\Api\V1\ListEnvironmentsRequest;
use App\Http\Requests\Api\V1\StoreVariableRequest;
use App\Http\Requests\Api\V1\UpdateVariableRequest;
use App\Http\Resources\EnvironmentVariableResource;
use App\Http\Responses\RevisionResponse;
use App\Models\Environment;
use App\Models\EnvironmentVariable;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

final class EnvironmentVariableController extends Controller
{
    public function index(ListEnvironmentsRequest $request, Workspace $workspace, Environment $environment): AnonymousResourceCollection
    {
        return EnvironmentVariableResource::collection($environment->variables()->where('workspace_id', $workspace->id)
            ->select(['id', 'workspace_id', 'environment_id', 'key', 'is_secret', 'enabled', 'lock_version'])->selectRaw('TRUE AS has_value')
            ->orderBy('id')->cursorPaginate($request->integer('per_page', 25))->withQueryString());
    }

    public function store(StoreVariableRequest $request, Workspace $workspace, Environment $environment, PutVariable $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $environment, $request->validated());

        return RevisionResponse::make(new EnvironmentVariableResource($record), $record->lock_version, 201);
    }

    public function show(Workspace $workspace, Environment $environment, EnvironmentVariable $variable): JsonResponse
    {
        Gate::authorize('viewEnvironments', $workspace);

        return RevisionResponse::make(new EnvironmentVariableResource($variable), $variable->lock_version);
    }

    public function update(UpdateVariableRequest $request, Workspace $workspace, Environment $environment, EnvironmentVariable $variable, PutVariable $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $environment, $request->validated(), $variable, $request->revision());

        return RevisionResponse::make(new EnvironmentVariableResource($record), $record->lock_version);
    }

    public function destroy(DeleteVariableRequest $request, Workspace $workspace, Environment $environment, EnvironmentVariable $variable, DeleteVariable $action): Response
    {
        $action->handle($workspace, $request->user(), $environment, $variable, $request->revision());

        return response()->noContent();
    }
}
