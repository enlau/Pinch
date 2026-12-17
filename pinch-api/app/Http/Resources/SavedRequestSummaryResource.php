<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\SavedRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin SavedRequest */
final class SavedRequestSummaryResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'workspace_id' => $this->workspace_id,
            'collection_id' => $this->collection_id,
            'name' => $this->name,
            'method' => $this->method->value,
            'url_template' => $this->url_template,
            'position' => $this->position,
            'lock_version' => $this->lock_version,
        ];
    }
}
