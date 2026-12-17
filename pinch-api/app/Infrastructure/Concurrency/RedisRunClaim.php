<?php

declare(strict_types=1);

namespace App\Infrastructure\Concurrency;

use Illuminate\Redis\Connections\PhpRedisConnection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class RedisRunClaim
{
    public function acquire(string $itemId): ?string
    {
        $token = (string) Str::uuid7();
        try {
            $result = $this->connection()->set($this->key($itemId), $token, 'EX', config('runner.claim_seconds'), 'NX');
        } catch (Throwable) {
            throw new RuntimeException('Runner claim coordination is unavailable.');
        }

        return $result ? $token : null;
    }

    public function renew(string $itemId, string $token): bool
    {
        return (int) $this->connection()->eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('EXPIRE', KEYS[1], ARGV[2]) end return 0", 1, $this->key($itemId), $token, config('runner.claim_seconds')) === 1;
    }

    public function release(string $itemId, string $token): void
    {
        try {
            $this->connection()->eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, $this->key($itemId), $token);
        } catch (Throwable) {
            Log::warning('runner.claim_release_failed', ['item_id' => $itemId]);
        }
    }

    private function connection(): PhpRedisConnection
    {
        $connection = Redis::connection(config('runner.redis_connection'));
        if (! $connection instanceof PhpRedisConnection) {
            throw new RuntimeException('Runner coordination requires PhpRedis.');
        }

        return $connection;
    }

    private function key(string $id): string
    {
        return '{pinch:runner}:claim:'.$id;
    }
}
