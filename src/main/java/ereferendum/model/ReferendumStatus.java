package ereferendum.model;

/**
 * Lifecycle status of a referendum with threshold tally decryption.
 */
public enum ReferendumStatus {
    KEY_CEREMONY,
    OPEN,
    CLOSED,
    TALLIED
}
