package ereferendum.dto;

import ereferendum.model.ReferendumStatus;

/**
 * Response returned after a commission member submits a verified key share for threshold decryption.
 */
public record KeyShareSubmitResponse(
        Long referendumId,
        int submittedShares,
        int threshold,
        ReferendumStatus status,
        boolean tallied
) {
}
