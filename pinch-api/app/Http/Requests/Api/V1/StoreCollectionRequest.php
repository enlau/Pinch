<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class StoreCollectionRequest extends ManagementRequest
{
    protected string $ability = 'manageCollections';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['required', 'string', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:10000']];
    }
}
