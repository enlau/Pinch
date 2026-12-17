<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\Upload;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Upload */
final class UploadResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return ['id' => $this->id, 'content_type' => $this->content_type, 'size_bytes' => $this->size_bytes, 'sha256' => $this->sha256, 'expires_at' => $this->expires_at->toISOString()];
    }
}
