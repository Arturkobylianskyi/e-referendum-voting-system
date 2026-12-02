package ereferendum.model;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * Tracks one Shamir secret share slot for a referendum's Tally decryption key.
 * Plaintext share values exist only transiently before claim (KEY_CEREMONY) and
 * after submission prior to threshold reconstruction (CLOSED), and are wiped otherwise.
 */
@Entity
@Table(
        name = "commission_key_shares",
        uniqueConstraints = {
                @UniqueConstraint(columnNames = {"referendum_id", "share_index"}),
                @UniqueConstraint(columnNames = {"referendum_id", "member_id"})
        }
)
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class CommissionKeyShare {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "referendum_id", nullable = false)
    private Referendum referendum;

    @Column(name = "share_index", nullable = false)
    private int shareIndex;

    @Column(length = 64, nullable = false)
    private String shareHash;

    @Column(name = "member_id")
    private String memberId;

    @Column(length = 80)
    private String pendingShareValue;

    @Column(nullable = false)
    private boolean claimed = false;

    @Column(length = 80)
    private String submittedShareValue;

    @Column(nullable = false)
    private boolean submitted = false;

    public CommissionKeyShare(Referendum referendum, int shareIndex, String shareHash, String pendingShareValue) {
        this.referendum = referendum;
        this.shareIndex = shareIndex;
        this.shareHash = shareHash;
        this.pendingShareValue = pendingShareValue;
    }

    public String claim(String memberId) {
        if (this.claimed || this.pendingShareValue == null) {
            throw new IllegalStateException("Key share has already been claimed");
        }
        String value = this.pendingShareValue;
        this.memberId = memberId;
        this.claimed = true;
        this.pendingShareValue = null;
        return value;
    }

    public void recordSubmission(String canonicalHex) {
        this.submitted = true;
        this.submittedShareValue = canonicalHex;
    }

    public void wipeSubmittedShare() {
        this.submittedShareValue = null;
    }
}
