package ereferendum.service;

import ereferendum.crypto.AesGcmCrypto;
import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.crypto.ShamirSecretSharing;
import ereferendum.crypto.VoteCommitment;
import ereferendum.dto.BlockDto;
import ereferendum.dto.KeyShareClaimResponse;
import ereferendum.dto.KeyShareStatusResponse;
import ereferendum.dto.KeyShareSubmitResponse;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.dto.ReferendumKeysResponse;
import ereferendum.exception.ReferendumStateException;
import ereferendum.model.Block;
import ereferendum.model.CommissionKeyShare;
import ereferendum.model.Referendum;
import ereferendum.model.ReferendumStatus;
import ereferendum.repository.BlockRepository;
import ereferendum.repository.CommissionKeyShareRepository;
import ereferendum.repository.ReferendumRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.util.*;

/**
 * Public ballot ledger and threshold tallying authority for the e-referendum.
 * Protects each referendum's Tally RSA private key with Shamir's Secret Sharing (k-of-n)
 * held by commission members and decrypts ballots only after k valid shares are submitted.
 */
@Service
@Transactional(readOnly = true)
public class VotingBlockchain {

    // RSA-2048 OAEP (SHA-256) max plaintext is 190 bytes
    private static final int MAX_ANSWER_UTF8_BYTES = 120;
    private static final String GENESIS_PREV_HASH = "0000000000000000";

    private final ReferendumRepository referendumRepository;
    private final BlockRepository blockRepository;
    private final CommissionKeyShareRepository shareRepository;
    private final int tallySharesTotal;
    private final int tallyThreshold;

    public VotingBlockchain(
            ReferendumRepository referendumRepository,
            BlockRepository blockRepository,
            CommissionKeyShareRepository shareRepository,
            @Value("${ereferendum.tally.shares:3}") int tallySharesTotal,
            @Value("${ereferendum.tally.threshold:2}") int tallyThreshold
    ) {
        if (tallyThreshold < 2 || tallySharesTotal < tallyThreshold) {
            throw new IllegalArgumentException(
                    "Invalid threshold configuration: requires threshold >= 2 and shares >= threshold"
            );
        }
        this.referendumRepository = referendumRepository;
        this.blockRepository = blockRepository;
        this.shareRepository = shareRepository;
        this.tallySharesTotal = tallySharesTotal;
        this.tallyThreshold = tallyThreshold;
    }

