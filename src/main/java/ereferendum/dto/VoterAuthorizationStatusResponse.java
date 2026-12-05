package ereferendum.dto;

/**
 * Response indicating whether the authenticated voter has already been issued
 * a blind signature for the requested referendum.
 */
public record VoterAuthorizationStatusResponse(boolean authorized) {
}
