<?php

declare(strict_types=1);

use App\Data\EncryptedSecret;
use App\Data\SecretContext;
use App\Infrastructure\Secrets\EnvelopeSecretCipher;
use Illuminate\Contracts\Encryption\DecryptException;

it('round trips secrets with randomized authenticated envelopes', function (string $value): void {
    $cipher = new EnvelopeSecretCipher(['v1' => base64_encode(str_repeat('a', 32))], 'v1');
    $context = new SecretContext('workspace', 'environment', 'variable');

    $first = $cipher->encrypt($value, $context);
    $second = $cipher->encrypt($value, $context);

    expect($cipher->decrypt($first, $context))->toBe($value)
        ->and($first->ciphertext)->not->toBe($second->ciphertext);
})->with(['secret', '', 'unicode ✓']);

it('rejects moving ciphertext between tenant contexts', function (SecretContext $other): void {
    $cipher = new EnvelopeSecretCipher(['v1' => base64_encode(str_repeat('a', 32))], 'v1');
    $encrypted = $cipher->encrypt('secret', new SecretContext('workspace', 'environment', 'variable'));

    expect(fn () => $cipher->decrypt($encrypted, $other))->toThrow(DecryptException::class);
})->with([
    'workspace' => new SecretContext('other', 'environment', 'variable'),
    'environment' => new SecretContext('workspace', 'other', 'variable'),
    'variable' => new SecretContext('workspace', 'environment', 'other'),
]);

it('rejects ciphertext tampering', function (string $part): void {
    $cipher = new EnvelopeSecretCipher(['v1' => base64_encode(str_repeat('a', 32))], 'v1');
    $context = new SecretContext('workspace', 'environment', 'variable');
    $encrypted = $cipher->encrypt('secret', $context);
    $envelope = json_decode($encrypted->ciphertext, true, flags: JSON_THROW_ON_ERROR);
    $bytes = base64_decode($envelope[$part]);
    $bytes[30] = chr(ord($bytes[30]) ^ 1);
    $envelope[$part] = base64_encode($bytes);
    $tampered = new EncryptedSecret(json_encode($envelope, JSON_THROW_ON_ERROR), 'v1');

    expect(fn () => $cipher->decrypt($tampered, $context))->toThrow(DecryptException::class);
})->with(['payload', 'wrapped_key']);

it('decrypts retained key versions after changing the active version', function (): void {
    $oldKey = base64_encode(str_repeat('a', 32));
    $newKey = base64_encode(str_repeat('b', 32));
    $context = new SecretContext('workspace', 'environment', 'variable');
    $encrypted = (new EnvelopeSecretCipher(['v1' => $oldKey], 'v1'))->encrypt('secret', $context);
    $rotated = new EnvelopeSecretCipher(['v1' => $oldKey, 'v2' => $newKey], 'v2');

    expect($rotated->decrypt($encrypted, $context))->toBe('secret')
        ->and($rotated->encrypt('next', $context)->keyVersion)->toBe('v2');
});

it('rejects missing and malformed keys', function (): void {
    expect(fn () => new EnvelopeSecretCipher(['v1' => 'invalid'], 'v1'))->toThrow(InvalidArgumentException::class);
});

it('rejects malformed envelopes without exposing their contents', function (): void {
    $cipher = new EnvelopeSecretCipher(['v1' => base64_encode(str_repeat('a', 32))], 'v1');

    expect(fn () => $cipher->decrypt(new EncryptedSecret('sensitive malformed input', 'v1'), new SecretContext('w', 'e', 'v')))
        ->toThrow(DecryptException::class, 'The vault value could not be authenticated.');
});
