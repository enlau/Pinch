<?php

declare(strict_types=1);

namespace App\Infrastructure\Secrets;

use App\Contracts\SecretCipher;
use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use Illuminate\Contracts\Encryption\DecryptException;
use InvalidArgumentException;
use SensitiveParameter;
use Throwable;

/** Local/testing adapter. A production SecretCipher must use a managed key provider. */
final readonly class EnvelopeSecretCipher implements SecretCipher
{
    /** @param array<string, string> $keys Base64-encoded wrapping keys indexed by version. */
    public function __construct(
        #[SensitiveParameter] private array $keys,
        private string $activeKeyVersion,
    ) {
        $this->key($activeKeyVersion);
    }

    public function encrypt(#[SensitiveParameter] string $plaintext, SecretContext $context): EncryptedSecret
    {
        $dataKey = random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES);
        $aad = $context->authenticatedData($this->activeKeyVersion);

        try {
            $envelope = json_encode([
                'version' => 1,
                'wrapped_key' => $this->seal($dataKey, $aad.':key', $this->key($this->activeKeyVersion)),
                'payload' => $this->seal($plaintext, $aad.':value', $dataKey),
            ], JSON_THROW_ON_ERROR);

            return new EncryptedSecret($envelope, $this->activeKeyVersion);
        } finally {
            sodium_memzero($dataKey);
        }
    }

    public function decrypt(EncryptedSecret $secret, SecretContext $context): string
    {
        $dataKey = null;

        try {
            $envelope = json_decode($secret->ciphertext, true, 8, JSON_THROW_ON_ERROR);
            if (! is_array($envelope) || ($envelope['version'] ?? null) !== 1
                || ! is_string($envelope['wrapped_key'] ?? null) || ! is_string($envelope['payload'] ?? null)) {
                throw new DecryptException('Invalid vault envelope.');
            }

            $aad = $context->authenticatedData($secret->keyVersion);
            $dataKey = $this->open($envelope['wrapped_key'], $aad.':key', $this->key($secret->keyVersion));

            return $this->open($envelope['payload'], $aad.':value', $dataKey);
        } catch (Throwable) {
            throw new DecryptException('The vault value could not be authenticated.');
        } finally {
            if (is_string($dataKey)) {
                sodium_memzero($dataKey);
            }
        }
    }

    private function key(string $version): string
    {
        $key = base64_decode($this->keys[$version] ?? '', true);
        if ($key === false || strlen($key) !== SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_KEYBYTES) {
            throw new InvalidArgumentException('A valid 32-byte vault wrapping key is required.');
        }

        return $key;
    }

    private function seal(#[SensitiveParameter] string $value, string $aad, #[SensitiveParameter] string $key): string
    {
        $nonce = random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);

        return base64_encode($nonce.sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($value, $aad, $nonce, $key));
    }

    private function open(string $encoded, string $aad, #[SensitiveParameter] string $key): string
    {
        $bytes = base64_decode($encoded, true);
        $nonceLength = SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
        if ($bytes === false || strlen($bytes) < $nonceLength + SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES) {
            throw new DecryptException('Invalid vault payload.');
        }

        $value = sodium_crypto_aead_xchacha20poly1305_ietf_decrypt(substr($bytes, $nonceLength), $aad, substr($bytes, 0, $nonceLength), $key);
        if ($value === false) {
            throw new DecryptException('Invalid vault authentication tag.');
        }

        return $value;
    }
}
