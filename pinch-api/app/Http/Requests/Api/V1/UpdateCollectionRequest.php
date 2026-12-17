<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class UpdateCollectionRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'manageCollections';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['sometimes', 'required', 'string', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:10000']];
    }
}
