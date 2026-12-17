<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Environments\DeleteEnvironment;
use App\Actions\Environments\SaveEnvironment;
use App\Actions\Environments\SetDefaultEnvironment;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DefaultEnvironmentRequest;
use App\Http\Requests\Api\V1\DeleteEnvironmentRequest;
use App\Http\Requests\Api\V1\ListEnvironmentsRequest;
use App\Http\Requests\Api\V1\StoreEnvironmentRequest;
use App\Http\Requests\Api\V1\UpdateEnvironmentRequest;
use App\Http\Resources\EnvironmentResource;
use App\Http\Resources\WorkspaceResource;
use App\Http\Responses\RevisionResponse;
use App\Models\Environment;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

final class EnvironmentController extends Controller
{
    public function index(ListEnvironmentsRequest $request, Workspace $workspace): AnonymousResourceCollection
    {
        return EnvironmentResource::collection($workspace->environments()->orderBy('id')->cursorPaginate($request->integer('per_page', 25))->withQueryString());
    }

    public function store(StoreEnvironmentRequest $request, Workspace $workspace, SaveEnvironment $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated());

        return RevisionResponse::make(new EnvironmentResource($record), $record->lock_version, 201);
    }

    public function show(Workspace $workspace, Environment $environment): JsonResponse
    {
        Gate::authorize('viewEnvironments', $workspace);

        return RevisionResponse::make(new EnvironmentResource($environment), $environment->lock_version);
    }

    public function update(UpdateEnvironmentRequest $request, Workspace $workspace, Environment $environment, SaveEnvironment $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated(), $environment, $request->revision());

        return RevisionResponse::make(new EnvironmentResource($record), $record->lock_version);
    }

    public function destroy(DeleteEnvironmentRequest $request, Workspace $workspace, Environment $environment, DeleteEnvironment $action): Response
    {
        $action->handle($workspace, $request->user(), $environment, $request->revision());

        return response()->noContent();
    }

    public function setDefault(DefaultEnvironmentRequest $request, Workspace $workspace, Environment $environment, SetDefaultEnvironment $action): JsonResponse
    {
        $parent = $action->handle($workspace, $request->user(), $environment, $request->revision());

        return RevisionResponse::make(new WorkspaceResource($parent), $parent->lock_version);
    }
}
