package ereferendum.config;

import ereferendum.crypto.RsaKeys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.nio.file.Path;

/**
 * Loads or generates persistent RSA key pairs for the ElectionAdmin and Tallying Authority
 */
@Configuration
public class CryptoConfig {

    @Bean("adminRsaKeys")
    public RsaKeys adminRsaKeys(@Value("${ereferendum.keys.dir:./keys}") String keysDir) {
        return RsaKeys.loadOrGenerate(Path.of(keysDir), "admin");
    }

    @Bean("tallyRsaKeys")
    public RsaKeys tallyRsaKeys(@Value("${ereferendum.keys.dir:./keys}") String keysDir) {
        return RsaKeys.loadOrGenerate(Path.of(keysDir), "tally");
    }
}