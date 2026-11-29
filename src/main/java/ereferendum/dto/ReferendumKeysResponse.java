package ereferendum.dto;

import java.util.List;

/**
 * Lightweight public referendum metadata and RSA public keys needed by voters to cast a ballot
 * without loading or verifying the full blockchain ledger.
 */
public record ReferendumKeysResponse(
        Long id,
        String title,
        String question,
        boolean pollsOpen,
        List<String> allowedAnswers,
        String adminModulusN,
        String adminPublicExponentE,
        String tallyPublicKey
) {
}
