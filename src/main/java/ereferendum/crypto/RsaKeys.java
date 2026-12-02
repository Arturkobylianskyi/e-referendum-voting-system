package ereferendum.crypto;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.HexFormat;

/**
 * Holder for a 2048-bit RSA key pair with PEM encoding/decoding helpers.
 */
public record RsaKeys(RSAPublicKey publicKey, RSAPrivateKey privateKey) {

    private static final int KEY_SIZE = 2048;

    public static RsaKeys generate() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(KEY_SIZE);
            KeyPair pair = generator.generateKeyPair();
            return new RsaKeys((RSAPublicKey) pair.getPublic(), (RSAPrivateKey) pair.getPrivate());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("RSA is not available", e);
        }
    }

    // Returns X.509 SPKI public key as Base64
    public String publicKeyBase64() {
        return publicKeyBase64(publicKey);
    }

    public static String publicKeyBase64(RSAPublicKey key) {
        return Base64.getEncoder().encodeToString(key.getEncoded());
    }

    // Returns SHA-256 hex fingerprint of the X.509 SPKI public key
    public String publicKeyFingerprint() {
        return publicKeyFingerprint(publicKey);
    }

    public static String publicKeyFingerprint(RSAPublicKey key) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getEncoded());
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    public static RSAPublicKey publicKeyFromPem(String publicPem) {
        try {
            byte[] pubBytes = decodePem(publicPem);
            KeyFactory keyFactory = KeyFactory.getInstance("RSA");
            return (RSAPublicKey) keyFactory.generatePublic(new X509EncodedKeySpec(pubBytes));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("Failed to decode RSA public key from PEM", e);
        }
    }

    public static RSAPrivateKey privateKeyFromPem(String privatePem) {
        try {
            byte[] privBytes = decodePem(privatePem);
            KeyFactory keyFactory = KeyFactory.getInstance("RSA");
            return (RSAPrivateKey) keyFactory.generatePrivate(new PKCS8EncodedKeySpec(privBytes));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("Failed to decode RSA private key from PEM", e);
        }
    }

    private static String encodePem(String type, byte[] derBytes) {
        String base64 = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.UTF_8))
                .encodeToString(derBytes);
        return "-----BEGIN " + type + "-----\n" + base64 + "\n-----END " + type + "-----\n";
    }

    private static byte[] decodePem(String pem) {
        if (pem == null || pem.isBlank()) {
            throw new IllegalArgumentException("PEM content cannot be blank");
        }
        String cleaned = pem
                .replaceAll("-----BEGIN [A-Z ]+-----", "")
                .replaceAll("-----END [A-Z ]+-----", "")
                .replaceAll("\\s", "");
        return Base64.getDecoder().decode(cleaned);
    }

    public String publicKeyPem() {
        return encodePem("PUBLIC KEY", publicKey.getEncoded());
    }

    public String privateKeyPem() {
        return encodePem("PRIVATE KEY", privateKey.getEncoded());
    }
}
