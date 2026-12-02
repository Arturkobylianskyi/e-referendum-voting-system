package ereferendum;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.KeyShareClaimResponse;
import ereferendum.dto.KeyShareSubmitResponse;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.dto.ReferendumKeysResponse;
import ereferendum.exception.ReferendumStateException;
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
import jakarta.persistence.LockModeType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.Lock;

import java.math.BigInteger;
import java.security.interfaces.RSAPrivateKey;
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
    private CommissionKeyShareRepository shareRepository;
    private Map<Long, Referendum> referendumsById;
    private Map<Referendum, List<CommissionKeyShare>> sharesByReferendum;
    private Map<Long, List<Block>> blocksByReferendumId;
    private ElectionAdmin admin;
    private VotingBlockchain blockchain;
    private List<KeyShareClaimResponse> claimedShares;

    @BeforeEach
    void setUp() {
        referendumRepository = mock(ReferendumRepository.class);
        blockRepository = mock(BlockRepository.class);
        shareRepository = mock(CommissionKeyShareRepository.class);
        VoteAuthorizationRepository authRepository = mock(VoteAuthorizationRepository.class);

        referendumsById = new HashMap<>();
        sharesByReferendum = new IdentityHashMap<>();
        blocksByReferendumId = new HashMap<>();
        Map<Long, Set<String>> authorizedVotersByRef = new HashMap<>();

        when(referendumRepository.save(any(Referendum.class))).thenAnswer(inv -> inv.getArgument(0));
        when(referendumRepository.findById(anyLong())).thenAnswer(inv -> Optional.ofNullable(referendumsById.get(inv.getArgument(0))));
        when(referendumRepository.findByIdForShare(anyLong())).thenAnswer(inv -> Optional.ofNullable(referendumsById.get(inv.getArgument(0))));
        when(referendumRepository.findByIdForUpdate(anyLong())).thenAnswer(inv -> Optional.ofNullable(referendumsById.get(inv.getArgument(0))));
        when(referendumRepository.findAdminPublicKeyPemById(anyLong())).thenAnswer(inv -> {
            Referendum r = referendumsById.get(inv.getArgument(0));
            return (r == null) ? Optional.empty() : Optional.of(r.getAdminPublicKeyPem());
        });

        when(blockRepository.findByReferendumIdOrderByIndexAsc(anyLong()))
                .thenAnswer(inv -> blocksByReferendumId.computeIfAbsent(inv.getArgument(0), k -> new ArrayList<>()));
        when(blockRepository.findTopByReferendumIdOrderByIndexDesc(anyLong()))
                .thenAnswer(inv -> {
                    List<Block> blocks = blocksByReferendumId.computeIfAbsent(inv.getArgument(0), k -> new ArrayList<>());
                    return blocks.isEmpty() ? Optional.empty() : Optional.of(blocks.get(blocks.size() - 1));
                });
        when(blockRepository.existsByReferendumIdAndCommitmentX(anyLong(), any()))
                .thenAnswer(inv -> blocksByReferendumId.computeIfAbsent(inv.getArgument(0), k -> new ArrayList<>())
                        .stream().anyMatch(b -> b.getCommitmentX().equals(inv.getArgument(1))));
        when(blockRepository.save(any(Block.class))).thenAnswer(inv -> {
            Block b = inv.getArgument(0);
            Long refId = findReferendumId(b.getReferendum());
            blocksByReferendumId.computeIfAbsent(refId, k -> new ArrayList<>()).add(b);
            return b;
        });

        when(authRepository.existsByReferendumIdAndVoterId(anyLong(), anyString()))
                .thenAnswer(inv -> authorizedVotersByRef.computeIfAbsent(inv.getArgument(0), k -> new HashSet<>())
                        .contains(inv.getArgument(1)));
        when(authRepository.save(any(VoterAuthorization.class))).thenAnswer(inv -> {
            VoterAuthorization auth = inv.getArgument(0);
            Long refId = findReferendumId(auth.getReferendum());
            authorizedVotersByRef.computeIfAbsent(refId, k -> new HashSet<>()).add(auth.getVoterId());
            return auth;
        });

        when(shareRepository.saveAll(anyIterable())).thenAnswer(inv -> {
            Iterable<CommissionKeyShare> iterable = inv.getArgument(0);
            List<CommissionKeyShare> saved = new ArrayList<>();
            for (CommissionKeyShare s : iterable) {
                List<CommissionKeyShare> list = sharesByReferendum.computeIfAbsent(s.getReferendum(), k -> new ArrayList<>());
                if (!list.contains(s)) {
                    list.add(s);
                }
                saved.add(s);
            }
            return saved;
        });
        when(shareRepository.save(any(CommissionKeyShare.class))).thenAnswer(inv -> inv.getArgument(0));
        when(shareRepository.findByReferendumIdOrderByShareIndexAsc(anyLong())).thenAnswer(inv -> {
            Referendum r = referendumsById.get(inv.getArgument(0));
            if (r == null) {
                return List.of();
            }
            return sharesByReferendum.getOrDefault(r, List.of()).stream()
                    .sorted(Comparator.comparingInt(CommissionKeyShare::getShareIndex))
                    .toList();
        });
        when(shareRepository.existsByReferendumIdAndMemberId(anyLong(), anyString())).thenAnswer(inv -> {
            Referendum r = referendumsById.get(inv.getArgument(0));
            String memberId = inv.getArgument(1);
            return r != null && sharesByReferendum.getOrDefault(r, List.of()).stream()
                    .anyMatch(s -> memberId.equals(s.getMemberId()));
        });
        when(shareRepository.findByReferendumIdAndMemberId(anyLong(), anyString())).thenAnswer(inv -> {
            Referendum r = referendumsById.get(inv.getArgument(0));
            String memberId = inv.getArgument(1);
            if (r == null) {
                return Optional.empty();
            }
            return sharesByReferendum.getOrDefault(r, List.of()).stream()
                    .filter(s -> memberId.equals(s.getMemberId()))
                    .findFirst();
        });
        when(shareRepository.findFirstByReferendumIdAndClaimedFalseOrderByShareIndexAsc(anyLong())).thenAnswer(inv -> {
            Referendum r = referendumsById.get(inv.getArgument(0));
            if (r == null) {
                return Optional.empty();
            }
            return sharesByReferendum.getOrDefault(r, List.of()).stream()
                    .filter(s -> !s.isClaimed())
                    .min(Comparator.comparingInt(CommissionKeyShare::getShareIndex));
        });

        admin = new ElectionAdmin(referendumRepository, authRepository);
        blockchain = new VotingBlockchain(referendumRepository, blockRepository, shareRepository, 3, 2);

        Referendum referendum = createAndRegisterReferendum(REF_ID, "Referendum 2026", "Czy jesteś za?", ANSWERS);
        assertEquals(ReferendumStatus.KEY_CEREMONY, referendum.getStatus());
        claimedShares = completeKeyCeremony(REF_ID);
    }

    private Long findReferendumId(Referendum target) {
        return referendumsById.entrySet().stream()
                .filter(e -> e.getValue() == target)
                .map(Map.Entry::getKey)
                .findFirst()
                .orElseThrow();
    }

    private Referendum createAndRegisterReferendum(Long id, String title, String question, List<String> answers) {
        Referendum ref = blockchain.createReferendum(title, question, answers);
        referendumsById.put(id, ref);
        blocksByReferendumId.put(id, new ArrayList<>());
        return ref;
    }

    private List<KeyShareClaimResponse> completeKeyCeremony(Long refId) {
        List<KeyShareClaimResponse> claimed = new ArrayList<>();
        claimed.add(blockchain.claimKeyShare(refId, "commission-1"));
        claimed.add(blockchain.claimKeyShare(refId, "commission-2"));
        claimed.add(blockchain.claimKeyShare(refId, "commission-3"));
        return claimed;
    }

    private void closeAndTally(Long refId, List<KeyShareClaimResponse> shares, int firstIdx, int secondIdx) {
        blockchain.closePolls(refId);
        KeyShareClaimResponse s1 = shares.get(firstIdx);
        KeyShareClaimResponse s2 = shares.get(secondIdx);
        blockchain.submitKeyShare(refId, "commission-" + s1.shareIndex(), s1.shareIndex(), s1.shareValue());
        blockchain.submitKeyShare(refId, "commission-" + s2.shareIndex(), s2.shareIndex(), s2.shareValue());
    }

    private void closeAndTally(Long refId) {
        closeAndTally(refId, claimedShares, 0, 1);
    }

    private RSAPublicKey getTallyPublicKey(Long refId) {
        return RsaKeys.publicKeyFromPem(referendumsById.get(refId).getTallyPublicKeyPem());
    }

    private static String generateValidVoterId(String id) {
        return "voter-" + id;
    }

    private BigInteger signCommitment(Long refId, String voterId, BigInteger commitmentX) {
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(refId);
        BigInteger maskB = BlindSignatureMath.generateBlindFactor(adminKey.getModulus());
        BigInteger blindedMsg = BlindSignatureMath.blind(
                commitmentX, maskB, adminKey.getPublicExponent(), adminKey.getModulus()
        );
        BigInteger blindSig = admin.authorizeAndSign(refId, voterId, blindedMsg);

        return BlindSignatureMath.unblind(blindSig, maskB, adminKey.getModulus());
    }

    private BigInteger signCommitment(String voterId, BigInteger commitmentX) {
        return signCommitment(REF_ID, voterId, commitmentX);
    }

    private int castVote(Long refId, String voterId, String committedCandidate, String encryptedCandidate) {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment(committedCandidate, salt);
        BigInteger cleanSig = signCommitment(refId, voterId, commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening(
                encryptedCandidate, salt, getTallyPublicKey(refId)
        );

        return blockchain.submitBallot(refId, commitmentX, cleanSig, encryptedOpening);
    }

    private int castVote(String voterId, String committedCandidate, String encryptedCandidate) {
        return castVote(REF_ID, voterId, committedCandidate, encryptedCandidate);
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
                "TAK", salt, getTallyPublicKey(REF_ID)
        );

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, commitmentX, forgedSignature, encryptedOpening));
    }

    @Test
    void shouldMarkMismatchedBallotAsInvalid() {
        int idx = castVote(generateValidVoterId("9511205432"), "TAK", "NIE");

        assertDoesNotThrow(() -> closeAndTally(REF_ID));

        Block block = blockchain.getBlocks(REF_ID).get(idx);
        assertTrue(block.isInvalid());
        assertNull(block.getRevealedCandidate());
    }

    @Test
    void oneInvalidBallotShouldNotBlockCountingOfOthers() {
        int badIdx = castVote(generateValidVoterId("9511205432"), "TAK", "NIE");
        int goodIdx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");

        closeAndTally(REF_ID);

        assertTrue(blockchain.getBlocks(REF_ID).get(badIdx).isInvalid());
        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(goodIdx).getRevealedCandidate());
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldSuccessfullyCompleteSingleClickVotingAndThresholdReveal() {
        String voterId = generateValidVoterId("0122149876");
        int blockIndex = castVote(voterId, "TAK", "TAK");

        closeAndTally(REF_ID);

        assertEquals("TAK", blockchain.getBlocks(REF_ID).get(blockIndex).getRevealedCandidate());
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldRejectBallotForgedWithoutAdmin() {
        RSAPublicKey adminKey = blockchain.getAdminPublicKey(REF_ID);
        BigInteger fakeSignature = new BigInteger("123456789");
        BigInteger fakeCommitment = fakeSignature.modPow(adminKey.getPublicExponent(), adminKey.getModulus());

        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", VoteCommitment.generateSalt(), getTallyPublicKey(REF_ID)
        );

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, fakeCommitment, fakeSignature, encryptedOpening));
    }

    @Test
    void shouldRejectTrivialSignatureOne() {
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", VoteCommitment.generateSalt(), getTallyPublicKey(REF_ID)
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

        blockchain.closePolls(REF_ID);

        assertThrows(SecurityException.class,
                () -> castVote(generateValidVoterId("9511205432"), "NIE", "NIE"));
        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(REF_ID, preSignedCommitment, preSignedSig, "MTIzNDU="));

        assertEquals(1, blockchain.getBlocks(REF_ID).size());
    }

    @Test
    void shouldNotAllowClosingPollsTwice() {
        blockchain.closePolls(REF_ID);

        assertFalse(blockchain.getReferendum(REF_ID).isPollsOpen());
        assertEquals(ReferendumStatus.CLOSED, blockchain.getReferendum(REF_ID).getStatus());
        assertThrows(ReferendumStateException.class, () -> blockchain.closePolls(REF_ID));
    }

    @Test
    void shouldMarkAnswerOutsideBallotAsInvalid() {
        int idx = castVote(generateValidVoterId("9905151234"), "MOZE", "MOZE");

        closeAndTally(REF_ID);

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

        closeAndTally(REF_ID);

        ReferendumDetailsResponse details = blockchain.getReferendumDetails(REF_ID);
        assertEquals(ReferendumStatus.TALLIED, details.status());
        assertEquals(2, details.results().get("TAK"));
        assertEquals(1, details.results().get("NIE"));
        assertEquals(1, details.invalidBallots());
        assertTrue(details.chainValid());
        assertEquals(RsaKeys.publicKeyBase64(getTallyPublicKey(REF_ID)), details.tallyPublicKey());
        assertEquals(blockchain.getAdminPublicKey(REF_ID).getModulus().toString(), details.adminModulusN());
        assertEquals(blockchain.getAdminPublicKey(REF_ID).getPublicExponent().toString(), details.adminPublicExponentE());
        assertNotNull(details.revealedTallyPrivateKeyPem());
        assertEquals(4, details.blocks().size());
    }

    @Test
    void shouldRejectDuplicateBallotCommitmentOnBlockchain() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger cleanSig = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening(
                "TAK", salt, getTallyPublicKey(REF_ID)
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

        closeAndTally(REF_ID);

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
        closeAndTally(REF_ID);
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
        createAndRegisterReferendum(secondRefId, "Referendum #2", "Other question?", ANSWERS);
        completeKeyCeremony(secondRefId);

        assertNotEquals(
                blockchain.getAdminPublicKey(REF_ID).getModulus(),
                blockchain.getAdminPublicKey(secondRefId).getModulus()
        );

        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        BigInteger sigFromFirstRef = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, getTallyPublicKey(secondRefId));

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
    void shouldDetectWipedRevealedVoteAfterTallied() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        closeAndTally(REF_ID);
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        blockchain.getBlocks(REF_ID).get(idx).reveal(null, null);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectContradictoryInvalidAndRevealedBlockState() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        closeAndTally(REF_ID);

        blockchain.getBlocks(REF_ID).get(idx).markInvalid("tampered");

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectRevealedAnswerNotInAllowedAnswers() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("MOZE", salt);
        BigInteger cleanSig = signCommitment(generateValidVoterId("9905151234"), commitmentX);
        String encryptedOpening = VoteCommitment.encryptOpening("MOZE", salt, getTallyPublicKey(REF_ID));

        closeAndTally(REF_ID);
        Block tampered = new Block(blockchain.getReferendum(REF_ID), 0, commitmentX, cleanSig, encryptedOpening, "0000000000000000");
        tampered.reveal("MOZE", salt);
        blockchain.getBlocks(REF_ID).add(tampered);

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldDetectForgedBlockWithInvalidAdminSignatureInChain() {
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, getTallyPublicKey(REF_ID));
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
                "TAK", VoteCommitment.generateSalt(), getTallyPublicKey(REF_ID)
        );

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
    void shouldDetectValidVoteTamperedToInvalidAfterTallied() {
        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        closeAndTally(REF_ID);
        assertTrue(blockchain.getReferendumDetails(REF_ID).chainValid());

        Block block = blockchain.getBlocks(REF_ID).get(idx);
        block.reveal(null, null);
        block.markInvalid("corrupted payload format");

        assertFalse(blockchain.getReferendumDetails(REF_ID).chainValid());
    }

    @Test
    void shouldWipeAdminPrivateKeyAndKeepBallotsSealedWhenPollsClose() {
        Referendum referendum = blockchain.getReferendum(REF_ID);
        assertNotNull(referendum.getAdminPrivateKeyPem());

        int idx = castVote(generateValidVoterId("9905151234"), "TAK", "TAK");
        ReferendumDetailsResponse closed = blockchain.closePolls(REF_ID);

        assertEquals(ReferendumStatus.CLOSED, closed.status());
        assertFalse(closed.pollsOpen());
        assertNull(closed.revealedTallyPrivateKeyPem());
        assertNull(referendum.getAdminPrivateKeyPem());
        assertNotNull(referendum.getAdminPublicKeyPem());
        assertEquals("[SEALED]", blockchain.getBlocks(REF_ID).get(idx).formatStatus());
        assertTrue(closed.chainValid());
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

        ReferendumDetailsResponse response = blockchain.closePolls(REF_ID);

        assertEquals(ReferendumStatus.CLOSED, response.status());
        assertFalse(response.pollsOpen());
        assertTrue(response.chainValid());
        assertEquals(Map.of("TAK", 0, "NIE", 0), response.results());
        assertEquals(0, response.invalidBallots());
        assertNull(response.revealedTallyPrivateKeyPem());
        assertEquals(3, response.claimedShares());
        assertEquals(0, response.submittedShares());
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
        assertEquals(ReferendumStatus.OPEN, keys.status());
        assertTrue(keys.pollsOpen());
        assertEquals(ANSWERS, keys.allowedAnswers());
        assertEquals(adminPublicKey.getModulus().toString(), keys.adminModulusN());
        assertEquals(adminPublicKey.getPublicExponent().toString(), keys.adminPublicExponentE());
        assertEquals(RsaKeys.publicKeyBase64(getTallyPublicKey(REF_ID)), keys.tallyPublicKey());
        verifyNoInteractions(blockRepository);
    }

    // --- Threshold Decryption & Key Ceremony Security Tests ---

    @Test
    void shouldRejectVotingAndClosingWhileInKeyCeremony() {
        Long ceremonyRefId = 10L;
        Referendum ref = createAndRegisterReferendum(ceremonyRefId, "Ceremony Ref", "Q?", ANSWERS);

        assertEquals(ReferendumStatus.KEY_CEREMONY, ref.getStatus());
        assertFalse(ref.isPollsOpen());

        // Voter authorization rejected
        assertThrows(SecurityException.class,
                () -> admin.authorizeAndSign(ceremonyRefId, generateValidVoterId("111"), BigInteger.valueOf(77777)));

        // Even with a validly signed commitment, submitBallot must reject while in KEY_CEREMONY
        String salt = VoteCommitment.generateSalt();
        BigInteger commitmentX = VoteCommitment.createCommitment("TAK", salt);
        RSAPrivateKey adminPrivate = RsaKeys.privateKeyFromPem(ref.getAdminPrivateKeyPem());
        BigInteger fdh = BlindSignatureMath.fullDomainHash(commitmentX, adminPrivate.getModulus());
        BigInteger directSig = BlindSignatureMath.blindSign(fdh, adminPrivate.getPrivateExponent(), adminPrivate.getModulus());
        String encryptedOpening = VoteCommitment.encryptOpening("TAK", salt, getTallyPublicKey(ceremonyRefId));

        assertThrows(SecurityException.class,
                () -> blockchain.submitBallot(ceremonyRefId, commitmentX, directSig, encryptedOpening));

        // Closing polls rejected in KEY_CEREMONY
        assertThrows(ReferendumStateException.class, () -> blockchain.closePolls(ceremonyRefId));
    }

    @Test
    void shouldWipePendingShareImmediatelyAndOpenOnlyAfterAllSharesClaimed() {
        Long ceremonyRefId = 11L;
        Referendum ref = createAndRegisterReferendum(ceremonyRefId, "Ceremony Ref", "Q?", ANSWERS);

        KeyShareClaimResponse c1 = blockchain.claimKeyShare(ceremonyRefId, "member-a");
        assertEquals(1, c1.shareIndex());
        assertEquals(1, c1.claimedShares());
        assertEquals(3, c1.totalShares());
        assertEquals(ReferendumStatus.KEY_CEREMONY, c1.status());
        assertNotNull(c1.shareValue());

        // Same commission member cannot claim a second share
        assertThrows(SecurityException.class, () -> blockchain.claimKeyShare(ceremonyRefId, "member-a"));

        List<CommissionKeyShare> afterFirst = shareRepository.findByReferendumIdOrderByShareIndexAsc(ceremonyRefId);
        assertNull(afterFirst.get(0).getPendingShareValue());
        assertNotNull(afterFirst.get(1).getPendingShareValue());
        assertNotNull(afterFirst.get(2).getPendingShareValue());
        assertEquals(ReferendumStatus.KEY_CEREMONY, ref.getStatus());

        KeyShareClaimResponse c2 = blockchain.claimKeyShare(ceremonyRefId, "member-b");
        assertEquals(2, c2.shareIndex());
        assertEquals(ReferendumStatus.KEY_CEREMONY, c2.status());
        assertNull(shareRepository.findByReferendumIdOrderByShareIndexAsc(ceremonyRefId).get(1).getPendingShareValue());

        KeyShareClaimResponse c3 = blockchain.claimKeyShare(ceremonyRefId, "member-c");
        assertEquals(3, c3.shareIndex());
        assertEquals(3, c3.claimedShares());
        assertEquals(ReferendumStatus.OPEN, c3.status());
        assertTrue(ref.isPollsOpen());

        // Zero pending share values remain once OPEN
        List<CommissionKeyShare> afterAll = shareRepository.findByReferendumIdOrderByShareIndexAsc(ceremonyRefId);
        assertTrue(afterAll.stream().allMatch(s -> s.isClaimed() && s.getPendingShareValue() == null));

        // Additional claims rejected once key ceremony is complete
        assertThrows(ReferendumStateException.class, () -> blockchain.claimKeyShare(ceremonyRefId, "member-d"));
    }

    @Test
    void shouldRejectShareSubmissionWhenNotClosed() {
        Long ceremonyRefId = 12L;
        createAndRegisterReferendum(ceremonyRefId, "Ceremony Ref", "Q?", ANSWERS);
        KeyShareClaimResponse claimInCeremony = blockchain.claimKeyShare(ceremonyRefId, "commission-1");

        // In KEY_CEREMONY
        assertThrows(ReferendumStateException.class,
                () -> blockchain.submitKeyShare(ceremonyRefId, "commission-1", claimInCeremony.shareIndex(), claimInCeremony.shareValue()));

        // In OPEN
        KeyShareClaimResponse openClaim = claimedShares.get(0);
        assertThrows(ReferendumStateException.class,
                () -> blockchain.submitKeyShare(REF_ID, "commission-1", openClaim.shareIndex(), openClaim.shareValue()));

        // After TALLIED, submitting the 3rd share must fail
        closeAndTally(REF_ID);
        KeyShareClaimResponse thirdClaim = claimedShares.get(2);
        assertThrows(ReferendumStateException.class,
                () -> blockchain.submitKeyShare(REF_ID, "commission-3", thirdClaim.shareIndex(), thirdClaim.shareValue()));
    }

    @Test
    void shouldRejectInvalidShareSubmissionsWhileClosed() {
        blockchain.closePolls(REF_ID);
        KeyShareClaimResponse share1 = claimedShares.get(0);
        KeyShareClaimResponse share2 = claimedShares.get(1);

        // Non-holder
        assertThrows(SecurityException.class,
                () -> blockchain.submitKeyShare(REF_ID, "outsider", share1.shareIndex(), share1.shareValue()));

        // Wrong share index for member
        assertThrows(SecurityException.class,
                () -> blockchain.submitKeyShare(REF_ID, "commission-1", share2.shareIndex(), share1.shareValue()));

        // Tampered share value
        BigInteger tampered = new BigInteger(share1.shareValue(), 16).xor(BigInteger.ONE);
        assertThrows(SecurityException.class,
                () -> blockchain.submitKeyShare(REF_ID, "commission-1", share1.shareIndex(), tampered.toString(16)));

        // Duplicate submission by same member
        blockchain.submitKeyShare(REF_ID, "commission-1", share1.shareIndex(), share1.shareValue());
        assertThrows(ReferendumStateException.class,
                () -> blockchain.submitKeyShare(REF_ID, "commission-1", share1.shareIndex(), share1.shareValue()));
    }

    @Test
    void shouldTallyWithAny2Of3SharePairsAndWipeSubmittedShares() {
        int[][] pairs = {{0, 1}, {0, 2}, {1, 2}};
        long nextId = 20L;

        for (int[] pair : pairs) {
            long refId = nextId++;
            createAndRegisterReferendum(refId, "Pair Test " + refId, "Q?", ANSWERS);
            List<KeyShareClaimResponse> shares = completeKeyCeremony(refId);

            int idx1 = castVote(refId, generateValidVoterId("1001"), "TAK", "TAK");
            int idx2 = castVote(refId, generateValidVoterId("1002"), "NIE", "NIE");

            blockchain.closePolls(refId);
            KeyShareClaimResponse first = shares.get(pair[0]);
            KeyShareClaimResponse second = shares.get(pair[1]);

            KeyShareSubmitResponse r1 = blockchain.submitKeyShare(
                    refId, "commission-" + first.shareIndex(), first.shareIndex(), first.shareValue()
            );
            assertEquals(1, r1.submittedShares());
            assertEquals(2, r1.threshold());
            assertEquals(ReferendumStatus.CLOSED, r1.status());
            assertFalse(r1.tallied());
            assertEquals("[SEALED]", blockchain.getBlocks(refId).get(idx1).formatStatus());
            assertNull(blockchain.getReferendumDetails(refId).revealedTallyPrivateKeyPem());

            KeyShareSubmitResponse r2 = blockchain.submitKeyShare(
                    refId, "commission-" + second.shareIndex(), second.shareIndex(), second.shareValue()
            );
            assertEquals(2, r2.submittedShares());
            assertEquals(2, r2.threshold());
            assertEquals(ReferendumStatus.TALLIED, r2.status());
            assertTrue(r2.tallied());

            ReferendumDetailsResponse details = blockchain.getReferendumDetails(refId);
            assertEquals(ReferendumStatus.TALLIED, details.status());
            assertEquals(Map.of("TAK", 1, "NIE", 1), details.results());
            assertEquals("TAK", blockchain.getBlocks(refId).get(idx1).getRevealedCandidate());
            assertEquals("NIE", blockchain.getBlocks(refId).get(idx2).getRevealedCandidate());
            assertNotNull(details.revealedTallyPrivateKeyPem());
            assertTrue(details.chainValid());

            List<CommissionKeyShare> persistedShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(refId);
            assertTrue(persistedShares.stream().allMatch(s -> s.getPendingShareValue() == null));
            assertTrue(persistedShares.stream().allMatch(s -> s.getSubmittedShareValue() == null));
        }
    }

    @Test
    void shouldRejectCrossReferendumShareReuse() {
        Long secondRefId = 30L;
        createAndRegisterReferendum(secondRefId, "Second Ref", "Other Q?", ANSWERS);
        completeKeyCeremony(secondRefId);
        blockchain.closePolls(secondRefId);

        KeyShareClaimResponse shareFromFirstRef = claimedShares.get(0);
        assertThrows(SecurityException.class, () -> blockchain.submitKeyShare(
                secondRefId, "commission-1", shareFromFirstRef.shareIndex(), shareFromFirstRef.shareValue()
        ));
    }
}
