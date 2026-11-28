package ereferendum.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/**
 * Anonymous ballot payload submitted to the public blockchain containing the SHA-256
 * vote commitment, unblinded Admin RSA signature, and Tally-encrypted vote opening.
 */
public record BallotSubmitRequest(
        @NotBlank(message = "Commitment is required")
        @Pattern(regexp = "\\d+", message = "Commitment must be a positive integer")
        String commitmentX,

        @NotBlank(message = "Signature is required")
        @Pattern(regexp = "\\d+", message = "Signature must be a positive integer")
        String cleanSignature,

        @NotBlank(message = "Encrypted opening is required")
        @Pattern(regexp = "\\d+", message = "Encrypted opening must be a positive integer")
        String encryptedOpening
) {
}