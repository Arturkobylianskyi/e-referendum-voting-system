package ereferendum.crypto;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;

/**
 * Shamir's (k, n) Secret Sharing over the 257-bit prime field GF(2^256 + 297)
 * for splitting and reconstructing 32-byte AES-256 keys.
 */
public final class ShamirSecretSharing {

    // Verified prime: 2^256 + 297 (> every unsigned 32-byte AES-256 key)
    static final BigInteger PRIME = BigInteger.ONE.shiftLeft(256).add(BigInteger.valueOf(297));

    private static final int SECRET_BYTES = 32;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private ShamirSecretSharing() {}

    public record Share(int index, BigInteger value) {
        public Share {
            if (index < 1) {
                throw new IllegalArgumentException("Share index must be at least 1");
            }
            if (value == null || value.signum() < 0 || value.compareTo(PRIME) >= 0) {
                throw new IllegalArgumentException("Share value must be in [0, PRIME)");
            }
        }
    }

    // Splits a 32-byte secret into totalShares shares with reconstruction threshold
    public static List<Share> split(byte[] secret32Bytes, int totalShares, int threshold) {
        if (secret32Bytes == null || secret32Bytes.length != SECRET_BYTES) {
            throw new IllegalArgumentException("Secret must be exactly 32 bytes");
        }
        if (threshold < 2 || totalShares < threshold) {
            throw new IllegalArgumentException("Requires threshold >= 2 and totalShares >= threshold");
        }

        BigInteger[] coeffs = new BigInteger[threshold];
        coeffs[0] = new BigInteger(1, secret32Bytes);
        for (int i = 1; i < threshold; i++) {
            coeffs[i] = randomNonZeroFieldElement();
        }

        List<Share> shares = new ArrayList<>(totalShares);
        for (int x = 1; x <= totalShares; x++) {
            BigInteger xBig = BigInteger.valueOf(x);
            BigInteger y = BigInteger.ZERO;
            for (int i = threshold - 1; i >= 0; i--) {
                y = y.multiply(xBig).add(coeffs[i]).mod(PRIME);
            }
            shares.add(new Share(x, y));
        }
        return shares;
    }

    // Reconstructs the 32-byte secret from at least threshold distinct shares using Lagrange interpolation at x = 0
    public static byte[] combine(List<Share> shares, int threshold) {
        if (threshold < 2) {
            throw new IllegalArgumentException("Threshold must be at least 2");
        }
        if (shares == null || shares.size() < threshold) {
            throw new IllegalArgumentException("At least " + threshold + " shares are required");
        }

        Set<Integer> seenIndices = new HashSet<>(shares.size());
        for (Share share : shares) {
            if (share == null) {
                throw new IllegalArgumentException("Share cannot be null");
            }
            if (!seenIndices.add(share.index())) {
                throw new IllegalArgumentException("Duplicate share index: " + share.index());
            }
        }

        List<Share> subset = shares.subList(0, threshold);
        BigInteger secret = BigInteger.ZERO;
        for (int i = 0; i < threshold; i++) {
            BigInteger xi = BigInteger.valueOf(subset.get(i).index());
            BigInteger yi = subset.get(i).value();
            BigInteger numerator = BigInteger.ONE;
            BigInteger denominator = BigInteger.ONE;

            for (int j = 0; j < threshold; j++) {
                if (i == j) {
                    continue;
                }
                BigInteger xj = BigInteger.valueOf(subset.get(j).index());
                numerator = numerator.multiply(xj.negate()).mod(PRIME);
                denominator = denominator.multiply(xi.subtract(xj)).mod(PRIME);
            }

            BigInteger lagrangeBasis = numerator.multiply(denominator.modInverse(PRIME)).mod(PRIME);
            secret = secret.add(yi.multiply(lagrangeBasis)).mod(PRIME);
        }

        if (secret.signum() < 0 || secret.bitLength() > 256) {
            throw new IllegalArgumentException("Reconstructed secret out of 256-bit range");
        }

        return toExact32Bytes(secret);
    }

    // Computes SHA-256 verification hash binding share index and canonical hex value to a referendum's Tally public key
    public static String computeShareHash(String tallyPublicKeyFingerprint, int shareIndex, BigInteger shareValue) {
        if (tallyPublicKeyFingerprint == null || tallyPublicKeyFingerprint.isBlank()) {
            throw new IllegalArgumentException("Tally public key fingerprint cannot be blank");
        }
        if (shareIndex < 1) {
            throw new IllegalArgumentException("Share index must be at least 1");
        }
        if (shareValue == null || shareValue.signum() < 0 || shareValue.compareTo(PRIME) >= 0) {
            throw new IllegalArgumentException("Share value must be in [0, PRIME)");
        }

        String payload = tallyPublicKeyFingerprint + ":" + shareIndex + ":" + shareValue.toString(16);
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(payload.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    // Constant-time verification of a candidate share against its stored SHA-256 hash
    public static boolean verifyShareHash(
            String expectedHash,
            String tallyPublicKeyFingerprint,
            int shareIndex,
            BigInteger shareValue
    ) {
        if (expectedHash == null || expectedHash.isBlank()) {
            return false;
        }
        String computed = computeShareHash(tallyPublicKeyFingerprint, shareIndex, shareValue);
        return MessageDigest.isEqual(
                computed.getBytes(StandardCharsets.UTF_8),
                expectedHash.getBytes(StandardCharsets.UTF_8)
        );
    }

    // Parses an unsigned hex share string and validates it lies in [0, PRIME)
    public static BigInteger parseShareValue(String hex) {
        if (hex == null) {
            throw new IllegalArgumentException("Share value cannot be blank");
        }
        String trimmed = hex.trim();
        if (trimmed.isEmpty() || !trimmed.matches("^[0-9a-fA-F]+$")) {
            throw new IllegalArgumentException("Share value must be a valid hexadecimal number");
        }
        BigInteger value = new BigInteger(trimmed, 16);
        if (value.signum() < 0 || value.compareTo(PRIME) >= 0) {
            throw new IllegalArgumentException("Share value out of field range");
        }
        return value;
    }

    private static BigInteger randomNonZeroFieldElement() {
        BigInteger candidate;
        do {
            candidate = new BigInteger(PRIME.bitLength(), SECURE_RANDOM);
        } while (candidate.signum() <= 0 || candidate.compareTo(PRIME) >= 0);
        return candidate;
    }

    private static byte[] toExact32Bytes(BigInteger value) {
        byte[] raw = value.toByteArray();
        byte[] result = new byte[SECRET_BYTES];
        if (raw.length == SECRET_BYTES + 1 && raw[0] == 0) {
            System.arraycopy(raw, 1, result, 0, SECRET_BYTES);
        } else if (raw.length <= SECRET_BYTES) {
            System.arraycopy(raw, 0, result, SECRET_BYTES - raw.length, raw.length);
        } else {
            throw new IllegalArgumentException("Reconstructed secret exceeds 32 bytes");
        }
        return result;
    }
}
