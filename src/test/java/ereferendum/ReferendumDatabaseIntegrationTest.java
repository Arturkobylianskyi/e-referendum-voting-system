package ereferendum;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.model.Block;
import ereferendum.model.Referendum;
import ereferendum.model.VoterAuthorization;
import ereferendum.repository.BlockRepository;
import ereferendum.repository.ReferendumRepository;
import ereferendum.repository.VoteAuthorizationRepository;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.math.BigInteger;
import java.nio.file.Path;
import java.security.interfaces.RSAPublicKey;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {
        "spring.jpa.hibernate.ddl-auto=create",
        "spring.datasource.username=test",
        "spring.datasource.password=test"
})
@Import(ReferendumDatabaseIntegrationTest.PostgresContainerConfig.class)
class ReferendumDatabaseIntegrationTest {

    @TestConfiguration(proxyBeanMethods = false)
    static class PostgresContainerConfig {
        @Bean
        @ServiceConnection
        PostgreSQLContainer postgresContainer() {
            return new PostgreSQLContainer("postgres:18");
        }
    }

    @TempDir
    static Path tempKeysDir;

    @DynamicPropertySource
    static void overrideKeyDir(DynamicPropertyRegistry registry) {
        registry.add("ereferendum.keys.dir", () -> tempKeysDir.toString());
    }

    @MockitoBean
    private JwtDecoder jwtDecoder;

    @Autowired
    private VotingBlockchain blockchain;

    @Autowired
    private ElectionAdmin admin;

    @Autowired
    private ReferendumRepository referendumRepository;

    @Autowired
    private BlockRepository blockRepository;

    @Autowired
    private VoteAuthorizationRepository authRepository;

    @Autowired
    @Qualifier("tallyRsaKeys")
    private RsaKeys tallyKeys;

    @BeforeEach
    void cleanDatabase() {
        blockRepository.deleteAllInBatch();
        authRepository.deleteAllInBatch();
        referendumRepository.deleteAll();
    }

    @Test
    void shouldFetchAllReferendumsOrderedWithAllowedAnswers() {
        Referendum first = blockchain.createReferendum("First", "Q1?", List.of("A", "B"));
        Referendum second = blockchain.createReferendum("Second", "Q2?", List.of("X", "Y", "Z"));

        List<Referendum> all = blockchain.getAllReferendums();

        assertEquals(2, all.size());
        assertEquals(first.getId(), all.get(0).getId());
        assertEquals(second.getId(), all.get(1).getId());
        assertTrue(first.getId() < second.getId());
        assertEquals(List.of("A", "B"), all.get(0).getAllowedAnswers());
        assertEquals(List.of("X", "Y", "Z"), all.get(1).getAllowedAnswers());
    }

    @Test
    void shouldPersist2048BitBigIntegersAndWipeAdminPrivateKeyOnClose() {
        Referendum ref = blockchain.createReferendum("Ref", "Question?", List.of("TAK", "NIE"));
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(ref.getId());

        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger mask = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
        BigInteger blindedMsg = BlindSignatureMath.blind(
                commitmentX, mask, adminKey.getPublicExponent(), adminKey.getModulus()
        );
        BigInteger blindSig = admin.authorizeAndSign(ref.getId(), "voter-1", blindedMsg);
        BigInteger cleanSig = BlindSignatureMath.unblind(blindSig, mask, adminKey.getModulus());
        assertTrue(cleanSig.bitLength() > 1900);

        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKeys.publicKey());
        int index = blockchain.submitBallot(ref.getId(), commitmentX, cleanSig, encryptedOpening);
        assertEquals(0, index);

        Block persisted = blockRepository.findByReferendumIdOrderByIndexAsc(ref.getId()).getFirst();
        assertEquals(commitmentX, persisted.getCommitmentX());
        assertEquals(cleanSig, persisted.getCleanSignature());

