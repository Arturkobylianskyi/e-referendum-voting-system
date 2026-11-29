package ereferendum.config;

import ereferendum.crypto.RsaKeys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.nio.file.Path;

/**
 * Loads or generates the persistent RSA key pair for the Tallying Authority.
 * ElectionAdmin RSA key pairs are generated per referendum and stored with each referendum.
 */
@Configuration
public class CryptoConfig {

    @Bean("tallyRsaKeys")
    public RsaKeys tallyRsaKeys(@Value("${ereferendum.keys.dir:./keys}") String keysDir) {
        return RsaKeys.loadOrGenerate(Path.of(keysDir), "tally");
    }
}