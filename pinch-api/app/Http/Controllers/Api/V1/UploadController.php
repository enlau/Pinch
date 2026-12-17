<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\UploadRequest;
use App\Http\Resources\UploadResource;
use App\Infrastructure\Storage\PrivateArtifactStore;
use App\Models\Upload;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

final class UploadController extends Controller
{
    public function store(UploadRequest $request, Workspace $workspace, PrivateArtifactStore $files): JsonResponse
    {
        return (new UploadResource($files->upload($workspace->id, $request->file('file'))))->response()->setStatusCode(201);
    }

    public function destroy(Workspace $workspace, Upload $upload): Response
    {
        Gate::authorize('upload', $workspace);
        Storage::disk(config('execution.disk'))->delete($upload->object_key);
        $upload->delete();

        return response()->noContent();
    }
}
