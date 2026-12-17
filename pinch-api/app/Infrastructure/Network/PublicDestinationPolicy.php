<?php

declare(strict_types=1);

namespace App\Infrastructure\Network;

use App\Contracts\DnsResolver;
use App\Data\ApprovedDestination;
use GuzzleHttp\Psr7\Uri;
use Illuminate\Validation\ValidationException;
use Psr\Http\Message\UriInterface;
use Symfony\Component\HttpFoundation\IpUtils;
use Throwable;

class PublicDestinationPolicy
{
    public function __construct(private readonly DnsResolver $resolver) {}

    public function normalize(string $url): UriInterface
    {
        if (strlen($url) > 8192 || preg_match('/[\x00-\x20\x7f\\\\]/', $url)) {
            $this->reject();
        }
        try {
            $uri = new Uri($url);
        } catch (Throwable) {
            $this->reject();
        }
        if (! in_array($uri->getScheme(), ['http', 'https'], true) || $uri->getUserInfo() !== '' || $uri->getFragment() !== '') {
            $this->reject();
        }
        $host = strtolower(rtrim(trim($uri->getHost(), '[]'), '.'));
        if (! filter_var($host, FILTER_VALIDATE_IP)) {
            if (function_exists('idn_to_ascii')) {
                $host = idn_to_ascii($host, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46) ?: '';
            }
            if (! str_contains($host, '.') || strlen($host) > 253
                || ! preg_match('/\A(?=.{1,253}\z)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*\z/', $host)
                || preg_match('/(?:^|\.)(localhost|local|internal|home|lan)\z/', $host)) {
                $this->reject();
            }
        }
        $port = $uri->getPort() ?? ($uri->getScheme() === 'https' ? 443 : 80);
        if (! in_array($port, config('execution.allowed_ports'), true)) {
            $this->reject();
        }

        return $uri->withHost(str_contains($host, ':') ? '['.$host.']' : $host);
    }

    public function approve(UriInterface $uri, int $deadlineNs): ApprovedDestination
    {
        $uri = $this->normalize((string) $uri);
        $host = trim($uri->getHost(), '[]');
        $started = hrtime(true);
        $addresses = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : $this->resolver->resolve($host, $deadlineNs);
        $duration = (int) round((hrtime(true) - $started) / 1000);
        if ($addresses === [] || count($addresses) > 64) {
            $this->reject();
        }
        foreach ($addresses as $address) {
            if (! $this->isPublicAddress($address)) {
                $this->reject();
            }
        }

        return new ApprovedDestination($host, $uri->getPort() ?? ($uri->getScheme() === 'https' ? 443 : 80), array_values(array_unique($addresses)), $duration);
    }

    protected function isPublicAddress(string $address): bool
    {
        if (! filter_var($address, FILTER_VALIDATE_IP)) {
            return false;
        }
        if (str_contains($address, ':')) {
            return IpUtils::checkIp($address, '2000::/3')
                && ! IpUtils::checkIp($address, ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20', '2620:4f:8000::/48']);
        }

        return ! IpUtils::checkIp($address, [
            '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
            '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
            '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24',
            '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
        ]);
    }

    private function reject(): never
    {
        throw ValidationException::withMessages(['request.url_template' => 'The destination is not permitted by the public HTTP policy.']);
    }
}
