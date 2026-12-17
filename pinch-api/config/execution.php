<?php

declare(strict_types=1);

return [
    'ca_bundle' => env('EXECUTION_CA_BUNDLE'),
    'dns_php_binary' => env('EXECUTION_DNS_PHP_BINARY', PHP_SAPI === 'cli' ? PHP_BINARY : PHP_BINDIR.'/php'),
    'timeout_ms' => 15000,
    'maximum_timeout_ms' => 30000,
    'connect_timeout_ms' => 3000,
    'dns_timeout_ms' => 3000,
    'max_redirects' => 5,
    'max_headers' => 100,
    'max_header_bytes' => 32768,
    'max_body_bytes' => 10485760,
    'inline_bytes' => 262144,
    'allowed_ports' => [80, 443],
    'disk' => 'execution',
    'artifact_ttl_hours' => 24,
    'redis_connection' => 'execution',
    'global_concurrency' => 100,
    'workspace_concurrency' => 4,
    'origin_concurrency' => 2,
    'lease_ms' => 60000,
];
