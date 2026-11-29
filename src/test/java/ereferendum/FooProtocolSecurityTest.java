package ereferendum;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.dto.ReferendumKeysResponse;
import ereferendum.exception.ReferendumStateException;
import ereferendum.model.Block;
import ereferendum.model.Referendum;
import ereferendum.model.VoterAuthorization;
import ereferendum.repository.BlockRepository;
import ereferendum.repository.ReferendumRepository;
import ereferendum.repository.VoteAuthorizationRepository;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import jakarta.persistence.LockModeType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import ereferendum.crypto.RsaKeys;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.data.jpa.repository.Lock;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;


import java.math.BigInteger;
import java.security.interfaces.RSAPublicKey;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

public class FooProtocolSecurityTest {

    private static final Long REF_ID = 1L;
    private static final List<String> ANSWERS = List.of("TAK", "NIE");

    private ReferendumRepository referendumRepository;
    private BlockRepository blockRepository;
    private RsaKeys tallyKeys;
    private ElectionAdmin admin;
    private VotingBlockchain blockchain;

    @BeforeEach
    void setUp() {
        referendumRepository = mock(ReferendumRepository.class);
        blockRepository = mock(BlockRepository.class);
        VoteAuthorizationRepository authRepository = mock(VoteAuthorizationRepository.class);

        List<Block> storedBlocks = new ArrayList<>();
        Set<String> authorizedVoters = new HashSet<>();

        when(referendumRepository.save(any(Referendum.class))).thenAnswer(inv -> inv.getArgument(0));
        when(blockRepository.findByReferendumIdOrderByIndexAsc(REF_ID)).thenReturn(storedBlocks);

        // NEW: імітуємо повернення останнього блоку (або empty, якщо список порожній)
        when(blockRepository.findTopByReferendumIdOrderByIndexDesc(REF_ID))
                .thenAnswer(inv -> storedBlocks.isEmpty()
                        ? Optional.empty()
                        : Optional.of(storedBlocks.get(storedBlocks.size() - 1)));

        when(blockRepository.existsByReferendumIdAndCommitmentX(eq(REF_ID), any()))
                .thenAnswer(inv -> storedBlocks.stream().anyMatch(b -> b.getCommitmentX().equals(inv.getArgument(1))));
        when(blockRepository.save(any(Block.class))).thenAnswer(inv -> {
            Block b = inv.getArgument(0);
            storedBlocks.add(b);
            return b;
        });

        when(authRepository.existsByReferendumIdAndVoterId(eq(REF_ID), anyString()))
                .thenAnswer(inv -> authorizedVoters.contains(inv.getArgument(1)));
        when(authRepository.save(any(VoterAuthorization.class))).thenAnswer(inv -> {
            VoterAuthorization auth = inv.getArgument(0);
            authorizedVoters.add(auth.getVoterId());
            return auth;
        });

        tallyKeys = RsaKeys.generate();
        admin = new ElectionAdmin(referendumRepository, authRepository);
        blockchain = new VotingBlockchain(tallyKeys, referendumRepository, blockRepository);

        Referendum referendum = blockchain.createReferendum("Referendum 2026", "Czy jesteś za?", ANSWERS);
        when(referendumRepository.findById(REF_ID)).thenReturn(Optional.of(referendum));
        when(referendumRepository.findByIdForShare(REF_ID)).thenReturn(Optional.of(referendum));
        when(referendumRepository.findByIdForUpdate(REF_ID)).thenReturn(Optional.of(referendum));
        when(referendumRepository.findAdminPublicKeyPemById(REF_ID))
                .thenReturn(Optional.of(referendum.getAdminPublicKeyPem()));
    }

    // Helper valid voterId generator
    private static String generateValidVoterId(String id) {
        return "voter-" + id;
    }

    private BigInteger signCommitment(String voterId, BigInteger commitmentX) {
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(REF_ID);
        BigInteger maskB = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
        BigInteger blindedMsg = BlindSignatureMath.blind(
                commitmentX, maskB, adminKey.getPublicExponent(), adminKey.getModulus()
        );
        BigInteger blindSig = admin.authorizeAndSign(REF_ID, voterId, blindedMsg);

        return BlindSignatureMath.unblind(blindSig, maskB, adminKey.getModulus());
    }

