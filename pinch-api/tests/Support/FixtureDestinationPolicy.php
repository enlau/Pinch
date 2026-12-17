<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Data\ApprovedDestination;
use App\Infrastructure\Network\PublicDestinationPolicy;
use Psr\Http\Message\UriInterface;

final class FixtureDestinationPolicy extends PublicDestinationPolicy
{
    public function approve(UriInterface $uri, int $deadlineNs): ApprovedDestination
    {
        if (! app()->environment('testing')) {
            throw new \LogicException('Fixture routing is test-only.');
        }
        $fixture = HttpFixture::instance();
        if (in_array($uri->getHost(), ['fixture.test', 'fixture-alt.test'], true)
            && in_array($uri->getPort(), [$fixture->httpPort, $fixture->httpsPort], true)) {
            return new ApprovedDestination($uri->getHost(), $uri->getPort(), ['127.0.0.1'], 123);
        }

        return parent::approve($uri, $deadlineNs);
    }
}
