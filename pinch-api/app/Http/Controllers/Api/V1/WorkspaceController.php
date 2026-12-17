<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Workspaces\CreateWorkspace;
use App\Actions\Workspaces\DeactivateWorkspace;
use App\Actions\Workspaces\UpdateWorkspace;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DeleteWorkspaceRequest;
use App\Http\Requests\Api\V1\ListWorkspacesRequest;
use App\Http\Requests\Api\V1\StoreWorkspaceRequest;
use App\Http\Requests\Api\V1\UpdateWorkspaceRequest;
use App\Http\Resources\WorkspaceResource;
use App\Http\Responses\RevisionResponse;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

final class WorkspaceController extends Controller
{
    public function index(ListWorkspacesRequest $request): AnonymousResourceCollection
    {
        /** @var User $user */
        $user = $request->user();

        return WorkspaceResource::collection(
            $user->workspaces()->whereNull('deactivated_at')->with('defaultEnvironment')
                ->orderByDesc('workspaces.created_at')->orderByDesc('workspaces.id')
                ->cursorPaginate($request->integer('per_page', 25))->withQueryString(),
        );
    }

    public function store(StoreWorkspaceRequest $request, CreateWorkspace $create): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $workspace = $create->handle($user, $request->string('name')->toString(), $request->string('slug')->toString());

        return (new WorkspaceResource($workspace))->response()->setStatusCode(201)
            ->header('Location', route('v1.workspaces.show', $workspace))
            ->header('ETag', '"'.$workspace->lock_version.'"');
    }

    public function show(Workspace $workspace): JsonResponse
    {
        Gate::authorize('view', $workspace);

        return (new WorkspaceResource($workspace->load('defaultEnvironment')))->response()
            ->header('ETag', '"'.$workspace->lock_version.'"');
    }

    public function update(UpdateWorkspaceRequest $request, Workspace $workspace, UpdateWorkspace $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated(), $request->revision());

        return RevisionResponse::make(new WorkspaceResource($record), $record->lock_version);
    }

    public function destroy(DeleteWorkspaceRequest $request, Workspace $workspace, DeactivateWorkspace $action): Response
    {
        $action->handle($workspace, $request->user(), $request->revision());

        return response()->json(['data' => ['status' => 'deactivated']], 202);
    }
}
