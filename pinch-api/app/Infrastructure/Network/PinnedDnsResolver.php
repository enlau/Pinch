<?php

declare(strict_types=1);

namespace App\Infrastructure\Network;

use App\Contracts\DnsResolver;
use App\Exceptions\ExecutionFailure;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\Process;

final class PinnedDnsResolver implements DnsResolver
{
    public function resolve(string $hostname, int $deadlineNs): array
    {
        $remaining = min(config('execution.dns_timeout_ms') / 1000, ($deadlineNs - hrtime(true)) / 1e9);
        if ($remaining <= 0) {
            throw new ExecutionFailure('timeout');
        }
        /* PHP DNS calls have no per-call deadline. Isolate them in a killable process. */
        $script = <<<'PHP'
$host = $argv[1]; $addresses = [];
for ($hop = 0; $hop < 6; $hop++) {
    $records = @dns_get_record($host, DNS_A | DNS_AAAA | DNS_CNAME);
    $next = null;
    foreach ($records ?: [] as $record) {
        if (isset($record['ip'])) { $addresses[] = $record['ip']; }
        if (isset($record['ipv6'])) { $addresses[] = $record['ipv6']; }
        if (isset($record['target'])) { $next = $record['target']; }
    }
    if ($addresses || $next === null) { break; }
    $host = $next;
}
$addresses = array_values(array_unique($addresses));
echo json_encode(count($addresses) > 64 ? [] : $addresses);
PHP;
        $process = new Process([config('execution.dns_php_binary'), '-r', $script, $hostname], timeout: $remaining);
        try {
            $process->run();
        } catch (ProcessTimedOutException) {
            throw new ExecutionFailure('dns_timeout');
        }
        $addresses = json_decode($process->getOutput(), true);
        if (! $process->isSuccessful() || ! is_array($addresses) || $addresses === []) {
            throw new ExecutionFailure('dns_failed');
        }

        return $addresses;
    }
}
