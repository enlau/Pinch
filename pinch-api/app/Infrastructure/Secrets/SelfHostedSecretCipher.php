<?php

declare(strict_types=1);

namespace App\Infrastructure\Secrets;

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use JsonException;
use LogicException;
use SensitiveParameter;

/**
 * Reads a versioned key ring from the application's private storage directory.
 * Key material is never placed in the cached Laravel configuration.
 */
final readonly class SelfHostedSecretCipher implements SecretCipher
{
    private EnvelopeSecretCipher $cipher;

    public function __construct(string $keyFile, string $activeKeyVersion)
    {
        $privateDirectory = realpath(storage_path('app/private'));
        $resolvedFile = realpath($keyFile);
        if ($privateDirectory === false || $resolvedFile === false
            || ! str_starts_with($resolvedFile, $privateDirectory.DIRECTORY_SEPARATOR)
            || ! is_file($resolvedFile) || ! is_readable($resolvedFile)) {
            throw new LogicException('A readable private vault key file is required.');
        }

        $permissions = fileperms($resolvedFile);
        if ($permissions === false || ($permissions & 0077) !== 0) {
            throw new LogicException('The private vault key file must be accessible only to its owner.');
        }

        $contents = file_get_contents($resolvedFile);
        if ($contents === false) {
            throw new LogicException('The private vault key file could not be read.');
        }

        try {
            $decoded = json_decode($contents, true, 8, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new LogicException('The private vault key ring is invalid.');
        }

        if (! is_array($decoded)) {
            throw new LogicException('The private vault key ring is invalid.');
        }

        $keys = [];
        foreach ($decoded as $version => $key) {
            if (! is_string($version) || $version === '' || ! is_string($key)) {
                throw new LogicException('The private vault key ring is invalid.');
            }

            $keys[$version] = $key;
        }

        $this->cipher = new EnvelopeSecretCipher($keys, $activeKeyVersion);
    }

    public function encrypt(#[SensitiveParameter] string $plaintext, SecretContext $context): EncryptedSecret
    {
        return $this->cipher->encrypt($plaintext, $context);
    }

    public function decrypt(EncryptedSecret $secret, SecretContext $context): string
    {
        return $this->cipher->decrypt($secret, $context);
    }
}
