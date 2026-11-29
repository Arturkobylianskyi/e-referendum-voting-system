package ereferendum.service;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.BlockDto;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.dto.ReferendumKeysResponse;
import ereferendum.exception.ReferendumStateException;
import ereferendum.model.Block;
import ereferendum.model.Referendum;
import ereferendum.repository.BlockRepository;
import ereferendum.repository.ReferendumRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.beans.factory.annotation.Qualifier;
import java.nio.charset.StandardCharsets;
import java.security.interfaces.RSAPublicKey;

import java.util.*;

import java.math.BigInteger;

/**
 * Public ballot ledger and automatic tallying authority for the e-referendum.
 * Accepts anonymously submitted ballots signed by the ElectionAdmin, stores them in a hash-linked
 * chain of blocks in PostgreSQL, and decrypts all votes using its Tally RSA private key once polls close.
 */
@Service
@Transactional(readOnly = true)
public class VotingBlockchain {

    // RSA-2048 OAEP (SHA-256) max plaintext is 190 bytes
    private static final int MAX_ANSWER_UTF8_BYTES = 120;
    private static final String GENESIS_PREV_HASH = "0000000000000000";

    // Key pair used for automatic ballot decryption after polls close
    private final RsaKeys tallyKeys;

    private final ReferendumRepository referendumRepository;
    private final BlockRepository blockRepository;

    public VotingBlockchain(
            @Qualifier("tallyRsaKeys") RsaKeys tallyKeys,
            ReferendumRepository referendumRepository,
            BlockRepository blockRepository
    ) {
        this.tallyKeys = tallyKeys;
        this.referendumRepository = referendumRepository;
        this.blockRepository = blockRepository;
    }

