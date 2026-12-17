<?php

declare(strict_types=1);

use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CollectionController;
use App\Http\Controllers\Api\V1\CollectionRunController;
use App\Http\Controllers\Api\V1\EnvironmentController;
use App\Http\Controllers\Api\V1\EnvironmentVariableController;
use App\Http\Controllers\Api\V1\ExecutionArtifactController;
use App\Http\Controllers\Api\V1\ExecutionController;
use App\Http\Controllers\Api\V1\SavedRequestController;
use App\Http\Controllers\Api\V1\StudioSnapshotController;
use App\Http\Controllers\Api\V1\UploadController;
use App\Http\Controllers\Api\V1\WorkspaceController;
use App\Http\Controllers\Api\V1\WorkspaceMemberController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1/auth')->name('v1.auth.')->group(function (): void {
    Route::post('register', [AuthController::class, 'register'])->middleware('throttle:5,1')->name('register');
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:10,1')->name('login');
    Route::get('me', [AuthController::class, 'me'])->middleware('auth:sanctum')->name('me');
    Route::post('logout', [AuthController::class, 'logout'])->middleware('auth:sanctum')->name('logout');
});

Route::prefix('v1')->name('v1.')->middleware(['auth:sanctum', 'throttle:api'])->scopeBindings()->group(function (): void {
    Route::get('studio/snapshot', [StudioSnapshotController::class, 'show'])->name('studio.snapshot.show');
    Route::put('studio/snapshot', [StudioSnapshotController::class, 'update'])->name('studio.snapshot.update');
    Route::post('workspaces/{workspace}/collections/{collection}/runs', [CollectionRunController::class, 'store'])->whereUuid('collection')->name('runs.store');
    Route::get('workspaces/{workspace}/runs', [CollectionRunController::class, 'index'])->name('runs.index');
    Route::get('workspaces/{workspace}/runs/{run}', [CollectionRunController::class, 'show'])->whereUuid('run')->name('runs.show');
    Route::get('workspaces/{workspace}/runs/{run}/items', [CollectionRunController::class, 'items'])->whereUuid('run')->name('runs.items');
    Route::post('workspaces/{workspace}/runs/{run}/cancel', [CollectionRunController::class, 'cancel'])->whereUuid('run')->name('runs.cancel');
    Route::post('workspaces/{workspace}/executions', [ExecutionController::class, 'store'])->name('executions.store');
    Route::post('workspaces/{workspace}/uploads', [UploadController::class, 'store'])->name('uploads.store');
    Route::delete('workspaces/{workspace}/uploads/{upload}', [UploadController::class, 'destroy'])->name('uploads.destroy');
    Route::get('workspaces/{workspace}/artifacts/{artifact}', [ExecutionArtifactController::class, 'show'])->whereUuid('artifact')->name('artifacts.show');
    Route::post('workspaces/{workspace}/collections/reorder', [CollectionController::class, 'reorder'])->name('collections.reorder');
    Route::post('workspaces/{workspace}/collections/{collection}/requests/reorder', [SavedRequestController::class, 'reorder'])->name('requests.reorder');
    Route::post('workspaces/{workspace}/environments/{environment}/default', [EnvironmentController::class, 'setDefault'])->name('environments.default');
    Route::get('workspaces/{workspace}/members', [WorkspaceMemberController::class, 'index'])->name('members.index');
    Route::post('workspaces/{workspace}/members', [WorkspaceMemberController::class, 'store'])->name('members.store');
    Route::delete('workspaces/{workspace}/members/{member}', [WorkspaceMemberController::class, 'destroy'])->name('members.destroy');
    Route::post('workspaces/{workspace}/ownership', [WorkspaceMemberController::class, 'transfer'])->name('workspaces.transfer');
    Route::apiResource('workspaces.collections', CollectionController::class);
    Route::apiResource('workspaces.collections.requests', SavedRequestController::class)->parameters(['requests' => 'savedRequest']);
    Route::apiResource('workspaces.environments', EnvironmentController::class);
    Route::apiResource('workspaces.environments.variables', EnvironmentVariableController::class);
    Route::apiResource('workspaces', WorkspaceController::class);
});
