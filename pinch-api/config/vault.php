<?php

declare(strict_types=1);

return [
    'driver' => env('VAULT_DRIVER', 'local'),
    'active_key_version' => env('VAULT_KEY_VERSION', 'local-v1'),
    'self_hosted_key_file' => env('VAULT_SELF_HOSTED_KEY_FILE', storage_path('app/private/vault-keys.json')),
    'local_keys' => [...json_decode(env('VAULT_PREVIOUS_KEYS', '{}'), true, flags: JSON_THROW_ON_ERROR),
        env('VAULT_KEY_VERSION', 'local-v1') => env('VAULT_LOCAL_KEY', ''),
    ],
];
