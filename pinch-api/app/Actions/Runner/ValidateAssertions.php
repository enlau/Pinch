<?php

declare(strict_types=1);

namespace App\Actions\Runner;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

final class ValidateAssertions
{
    /** @param list<array<string, mixed>> $assertions */
    public function handle(array $assertions): void
    {
        Validator::make(['assertions' => $assertions], [
            'assertions' => ['array', 'list', 'max:50'],
            'assertions.*' => ['array:type,operator,expected,name,path'],
            'assertions.*.type' => ['required', 'in:status,header,json_path'],
            'assertions.*.operator' => ['required', 'in:equals,not_equals,contains,exists'],
        ])->validate();
        foreach ($assertions as $assertion) {
            $valid = match ($assertion['type']) {
                'status' => in_array($assertion['operator'], ['equals', 'not_equals'], true) && is_int($assertion['expected'] ?? null) && $assertion['expected'] >= 100 && $assertion['expected'] <= 599 && ! array_key_exists('name', $assertion) && ! array_key_exists('path', $assertion),
                'header' => is_string($assertion['name'] ?? null) && preg_match('/\A[!#$%&\x27*+.^_`|~0-9A-Za-z-]{1,256}\z/', $assertion['name']) && ! isset($assertion['path']) && ($assertion['operator'] === 'exists' || is_string($assertion['expected'] ?? null)),
                'json_path' => is_string($assertion['path'] ?? null) && strlen($assertion['path']) <= 512 && preg_match('/\A\$(?:\.[A-Za-z_][A-Za-z0-9_]*|\[[0-9]{1,5}\])*\z/', $assertion['path']) && ! isset($assertion['name']) && $assertion['operator'] !== 'contains',
                default => false,
            };
            if (! $valid || ($assertion['operator'] !== 'exists' && ! array_key_exists('expected', $assertion)) || strlen(json_encode($assertion, JSON_THROW_ON_ERROR)) > 4096) {
                throw ValidationException::withMessages(['assertions' => 'Invalid or oversized declarative assertion.']);
            }
        }
    }
}
