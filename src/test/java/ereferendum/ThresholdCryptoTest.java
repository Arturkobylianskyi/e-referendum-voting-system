package ereferendum;

import ereferendum.crypto.AesGcmCrypto;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.ShamirSecretSharing;
import org.junit.jupiter.api.Test;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ThresholdCryptoTest {

    @Test
    void shouldReconstructExactKeyFromEvery2Of3SharePair() {
        byte[] secret = AesGcmCrypto.generateKey();
        List<ShamirSecretSharing.Share> shares = ShamirSecretSharing.split(secret, 3, 2);

        assertEquals(3, shares.size());
        assertArrayEquals(secret, ShamirSecretSharing.combine(List.of(shares.get(0), shares.get(1)), 2));
        assertArrayEquals(secret, ShamirSecretSharing.combine(List.of(shares.get(0), shares.get(2)), 2));
        assertArrayEquals(secret, ShamirSecretSharing.combine(List.of(shares.get(1), shares.get(2)), 2));
        assertArrayEquals(secret, ShamirSecretSharing.combine(List.of(shares.get(2), shares.get(0)), 2));
    }

    @Test
    void shouldPreserveEdgeCaseKeysWithLeadingZerosAndMaxBytes() {
        byte[] leadingZeros = new byte[32];
        leadingZeros[2] = 0x01;
        leadingZeros[31] = (byte) 0xAB;

        byte[] allZeros = new byte[32];

        byte[] maxKey = new byte[32];
        Arrays.fill(maxKey, (byte) 0xFF);

        for (byte[] key : List.of(leadingZeros, allZeros, maxKey)) {
            List<ShamirSecretSharing.Share> shares = ShamirSecretSharing.split(key, 3, 2);
            assertArrayEquals(key, ShamirSecretSharing.combine(List.of(shares.get(0), shares.get(1)), 2));
            assertArrayEquals(key, ShamirSecretSharing.combine(List.of(shares.get(0), shares.get(2)), 2));
            assertArrayEquals(key, ShamirSecretSharing.combine(List.of(shares.get(1), shares.get(2)), 2));
        }
    }

    @Test
    void shouldRejectFewerThanThresholdSharesOrDuplicateShareIndex() {
        byte[] secret = AesGcmCrypto.generateKey();
        List<ShamirSecretSharing.Share> shares = ShamirSecretSharing.split(secret, 3, 2);

        assertThrows(IllegalArgumentException.class,
                () -> ShamirSecretSharing.combine(List.of(shares.get(0)), 2));
        assertThrows(IllegalArgumentException.class,
                () -> ShamirSecretSharing.combine(List.of(shares.get(0), shares.get(0)), 2));
        assertThrows(IllegalArgumentException.class,
                () -> ShamirSecretSharing.combine(
                        List.of(shares.get(0), new ShamirSecretSharing.Share(1, BigInteger.ONE)), 2
                ));
    }

    @Test
    void shouldFailAesGcmDecryptWhenReconstructedFromTamperedShare() {
        RsaKeys tallyKeys = RsaKeys.generate();
        byte[] secret = AesGcmCrypto.generateKey();
        byte[] aad = AesGcmCrypto.tallyKeyAad(tallyKeys.publicKeyFingerprint());
        String encrypted = AesGcmCrypto.encrypt(tallyKeys.privateKeyPem(), secret, aad);

        List<ShamirSecretSharing.Share> shares = ShamirSecretSharing.split(secret, 3, 2);
        ShamirSecretSharing.Share tamperedSecond = new ShamirSecretSharing.Share(
                shares.get(1).index(),
                shares.get(1).value().xor(BigInteger.ONE)
        );

        assertThrows(IllegalArgumentException.class, () -> {
            byte[] wrongKey = ShamirSecretSharing.combine(List.of(shares.get(0), tamperedSecond), 2);
            AesGcmCrypto.decrypt(encrypted, wrongKey, aad);
        });
    }

    @Test
    void shouldRoundTripRsaPrivateKeyPemWithAesGcmAndRejectTampering() {
        RsaKeys tallyKeys = RsaKeys.generate();
        String originalPem = tallyKeys.privateKeyPem();
        byte[] key = AesGcmCrypto.generateKey();
        byte[] aad = AesGcmCrypto.tallyKeyAad(tallyKeys.publicKeyFingerprint());

        String encrypted = AesGcmCrypto.encrypt(originalPem, key, aad);
        assertEquals(originalPem, AesGcmCrypto.decrypt(encrypted, key, aad));

        byte[] wrongKey = AesGcmCrypto.generateKey();
        assertThrows(IllegalArgumentException.class, () -> AesGcmCrypto.decrypt(encrypted, wrongKey, aad));

        byte[] raw = Base64.getDecoder().decode(encrypted);
        raw[raw.length - 1] ^= 0x01;
        String modifiedCiphertext = Base64.getEncoder().encodeToString(raw);
        assertThrows(IllegalArgumentException.class, () -> AesGcmCrypto.decrypt(modifiedCiphertext, key, aad));

        byte[] wrongAad = "ereferendum-tally-key:different-fingerprint".getBytes(StandardCharsets.UTF_8);
        assertThrows(IllegalArgumentException.class, () -> AesGcmCrypto.decrypt(encrypted, key, wrongAad));
    }

    @Test
    void shouldValidateShareParsingAndHashBinding() {
        BigInteger value = new BigInteger("abcdef123456", 16);
        assertEquals(value, ShamirSecretSharing.parseShareValue("  ABCDEF123456  "));
        assertThrows(IllegalArgumentException.class, () -> ShamirSecretSharing.parseShareValue(" "));
        assertThrows(IllegalArgumentException.class, () -> ShamirSecretSharing.parseShareValue("0x1234"));
        assertThrows(IllegalArgumentException.class, () -> ShamirSecretSharing.parseShareValue("not-hex"));
        assertThrows(IllegalArgumentException.class,
                () -> ShamirSecretSharing.parseShareValue(BigInteger.ONE.shiftLeft(256).add(BigInteger.valueOf(297)).toString(16)));

        String hash = ShamirSecretSharing.computeShareHash("fp-1", 1, value);
        assertEquals(64, hash.length());
        assertTrue(ShamirSecretSharing.verifyShareHash(hash, "fp-1", 1, value));
        assertFalse(ShamirSecretSharing.verifyShareHash(hash, "fp-2", 1, value));
        assertFalse(ShamirSecretSharing.verifyShareHash(hash, "fp-1", 2, value));
    }
}
