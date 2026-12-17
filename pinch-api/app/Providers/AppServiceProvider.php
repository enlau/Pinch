<?php

declare(strict_types=1);

namespace App\Providers;

use App\Contracts\SecretCipher;
use App\Infrastructure\Secrets\EnvelopeSecretCipher;
use App\Infrastructure\Secrets\SelfHostedSecretCipher;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use LogicException;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(SecretCipher::class, function (): SecretCipher {
            if (config('vault.driver') === 'self_hosted') {
                return new SelfHostedSecretCipher(config('vault.self_hosted_key_file'), config('vault.active_key_version'));
            }

            if (! $this->app->environment(['local', 'testing']) || config('vault.driver') !== 'local') {
                throw new LogicException('Configure a private key file or bind a managed SecretCipher before enabling the production vault.');
            }

            return new EnvelopeSecretCipher(config('vault.local_keys'), config('vault.active_key_version'));
        });
    }

    public function boot(): void
    {
        Model::preventSilentlyDiscardingAttributes();
        Model::preventLazyLoading(! $this->app->isProduction());

        RateLimiter::for('api', fn (Request $request): Limit => Limit::perMinute(120)
            ->by($request->user()?->getAuthIdentifier() ?? $request->ip()));
    }
}
