<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class UpdateSavedRequestRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'manageCollections';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['sometimes', 'string', 'min:1', 'max:160'], 'definition' => ['sometimes', 'array']];
    }
}
