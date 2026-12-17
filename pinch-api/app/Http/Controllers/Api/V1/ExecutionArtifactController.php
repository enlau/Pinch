<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ExecutionArtifact;
use App\Models\Workspace;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class ExecutionArtifactController extends Controller
{
    public function show(Workspace $workspace, string $artifact): StreamedResponse
    {
        Gate::authorize('execute', $workspace);
        $record = ExecutionArtifact::query()->where('workspace_id', $workspace->id)->where('expires_at', '>', now())->findOrFail($artifact);

        return Storage::disk(config('execution.disk'))->download($record->object_key, 'response.bin', [
            'Content-Type' => 'application/octet-stream', 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store',
        ]);
    }
}
