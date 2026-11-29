package ereferendum.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Anonymous ballot payload submitted to the public blockchain containing the SHA-256
 * vote commitment, unblinded Admin RSA signature, and Tally-encrypted vote opening.
 */
public record BallotSubmitRequest(
        @NotBlank(message = "Commitment is required")
        @Size(max = 80, message = "Commitment exceeds maximum length")
        @Pattern(regexp = "\\d+", message = "Commitment must be a positive integer")
        String commitmentX,

        @NotBlank(message = "Signature is required")
        @Size(max = 700, message = "Signature exceeds maximum length")
        @Pattern(regexp = "\\d+", message = "Signature must be a positive integer")
        String cleanSignature,

        @NotBlank(message = "Encrypted opening is required")
        @Size(max = 512, message = "Encrypted opening exceeds maximum length")
        @Pattern(regexp = "^[A-Za-z0-9+/=]+$", message = "Encrypted opening must be valid Base64")
        String encryptedOpening
) {
}