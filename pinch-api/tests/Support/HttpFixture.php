<?php

declare(strict_types=1);

namespace Tests\Support;

use Symfony\Component\Process\Process;

final class HttpFixture
{
    private static ?self $instance = null;

    private Process $server;

    public readonly int $httpPort;

    public readonly int $httpsPort;

    public readonly string $certificate;

    private string $directory;

    private function __construct()
    {
        $this->directory = sys_get_temp_dir().'/pinch-http-'.bin2hex(random_bytes(8));
        mkdir($this->directory, 0700);
        $this->certificate = $this->directory.'/cert.pem';
        $key = $this->directory.'/key.pem';
        (new Process(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', $key, '-out', $this->certificate,
            '-days', '1', '-subj', '/CN=fixture.test', '-addext', 'subjectAltName=DNS:fixture.test,DNS:fixture-alt.test']))->mustRun();
        $this->server = new Process(['python3', dirname(__DIR__).'/Fixtures/HttpServer/server.py', $this->certificate, $key]);
        $this->server->setTimeout(null);
        $this->server->start();
        $this->server->waitUntil(fn (string $type, string $output): bool => str_contains($output, '"http"'));
        $ports = json_decode(trim($this->server->getOutput()), true, flags: JSON_THROW_ON_ERROR);
        $this->httpPort = $ports['http'];
        $this->httpsPort = $ports['https'];
        register_shutdown_function(function () use ($key): void {
            $this->server->stop(0);
            @unlink($this->certificate);
            @unlink($key);
            @rmdir($this->directory);
        });
    }

    public static function instance(): self
    {
        return self::$instance ??= new self;
    }

    public function url(string $path = '/echo', bool $tls = false, string $host = 'fixture.test'): string
    {
        return ($tls ? 'https' : 'http').'://'.$host.':'.($tls ? $this->httpsPort : $this->httpPort).$path;
    }
}
