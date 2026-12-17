<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Collections\DeleteCollection;
use App\Actions\Collections\ReorderCollections;
use App\Actions\Collections\SaveCollection;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DeleteCollectionRequest;
use App\Http\Requests\Api\V1\ListCollectionsRequest;
use App\Http\Requests\Api\V1\ReorderCollectionsRequest;
use App\Http\Requests\Api\V1\StoreCollectionRequest;
use App\Http\Requests\Api\V1\UpdateCollectionRequest;
use App\Http\Resources\CollectionResource;
use App\Http\Resources\WorkspaceResource;
use App\Http\Responses\RevisionResponse;
use App\Models\Collection;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

final class CollectionController extends Controller
{
    public function index(ListCollectionsRequest $request, Workspace $workspace): AnonymousResourceCollection
    {
        return CollectionResource::collection($workspace->collections()->orderBy('position')->orderBy('id')->cursorPaginate($request->integer('per_page', 25))->withQueryString());
    }

    public function store(StoreCollectionRequest $request, Workspace $workspace, SaveCollection $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated());

        return RevisionResponse::make(new CollectionResource($record), $record->lock_version, 201);
    }

    public function show(Workspace $workspace, Collection $collection): JsonResponse
    {
        Gate::authorize('viewCollections', $workspace);

        return RevisionResponse::make(new CollectionResource($collection), $collection->lock_version);
    }

    public function update(UpdateCollectionRequest $request, Workspace $workspace, Collection $collection, SaveCollection $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated(), $collection, $request->revision());

        return RevisionResponse::make(new CollectionResource($record), $record->lock_version);
    }

    public function destroy(DeleteCollectionRequest $request, Workspace $workspace, Collection $collection, DeleteCollection $action): Response
    {
        $action->handle($workspace, $request->user(), $collection, $request->revision());

        return response()->noContent();
    }

    public function reorder(ReorderCollectionsRequest $request, Workspace $workspace, ReorderCollections $action): JsonResponse
    {
        $parent = $action->handle($workspace, $request->user(), $request->validated('ordered_ids'), $request->revision());

        return RevisionResponse::make(new WorkspaceResource($parent->load('defaultEnvironment')), $parent->lock_version);
    }
}
