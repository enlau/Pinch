<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\HttpMethod;
use Database\Factories\SavedRequestFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['name', 'method', 'url_template', 'query_params', 'headers', 'body', 'auth', 'options', 'assertions'])]
class SavedRequest extends Model
{
    /** @use HasFactory<SavedRequestFactory> */
    use HasFactory, HasUuids;

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
            'method' => HttpMethod::class,
            'query_params' => 'array',
            'headers' => 'array',
            'body' => 'array',
            'auth' => 'array',
            'options' => 'object',
            'assertions' => 'array',
            'definition_version' => 'integer',
            'position' => 'integer',
            'lock_version' => 'integer',
        ];
    }

    /** @return BelongsTo<Workspace, $this> */
    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    /** @return BelongsTo<Collection, $this> */
    public function collection(): BelongsTo
    {
        return $this->belongsTo(Collection::class);
    }
}
