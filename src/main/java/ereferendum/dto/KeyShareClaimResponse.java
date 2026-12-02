package ereferendum.dto;

import ereferendum.model.ReferendumStatus;

/**
 * Response returned once to a commission member claiming their Shamir key share during KEY_CEREMONY.
 */
public record KeyShareClaimResponse(
        Long referendumId,
        int shareIndex,
        String shareValue,
        String tallyPublicKeyFingerprint,
        int claimedShares,
        int totalShares,
        ReferendumStatus status
) {
}
