<?php

declare(strict_types=1);

return [
    'queue_connection' => 'runner',
    'queue' => 'collection-runs',
    'maintenance_queue' => 'runner-maintenance',
    'max_requests' => 100,
    'max_items' => 1000,
    'max_iterations' => 100,
    'max_concurrency' => 4,
    'max_snapshot_bytes' => 16777216,
    'lifetime_seconds' => 3600,
    'snapshot_hours' => 24,
    'retention_days' => 30,
    'claim_seconds' => 60,
    'max_admission_attempts' => 12,
    'admission_delay_seconds' => 5,
    'worker_timeout' => 45,
    'retry_after' => 90,
    'redis_connection' => 'execution',
    'global_concurrency' => 40,
    'workspace_concurrency' => 4,
    'json_assertion_bytes' => 1048576,
];
