<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class DeleteWorkspaceRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'delete';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [];
    }
}
