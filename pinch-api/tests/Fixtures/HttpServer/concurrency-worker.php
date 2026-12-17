<?php

declare(strict_types=1);

use App\Data\ApprovedDestination;
use App\Infrastructure\Concurrency\RedisExecutionLimiter;
use App\Infrastructure\Http\GuzzleTransport;
use GuzzleHttp\Psr7\Request;
use Illuminate\Contracts\Console\Kernel;
use Symfony\Component\HttpKernel\Exception\HttpException;

require dirname(__DIR__, 3).'/vendor/autoload.php';
$app = require dirname(__DIR__, 3).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! $app->environment('testing')) {
    throw new RuntimeException('This fixture may only run in testing.');
}
$limiter = new RedisExecutionLimiter;
$limits = json_decode($argv[1], true, flags: JSON_THROW_ON_ERROR);
$port = (int) $argv[2];
echo "ready\n";
fflush(STDOUT);
fgets(STDIN);
$lease = null;
$transfer = null;
$started = hrtime(true);
try {
    $lease = $limiter->acquire($limits);
    echo "admitted\n";
    fflush(STDOUT);
    $networkStart = hrtime(true);
    $transfer = (new GuzzleTransport)->send(new Request('GET', 'http://fixture.test:'.$port.'/load-slow'),
        new ApprovedDestination('fixture.test', $port, ['127.0.0.1'], 0), hrtime(true) + 5_000_000_000);
    $result = ['status' => 200, 'error' => $transfer->errorCode, 'start_ns' => $networkStart, 'end_ns' => hrtime(true)];
} catch (HttpException $exception) {
    $result = ['status' => $exception->getStatusCode()];
} finally {
    $transfer?->sink->close();
    if ($lease !== null) {
        $limiter->release($lease, array_keys($limits));
    }
}
$result['duration_ms'] = (hrtime(true) - $started) / 1e6;
$result['peak_php_bytes'] = memory_get_peak_usage(true);
$result['max_rss_native'] = getrusage()['ru_maxrss'];
echo json_encode($result, JSON_THROW_ON_ERROR), "\n";
