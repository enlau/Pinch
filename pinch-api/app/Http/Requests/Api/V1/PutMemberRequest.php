<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class PutMemberRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'manageMembers';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['user_id' => ['required', 'uuid'], 'role' => ['required', 'in:admin,editor,viewer']];
    }
}
