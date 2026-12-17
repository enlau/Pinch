<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Runner\CancelCollectionRun;
use App\Actions\Runner\StartCollectionRun;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\CancelCollectionRunRequest;
use App\Http\Requests\Api\V1\ListCollectionRunsRequest;
use App\Http\Requests\Api\V1\StartCollectionRunRequest;
use App\Http\Resources\CollectionRunItemResource;
use App\Http\Resources\CollectionRunResource;
use App\Models\CollectionRun;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

final class CollectionRunController extends Controller
{
    public function store(StartCollectionRunRequest $request, Workspace $workspace, string $collection, StartCollectionRun $action): JsonResponse
    {
        $run = $action->handle($workspace, $request->user(), $collection, $request->header('Idempotency-Key'), $request->configuration());

        return (new CollectionRunResource($run))->response()->setStatusCode(202)->header('Location', route('v1.runs.show', [$workspace, $run]));
    }

    public function index(ListCollectionRunsRequest $request, Workspace $workspace): JsonResponse
    {
        return CollectionRunResource::collection($workspace->runs()->select(CollectionRun::metadataColumns())->orderByDesc('created_at')->orderByDesc('id')->cursorPaginate($request->integer('per_page', 25)))->response()->header('Cache-Control', 'private, no-store');
    }

    public function show(Workspace $workspace, CollectionRun $run): CollectionRunResource
    {
        Gate::authorize('viewRuns', $workspace);

        return new CollectionRunResource($run);
    }

    public function items(ListCollectionRunsRequest $request, Workspace $workspace, CollectionRun $run): JsonResponse
    {
        return CollectionRunItemResource::collection($run->items()->where('workspace_id', $workspace->id)->select(['id', 'workspace_id', 'run_id', 'source_request_id', 'source_revision', 'iteration', 'sequence', 'state', 'attempt_count'])->with('attempts')->orderBy('iteration')->orderBy('sequence')->cursorPaginate($request->integer('per_page', 25)))->response()->header('Cache-Control', 'private, no-store');
    }

    public function cancel(CancelCollectionRunRequest $request, Workspace $workspace, CollectionRun $run, CancelCollectionRun $action): CollectionRunResource
    {
        return new CollectionRunResource($action->handle($workspace, $request->user(), $run));
    }
}
