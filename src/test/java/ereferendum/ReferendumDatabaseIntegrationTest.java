package ereferendum;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.KeyShareClaimResponse;
import ereferendum.dto.KeyShareSubmitResponse;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.model.Block;
import ereferendum.model.CommissionKeyShare;
import ereferendum.model.Referendum;
import ereferendum.model.ReferendumStatus;
import ereferendum.model.VoterAuthorization;
import ereferendum.repository.BlockRepository;
import ereferendum.repository.CommissionKeyShareRepository;
import ereferendum.repository.ReferendumRepository;
import ereferendum.repository.VoteAuthorizationRepository;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.math.BigInteger;
import java.security.interfaces.RSAPublicKey;
import java.util.ArrayList;
import java.util.Collections;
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
    private CommissionKeyShareRepository shareRepository;

    @BeforeEach
    void cleanDatabase() {
        blockRepository.deleteAllInBatch();
        authRepository.deleteAllInBatch();
        shareRepository.deleteAllInBatch();
        referendumRepository.deleteAll();
    }

    private List<KeyShareClaimResponse> completeKeyCeremony(Long refId) {
        return List.of(
                blockchain.claimKeyShare(refId, "commission-1"),
                blockchain.claimKeyShare(refId, "commission-2"),
                blockchain.claimKeyShare(refId, "commission-3")
        );
    }

    private RSAPublicKey tallyPublicKey(Referendum ref) {
        return RsaKeys.publicKeyFromPem(ref.getTallyPublicKeyPem());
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
    void shouldPersistFullThresholdLifecycleAndWipeKeysInPostgres() {
        Referendum ref = blockchain.createReferendum("Ref", "Question?", List.of("TAK", "NIE"));
        assertEquals(ReferendumStatus.KEY_CEREMONY, ref.getStatus());

        List<KeyShareClaimResponse> shares = completeKeyCeremony(ref.getId());
        assertEquals(ReferendumStatus.OPEN, shares.get(2).status());

        List<CommissionKeyShare> openShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(ref.getId());
        assertEquals(3, openShares.size());
        assertTrue(openShares.stream().allMatch(s -> s.isClaimed() && s.getPendingShareValue() == null));

        RSAPublicKey adminKey = blockchain.getAdminPublicKey(ref.getId());
        RSAPublicKey tallyKey = tallyPublicKey(ref);

        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger mask = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
        BigInteger blindedMsg = BlindSignatureMath.blind(
                commitmentX, mask, adminKey.getPublicExponent(), adminKey.getModulus()
        );
        BigInteger blindSig = admin.authorizeAndSign(ref.getId(), "voter-1", blindedMsg);
        BigInteger cleanSig = BlindSignatureMath.unblind(blindSig, mask, adminKey.getModulus());
        assertTrue(cleanSig.bitLength() > 1900);

        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKey);
        int index = blockchain.submitBallot(ref.getId(), commitmentX, cleanSig, encryptedOpening);
        assertEquals(0, index);

        Block persisted = blockRepository.findByReferendumIdOrderByIndexAsc(ref.getId()).getFirst();
        assertEquals(commitmentX, persisted.getCommitmentX());
        assertEquals(cleanSig, persisted.getCleanSignature());

        Referendum openReloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertNotNull(openReloaded.getAdminPrivateKeyPem());
        assertNull(openReloaded.getRevealedTallyPrivateKeyPem());
        assertEquals(RsaKeys.publicKeyFingerprint(tallyKey), openReloaded.getTallyPublicKeyFingerprint());

        ReferendumDetailsResponse closed = blockchain.closePolls(ref.getId());
        assertEquals(ReferendumStatus.CLOSED, closed.status());
        assertFalse(closed.pollsOpen());
        assertTrue(closed.chainValid());
        assertNull(closed.revealedTallyPrivateKeyPem());
        assertEquals(Map.of("TAK", 0, "NIE", 0), closed.results());

        Referendum closedReloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertEquals(ReferendumStatus.CLOSED, closedReloaded.getStatus());
        assertNull(closedReloaded.getAdminPrivateKeyPem());
        assertNotNull(closedReloaded.getAdminPublicKeyPem());

        KeyShareSubmitResponse firstSubmit = blockchain.submitKeyShare(
                ref.getId(), "commission-1", shares.get(0).shareIndex(), shares.get(0).shareValue()
        );
        assertFalse(firstSubmit.tallied());
        assertEquals(ReferendumStatus.CLOSED, firstSubmit.status());

        KeyShareSubmitResponse secondSubmit = blockchain.submitKeyShare(
                ref.getId(), "commission-3", shares.get(2).shareIndex(), shares.get(2).shareValue()
        );
        assertTrue(secondSubmit.tallied());
        assertEquals(ReferendumStatus.TALLIED, secondSubmit.status());

        Referendum talliedReloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertEquals(ReferendumStatus.TALLIED, talliedReloaded.getStatus());
        assertNotNull(talliedReloaded.getRevealedTallyPrivateKeyPem());

        List<CommissionKeyShare> talliedShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(ref.getId());
        assertTrue(talliedShares.stream().allMatch(s -> s.getPendingShareValue() == null));
        assertTrue(talliedShares.stream().allMatch(s -> s.getSubmittedShareValue() == null));

        ReferendumDetailsResponse talliedDetails = blockchain.getReferendumDetails(ref.getId());
        assertTrue(talliedDetails.chainValid());
        assertEquals(Map.of("TAK", 1, "NIE", 0), talliedDetails.results());
        assertEquals(0, talliedDetails.invalidBallots());
        assertNotNull(talliedDetails.revealedTallyPrivateKeyPem());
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
    void shouldAllowOnlyOneSuccessUnderConcurrentDuplicateShareClaimBySameMember() throws Exception {
        Referendum ref = blockchain.createReferendum("Duplicate Claim Ref", "Question?", List.of("TAK", "NIE"));

        List<KeyShareClaimResponse> claimed = runConcurrently(6,
                () -> blockchain.claimKeyShare(ref.getId(), "commission-race"));

        assertEquals(1, claimed.size());
        assertEquals(1, claimed.getFirst().shareIndex());
        assertEquals(ReferendumStatus.KEY_CEREMONY, referendumRepository.findById(ref.getId()).orElseThrow().getStatus());
        long claimedRows = shareRepository.findByReferendumIdOrderByShareIndexAsc(ref.getId()).stream()
                .filter(CommissionKeyShare::isClaimed)
                .count();
        assertEquals(1, claimedRows);
    }

    @Test
    void shouldAssignDistinctShareIndicesAndOpenPollsUnderConcurrentDistinctClaims() throws Exception {
        Referendum ref = blockchain.createReferendum("Concurrent Claims Ref", "Question?", List.of("TAK", "NIE"));

        List<Callable<KeyShareClaimResponse>> claimActions = List.of(
                () -> blockchain.claimKeyShare(ref.getId(), "commission-1"),
                () -> blockchain.claimKeyShare(ref.getId(), "commission-2"),
                () -> blockchain.claimKeyShare(ref.getId(), "commission-3")
        );

        List<KeyShareClaimResponse> claimed = runConcurrently(claimActions);

        assertEquals(3, claimed.size());
        assertEquals(List.of(1, 2, 3), claimed.stream().map(KeyShareClaimResponse::shareIndex).sorted().toList());

        Referendum reloaded = referendumRepository.findById(ref.getId()).orElseThrow();
        assertEquals(ReferendumStatus.OPEN, reloaded.getStatus());

        List<CommissionKeyShare> persisted = shareRepository.findByReferendumIdOrderByShareIndexAsc(ref.getId());
        assertTrue(persisted.stream().allMatch(s -> s.isClaimed() && s.getPendingShareValue() == null));
    }

    @Test
    void shouldAllowOnlyOneSuccessUnderConcurrentDuplicateAuthorizationAndBallotSubmission() throws Exception {
        Referendum ref = blockchain.createReferendum("Race Ref", "Question?", List.of("TAK", "NIE"));
        completeKeyCeremony(ref.getId());
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(ref.getId());
        RSAPublicKey tallyKey = tallyPublicKey(ref);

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
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKey);

        List<Integer> acceptedBlockIndices = runConcurrently(threads,
                () -> blockchain.submitBallot(ref.getId(), commitmentX, cleanSig, encryptedOpening));

        assertEquals(1, acceptedBlockIndices.size());
        assertEquals(0, acceptedBlockIndices.getFirst());
        assertEquals(1, blockRepository.findByReferendumIdOrderByIndexAsc(ref.getId()).size());
    }

    @Test
    void shouldPreserveChainIntegrityUnderConcurrentDistinctBallotSubmissionsAndThresholdTally() throws Exception {
        Referendum ref = blockchain.createReferendum("Concurrent Ref", "Question?", List.of("TAK", "NIE"));
        List<KeyShareClaimResponse> shares = completeKeyCeremony(ref.getId());
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(ref.getId());
        RSAPublicKey tallyKey = tallyPublicKey(ref);

        List<String> votes = List.of("TAK", "NIE", "TAK", "NIE");
        List<String> salts = new ArrayList<>();
        List<BigInteger> commitments = new ArrayList<>();
        List<BigInteger> masks = new ArrayList<>();
        List<Callable<BigInteger>> authActions = new ArrayList<>();

        for (int i = 0; i < votes.size(); i++) {
            String voterId = "distinct-voter-" + i;
            String salt = VoteCommitment.generateSalt();
            BigInteger commitmentX = VoteCommitment.createCommitment(votes.get(i), salt);
            BigInteger mask = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
            BigInteger blindedMsg = BlindSignatureMath.blind(
                    commitmentX, mask, adminKey.getPublicExponent(), adminKey.getModulus()
            );

            salts.add(salt);
            commitments.add(commitmentX);
            masks.add(mask);
            authActions.add(() -> admin.authorizeAndSign(ref.getId(), voterId, blindedMsg));
        }

        List<BigInteger> blindSigs = runConcurrently(authActions);
        assertEquals(4, blindSigs.size());
        assertEquals(4, authRepository.count());

        List<Callable<Integer>> submitActions = new ArrayList<>();
        for (int i = 0; i < votes.size(); i++) {
            BigInteger commitmentX = commitments.get(i);
            BigInteger cleanSig = BlindSignatureMath.unblind(blindSigs.get(i), masks.get(i), adminKey.getModulus());
            String encryptedOpening = VoteCommitment.encryptOpening(votes.get(i), salts.get(i), tallyKey);
            submitActions.add(() -> blockchain.submitBallot(ref.getId(), commitmentX, cleanSig, encryptedOpening));
        }

        List<Integer> acceptedIndices = runConcurrently(submitActions);
        assertEquals(4, acceptedIndices.size());
        assertEquals(List.of(0, 1, 2, 3), acceptedIndices.stream().sorted().toList());

        List<Block> persistedBlocks = blockRepository.findByReferendumIdOrderByIndexAsc(ref.getId());
        assertEquals(List.of(0, 1, 2, 3), persistedBlocks.stream().map(Block::getIndex).toList());
        assertTrue(blockchain.getReferendumDetails(ref.getId()).chainValid());

        ReferendumDetailsResponse closed = blockchain.closePolls(ref.getId());
        assertEquals(ReferendumStatus.CLOSED, closed.status());
        assertTrue(closed.chainValid());

        blockchain.submitKeyShare(ref.getId(), "commission-2", shares.get(1).shareIndex(), shares.get(1).shareValue());
        KeyShareSubmitResponse finalSubmit = blockchain.submitKeyShare(
                ref.getId(), "commission-3", shares.get(2).shareIndex(), shares.get(2).shareValue()
        );
        assertTrue(finalSubmit.tallied());

        ReferendumDetailsResponse tallied = blockchain.getReferendumDetails(ref.getId());
        assertEquals(ReferendumStatus.TALLIED, tallied.status());
        assertTrue(tallied.chainValid());
        assertEquals(Map.of("TAK", 2, "NIE", 2), tallied.results());
        assertEquals(0, tallied.invalidBallots());
        assertNotNull(tallied.revealedTallyPrivateKeyPem());

        List<CommissionKeyShare> persistedShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(ref.getId());
        assertTrue(persistedShares.stream().allMatch(s -> s.getPendingShareValue() == null && s.getSubmittedShareValue() == null));
    }

    private <T> List<T> runConcurrently(int threads, Callable<T> action) throws Exception {
        return runConcurrently(Collections.nCopies(threads, action));
    }

    private <T> List<T> runConcurrently(List<Callable<T>> actions) throws Exception {
        int threads = actions.size();
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<T>> futures = new ArrayList<>();

        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            for (Callable<T> action : actions) {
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
