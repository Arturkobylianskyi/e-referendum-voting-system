package ereferendum.crypto;

import java.math.BigInteger;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;

/**
 * Mathematical operations for RSA blind signature scheme
 * blinding factor generation, full-domain hashing, message blinding, blind signing, unblinding and verification
 */
public class BlindSignatureMath {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int COMMITMENT_BYTES = 32;

    private BlindSignatureMath() {}

    // Generates a uniformly random blinding factor 'b' in [2, N - 1] with gcd(b, N) == 1
    public static BigInteger generateBlindFactor(BigInteger modulusN) {
        while (true) {
            BigInteger b = new BigInteger(modulusN.bitLength(), SECURE_RANDOM);
            if (b.compareTo(BigInteger.ONE) > 0
                    && b.compareTo(modulusN) < 0
                    && b.gcd(modulusN).equals(BigInteger.ONE)) {
                return b;
            }
        }
    }

    // Expands a 256-bit commitment via MGF1-SHA256 to a deterministic Full-Domain Hash strictly < modulusN
    public static BigInteger fullDomainHash(BigInteger commitmentX, BigInteger modulusN) {
        if (commitmentX == null || commitmentX.signum() <= 0 || commitmentX.bitLength() > 256) {
            throw new IllegalArgumentException("Commitment must be a positive 256-bit integer");
        }
        if (modulusN == null || modulusN.bitLength() < 2) {
            throw new IllegalArgumentException("Modulus must be at least 2 bits");
        }

        byte[] seed = toFixed32Bytes(commitmentX);
        int targetBits = modulusN.bitLength() - 1;
        int maskLen = (targetBits + 7) / 8;
        byte[] mask = mgf1Sha256(seed, maskLen);

        int excessBits = maskLen * 8 - targetBits;
        mask[0] &= (byte) (0xFF >>> excessBits);
        return new BigInteger(1, mask);
    }

    private static byte[] toFixed32Bytes(BigInteger value) {
        byte[] raw = value.toByteArray();
        byte[] fixed = new byte[COMMITMENT_BYTES];
        if (raw.length > COMMITMENT_BYTES) {
            System.arraycopy(raw, raw.length - COMMITMENT_BYTES, fixed, 0, COMMITMENT_BYTES);
        } else {
            System.arraycopy(raw, 0, fixed, COMMITMENT_BYTES - raw.length, raw.length);
        }
        return fixed;
    }

    private static byte[] mgf1Sha256(byte[] seed, int maskLen) {
        try {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            byte[] output = new byte[maskLen];
            byte[] counterBytes = new byte[4];
            int offset = 0;
            for (int counter = 0; offset < maskLen; counter++) {
                counterBytes[0] = (byte) (counter >>> 24);
                counterBytes[1] = (byte) (counter >>> 16);
                counterBytes[2] = (byte) (counter >>> 8);
                counterBytes[3] = (byte) counter;
                sha256.update(seed);
                sha256.update(counterBytes);
                byte[] digest = sha256.digest();
                int copyLen = Math.min(digest.length, maskLen - offset);
                System.arraycopy(digest, 0, output, offset, copyLen);
                offset += copyLen;
            }
            return output;
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm is not available", e);
        }
    }

    // Voter: Blinds FDH(commitmentX) using the Administrator's public key (e, N): (FDH(x) * (b ^ e)) mod N
    public static BigInteger blind(BigInteger commitmentX, BigInteger blindingFactorB, BigInteger pubExponentE, BigInteger modulusN) {
        BigInteger hashedCommitment = fullDomainHash(commitmentX, modulusN);
        BigInteger mask = blindingFactorB.modPow(pubExponentE, modulusN);
        return hashedCommitment.multiply(mask).mod(modulusN);
    }

    // Administrator: Signs the blinded message using the private exponent 'd': (blindedMsg ^ d) mod N
    public static BigInteger blindSign(BigInteger blindedMsg, BigInteger privExponentD, BigInteger modulusN) {
        return blindedMsg.modPow(privExponentD, modulusN);
    }

    // Voter: Removes the blinding factor 'b' to obtain a valid RSA signature on FDH(commitmentX): (blindSig * b^-1) mod N
    public static BigInteger unblind(BigInteger blindSig, BigInteger blindingFactorB, BigInteger modulusN) {
        BigInteger bInverse = blindingFactorB.modInverse(modulusN);
        return blindSig.multiply(bInverse).mod(modulusN);
    }

    // Blockchain: Verifies that the unblinded RSA signature matches FDH(commitmentX)
    public static boolean verifySignature(BigInteger commitmentX, BigInteger cleanSignature, BigInteger pubExponentE, BigInteger modulusN) {
        BigInteger expectedHash = fullDomainHash(commitmentX, modulusN);
        BigInteger recoveredHash = cleanSignature.modPow(pubExponentE, modulusN);
        return recoveredHash.equals(expectedHash);
    }

}
