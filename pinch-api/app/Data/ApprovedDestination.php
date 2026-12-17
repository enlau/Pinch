<?php

declare(strict_types=1);

namespace App\Data;

final readonly class ApprovedDestination
{
    /** @param list<string> $addresses */
    public function __construct(public string $host, public int $port, public array $addresses, public int $dnsResolutionUs) {}

    /** @return list<string> */
    public function resolveEntries(): array
    {
        if (filter_var($this->host, FILTER_VALIDATE_IP)) {
            return [];
        }
        $addresses = array_map(fn (string $ip): string => str_contains($ip, ':') ? '['.$ip.']' : $ip, $this->addresses);

        return [$this->host.':'.$this->port.':'.implode(',', $addresses)];
    }
}
