<?php

declare(strict_types=1);

namespace App\Actions\Execution;

use Illuminate\Validation\ValidationException;

final class ResolveRequestTemplate
{
    /** @param array<string, string> $variables */
    public function handle(string $template, array $variables): string
    {
        $size = strlen($template);
        $resolved = preg_replace_callback('/\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/', function (array $match) use ($variables, &$size): string {
            if (! array_key_exists($match[1], $variables)) {
                throw ValidationException::withMessages(['variables' => 'A required variable is unresolved.']);
            }
            $size += strlen($variables[$match[1]]) - strlen($match[0]);
            if ($size > config('execution.max_body_bytes')) {
                throw ValidationException::withMessages(['variables' => 'Resolved content exceeds the size limit.']);
            }

            return $variables[$match[1]];
        }, $template);
        if ($resolved === null || str_contains($resolved, '{{') || str_contains($resolved, '}}') || strlen($resolved) > config('execution.max_body_bytes')) {
            throw ValidationException::withMessages(['variables' => 'Invalid or oversized variable substitution.']);
        }

        return $resolved;
    }
}
