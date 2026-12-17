<?php

declare(strict_types=1);

namespace App\Infrastructure\Concurrency;

use App\Contracts\ExecutionLimiter;
use Illuminate\Redis\Connections\PhpRedisConnection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

final class RedisExecutionLimiter implements ExecutionLimiter
{
    public function acquire(array $limits): string
    {
        $lease = (string) Str::uuid7();
        $keys = array_map($this->key(...), array_keys($limits));
        $script = <<<'LUA'
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
for i, key in ipairs(KEYS) do
    redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
    if redis.call('ZCARD', key) >= tonumber(ARGV[i + 2]) then return 0 end
end
for _, key in ipairs(KEYS) do
    redis.call('ZADD', key, now + tonumber(ARGV[2]), ARGV[1])
    redis.call('PEXPIRE', key, ARGV[2])
end
return 1
LUA;
        try {
            $accepted = $this->connection()->eval($script, count($keys), ...[...$keys, $lease, config('execution.lease_ms'), ...array_values($limits)]);
        } catch (Throwable) {
            throw new HttpException(503, 'Execution admission is unavailable.');
        }
        if ((int) $accepted !== 1) {
            throw new HttpException(429, 'Execution capacity is exhausted.', headers: ['Retry-After' => '1']);
        }

        return $lease;
    }

    public function release(string $lease, array $keys): void
    {
        $script = "for _, key in ipairs(KEYS) do redis.call('ZREM', key, ARGV[1]) end return 1";
        $keys = array_map($this->key(...), $keys);
        try {
            $this->connection()->eval($script, count($keys), ...[...$keys, $lease]);
        } catch (Throwable) {
            Log::warning('execution.lease_release_failed');
        }
    }

    private function connection(): PhpRedisConnection
    {
        $connection = Redis::connection(config('execution.redis_connection'));
        if (! $connection instanceof PhpRedisConnection) {
            throw new RuntimeException('Execution admission requires PhpRedis.');
        }

        return $connection;
    }

    private function key(string $key): string
    {
        return '{pinch:execution}:'.hash('sha256', $key);
    }
}
