package ereferendum.dto;


import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Request payload containing the blinded commitment sent by an authenticated voter
 * @param blindedMessage
 */
public record BlindSignRequest(
        @NotBlank(message = "Blinded message is required")
        @Size(max = 700, message = "Blinded message exceeds maximum length")
        @Pattern(regexp = "\\d+", message = "Blinded message must be a positive integer")
        String blindedMessage
) {

}
