<?php

declare(strict_types=1);

namespace App\Actions\Execution;

use App\Actions\Runner\ValidateAssertions;
use App\Data\RequestDefinition;
use App\Enums\HttpMethod;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class ValidateRequestDefinition
{
    public function __construct(private readonly ValidateAssertions $assertions) {}

    /** @param array<string, mixed> $input */
    public function handle(array $input): RequestDefinition
    {
        $max = config('execution.max_body_bytes');
        $rules = [
            'definition_version' => ['sometimes', 'integer', 'in:1'],
            'method' => ['required', Rule::enum(HttpMethod::class)],
            'url_template' => ['required', 'string', 'max:8192'],
            'headers' => ['sometimes', 'array', 'list', 'max:100'],
            'headers.*' => ['array:name,value,enabled'],
            'headers.*.name' => ['required', 'string', 'max:256'],
            'headers.*.value' => ['present', 'string', 'max:32768'],
            'headers.*.enabled' => ['sometimes', 'boolean'],
            'query_params' => ['sometimes', 'array', 'list', 'max:1000'],
            'query_params.*' => ['array:name,value,enabled'],
            'query_params.*.name' => ['required', 'string', 'max:8192'],
            'query_params.*.value' => ['present', 'string', 'max:8192'],
            'query_params.*.enabled' => ['sometimes', 'boolean'],
            'body' => ['sometimes', 'array:mode,text,media_type,fields,parts,upload_id', 'required_array_keys:mode'],
            'body.mode' => ['required_with:body', 'in:none,json,raw,urlencoded,multipart,binary'],
            'body.text' => ['sometimes', 'string', 'max:'.$max],
            'body.media_type' => ['sometimes', 'string', 'max:255'],
            'body.upload_id' => ['sometimes', 'uuid'],
            'body.fields' => ['sometimes', 'array', 'list', 'max:1000'],
            'body.fields.*' => ['array:name,value,enabled'],
            'body.fields.*.name' => ['required', 'string', 'max:8192'],
            'body.fields.*.value' => ['present', 'string', 'max:'.$max],
            'body.fields.*.enabled' => ['sometimes', 'boolean'],
            'body.parts' => ['sometimes', 'array', 'list', 'max:100'],
            'body.parts.*' => ['array:name,value,upload_id,filename,enabled'],
            'body.parts.*.name' => ['required', 'string', 'max:256'],
            'body.parts.*.value' => ['sometimes', 'string', 'max:'.$max],
            'body.parts.*.upload_id' => ['sometimes', 'uuid'],
            'body.parts.*.filename' => ['sometimes', 'string', 'max:255', 'regex:/\A[^\x00-\x1f\x7f"\\\\\/]+\z/'],
            'body.parts.*.enabled' => ['sometimes', 'boolean'],
            'auth' => ['sometimes', 'array:type,token_variable,username_variable,password_variable', 'required_array_keys:type'],
            'auth.type' => ['required_with:auth', 'in:none,bearer,basic'],
            'auth.token_variable' => ['sometimes', 'string', 'regex:/\A[A-Za-z_][A-Za-z0-9_]*\z/'],
            'auth.username_variable' => ['sometimes', 'string', 'regex:/\A[A-Za-z_][A-Za-z0-9_]*\z/'],
            'auth.password_variable' => ['sometimes', 'string', 'regex:/\A[A-Za-z_][A-Za-z0-9_]*\z/'],
            'options' => ['sometimes', 'array:timeout_ms,follow_redirects'],
            'options.timeout_ms' => ['sometimes', 'integer', 'min:100', 'max:'.config('execution.maximum_timeout_ms')],
            'options.follow_redirects' => ['sometimes', 'boolean'],
            'assertions' => ['sometimes', 'array', 'list', 'max:50'],
        ];
        $validated = Validator::make($input, $rules)->validate();
        if (array_diff(array_keys($input), array_filter(array_keys($rules), static fn (string $key): bool => ! str_contains($key, '.')))) {
            $this->invalid('request', 'Unknown request definition fields.');
        }
        $this->assertions->handle($validated['assertions'] ?? []);
        $body = $validated['body'] ?? ['mode' => 'none'];
        $keys = match ($body['mode']) {
            'none' => ['mode'], 'json' => ['mode', 'text'], 'raw' => ['mode', 'text', 'media_type'],
            'urlencoded' => ['mode', 'fields'], 'multipart' => ['mode', 'parts'], 'binary' => ['mode', 'upload_id', 'media_type'],
            default => $this->invalid('body', 'Unsupported body mode.'),
        };
        if (array_diff(array_keys($body), $keys)) {
            $this->invalid('body', 'Body fields must match the selected mode.');
        }
        $required = match ($body['mode']) {
            'json', 'raw' => 'text', 'urlencoded' => 'fields', 'multipart' => 'parts', 'binary' => 'upload_id', default => null,
        };
        if ($required !== null && ! array_key_exists($required, $body)) {
            $this->invalid('body', 'The selected body mode is missing its content.');
        }
        foreach ($body['parts'] ?? [] as $part) {
            if (array_key_exists('value', $part) === array_key_exists('upload_id', $part)) {
                $this->invalid('body.parts', 'Each part must contain exactly one value or upload_id.');
            }
        }
        if ($validated['method'] === 'HEAD' && $body['mode'] !== 'none') {
            $this->invalid('body', 'HEAD requests cannot contain a body.');
        }
        $auth = $validated['auth'] ?? ['type' => 'none'];
        $authKeys = match ($auth['type']) {
            'none' => ['type'], 'bearer' => ['type', 'token_variable'], 'basic' => ['type', 'username_variable', 'password_variable'],
            default => $this->invalid('auth', 'Unsupported authentication type.'),
        };
        if (array_diff(array_keys($auth), $authKeys) || array_diff($authKeys, array_keys($auth))) {
            $this->invalid('auth', 'Auth fields must match the selected type.');
        }

        return new RequestDefinition(HttpMethod::from($validated['method']), $validated['url_template'], $validated['headers'] ?? [],
            $validated['query_params'] ?? [], $body, $auth, $validated['options']['timeout_ms'] ?? config('execution.timeout_ms'),
            (bool) ($validated['options']['follow_redirects'] ?? false), $validated['assertions'] ?? []);
    }

    private function invalid(string $field, string $message): never
    {
        throw ValidationException::withMessages([$field => $message]);
    }
}
