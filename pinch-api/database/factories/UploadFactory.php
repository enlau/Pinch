<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Upload;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/** @extends Factory<Upload> */
class UploadFactory extends Factory
{
    /** @return array<string, mixed> */
    public function definition(): array
    {
        return [
            'workspace_id' => Workspace::factory(),
            'object_key' => 'uploads/'.Str::uuid7(),
            'content_type' => 'application/octet-stream',
            'size_bytes' => 0,
            'sha256' => hash('sha256', ''),
            'expires_at' => now()->addDay(),
        ];
    }
}
