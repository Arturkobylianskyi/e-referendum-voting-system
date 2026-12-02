package ereferendum.dto;

import ereferendum.model.ReferendumStatus;

import java.util.List;
import java.util.Map;

/**
 * Complete public state of a referendum including its metadata, RSA public keys,
 * threshold key ceremony / tally status, blockchain integrity status, tally results, and block ledger.
 */
public record ReferendumDetailsResponse(
        Long id,
        String title,
        String question,
        ReferendumStatus status,
        boolean pollsOpen,
        List<String> allowedAnswers,
        String adminModulusN,
        String adminPublicExponentE,
        String tallyPublicKey,
        int tallySharesTotal,
        int tallyThreshold,
        int claimedShares,
        int submittedShares,
        String revealedTallyPrivateKeyPem,
        boolean chainValid,
        Map<String, Integer> results,
        int invalidBallots,
        List<BlockDto> blocks
) {
}
