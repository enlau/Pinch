<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

final class RegisterUserRequest extends FormRequest
{
    protected function prepareForValidation(): void
    {
        if (is_string($this->input('email'))) {
            $this->merge(['email' => Str::lower($this->input('email'))]);
        }
    }

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, list<mixed>> */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', Password::min(8)],
            'draft_snapshot' => ['sometimes', 'array'],
            'draft_snapshot.version' => ['required_with:draft_snapshot', 'integer', 'in:2'],
            'draft_snapshot.tabs' => ['present_with:draft_snapshot', 'array', 'max:50'],
            'draft_snapshot.activeTabId' => ['present_with:draft_snapshot', 'nullable', 'string'],
            'draft_snapshot.layout' => ['required_with:draft_snapshot', 'array'],
            'draft_snapshot.catalog' => ['required_with:draft_snapshot', 'array'],
            'draft_snapshot.collections' => ['required_with:draft_snapshot', 'array'],
        ];
    }
}
