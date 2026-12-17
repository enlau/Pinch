<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

final class ReorderCollectionsRequest extends ManagementRequest
{
    protected bool $conditional = true;

    protected string $ability = 'manageCollections';

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['ordered_ids' => ['required', 'array', 'list', 'max:5000'], 'ordered_ids.*' => ['required', 'uuid', 'distinct:strict']];
    }
}
