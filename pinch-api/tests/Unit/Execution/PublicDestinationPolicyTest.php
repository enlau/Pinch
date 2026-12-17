<?php

declare(strict_types=1);

use App\Contracts\DnsResolver;
use App\Infrastructure\Network\PublicDestinationPolicy;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

uses(TestCase::class);

function destinationPolicy(array $addresses): PublicDestinationPolicy
{
    return new PublicDestinationPolicy(new class($addresses) implements DnsResolver
    {
        public function __construct(private array $addresses) {}

        public function resolve(string $hostname, int $deadlineNs): array
        {
            return $this->addresses;
        }
    });
}

it('rejects private reserved ambiguous and non HTTP destinations', function (string $url): void {
    $policy = destinationPolicy(['93.184.215.14']);
    expect(fn () => $policy->approve($policy->normalize($url), hrtime(true) + 1_000_000_000))->toThrow(ValidationException::class);
})->with([
    'http://127.0.0.1/', 'http://10.1.2.3/', 'http://172.31.0.1/', 'http://192.168.0.1/',
    'http://169.254.169.254/', 'http://100.64.0.1/', 'http://0.0.0.0/', 'http://198.18.0.1/',
    'http://192.0.2.1/', 'http://198.51.100.1/', 'http://203.0.113.1/', 'http://224.0.0.1/', 'http://255.255.255.255/',
    'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[fe80::1]/', 'http://[fc00::1]/',
    'http://[64:ff9b::7f00:1]/', 'http://[2002:7f00:1::]/', 'http://[2001:db8::1]/', 'http://[3fff::1]/',
    'http://2130706433/', 'http://0177.0.0.1/', 'http://0x7f000001/', 'http://127.1/',
    'http://localhost/', 'http://metadata.internal/', 'http://example.com:22/', 'file:///etc/passwd',
    'gopher://example.com/', 'https://user:password@example.com/', "https://example.com/\r\nx", 'http://example.com\\@127.0.0.1/',
    'http://[fe80::1%25en0]/', 'https://example.com/#fragment',
]);

it('rejects a mixed public and private DNS answer instead of selecting only the safe answer', function (): void {
    $policy = destinationPolicy(['93.184.215.14', '127.0.0.1']);
    expect(fn () => $policy->approve($policy->normalize('https://public.example/'), hrtime(true) + 1_000_000_000))->toThrow(ValidationException::class);
});

it('pins both approved A and AAAA results and retains the original TLS hostname', function (): void {
    $policy = destinationPolicy(['93.184.215.14', '2606:4700:4700::1111']);
    $uri = $policy->normalize('https://PUBLIC.EXAMPLE./path');
    $approved = $policy->approve($uri, hrtime(true) + 1_000_000_000);
    expect($uri->getHost())->toBe('public.example')
        ->and($approved->resolveEntries())->toBe(['public.example:443:93.184.215.14,[2606:4700:4700::1111]']);
});
