package ereferendum.dto;


import ereferendum.model.Block;

/**
 * Public representation of a single block on the referendum blockchain.
 * @param index
 * @param previousHash
 * @param currentHash
 * @param commitmentHex
 * @param cleanSignature
 * @param encryptedOpening
 * @param status
 * @param revealedSalt
 */
public record BlockDto(
        int index,
        String previousHash,
        String currentHash,
        String commitmentHex,
        String cleanSignature,
        String encryptedOpening,
        String status,
        String revealedSalt
) {

    public static BlockDto from(Block block) {
        String salt = (!block.isInvalid() && block.getRevealedCandidate() != null)
                ? block.getRevealedSalt()
                : null;
        return new BlockDto(
                block.getIndex(),
                block.getPreviousHash(),
                block.getCurrentHash(),
                block.getCommitmentX().toString(16),
                block.getCleanSignature().toString(),
                block.getEncryptedOpening(),
                block.formatStatus(),
                salt
        );
    }
}
