package ereferendum.crypto;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/**
 * Holder for a 2048-bit RSA key pair with PEM persistence support,
 * providing direct access to BigInteger modulus and exponents.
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

    // Loads an existing RSA key pair from PEM files, or generates and persists a new one on first startup
    public static RsaKeys loadOrGenerate(Path directory, String keyName) {
        Path publicPath = directory.resolve(keyName + "-public.pem");
        Path privatePath = directory.resolve(keyName + "-private.pem");

        boolean pubExists = Files.exists(publicPath);
        boolean privExists = Files.exists(privatePath);

        if (pubExists && privExists) {
            return loadFromPem(publicPath, privatePath);
        }
        if (pubExists || privExists) {
            throw new IllegalStateException("Incomplete RSA key pair for '" + keyName + "' in " + directory);
        }

        RsaKeys generated = generate();
        saveToPem(generated, directory, publicPath, privatePath);
        return generated;
    }

    private static RsaKeys loadFromPem(Path publicPath, Path privatePath) {
        try {
            byte[] pubBytes = decodePem(Files.readString(publicPath, StandardCharsets.UTF_8));
            byte[] privBytes = decodePem(Files.readString(privatePath, StandardCharsets.UTF_8));

            KeyFactory keyFactory = KeyFactory.getInstance("RSA");
            RSAPublicKey publicKey = (RSAPublicKey) keyFactory.generatePublic(new X509EncodedKeySpec(pubBytes));
            RSAPrivateKey privateKey = (RSAPrivateKey) keyFactory.generatePrivate(new PKCS8EncodedKeySpec(privBytes));
            return new RsaKeys(publicKey, privateKey);
        } catch (IOException | GeneralSecurityException e) {
            throw new IllegalStateException("Failed to load RSA keys from PEM files", e);
        }
    }

    private static void saveToPem(RsaKeys keys, Path directory, Path publicPath, Path privatePath) {
        try {
            Files.createDirectories(directory);
            Files.writeString(publicPath, encodePem("PUBLIC KEY", keys.publicKey().getEncoded()), StandardCharsets.UTF_8);
            Files.writeString(privatePath, encodePem("PRIVATE KEY", keys.privateKey().getEncoded()), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to persist RSA keys to PEM files", e);
        }
    }

    private static String encodePem(String type, byte[] derBytes) {
        String base64 = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.UTF_8))
                .encodeToString(derBytes);
        return "-----BEGIN " + type + "-----\n" + base64 + "\n-----END " + type + "-----\n";
    }

    private static byte[] decodePem(String pem) {
        String cleaned = pem
                .replaceAll("-----BEGIN [A-Z ]+-----", "")
                .replaceAll("-----END [A-Z ]+-----", "")
                .replaceAll("\\s", "");
        return Base64.getDecoder().decode(cleaned);
    }

    public BigInteger modulusN() {
        return publicKey.getModulus();
    }

    public BigInteger publicExponentE() {
        return publicKey.getPublicExponent();
    }

    public BigInteger privateExponentD() {
        return privateKey.getPrivateExponent();
    }

    // Returns X.509 SPKI public key as Base64
    public String publicKeyBase64() {
        return Base64.getEncoder().encodeToString(publicKey.getEncoded());
    }
}