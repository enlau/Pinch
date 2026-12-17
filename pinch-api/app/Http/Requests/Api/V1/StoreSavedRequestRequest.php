<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class StoreSavedRequestRequest extends ManagementRequest
{
    protected string $ability = 'manageCollections';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['required', 'string', 'min:1', 'max:160'], 'definition' => ['required', 'array']];
    }
}
