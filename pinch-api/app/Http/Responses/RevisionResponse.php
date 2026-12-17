<?php

declare(strict_types=1);

namespace App\Http\Responses;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\JsonResource;

final class RevisionResponse
{
    public static function make(JsonResource $resource, int $revision, int $status = 200): JsonResponse
    {
        return $resource->response()->setStatusCode($status)->header('ETag', '"'.$revision.'"')->header('Cache-Control', 'private, no-store');
    }
}