    public RSAPublicKey getAdminPublicKey(Long referendumId) {
        String publicKeyPem = referendumRepository.findAdminPublicKeyPemById(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));
        return RsaKeys.publicKeyFromPem(publicKeyPem);
    }

    // Validates inputs, trims whitespace, and creates a new open referendum in the database
    @Transactional
    public Referendum createReferendum(String title, String question, List<String> allowedAnswers) {
        if (title == null || title.isBlank() || question == null || question.isBlank()) {
            throw new IllegalArgumentException("Title and question cannot be blank");
        }
        List<String> normalizedAnswers = validateAndNormalizeAnswers(allowedAnswers);
        RsaKeys adminKeys = RsaKeys.generate();
        return referendumRepository.save(new Referendum(
                title.trim(), question.trim(), normalizedAnswers, adminKeys, tallyKeys.publicKeyFingerprint()
        ));
    }

    // Ensures the referendum has at least two unique, non-blank answers and trims whitespace
    private List<String> validateAndNormalizeAnswers(List<String> allowedAnswers) {
        if (allowedAnswers == null || allowedAnswers.size() < 2) {
            throw new IllegalArgumentException("Referendum needs at least 2 answers");
        }
        List<String> normalized = new ArrayList<>();
        for (String answer : allowedAnswers) {
            if (answer == null || answer.isBlank() || answer.contains(":")) {
                throw new IllegalArgumentException("Invalid answer: " + answer);
            }
            String trimmed = answer.trim();
            if (trimmed.getBytes(StandardCharsets.UTF_8).length > MAX_ANSWER_UTF8_BYTES) {
                throw new IllegalArgumentException("Answer exceeds maximum UTF-8 byte length");
            }
            normalized.add(trimmed);
        }
        if (new HashSet<>(normalized).size() != normalized.size()) {
            throw new IllegalArgumentException("Answer must not repeat");
        }
        return normalized;
    }

    public Referendum getReferendum(Long referendumId) {
        return referendumRepository.findById(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));
    }

    public List<Referendum> getAllReferendums() {
        return referendumRepository.findAllWithAllowedAnswersOrderById();
    }

    public List<Block> getBlocks(Long referendumId) {
        return blockRepository.findByReferendumIdOrderByIndexAsc(referendumId);
    }

    // Validates commitment format and verifies this referendum's Admin RSA signature; returns null if valid
    private String signatureValidationError(BigInteger commitmentX, BigInteger cleanSignature, RSAPublicKey adminPublicKey) {
        BigInteger adminModulus = adminPublicKey.getModulus();
        BigInteger adminPublicExponent = adminPublicKey.getPublicExponent();

        if (commitmentX == null || commitmentX.signum() <= 0 || commitmentX.bitLength() > 256) {
            return "Rejected: commitment is not a valid SHA-256 hash";
        }

        if (cleanSignature == null
                || cleanSignature.compareTo(BigInteger.ONE) <= 0
                || cleanSignature.compareTo(adminModulus) >= 0) {
            return "Rejected: signature out of range";
        }

        if (!BlindSignatureMath.verifySignature(commitmentX, cleanSignature, adminPublicExponent, adminModulus)) {
            return "Rejected: Invalid Admin RSA signature!";
        }
        return null;
    }

    // Verifies Admin's RSA signature on the commitment and appends the sealed ballot as a new block
    @Transactional
    public int submitBallot(Long referendumId, BigInteger commitmentX, BigInteger cleanSignature, String encryptedOpening) throws SecurityException {
        if (encryptedOpening == null || encryptedOpening.isBlank()) {
            throw new IllegalArgumentException("Encrypted opening cannot be blank");
        }

        RSAPublicKey adminPublicKey = getAdminPublicKey(referendumId);
        String signatureError = signatureValidationError(commitmentX, cleanSignature, adminPublicKey);
        if (signatureError != null) {
            throw new SecurityException(signatureError);
        }

        Referendum referendum = getReferendumForUpdate(referendumId);

        if (!referendum.isPollsOpen()) {
            throw new SecurityException("Rejected: polls are closed");
        }
        requireMatchingTallyKey(referendum);

        if (blockRepository.existsByReferendumIdAndCommitmentX(referendumId, commitmentX)) {
            throw new SecurityException("Rejected: This ballot commitment is already on the blockchain");
        }

        Optional<Block> lastBlock = blockRepository.findTopByReferendumIdOrderByIndexDesc(referendumId);
        int newIndex = lastBlock.map(b -> b.getIndex() + 1).orElse(0);
        String prevHash = lastBlock.map(Block::getCurrentHash).orElse(GENESIS_PREV_HASH);

        Block newBlock = new Block(referendum, newIndex, commitmentX, cleanSignature, encryptedOpening, prevHash);
        blockRepository.save(newBlock);

        return newIndex;
    }

    // Closes voting for the referendum, decrypts all stored ballots, and returns the final public state
    @Transactional
    public ReferendumDetailsResponse closePollsAndRevealAll(Long referendumId) {
        Referendum referendum = getReferendumForUpdate(referendumId);
        if (!referendum.isPollsOpen()) {
            throw new ReferendumStateException("Polls are already closed");
        }
        requireMatchingTallyKey(referendum);

        referendum.closePolls();
        referendumRepository.save(referendum);

        List<Block> blocks = getBlocks(referendumId);
        for (Block block : blocks) {
            revealBlock(block, referendum.getAllowedAnswers());
        }
        blockRepository.saveAll(blocks);
        return buildReferendumDetails(referendum, blocks);
    }

    private record DecryptedOpening(String candidate, String salt, String invalidReason) {}

    // Decrypts and validates a ballot opening against its commitment and allowed referendum answers
    private DecryptedOpening decryptAndValidateOpening(Block block, List<String> allowedAnswers) {
        try {
            String decryptedPayload = VoteCommitment.decryptOpening(
                    block.getEncryptedOpening(), tallyKeys.privateKey()
            );

            String[] parts = decryptedPayload.split(":", 2);
            if (parts.length != 2) {
                return new DecryptedOpening(null, null, "corrupted payload format");
            }

            String candidate = parts[0];
            String salt = parts[1];

            if (!VoteCommitment.verifyCommitment(block.getCommitmentX(), candidate, salt)) {
                return new DecryptedOpening(null, null, "decrypted vote does not match commitment");
            }

            if (!allowedAnswers.contains(candidate)) {
                return new DecryptedOpening(null, null, "answer not on the ballot");
            }

            return new DecryptedOpening(candidate, salt, null);
        } catch (RuntimeException e) {
            return new DecryptedOpening(null, null, "could not decrypt or verify ballot");
        }
    }

    // Decrypts a single ballot and verifies that the vote matches its original SHA-256 commitment
    private void revealBlock(Block block, List<String> allowedAnswers) {
        DecryptedOpening opening = decryptAndValidateOpening(block, allowedAnswers);
        if (opening.invalidReason() != null) {
            block.markInvalid(opening.invalidReason());
        } else {
            block.reveal(opening.candidate(), opening.salt());
        }
    }

    // Audits the referendum's blockchain: hash links, Admin RSA signatures, and post-close reveal integrity
    private boolean isChainValid(Referendum referendum, RSAPublicKey adminPublicKey, List<Block> blocks) {
        for (int i = 0; i < blocks.size(); i++) {
            Block current = blocks.get(i);

            if (current.getIndex() != i) {
                return false;
            }

            String expectedPrevHash = (i == 0)
                    ? GENESIS_PREV_HASH
                    : blocks.get(i - 1).getCurrentHash();
            if (!expectedPrevHash.equals(current.getPreviousHash())) {
                return false;
            }

            if (!current.calculateHash().equals(current.getCurrentHash())) {
                return false;
            }

            if (signatureValidationError(current.getCommitmentX(), current.getCleanSignature(), adminPublicKey) != null) {
                return false;
            }

            if (!isBlockRevealStateValid(current, referendum)) {
                return false;
            }
        }
        return true;
    }

    private boolean isBlockRevealStateValid(Block block, Referendum referendum) {
        String candidate = block.getRevealedCandidate();
        String salt = block.getRevealedSalt();

        if (referendum.isPollsOpen()) {
            return !block.isInvalid() && candidate == null && salt == null;
        }

        if (block.isInvalid()) {
            return candidate == null
                    && salt == null
                    && decryptAndValidateOpening(block, referendum.getAllowedAnswers()).invalidReason() != null;
        }

        if (candidate == null || candidate.isBlank() || salt == null || salt.isBlank()) {
            return false;
        }
        if (!referendum.getAllowedAnswers().contains(candidate)) {
            return false;
        }
        return VoteCommitment.verifyCommitment(block.getCommitmentX(), candidate, salt);
    }

    // Counts all valid revealed votes for each allowed referendum answer
    private Map<String, Integer> countVotes(Referendum referendum, List<Block> blocks) {
        Map<String, Integer> tally = new LinkedHashMap<>();
        for (String answer : referendum.getAllowedAnswers()) {
            tally.put(answer, 0);
        }

        for (Block b : blocks) {
            if (b.getRevealedCandidate() != null) {
                tally.merge(b.getRevealedCandidate(), 1, Integer::sum);
            }
        }

        return tally;
    }

    // Returns the total number of ballots marked as invalid during decryption
    private int countInvalidBallots(List<Block> blocks) {
        int invalidCount = 0;
        for (Block b : blocks) {
            if (b.isInvalid()) {
                invalidCount++;
            }
        }
        return invalidCount;
    }

    // Fetches referendum metadata and public RSA keys without loading blocks or auditing the chain
    public ReferendumKeysResponse getReferendumKeys(Long referendumId) {
        Referendum referendum = getReferendum(referendumId);
        requireMatchingTallyKey(referendum);
        RSAPublicKey adminPublicKey = RsaKeys.publicKeyFromPem(referendum.getAdminPublicKeyPem());
        return new ReferendumKeysResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers()),
                adminPublicKey.getModulus().toString(),
                adminPublicKey.getPublicExponent().toString(),
                tallyKeys.publicKeyBase64()
        );
    }

    // Builds the full public state of a referendum in a single fetch of referendum and blocks
    // shortcut: loads and verifies all blocks per request, paginate blocks and split audit when scaling to thousands of ballots
    public ReferendumDetailsResponse getReferendumDetails(Long referendumId) {
        Referendum referendum = getReferendum(referendumId);
        List<Block> blocks = getBlocks(referendumId);
        return buildReferendumDetails(referendum, blocks);
    }

    private ReferendumDetailsResponse buildReferendumDetails(Referendum referendum, List<Block> blocks) {
        requireMatchingTallyKey(referendum);
        RSAPublicKey adminPublicKey = RsaKeys.publicKeyFromPem(referendum.getAdminPublicKeyPem());
        List<BlockDto> blockDtos = blocks.stream()
                .map(BlockDto::from)
                .toList();

        return new ReferendumDetailsResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers()),
                adminPublicKey.getModulus().toString(),
                adminPublicKey.getPublicExponent().toString(),
                tallyKeys.publicKeyBase64(),
                isChainValid(referendum, adminPublicKey, blocks),
                countVotes(referendum, blocks),
                countInvalidBallots(blocks),
                blockDtos
        );
    }

    private void requireMatchingTallyKey(Referendum referendum) {
        if (!tallyKeys.publicKeyFingerprint().equals(referendum.getTallyPublicKeyFingerprint())) {
            throw new IllegalStateException("Active Tally RSA key does not match referendum key fingerprint");
        }
    }

    private Referendum getReferendumForUpdate(Long referendumId) {
        return referendumRepository.findByIdForUpdate(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));
    }
}