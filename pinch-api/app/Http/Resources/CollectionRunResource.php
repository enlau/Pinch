<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\CollectionRun;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin CollectionRun */
final class CollectionRunResource extends JsonResource
{
    public function withResponse(Request $request, JsonResponse $response): void
    {
        $response->headers->set('Cache-Control', 'private, no-store');
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'workspace_id' => $this->workspace_id,
            'collection_id' => $this->collection_id,
            'environment_id' => $this->environment_id,
            'requested_by' => $this->requested_by,
            'state' => $this->state,
            'execution_mode' => $this->execution_mode,
            'concurrency' => $this->concurrency,
            'stop_on_failure' => $this->stop_on_failure,
            'total_count' => $this->total_count,
            'counts' => $this->counts,
            'created_at' => $this->created_at,
            'started_at' => $this->started_at,
            'finished_at' => $this->finished_at,
            'cancel_requested_at' => $this->cancel_requested_at,
            'deadline_at' => $this->deadline_at,
            'expires_at' => $this->expires_at,
        ];
    }
}
