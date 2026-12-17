<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\EnvironmentVariable;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin EnvironmentVariable */
final class EnvironmentVariableResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'environment_id' => $this->environment_id,
            'key' => $this->key,
            'has_value' => (bool) ($this->resource->getAttribute('has_value') ?? (isset($this->resource->getAttributes()['value_ciphertext']) && $this->value_ciphertext !== '')),
            'is_secret' => $this->is_secret,
            'enabled' => $this->enabled,
            'lock_version' => $this->lock_version,
        ];
    }
}
