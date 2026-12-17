<?php

declare(strict_types=1);

namespace App\Data;

use App\Enums\HttpMethod;

final readonly class RequestDefinition
{
    /**
     * @param  list<array{name: string, value: string, enabled?: bool}>  $headers
     * @param  list<array{name: string, value: string, enabled?: bool}>  $queryParams
     * @param  array<string, mixed>  $body
     * @param  array<string, string>  $auth
     */
    public function __construct(
        public HttpMethod $method,
        public string $urlTemplate,
        public array $headers,
        public array $queryParams,
        public array $body,
        public array $auth,
        public int $timeoutMs,
        public bool $followRedirects,
        public array $assertions = [],
    ) {}
}
