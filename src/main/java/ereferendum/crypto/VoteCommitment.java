package ereferendum.crypto;

import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.MGF1ParameterSpec;
import java.util.Base64;
import java.util.HexFormat;

/**
 * Cryptographic utility for creating and verifying salted SHA-256 vote commitments,
 * as well as RSA-OAEP (SHA-256) encryption and decryption of the commitment opening payload
 */
public class VoteCommitment {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    // Matches browser Web Crypto API: { name: "RSA-OAEP", hash: "SHA-256" } (SHA-256 for both hash and MGF1)
    private static final String OAEP_TRANSFORMATION = "RSA/ECB/OAEPPadding";
    private static final OAEPParameterSpec OAEP_PARAMS = new OAEPParameterSpec(
            "SHA-256",
            "MGF1",
            MGF1ParameterSpec.SHA256,
            PSource.PSpecified.DEFAULT
    );

    private VoteCommitment() {}

    public static String generateSalt() {
        byte[] randomBytes = new byte[32];
        SECURE_RANDOM.nextBytes(randomBytes);
        return HexFormat.of().formatHex(randomBytes);
    }

    // Computes a SHA-256 commitment hash from the given vote and random salt
    public static BigInteger createCommitment(String vote, String salt) {
        String payload = formatPayload(vote, salt);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashByte = digest.digest(payload.getBytes(StandardCharsets.UTF_8));
            return new BigInteger(1, hashByte);
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 algorithm is not available", e);
        }
    }

    // Verifies whether the revealed vote and salt match the original SHA-256 commitment
    public static boolean verifyCommitment(BigInteger originalCommitment, String revealedVote, String revealedSalt) {
        BigInteger recomputed = createCommitment(revealedVote, revealedSalt);
        return originalCommitment.equals(recomputed);
    }

    // Encrypts "vote:salt" with the Tally RSA public key using RSA-OAEP (SHA-256) and returns Base64
    public static String encryptOpening(String vote, String salt, PublicKey tallyPublicKey) {
        if (tallyPublicKey == null) {
            throw new IllegalArgumentException("Tally public key cannot be null");
        }
        String payload = formatPayload(vote, salt);
        try {
            Cipher cipher = Cipher.getInstance(OAEP_TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, tallyPublicKey, OAEP_PARAMS);
            byte[] encrypted = cipher.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(encrypted);
        } catch (GeneralSecurityException e) {
            throw new IllegalArgumentException("Failed to encrypt opening", e);
        }
    }

    // Decrypts a Base64 RSA-OAEP ciphertext back into "vote:salt"
    public static String decryptOpening(String encryptedOpeningBase64, PrivateKey tallyPrivateKey) {
        if (encryptedOpeningBase64 == null || encryptedOpeningBase64.isBlank()) {
            throw new IllegalArgumentException("Encrypted opening cannot be blank");
        }
        if (tallyPrivateKey == null) {
            throw new IllegalArgumentException("Tally private key cannot be null");
        }
        try {
            byte[] encrypted = Base64.getDecoder().decode(encryptedOpeningBase64);
            Cipher cipher = Cipher.getInstance(OAEP_TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, tallyPrivateKey, OAEP_PARAMS);
            byte[] decrypted = cipher.doFinal(encrypted);
            return new String(decrypted, StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalArgumentException("Failed to decrypt opening", e);
        }
    }

    private static String formatPayload(String vote, String salt) {
        if (vote == null || vote.isBlank() || salt == null || salt.isBlank()) {
            throw new IllegalArgumentException("vote and salt can't be blank");
        }
        return vote.trim() + ":" + salt.trim();
    }
}