package ereferendum.crypto;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * AES-256-GCM envelope encryption for per-referendum Tally RSA private keys,
 * binding ciphertext integrity to the referendum's Tally public key fingerprint via AAD.
 */
public final class AesGcmCrypto {

    public static final int AES_KEY_BYTES = 32;
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final int TAG_BYTES = TAG_BITS / 8;
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String AAD_PREFIX = "ereferendum-tally-key:";

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private AesGcmCrypto() {}

    public static byte[] generateKey() {
        byte[] key = new byte[AES_KEY_BYTES];
        SECURE_RANDOM.nextBytes(key);
        return key;
    }

    public static byte[] tallyKeyAad(String tallyPublicKeyFingerprint) {
        if (tallyPublicKeyFingerprint == null || tallyPublicKeyFingerprint.isBlank()) {
            throw new IllegalArgumentException("Tally public key fingerprint cannot be blank");
        }
        return (AAD_PREFIX + tallyPublicKeyFingerprint).getBytes(StandardCharsets.UTF_8);
    }

    // Encrypts UTF-8 plaintext with AES-256-GCM and returns Base64(iv || ciphertextWithTag)
    public static String encrypt(String plaintext, byte[] aesKey, byte[] aad) {
        if (plaintext == null || plaintext.isEmpty()) {
            throw new IllegalArgumentException("Plaintext cannot be empty");
        }
        validateKeyAndAad(aesKey, aad);

        byte[] iv = new byte[IV_BYTES];
        SECURE_RANDOM.nextBytes(iv);

        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(aesKey, "AES"), new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(aad);
            byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));

            byte[] combined = new byte[IV_BYTES + ciphertext.length];
            System.arraycopy(iv, 0, combined, 0, IV_BYTES);
            System.arraycopy(ciphertext, 0, combined, IV_BYTES, ciphertext.length);
            return Base64.getEncoder().encodeToString(combined);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Failed to encrypt with AES-256-GCM", e);
        }
    }

    // Validates Base64 and minimum length, verifies GCM tag with AAD, and returns decrypted UTF-8 string
    public static String decrypt(String encodedCiphertext, byte[] aesKey, byte[] aad) {
        if (encodedCiphertext == null || encodedCiphertext.isBlank()) {
            throw new IllegalArgumentException("Encrypted ciphertext cannot be blank");
        }
        validateKeyAndAad(aesKey, aad);

        byte[] decoded;
        try {
            decoded = Base64.getDecoder().decode(encodedCiphertext);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid Base64 ciphertext", e);
        }

        if (decoded.length <= IV_BYTES + TAG_BYTES) {
            throw new IllegalArgumentException("Ciphertext is too short");
        }

        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(
                    Cipher.DECRYPT_MODE,
                    new SecretKeySpec(aesKey, "AES"),
                    new GCMParameterSpec(TAG_BITS, decoded, 0, IV_BYTES)
            );
            cipher.updateAAD(aad);
            byte[] plaintext = cipher.doFinal(decoded, IV_BYTES, decoded.length - IV_BYTES);
            return new String(plaintext, StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            throw new IllegalArgumentException("Failed to decrypt AES-256-GCM ciphertext", e);
        }
    }

    private static void validateKeyAndAad(byte[] aesKey, byte[] aad) {
        if (aesKey == null || aesKey.length != AES_KEY_BYTES) {
            throw new IllegalArgumentException("AES key must be exactly 32 bytes");
        }
        if (aad == null) {
            throw new IllegalArgumentException("AAD cannot be null");
        }
    }
}
