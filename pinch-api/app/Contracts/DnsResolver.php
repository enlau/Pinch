<?php

declare(strict_types=1);

namespace App\Contracts;

interface DnsResolver
{
    /** @return list<string> */
    public function resolve(string $hostname, int $deadlineNs): array;
}
