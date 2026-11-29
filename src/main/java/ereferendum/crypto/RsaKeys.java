package ereferendum.crypto;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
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

    // Returns SHA-256 hex fingerprint of the X.509 SPKI public key
    public String publicKeyFingerprint() {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(publicKey.getEncoded());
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

    private static RsaKeys loadFromPem(Path publicPath, Path privatePath) {
        try {
            String pubPem = Files.readString(publicPath, StandardCharsets.UTF_8);
            String privPem = Files.readString(privatePath, StandardCharsets.UTF_8);
            RSAPublicKey publicKey = publicKeyFromPem(pubPem);
            RSAPrivateKey privateKey = privateKeyFromPem(privPem);
            if (!publicKey.getModulus().equals(privateKey.getModulus())) {
                throw new IllegalStateException("RSA public and private PEM files do not match");
            }
            return new RsaKeys(publicKey, privateKey);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load RSA keys from PEM files", e);
        }
    }

    private static void saveToPem(RsaKeys keys, Path directory, Path publicPath, Path privatePath) {
        try {
            Files.createDirectories(directory);
            Files.writeString(publicPath, keys.publicKeyPem(), StandardCharsets.UTF_8);
            if (privatePath.getFileSystem().supportedFileAttributeViews().contains("posix")) {
                Files.createFile(privatePath, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            }
            Files.writeString(privatePath, keys.privateKeyPem(), StandardCharsets.UTF_8);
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