    // Helper: full voting flow for one voter, returns index of the block with the ballot
    private int castVote(String voterId, String committedCandidate, String encryptedCandidate) {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment(committedCandidate, salt);
        BigInteger cleanSig = signCommitment(voterId, commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening(
                encryptedCandidate, salt, tallyKeys.publicKey()
        );

        return blockchain.submitBallot(REF_ID, commitmentX, cleanSig, encryptedOpening);
    }

    @Test
    void shouldRejectBlankVoterId() {
        assertThrows(SecurityException.class, () -> admin.authorizeAndSign(REF_ID, "", BigInteger.valueOf(12345)));
        assertThrows(SecurityException.class, () -> admin.authorizeAndSign(REF_ID, null, BigInteger.valueOf(12345)));
    }

    @Test
    void shouldBlockDoubleVotingWithSameVoterId() {
        String validVoterId = generateValidVoterId("9905151234");

        BigInteger firstSignature = admin.authorizeAndSign(REF_ID, validVoterId, BigInteger.valueOf(77777));
        assertNotNull(firstSignature);

        assertThrows(SecurityException.class,
                () -> admin.authorizeAndSign(REF_ID, validVoterId, BigInteger.valueOf(888888)));
    }

    @Test
    void shouldRejectBallotWithForgedAdminSignature() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger forgedSignature = BigInteger.valueOf(999999999);
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", salt, tallyKeys.publicKey()
        );

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, commitmentX, forgedSignature, encryptedOpening));
    }

    @Test
    void shouldMarkMismatchedBallotAsInvalid() {
        int idx = castVote(generateValidVoterId("9511205432"), "TAK", "NIE");

        assertDoesNotThrow(() -> blockchain.closePollsAndRevealAll(REF_ID));

        Block block = blockchain.getBlocks(REF_ID).get(idx);
        assertTrue(block.isInvalid());
        assertNull(block.getRevealedCandidate());
    }

    @Test
    void oneInvalidBallotShouldNotBlockCountingOfOthers() {
        int badIdx = castVote(generateValidVoterId("9511205432"), "TAK", "NIE");
        int goodIdx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");

        blockchain.closePollsAndRevealAll(REF_ID);

        assertTrue(blockchain.getBlocks(REF_ID).get(badIdx).isInvalid());
        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(goodIdx).getRevealedCandidate());
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldSuccessfullyCompleteSingleClickVotingAndAutoReveal() {
        String voterId = generateValidVoterId("0122149876");
        int blockIndex = castVote(voterId, "TAK", "TAK");

        blockchain.closePollsAndRevealAll(REF_ID);

        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(blockIndex).getRevealedCandidate());
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldRejectBallotForgedWithoutAdmin() {
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(REF_ID);
        BigInteger fakeSignature = new BigInteger("123456789");
        BigInteger fakeCommitment = fakeSignature.modPow(adminKey.getPublicExponent(), adminKey.getModulus());

        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", VoteCommitment.generateSalt(), tallyKeys.publicKey()
        );

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, fakeCommitment, fakeSignature, encryptedOpening));
    }

    @Test
    void shouldRejectTrivialSignatureOne() {
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", VoteCommitment.generateSalt(), tallyKeys.publicKey()
        );

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, BigInteger.ONE, BigInteger.ONE, encryptedOpening));
    }

    @Test
    void shouldKeepBallotsSealedWhilePollsOpen() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");

        assertTrue(blockchain.getReferendum(REF_ID).isPollsOpen());
        assertNull(blockchain.getBlocks(REF_ID).get(idx).getRevealedCandidate());
    }

    @Test
    void shouldRejectBallotAfterPollsClosed() {
        castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        BigInteger preSignedCommitment = VoteCommitment.createCommitment("NIE", "salt");
        BigInteger preSignedSig = signCommitment(generateValidVoterId("0122149876"), preSignedCommitment);

        blockchain.closePollsAndRevealAll(REF_ID);

        // Both new blind signature requests and late ballot submissions must be rejected
        assertThrows(SecurityException.class,
                () -> castVote(generateValidVoterId("9511205432"), "NIE", "NIE"));
        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, preSignedCommitment, preSignedSig, "MTIzNDU="));

        assertEquals(1, blockchain.getBlocks(REF_ID).size());
    }

    @Test
    void shouldNotAllowClosingPollsTwice() {
        blockchain.closePollsAndRevealAll(REF_ID);

        assertFalse(blockchain.getReferendum(REF_ID).isPollsOpen());
        assertThrows(ReferendumStateException.class, () -> blockchain.closePollsAndRevealAll(REF_ID));
    }

    @Test
    void shouldMarkAnswerOutsideBallotAsInvalid() {
        int idx = castVote(generateValidVoterId("9905151234"), "MOZE", "MOZE");

        blockchain.closePollsAndRevealAll(REF_ID);

        assertTrue(blockchain.getBlocks(REF_ID).get(idx).isInvalid());
        assertNull(blockchain.getBlocks(REF_ID).get(idx).getRevealedCandidate());
    }

    @Test
    void shouldRejectInvalidReferendumParameters() {
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("", "Pytanie?", ANSWERS));
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("Tytuł", " ", ANSWERS));
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("Tytuł", "Pytanie?", List.of("TAK")));
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("Tytuł", "Pytanie?", List.of("TAK", "TAK")));
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("Tytuł", "Pytanie?", List.of("TAK", "N:IE")));
        assertThrows(IllegalArgumentException.class, () -> blockchain.createReferendum("Tytuł", "Pytanie?", List.of("TAK", " ")));
    }

    @Test
    void shouldCorrectlyCountValidAndInvalidVotes() {
        assertEquals(ANSWERS, blockchain.getReferendum(REF_ID).getAllowedAnswers());

        castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        castVote(generateValidVoterId("9511205432"), "NIE", "NIE");
        castVote(generateValidVoterId("0122149876"), "TAK", "TAK");
        castVote(generateValidVoterId("9001011234"), "TAK", "NIE");

        blockchain.closePollsAndRevealAll(REF_ID);

        ReferendumDetailsResponse details = blockchain.getReferendumDetails(REF_ID);
        assertEquals(2, details.results().get("TAK"));
        assertEquals(1, details.results().get("NIE"));
        assertEquals(1, details.invalidBallots());
        assertTrue(details.chainValid());
        assertEquals(tallyKeys.publicKeyBase64(), details.tallyPublicKey());
        assertEquals(blockchain.getAdminPublicKey(REF_ID).getModulus().toString(), details.adminModulusN());
        assertEquals(blockchain.getAdminPublicKey(REF_ID).getPublicExponent().toString(), details.adminPublicExponentE());
        assertEquals(4, details.blocks().size());
    }

    @Test
    void shouldRejectDuplicateBallotCommitmentOnBlockchain() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger cleanSig = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", salt, tallyKeys.publicKey()
        );

        blockchain.submitBallot(REF_ID, commitmentX, cleanSig, encryptedOpening);

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, commitmentX, cleanSig, encryptedOpening));
    }

    @Test
    void shouldHandleCorruptedEncryptedPayloadAndFormatBlockStatus() {
        int validIdx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        assertEquals("[SEALED]", blockchain.getBlocks(REF_ID).get(validIdx).formatStatus());

        BigInteger commitmentX = VoteCommitment.createCommitment("NIE", VoteCommitment.generateSalt());
        BigInteger cleanSig = signCommitment(generateValidVoterId("9511205432"), commitmentX);
        int corruptedIdx = blockchain.submitBallot(REF_ID, commitmentX, cleanSig, "MTIzNDU=");

        blockchain.closePollsAndRevealAll(REF_ID);

        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(validIdx).formatStatus());
        assertTrue(blockchain.getBlocks(REF_ID).get(corruptedIdx).formatStatus().startsWith("[INVALID:"));
    }

    @Test
    void shouldRejectBlankVoteOrSaltInCommitment() {
        assertThrows(IllegalArgumentException.class, () -> VoteCommitment.createCommitment("", "salt123"));
        assertThrows(IllegalArgumentException.class, () -> VoteCommitment.createCommitment("TAK", " "));
        assertThrows(IllegalArgumentException.class, () -> VoteCommitment.createCommitment(null, "salt123"));
    }

    @Test
    void shouldPersistAndReloadSameRsaKeysFromPem(@TempDir Path tempDir) throws Exception {
        RsaKeys firstRun = RsaKeys.loadOrGenerate(tempDir, "admin");
        RsaKeys secondRun = RsaKeys.loadOrGenerate(tempDir, "admin");

        assertEquals(firstRun.publicKey().getModulus(), secondRun.publicKey().getModulus());
        assertEquals(firstRun.publicKey().getPublicExponent(), secondRun.publicKey().getPublicExponent());
        assertEquals(firstRun.privateKey().getPrivateExponent(), secondRun.privateKey().getPrivateExponent());
        assertEquals(firstRun.publicKeyFingerprint(), secondRun.publicKeyFingerprint());

        Path privateKeyPath = tempDir.resolve("admin-private.pem");
        if (privateKeyPath.getFileSystem().supportedFileAttributeViews().contains("posix")) {
            assertEquals(
                    PosixFilePermissions.fromString("rw-------"),
                    Files.getPosixFilePermissions(privateKeyPath)
            );
        }
    }

    @Test
    void shouldEncryptAndDecryptNonAsciiVotesWithOaepRandomization() {
        RsaKeys keys = RsaKeys.generate();
        for (String vote : List.of("Так", "Ні", "Утримуюсь", "Żółć")) {
            String salt = VoteCommitment.generateSalt();
            String first = VoteCommitment.encryptOpening(vote, salt, keys.publicKey());
            String second = VoteCommitment.encryptOpening(vote, salt, keys.publicKey());

            assertNotEquals(first, second);
            assertEquals(vote + ":" + salt, VoteCommitment.decryptOpening(first, keys.privateKey()));
            assertEquals(vote + ":" + salt, VoteCommitment.decryptOpening(second, keys.privateKey()));
        }
    }

    @Test
    void shouldRejectAnswerExceedingOaepByteLimit() {
        String tooLongCyrillic = "Ї".repeat(65);
        assertThrows(IllegalArgumentException.class,
                () -> blockchain.createReferendum("Title", "Question?", List.of("Так", tooLongCyrillic)));
    }

    @Test
    void shouldDetectTamperedRevealedVoteInBlockchain() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        blockchain.closePollsAndRevealAll(REF_ID);
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        Block block = blockchain.getBlocks(REF_ID).get(idx);
        block.reveal("NIE", block.getRevealedSalt());

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectDeletedGenesisBlock() {
        castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        castVote(generateValidVoterId("9511205432"), "NIE", "NIE");
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        blockchain.getBlocks(REF_ID).remove(0);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldTrimReferendumFieldsAndRejectDuplicatesAfterTrimming() {
        Referendum created = blockchain.createReferendum("  Title  ", "  Question?  ", List.of(" TAK ", " NIE "));
        assertEquals("Title", created.getTitle());
        assertEquals("Question?", created.getQuestion());
        assertEquals(List.of("TAK", "NIE"), created.getAllowedAnswers());

        assertThrows(IllegalArgumentException.class,
                () -> blockchain.createReferendum("Title", "Question?", List.of("TAK", " TAK ")));
    }

    @Test
    void shouldGenerateValidBlindingFactorsInFullRange() {
        BigInteger modulus = blockchain.getAdminPublicKey(REF_ID).getModulus();
        for (int i = 0; i < 50; i++) {
            BigInteger factor = BlindSignatureMath.generateBlindFactor(modulus);
            assertTrue(factor.compareTo(BigInteger.ONE) > 0);
            assertTrue(factor.compareTo(modulus) < 0);
            assertEquals(BigInteger.ONE, factor.gcd(modulus));
        }
    }

    @Test
    void shouldRejectSignatureFromAnotherReferendum() {
        Long secondRefId = 2L;
        Referendum secondReferendum = blockchain.createReferendum("Referendum #2", "Other question?", ANSWERS);
        when(referendumRepository.findById(secondRefId)).thenReturn(Optional.of(secondReferendum));
        when(referendumRepository.findByIdForShare(secondRefId)).thenReturn(Optional.of(secondReferendum));
        when(referendumRepository.findByIdForUpdate(secondRefId)).thenReturn(Optional.of(secondReferendum));
        when(referendumRepository.findAdminPublicKeyPemById(secondRefId))
                .thenReturn(Optional.of(secondReferendum.getAdminPublicKeyPem()));

        assertNotEquals(
                blockchain.getAdminPublicKey(REF_ID).getModulus(),
                blockchain.getAdminPublicKey(secondRefId).getModulus()
        );

        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger sigFromFirstRef = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKeys.publicKey());

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(secondRefId, commitmentX, sigFromFirstRef, encryptedOpening));
    }

    @Test
    void shouldRejectOutOfRangeBlindedMessageWithoutConsumingAuthorization() {
        String voterId = generateValidVoterId("8801011234");
        BigInteger modulus = blockchain.getAdminPublicKey(REF_ID).getModulus();

        assertThrows(SecurityException.class, () -> admin.authorizeAndSign(REF_ID, voterId, BigInteger.ONE));
        assertThrows(SecurityException.class, () -> admin.authorizeAndSign(REF_ID, voterId, modulus));

        assertNotNull(admin.authorizeAndSign(REF_ID, voterId, BigInteger.valueOf(77777)));
    }

    @Test
    void shouldDetectWipedRevealedVoteAfterPollsClosed() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        blockchain.closePollsAndRevealAll(REF_ID);
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        blockchain.getBlocks(REF_ID).get(idx).reveal(null, null);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectContradictoryInvalidAndRevealedBlockState() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        blockchain.closePollsAndRevealAll(REF_ID);

        blockchain.getBlocks(REF_ID).get(idx).markInvalid("tampered");

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectRevealedAnswerNotInAllowedAnswers() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("MOZE", salt);
        BigInteger cleanSig = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening("MOZE", salt, tallyKeys.publicKey());

        blockchain.closePollsAndRevealAll(REF_ID);
        Block tampered = new Block(blockchain.getReferendum(REF_ID), 0, commitmentX, cleanSig, encryptedOpening, "0000000000000000");
        tampered.reveal("MOZE", salt);
        blockchain.getBlocks(REF_ID).add(tampered);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectForgedBlockWithInvalidAdminSignatureInChain() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKeys.publicKey());
        Block forgedBlock = new Block(blockchain.getReferendum(REF_ID), 0, commitmentX, BigInteger.valueOf(999999), encryptedOpening, "0000000000000000");

        blockchain.getBlocks(REF_ID).add(forgedBlock);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldPreventMultiplicativeForgeryOfPowersOfTwoWithFullDomainHash() {
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(REF_ID);
        BigInteger modulus = adminKey.getModulus();
        BigInteger exponent = adminKey.getPublicExponent();
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", VoteCommitment.generateSalt(), tallyKeys.publicKey()
        );

        // Attacker bypasses FDH on client side to obtain a raw textbook RSA signature on 2: sigOfTwo = 2^d mod N
        BigInteger maskB = BlindSignatureMath.generateBlindFactor(modulus);
        BigInteger rawBlindedTwo = BigInteger.TWO.multiply(maskB.modPow(exponent, modulus)).mod(modulus);
        BigInteger rawBlindSig = admin.authorizeAndSign(REF_ID, generateValidVoterId("7701011234"), rawBlindedTwo);
        BigInteger sigOfTwo = BlindSignatureMath.unblind(rawBlindSig, maskB, modulus);
        assertEquals(BigInteger.TWO, sigOfTwo.modPow(exponent, modulus));

        for (int k = 1; k <= 4; k++) {
            BigInteger forgedCommitment = BigInteger.TWO.pow(k);
            BigInteger forgedSig = sigOfTwo.modPow(BigInteger.valueOf(k), modulus);
            assertThrows(SecurityException.class,
                    () -> blockchain.submitBallot(REF_ID, forgedCommitment, forgedSig, encryptedOpening));
        }

        // Attacker signing FDH(2) also cannot raise the signature to power k to forge 2^k ballots
        BigInteger fdhSigOfTwo = signCommitment(generateValidVoterId("7702021234"), BigInteger.TWO);
        for (int k = 2; k <= 4; k++) {
            BigInteger forgedCommitment = BigInteger.TWO.pow(k);
            BigInteger forgedSig = fdhSigOfTwo.modPow(BigInteger.valueOf(k), modulus);
            assertThrows(SecurityException.class,
                    () -> blockchain.submitBallot(REF_ID, forgedCommitment, forgedSig, encryptedOpening));
        }

        BigInteger fdhTwo = BlindSignatureMath.fullDomainHash(BigInteger.TWO, modulus);
        assertTrue(fdhTwo.signum() > 0 && fdhTwo.compareTo(modulus) < 0);
        assertEquals(fdhTwo, BlindSignatureMath.fullDomainHash(BigInteger.TWO, modulus));
    }

    @Test
    void shouldDetectValidVoteTamperedToInvalidAfterPollsClosed() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        blockchain.closePollsAndRevealAll(REF_ID);
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        Block block = blockchain.getBlocks(REF_ID).get(idx);
        block.reveal(null, null);
        block.markInvalid("corrupted payload format");

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldWipeAdminPrivateKeyWhenPollsClose() {
        Referendum referendum = blockchain.getReferendum(REF_ID);
        assertNotNull(referendum.getAdminPrivateKeyPem());

        castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        blockchain.closePollsAndRevealAll(REF_ID);

        assertNull(referendum.getAdminPrivateKeyPem());
        assertNotNull(referendum.getAdminPublicKeyPem());
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldHashExactVoteAndSaltBytesWithoutTrimming() {
        BigInteger exactCommitment = VoteCommitment.createCommitment("TAK", "salt123");

        assertNotEquals(exactCommitment, VoteCommitment.createCommitment(" TAK", "salt123"));
        assertNotEquals(exactCommitment, VoteCommitment.createCommitment("TAK", "salt123 "));
        assertFalse(VoteCommitment.verifyCommitment(exactCommitment, "TAK", "salt123 "));
        assertTrue(VoteCommitment.verifyCommitment(exactCommitment, "TAK", "salt123"));
    }

    @Test
    void shouldRejectMismatchedRsaKeyPairPemFiles(@TempDir Path tempDir) throws Exception {
        RsaKeys first = RsaKeys.generate();
        RsaKeys second = RsaKeys.generate();

        Files.writeString(tempDir.resolve("tally-public.pem"), first.publicKeyPem());
        Files.writeString(tempDir.resolve("tally-private.pem"), second.privateKeyPem());

        assertThrows(IllegalStateException.class, () -> RsaKeys.loadOrGenerate(tempDir, "tally"));
    }

    @Test
    void shouldFailCloseWhenLoadedTallyKeyDoesNotMatchReferendumFingerprint() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");

        VotingBlockchain restartedWithDifferentTallyKey = new VotingBlockchain(
                RsaKeys.generate(), referendumRepository, blockRepository
        );

        assertThrows(IllegalStateException.class, () -> restartedWithDifferentTallyKey.closePollsAndRevealAll(REF_ID));

        Referendum referendum = blockchain.getReferendum(REF_ID);
        assertTrue(referendum.isPollsOpen());
        assertNotNull(referendum.getAdminPrivateKeyPem());
        assertFalse(blockchain.getBlocks(REF_ID).get(idx).isInvalid());
        assertNull(blockchain.getBlocks(REF_ID).get(idx).getRevealedCandidate());

        blockchain.closePollsAndRevealAll(REF_ID);
        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(idx).getRevealedCandidate());
    }

    @Test
    void shouldFailKeyFetchWhenLoadedTallyKeyDoesNotMatchReferendumFingerprint() {
        VotingBlockchain restartedWithDifferentTallyKey = new VotingBlockchain(
                RsaKeys.generate(), referendumRepository, blockRepository
        );

        assertThrows(IllegalStateException.class, () -> restartedWithDifferentTallyKey.getReferendumKeys(REF_ID));
        verifyNoInteractions(blockRepository);
    }

    @Test
    void shouldFailBallotSubmissionWhenLoadedTallyKeyDoesNotMatchReferendumFingerprint() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger cleanSig = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, tallyKeys.publicKey());

        VotingBlockchain restartedWithDifferentTallyKey = new VotingBlockchain(
                RsaKeys.generate(), referendumRepository, blockRepository
        );

        assertThrows(IllegalStateException.class,
                () -> restartedWithDifferentTallyKey.submitBallot(REF_ID, commitmentX, cleanSig, encryptedOpening));
        assertTrue(blockchain.getBlocks(REF_ID).isEmpty());
        verify(blockRepository, never()).save(any());
    }

    @Test
    void shouldFailDetailsAuditWhenLoadedTallyKeyDoesNotMatchReferendumFingerprint() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        VotingBlockchain restartedWithDifferentTallyKey = new VotingBlockchain(
                RsaKeys.generate(), referendumRepository, blockRepository
        );

        assertThrows(IllegalStateException.class, () -> restartedWithDifferentTallyKey.getReferendumDetails(REF_ID));

        blockchain.closePollsAndRevealAll(REF_ID);
        Block block = blockchain.getBlocks(REF_ID).get(idx);
        block.reveal(null, null);
        block.markInvalid("corrupted payload format");

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
        assertThrows(IllegalStateException.class, () -> restartedWithDifferentTallyKey.getReferendumDetails(REF_ID));
    }

    @Test
    void shouldAcquirePessimisticReadLockDuringVoterAuthorization() throws Exception {
        Lock lock = ReferendumRepository.class
                .getMethod("findByIdForShare", Long.class)
                .getAnnotation(Lock.class);
        assertNotNull(lock);
        assertEquals(LockModeType.PESSIMISTIC_READ, lock.value());

        admin.authorizeAndSign(REF_ID, generateValidVoterId("9905151234"), BigInteger.valueOf(77777));

        verify(referendumRepository).findByIdForShare(REF_ID);
        verify(referendumRepository, never()).findById(REF_ID);
    }

    @Test
    void shouldReturnFullDetailsFromCloseWithoutRefetching() {
        castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        castVote(generateValidVoterId("9511205432"), "TAK", "NIE");

        ReferendumDetailsResponse response = blockchain.closePollsAndRevealAll(REF_ID);

        assertFalse(response.pollsOpen());
        assertTrue(response.chainValid());
        assertEquals(Map.of("TAK", 1, "NIE", 0), response.results());
        assertEquals(1, response.invalidBallots());
        assertEquals(2, response.blocks().size());
        verify(referendumRepository, never()).findById(REF_ID);
        verify(blockRepository, times(1)).findByReferendumIdOrderByIndexAsc(REF_ID);
    }

    @Test
    void shouldReturnReferendumKeysWithoutTouchingBlockRepository() {
        ReferendumKeysResponse keys = blockchain.getReferendumKeys(REF_ID);
        RSAPublicKey adminPublicKey = blockchain.getAdminPublicKey(REF_ID);

        assertEquals("Referendum 2026", keys.title());
        assertEquals("Czy jesteś za?", keys.question());
        assertTrue(keys.pollsOpen());
        assertEquals(ANSWERS, keys.allowedAnswers());
        assertEquals(adminPublicKey.getModulus().toString(), keys.adminModulusN());
        assertEquals(adminPublicKey.getPublicExponent().toString(), keys.adminPublicExponentE());
        assertEquals(tallyKeys.publicKeyBase64(), keys.tallyPublicKey());
        verifyNoInteractions(blockRepository);
    }
}