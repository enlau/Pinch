<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\CollectionRunItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin CollectionRunItem */
final class CollectionRunItemResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'run_id' => $this->run_id,
            'source_request_id' => $this->source_request_id,
            'source_revision' => $this->source_revision,
            'iteration' => $this->iteration,
            'sequence' => $this->sequence,
            'state' => $this->state,
            'attempt_count' => $this->attempt_count,
            'attempts' => ExecutionAttemptResource::collection($this->whenLoaded('attempts')),
        ];
    }
}
