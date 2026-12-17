<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\SavedRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin SavedRequest */
final class SavedRequestResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return ['id' => $this->id, 'workspace_id' => $this->workspace_id, 'collection_id' => $this->collection_id, 'name' => $this->name,
            'position' => $this->position, 'lock_version' => $this->lock_version, 'definition' => [
                'definition_version' => $this->definition_version, 'method' => $this->method->value, 'url_template' => $this->url_template,
                'headers' => $this->headers, 'query_params' => $this->query_params, 'body' => $this->body,
                'auth' => $this->auth, 'options' => $this->options, 'assertions' => $this->assertions]];
    }
}
