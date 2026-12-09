package ereferendum.dto;

/**
 * Response indicating whether the authenticated commission member has already
 * claimed and/or submitted their Shamir key share for the requested referendum.
 */
public record KeyShareStatusResponse(boolean claimed, boolean submitted) {
}
