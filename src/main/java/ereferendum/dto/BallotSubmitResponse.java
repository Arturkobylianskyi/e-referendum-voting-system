package ereferendum.dto;

/**
 * Response returned after a signed ballot is appended to the referendum blockchain
 * @param blockIndex
 */
public record BallotSubmitResponse(int blockIndex) {
}
