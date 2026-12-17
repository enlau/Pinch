<?php

declare(strict_types=1);

namespace App\Providers;

use App\Contracts\DnsResolver;
use App\Contracts\ExecutionLimiter;
use App\Contracts\OutboundTransport;
use App\Infrastructure\Concurrency\RedisExecutionLimiter;
use App\Infrastructure\Http\GuzzleTransport;
use App\Infrastructure\Network\PinnedDnsResolver;
use Illuminate\Support\ServiceProvider;

final class ExecutionServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->bind(DnsResolver::class, PinnedDnsResolver::class);
        $this->app->bind(OutboundTransport::class, GuzzleTransport::class);
        $this->app->bind(ExecutionLimiter::class, RedisExecutionLimiter::class);
    }
}
