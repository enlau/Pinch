<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Actions\Workspaces\NormalizeStudioSnapshot;
use App\Actions\Workspaces\SaveStudioSnapshot;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreStudioSnapshotRequest;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

final class StudioSnapshotController extends Controller
{
    public function show(Request $request, NormalizeStudioSnapshot $normalizeSnapshot): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $record = DB::table('studio_snapshots')->where('user_id', $user->id)->first();
        $snapshot = $record === null ? null : $normalizeSnapshot->handle(json_decode(Crypt::decryptString($record->encrypted_snapshot), true, 512, JSON_THROW_ON_ERROR));
        $version = $record === null ? 0 : (int) $record->lock_version;

        return response()->json(['data' => ['snapshot' => $snapshot, 'revision' => $version]])
            ->header('ETag', '"'.$version.'"')->header('Cache-Control', 'private, no-store');
    }

    public function update(StoreStudioSnapshotRequest $request, SaveStudioSnapshot $save): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $version = $save->handle($user, $request->validated('snapshot'), $request->revision());

        return response()->json(['data' => ['revision' => $version]])
            ->header('ETag', '"'.$version.'"')->header('Cache-Control', 'private, no-store');
    }
}
