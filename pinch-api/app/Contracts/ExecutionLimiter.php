<?php

declare(strict_types=1);

namespace App\Contracts;

interface ExecutionLimiter
{
    /** @param array<string, int> $limits */
    public function acquire(array $limits): string;

    /** @param list<string> $keys */
    public function release(string $lease, array $keys): void;
}
