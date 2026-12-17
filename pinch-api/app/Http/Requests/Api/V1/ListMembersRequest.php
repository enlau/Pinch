<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class ListMembersRequest extends ManagementRequest
{
    protected string $ability = 'viewMembers';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['per_page' => ['sometimes', 'integer', 'min:1', 'max:100'], 'cursor' => ['sometimes', 'string', 'max:2048']];
    }
}