    public RSAPublicKey getAdminPublicKey(Long referendumId) {
        String publicKeyPem = referendumRepository.findAdminPublicKeyPemById(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));
        return RsaKeys.publicKeyFromPem(publicKeyPem);
    }

    // Validates inputs, generates per-referendum Admin and Tally RSA keys, splits the AES envelope key, and enters KEY_CEREMONY
    @Transactional
    public Referendum createReferendum(String title, String question, List<String> allowedAnswers) {
        if (title == null || title.isBlank() || question == null || question.isBlank()) {
            throw new IllegalArgumentException("Title and question cannot be blank");
        }
        List<String> normalizedAnswers = validateAndNormalizeAnswers(allowedAnswers);
        RsaKeys adminKeys = RsaKeys.generate();
        RsaKeys tallyKeys = RsaKeys.generate();
        String tallyPublicKeyPem = tallyKeys.publicKeyPem();
        String tallyFingerprint = tallyKeys.publicKeyFingerprint();

        byte[] aesKey = AesGcmCrypto.generateKey();
        Referendum savedReferendum;
        List<ShamirSecretSharing.Share> shares;
        try {
            byte[] aad = AesGcmCrypto.tallyKeyAad(tallyFingerprint);
            String encryptedTallyPrivateKey = AesGcmCrypto.encrypt(tallyKeys.privateKeyPem(), aesKey, aad);
            shares = ShamirSecretSharing.split(aesKey, tallySharesTotal, tallyThreshold);
            savedReferendum = referendumRepository.save(new Referendum(
                    title.trim(),
                    question.trim(),
                    normalizedAnswers,
                    adminKeys,
                    tallyPublicKeyPem,
                    tallyFingerprint,
                    encryptedTallyPrivateKey,
                    tallySharesTotal,
                    tallyThreshold
            ));
        } finally {
            Arrays.fill(aesKey, (byte) 0);
        }

        List<CommissionKeyShare> shareEntities = shares.stream()
                .map(share -> new CommissionKeyShare(
                        savedReferendum,
                        share.index(),
                        ShamirSecretSharing.computeShareHash(tallyFingerprint, share.index(), share.value()),
                        share.value().toString(16)
                ))
                .toList();
        shareRepository.saveAll(shareEntities);
        return savedReferendum;
    }

    // Claims one Shamir key share for a commission member, wipes it from DB, and opens polls once all N shares are claimed
    @Transactional
    public KeyShareClaimResponse claimKeyShare(Long referendumId, String memberId) {
        if (memberId == null || memberId.isBlank()) {
            throw new SecurityException("Rejected: Member ID cannot be blank");
        }

        Referendum referendum = getReferendumForUpdate(referendumId);
        if (referendum.getStatus() != ReferendumStatus.KEY_CEREMONY) {
            throw new ReferendumStateException("Key ceremony is already complete");
        }

        if (shareRepository.existsByReferendumIdAndMemberId(referendumId, memberId)) {
            throw new SecurityException("Rejected: member has already claimed a key share");
        }

        CommissionKeyShare slot = shareRepository
                .findFirstByReferendumIdAndClaimedFalseOrderByShareIndexAsc(referendumId)
                .orElseThrow(() -> new ReferendumStateException("All key shares have already been claimed"));

        String shareHex = slot.claim(memberId);
        shareRepository.save(slot);

        List<CommissionKeyShare> allShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(referendumId);
        int claimedCount = (int) allShares.stream().filter(CommissionKeyShare::isClaimed).count();
        if (claimedCount == referendum.getTallySharesTotal()) {
            boolean anyPending = allShares.stream().anyMatch(s -> s.getPendingShareValue() != null);
            if (anyPending) {
                throw new IllegalStateException("Cannot open polls while unclaimed share values remain");
            }
            referendum.openPolls();
            referendumRepository.save(referendum);
        }

        return new KeyShareClaimResponse(
                referendumId,
                slot.getShareIndex(),
                shareHex,
                referendum.getTallyPublicKeyFingerprint(),
                claimedCount,
                referendum.getTallySharesTotal(),
                referendum.getStatus()
        );
    }

    // Returns whether the authenticated commission member already claimed and/or submitted a key share
    public KeyShareStatusResponse getMemberShareStatus(Long referendumId, String memberId) {
        if (memberId == null || memberId.isBlank()) {
            throw new SecurityException("Rejected: Member ID cannot be blank");
        }
        if (!referendumRepository.existsById(referendumId)) {
            throw new NoSuchElementException("Referendum not found: " + referendumId);
        }
        return shareRepository.findByReferendumIdAndMemberId(referendumId, memberId)
                .map(share -> new KeyShareStatusResponse(share.isClaimed(), share.isSubmitted()))
                .orElse(new KeyShareStatusResponse(false, false));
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
            throw new SecurityException("Rejected: polls are not open");
        }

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

    // Freezes voting (OPEN -> CLOSED) and wipes Admin RSA private key without decrypting ballots
    @Transactional
    public ReferendumDetailsResponse closePolls(Long referendumId) {
        Referendum referendum = getReferendumForUpdate(referendumId);
        if (referendum.getStatus() != ReferendumStatus.OPEN) {
            throw new ReferendumStateException("Polls can only be closed while OPEN");
        }

        referendum.closePolls();
        referendumRepository.save(referendum);

        return buildReferendumDetails(
                referendum,
                getBlocks(referendumId),
                shareRepository.findByReferendumIdOrderByShareIndexAsc(referendumId)
        );
    }

    // Accepts a commission member's share while CLOSED; once K shares are submitted, reconstructs the key and tallies ballots
    @Transactional
    public KeyShareSubmitResponse submitKeyShare(Long referendumId, String memberId, int shareIndex, String shareValueHex) {
        if (memberId == null || memberId.isBlank()) {
            throw new SecurityException("Rejected: Member ID cannot be blank");
        }

        BigInteger shareValue = ShamirSecretSharing.parseShareValue(shareValueHex);

        Referendum referendum = getReferendumForUpdate(referendumId);
        if (referendum.getStatus() != ReferendumStatus.CLOSED) {
            throw new ReferendumStateException("Key shares can only be submitted while polls are CLOSED");
        }

        CommissionKeyShare memberShare = shareRepository.findByReferendumIdAndMemberId(referendumId, memberId)
                .orElseThrow(() -> new SecurityException("Rejected: caller does not hold a key share for this referendum"));

        if (memberShare.isSubmitted()) {
            throw new ReferendumStateException("Key share already submitted");
        }

        if (memberShare.getShareIndex() != shareIndex
                || !ShamirSecretSharing.verifyShareHash(
                        memberShare.getShareHash(),
                        referendum.getTallyPublicKeyFingerprint(),
                        shareIndex,
                        shareValue)) {
            throw new SecurityException("Rejected: invalid key share");
        }

        memberShare.recordSubmission(shareValue.toString(16));
        shareRepository.save(memberShare);

        List<CommissionKeyShare> allShares = shareRepository.findByReferendumIdOrderByShareIndexAsc(referendumId);
        List<ShamirSecretSharing.Share> submittedShares = allShares.stream()
                .filter(CommissionKeyShare::isSubmitted)
                .map(s -> new ShamirSecretSharing.Share(
                        s.getShareIndex(),
                        ShamirSecretSharing.parseShareValue(s.getSubmittedShareValue())
                ))
                .toList();

        boolean tallied = false;
        if (submittedShares.size() >= referendum.getTallyThreshold()) {
            byte[] aesKey;
            try {
                aesKey = ShamirSecretSharing.combine(submittedShares, referendum.getTallyThreshold());
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("Failed to reconstruct tally AES key from verified shares", e);
            }

            try {
                byte[] aad = AesGcmCrypto.tallyKeyAad(referendum.getTallyPublicKeyFingerprint());
                String tallyPrivateKeyPem;
                try {
                    tallyPrivateKeyPem = AesGcmCrypto.decrypt(referendum.getEncryptedTallyPrivateKey(), aesKey, aad);
                } catch (IllegalArgumentException e) {
                    throw new IllegalStateException("Failed to decrypt referendum tally private key", e);
                }

                RSAPrivateKey tallyPrivateKey = RsaKeys.privateKeyFromPem(tallyPrivateKeyPem);
                RSAPublicKey tallyPublicKey = RsaKeys.publicKeyFromPem(referendum.getTallyPublicKeyPem());
                if (!tallyPrivateKey.getModulus().equals(tallyPublicKey.getModulus())) {
                    throw new IllegalStateException("Decrypted tally private key does not match referendum public key");
                }

                List<Block> blocks = getBlocks(referendumId);
                for (Block block : blocks) {
                    revealBlock(block, referendum.getAllowedAnswers(), tallyPrivateKey);
                }
                blockRepository.saveAll(blocks);

                referendum.markTallied(tallyPrivateKeyPem);
                referendumRepository.save(referendum);
                tallied = true;
            } finally {
                Arrays.fill(aesKey, (byte) 0);
            }

            allShares.forEach(CommissionKeyShare::wipeSubmittedShare);
            shareRepository.saveAll(allShares);
        }

        return new KeyShareSubmitResponse(
                referendumId,
                submittedShares.size(),
                referendum.getTallyThreshold(),
                referendum.getStatus(),
                tallied
        );
    }

    private record DecryptedOpening(String candidate, String salt, String invalidReason) {}

    // Decrypts and validates a ballot opening against its commitment and allowed referendum answers
    private DecryptedOpening decryptAndValidateOpening(Block block, List<String> allowedAnswers, RSAPrivateKey tallyPrivateKey) {
        try {
            String decryptedPayload = VoteCommitment.decryptOpening(
                    block.getEncryptedOpening(), tallyPrivateKey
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
    private void revealBlock(Block block, List<String> allowedAnswers, RSAPrivateKey tallyPrivateKey) {
        DecryptedOpening opening = decryptAndValidateOpening(block, allowedAnswers, tallyPrivateKey);
        if (opening.invalidReason() != null) {
            block.markInvalid(opening.invalidReason());
        } else {
            block.reveal(opening.candidate(), opening.salt());
        }
    }

    // Audits the referendum's blockchain: lifecycle invariants, hash links, Admin RSA signatures, and reveal integrity
    private boolean isChainValid(Referendum referendum, RSAPublicKey adminPublicKey, RSAPublicKey tallyPublicKey, List<Block> blocks) {
        ReferendumStatus status = referendum.getStatus();
        RSAPrivateKey revealedTallyPrivateKey = null;

        if (status == ReferendumStatus.KEY_CEREMONY) {
            return blocks.isEmpty() && referendum.getRevealedTallyPrivateKeyPem() == null;
        }
        if (status == ReferendumStatus.OPEN || status == ReferendumStatus.CLOSED) {
            if (referendum.getRevealedTallyPrivateKeyPem() != null) {
                return false;
            }
        } else if (status == ReferendumStatus.TALLIED) {
            if (referendum.getRevealedTallyPrivateKeyPem() == null) {
                return false;
            }
            try {
                revealedTallyPrivateKey = RsaKeys.privateKeyFromPem(referendum.getRevealedTallyPrivateKeyPem());
            } catch (IllegalStateException e) {
                return false;
            }
            if (!revealedTallyPrivateKey.getModulus().equals(tallyPublicKey.getModulus())) {
                return false;
            }
        } else {
            return false;
        }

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

            if (!isBlockRevealStateValid(current, referendum, revealedTallyPrivateKey)) {
                return false;
            }
        }
        return true;
    }

    private boolean isBlockRevealStateValid(Block block, Referendum referendum, RSAPrivateKey revealedTallyPrivateKey) {
        String candidate = block.getRevealedCandidate();
        String salt = block.getRevealedSalt();

        if (referendum.getStatus() != ReferendumStatus.TALLIED) {
            return !block.isInvalid() && candidate == null && salt == null;
        }

        if (block.isInvalid()) {
            return candidate == null
                    && salt == null
                    && decryptAndValidateOpening(block, referendum.getAllowedAnswers(), revealedTallyPrivateKey).invalidReason() != null;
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
        RSAPublicKey adminPublicKey = RsaKeys.publicKeyFromPem(referendum.getAdminPublicKeyPem());
        RSAPublicKey tallyPublicKey = RsaKeys.publicKeyFromPem(referendum.getTallyPublicKeyPem());
        return new ReferendumKeysResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.getStatus(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers()),
                adminPublicKey.getModulus().toString(),
                adminPublicKey.getPublicExponent().toString(),
                RsaKeys.publicKeyBase64(tallyPublicKey)
        );
    }

    // Builds the full public state of a referendum in a single fetch of referendum, blocks, and share metadata
    // shortcut: loads and verifies all blocks per request, paginate blocks and split audit when scaling to thousands of ballots
    public ReferendumDetailsResponse getReferendumDetails(Long referendumId) {
        Referendum referendum = getReferendum(referendumId);
        List<Block> blocks = getBlocks(referendumId);
        List<CommissionKeyShare> shares = shareRepository.findByReferendumIdOrderByShareIndexAsc(referendumId);
        return buildReferendumDetails(referendum, blocks, shares);
    }

    private ReferendumDetailsResponse buildReferendumDetails(
            Referendum referendum,
            List<Block> blocks,
            List<CommissionKeyShare> shares
    ) {
        RSAPublicKey adminPublicKey = RsaKeys.publicKeyFromPem(referendum.getAdminPublicKeyPem());
        RSAPublicKey tallyPublicKey = RsaKeys.publicKeyFromPem(referendum.getTallyPublicKeyPem());
        List<BlockDto> blockDtos = blocks.stream()
                .map(BlockDto::from)
                .toList();
        int claimedShares = (int) shares.stream().filter(CommissionKeyShare::isClaimed).count();
        int submittedShares = (int) shares.stream().filter(CommissionKeyShare::isSubmitted).count();
        String revealedKey = referendum.getStatus() == ReferendumStatus.TALLIED
                ? referendum.getRevealedTallyPrivateKeyPem()
                : null;

        return new ReferendumDetailsResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.getStatus(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers()),
                adminPublicKey.getModulus().toString(),
                adminPublicKey.getPublicExponent().toString(),
                RsaKeys.publicKeyBase64(tallyPublicKey),
                referendum.getTallySharesTotal(),
                referendum.getTallyThreshold(),
                claimedShares,
                submittedShares,
                revealedKey,
                isChainValid(referendum, adminPublicKey, tallyPublicKey, blocks),
                countVotes(referendum, blocks),
                countInvalidBallots(blocks),
                blockDtos
        );
    }

    private Referendum getReferendumForUpdate(Long referendumId) {
        return referendumRepository.findByIdForUpdate(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));
    }
}
