<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Workspaces\DeleteWorkspaceMember;
use App\Actions\Workspaces\PutWorkspaceMember;
use App\Actions\Workspaces\TransferWorkspaceOwnership;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\DeleteMemberRequest;
use App\Http\Requests\Api\V1\ListMembersRequest;
use App\Http\Requests\Api\V1\PutMemberRequest;
use App\Http\Requests\Api\V1\TransferOwnershipRequest;
use App\Http\Resources\WorkspaceMemberResource;
use App\Http\Resources\WorkspaceResource;
use App\Http\Responses\RevisionResponse;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Symfony\Component\HttpFoundation\Response;

final class WorkspaceMemberController extends Controller
{
    public function index(ListMembersRequest $request, Workspace $workspace): AnonymousResourceCollection
    {
        return WorkspaceMemberResource::collection($workspace->members()->select(['users.id', 'users.name'])->orderBy('users.id')->cursorPaginate($request->integer('per_page', 25))->withQueryString());
    }

    public function store(PutMemberRequest $request, Workspace $workspace, PutWorkspaceMember $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated('user_id'), $request->validated('role'), $request->revision());

        return RevisionResponse::make(new WorkspaceResource($record), $record->lock_version);
    }

    public function destroy(DeleteMemberRequest $request, Workspace $workspace, User $member, DeleteWorkspaceMember $action): Response
    {
        $action->handle($workspace, $request->user(), $member->id, $request->revision());

        return response()->noContent();
    }

    public function transfer(TransferOwnershipRequest $request, Workspace $workspace, TransferWorkspaceOwnership $action): JsonResponse
    {
        $record = $action->handle($workspace, $request->user(), $request->validated('user_id'), $request->revision());

        return RevisionResponse::make(new WorkspaceResource($record), $record->lock_version);
    }
}
