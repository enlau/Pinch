<?php

declare(strict_types=1);

use App\Actions\Runner\ExecuteRunItem;
use App\Contracts\OutboundTransport;
use App\Data\ApprovedDestination;
use App\Data\TransferResult;
use App\Infrastructure\Http\GuzzleTransport;
use App\Infrastructure\Network\PublicDestinationPolicy;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\UriInterface;

require dirname(__DIR__, 3).'/vendor/autoload.php';
$app = require dirname(__DIR__, 3).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! $app->environment('testing') || config('database.default') !== 'pgsql_testing'
    || ! str_ends_with(config('database.connections.pgsql_testing.database'), '_testing')) {
    throw new RuntimeException('Runner fixtures require an isolated testing database.');
}
$input = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
config(['execution.allowed_ports' => [$input['port']], 'execution.origin_concurrency' => 4, 'runner.queue' => $input['queue'], 'queue.connections.runner.block_for' => null]);
$app->instance(PublicDestinationPolicy::class, new class($input['port']) extends PublicDestinationPolicy
{
    public function __construct(private readonly int $port) {}

    public function approve(UriInterface $uri, int $deadlineNs): ApprovedDestination
    {
        if ($uri->getHost() !== 'fixture.test' || $uri->getPort() !== $this->port) {
            throw new RuntimeException('Unexpected test destination.');
        }

        return new ApprovedDestination('fixture.test', $this->port, ['127.0.0.1'], 0);
    }
});
if ($input['crash_after_send'] ?? false) {
    $app->instance(OutboundTransport::class, new class implements OutboundTransport
    {
        public function send(RequestInterface $request, ApprovedDestination $destination, int $deadlineNs): TransferResult
        {
            $result = (new GuzzleTransport)->send($request, $destination, $deadlineNs);
            echo "SENT\n";
            flush();
            sleep(30);

            return $result;
        }
    });
}
if (isset($input['barrier'])) {
    $until = microtime(true) + 10;
    while (! file_exists($input['barrier']) && microtime(true) < $until) {
        usleep(1000);
    }
}
$queries = 0;
$databaseMs = 0.0;
DB::listen(function ($event) use (&$queries, &$databaseMs): void {
    $queries++;
    $databaseMs += $event->time;
});
$started = hrtime(true);
if (($input['mode'] ?? 'queue') === 'direct') {
    app(ExecuteRunItem::class)->handle($input['run_id'], $input['item_id']);
} else {
    Artisan::call('queue:work', ['connection' => 'runner', '--queue' => $input['queue'], '--once' => true, '--tries' => 3, '--timeout' => 45]);
}
$usage = getrusage();
echo json_encode(['duration_us' => (int) round((hrtime(true) - $started) / 1000), 'queries' => $queries, 'database_ms' => $databaseMs,
    'php_peak_bytes' => memory_get_peak_usage(true), 'rss_bytes' => ($usage['ru_maxrss'] ?? 0) * (PHP_OS_FAMILY === 'Darwin' ? 1 : 1024)], JSON_THROW_ON_ERROR);
