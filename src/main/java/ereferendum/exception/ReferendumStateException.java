package ereferendum.exception;

/**
 * Thrown when an operation conflicts with the current referendum lifecycle state.
 */
public class ReferendumStateException extends RuntimeException {
    public ReferendumStateException(String message) {
        super(message);
    }
}
