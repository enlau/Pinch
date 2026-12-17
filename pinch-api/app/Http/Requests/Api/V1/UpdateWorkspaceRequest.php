<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class UpdateWorkspaceRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'update';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['name' => ['sometimes', 'required', 'string', 'max:120'], 'slug' => ['sometimes', 'required', 'string', 'max:120', 'regex:/\A[a-z0-9]+(?:-[a-z0-9]+)*\z/']];
    }
}
