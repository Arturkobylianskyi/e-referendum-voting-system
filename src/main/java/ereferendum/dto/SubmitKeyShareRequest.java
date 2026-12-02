package ereferendum.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Request payload for submitting a commission member's Shamir key share after polls close.
 */
public record SubmitKeyShareRequest(
        @Min(value = 1, message = "Share index must be at least 1")
        int shareIndex,

        @NotBlank(message = "Share value is required")
        @Size(max = 80, message = "Share value exceeds maximum length")
        @Pattern(regexp = "^[0-9a-fA-F]+$", message = "Share value must be hexadecimal")
        String shareValue
) {
}
