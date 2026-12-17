<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\ValidationException;

final class StoreStudioSnapshotRequest extends FormRequest
{
    protected function prepareForValidation(): void
    {
        abort_if($this->header('If-Match') === null, 428, 'An If-Match revision is required.');
    }

    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return ['snapshot' => ['required', 'array'], 'snapshot.version' => ['required', 'integer', 'in:2'], 'snapshot.tabs' => ['present', 'array', 'max:50'], 'snapshot.activeTabId' => ['present', 'nullable', 'string'], 'snapshot.layout' => ['required', 'array'], 'snapshot.catalog' => ['required', 'array'], 'snapshot.collections' => ['required', 'array']];
    }

    public function revision(): int
    {
        $header = $this->header('If-Match');
        abort_if($header === null, 428, 'An If-Match revision is required.');
        if (! preg_match('/\A"(0|[1-9][0-9]*)"\z/', $header, $matches)) {
            throw ValidationException::withMessages(['If-Match' => ['Use a quoted numeric revision.']]);
        }

        return (int) $matches[1];
    }
}
