<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\SavedRequests\DeleteSavedRequest;
use App\Actions\SavedRequests\ReorderSavedRequests;
use App\Actions\SavedRequests\SaveRequest;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DeleteSavedRequestRequest;
use App\Http\Requests\Api\V1\ListCollectionsRequest;
use App\Http\Requests\Api\V1\ReorderRequestsRequest;
use App\Http\Requests\Api\V1\StoreSavedRequestRequest;
use App\Http\Requests\Api\V1\UpdateSavedRequestRequest;
use App\Http\Resources\CollectionResource;
use App\Http\Resources\SavedRequestResource;
use App\Http\Resources\SavedRequestSummaryResource;
use App\Http\Responses\RevisionResponse;
use App\Models\Collection;
use App\Models\SavedRequest;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

final class SavedRequestController extends Controller
{
    public function index(ListCollectionsRequest $request, Workspace $workspace, Collection $collection): AnonymousResourceCollection
    {
        return SavedRequestSummaryResource::collection($collection->savedRequests()->where('workspace_id', $workspace->id)
            ->select(['id', 'workspace_id', 'collection_id', 'name', 'method', 'url_template', 'position', 'lock_version'])
            ->orderBy('position')->orderBy('id')->cursorPaginate($request->integer('per_page', 25))->withQueryString());
    }

    public function store(StoreSavedRequestRequest $request, Workspace $workspace, Collection $collection, SaveRequest $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $collection, $request->validated());

        return RevisionResponse::make(new SavedRequestResource($record), $record->lock_version, 201);
    }

    public function show(Workspace $workspace, Collection $collection, SavedRequest $savedRequest): JsonResponse
    {
        Gate::authorize('viewCollections', $workspace);

        return RevisionResponse::make(new SavedRequestResource($savedRequest), $savedRequest->lock_version);
    }

    public function update(UpdateSavedRequestRequest $request, Workspace $workspace, Collection $collection, SavedRequest $savedRequest, SaveRequest $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $collection, $request->validated(), $savedRequest, $request->revision());

        return RevisionResponse::make(new SavedRequestResource($record), $record->lock_version);
    }

    public function destroy(DeleteSavedRequestRequest $request, Workspace $workspace, Collection $collection, SavedRequest $savedRequest, DeleteSavedRequest $action): Response
    {
        $action->handle($workspace, $request->user(), $collection, $savedRequest, $request->revision());

        return response()->noContent();
    }

    public function reorder(ReorderRequestsRequest $request, Workspace $workspace, Collection $collection, ReorderSavedRequests $action): JsonResponse
    {
        $parent = $action->handle($workspace, $request->user(), $collection, $request->validated('ordered_ids'), $request->revision());

        return RevisionResponse::make(new CollectionResource($parent), $parent->lock_version);
    }
}