        Referendum openReloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertNotNull(openReloaded.getAdminPrivateKeyPem());
        assertEquals(tallyKeys.publicKeyFingerprint(), openReloaded.getTallyPublicKeyFingerprint());

        ReferendumDetailsResponse closed = blockchain.closePollsAndRevealAll(ref.getId());
        assertFalse(closed.pollsOpen());
        assertTrue(closed.chainValid());
        assertEquals(Map.of("TAK", 1, "NIE", 0), closed.results());
        assertEquals(0, closed.invalidBallots());

        Referendum closedReloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertFalse(closedReloaded.isPollsOpen());
        assertNull(closedReloaded.getAdminPrivateKeyPem());
        assertNotNull(closedReloaded.getAdminPublicKeyPem());
        assertTrue(blockchain.getReferendumDetails(ref.getId()).chainValid());
    }

    @Test
    void shouldEnforceUniqueConstraintsOnAuthorizationsAndBallots() {
        Referendum ref = blockchain.createReferendum("Ref", "Question?", List.of("TAK", "NIE"));

        authRepository.saveAndFlush(new VoterAuthorization(ref, "voter-dup"));
        assertThrows(DataIntegrityViolationException.class,
                () -> authRepository.saveAndFlush(new VoterAuthorization(ref, "voter-dup")));

        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", VoteCommitment.generateSalt());
        Block first = new Block(ref, 0, commitmentX, BigInteger.valueOf(12345), "c2VhbGVk", "0000000000000000");
        blockRepository.saveAndFlush(first);

        Block duplicateCommitment = new Block(
                ref, 1, commitmentX, BigInteger.valueOf(67890), "c2VhbGVkMg==", first.getCurrentHash()
        );
        assertThrows(DataIntegrityViolationException.class,
                () -> blockRepository.saveAndFlush(duplicateCommitment));
    }

    @Test
    void shouldAllowOnlyOneSuccessUnderConcurrentDuplicateAuthorizationAndBallotSubmission() throws Exception {
        Referendum ref = blockchain.createReferendum("Race Ref", "Question?", List.of("TAK", "NIE"));
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(ref.getId());

        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger mask = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
        BigInteger blindedMsg = BlindSignatureMath.blind(
                commitmentX, mask, adminKey.getPublicExponent(), adminKey.getModulus()
        );

        int threads = 6;
        List<BigInteger> issuedBlindSigs = runConcurrently(threads,
                () -> admin.authorizeAndSign(ref.getId(), "race-voter", blindedMsg));

        assertEquals(1, issuedBlindSigs.size());
        assertEquals(1, authRepository.count());

        BigInteger cleanSig = BlindSignatureMath.unblind(issuedBlindSigs.getFirst(), mask, adminKey.getModulus());
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKeys.publicKey());

        List<Integer> acceptedBlockIndices = runConcurrently(threads,
                () -> blockchain.submitBallot(ref.getId(), commitmentX, cleanSig, encryptedOpening));

        assertEquals(1, acceptedBlockIndices.size());
        assertEquals(0, acceptedBlockIndices.getFirst());
        assertEquals(1, blockRepository.findByReferendumIdOrderByIndexAsc(ref.getId()).size());
    }

    private <T> List<T> runConcurrently(int threads, Callable<T> action) throws Exception {
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<T>> futures = new ArrayList<>();

        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    assertTrue(start.await(5, TimeUnit.SECONDS));
                    return action.call();
                }));
            }
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            start.countDown();

            List<T> successes = new ArrayList<>();
            int expectedRejections = 0;
            for (Future<T> future : futures) {
                try {
                    successes.add(future.get(15, TimeUnit.SECONDS));
                } catch (Exception e) {
                    Throwable cause = e.getCause();
                    if (cause instanceof SecurityException || cause instanceof DataIntegrityViolationException) {
                        expectedRejections++;
                    } else {
                        throw e;
                    }
                }
            }
            assertEquals(threads - successes.size(), expectedRejections);
            return successes;
        }
    }
}
