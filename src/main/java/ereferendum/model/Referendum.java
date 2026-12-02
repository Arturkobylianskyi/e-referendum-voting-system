package ereferendum.model;

import ereferendum.crypto.RsaKeys;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

/**
 * Represents a single referendum stored in PostgreSQL with its title,
 * question, allowed answers, lifecycle status, dedicated Admin RSA key pair,
 * and threshold-protected Tally RSA key pair.
 */
@Entity
@Table(name = "referendum")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Referendum {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false)
    private String question;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ReferendumStatus status = ReferendumStatus.KEY_CEREMONY;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "referendum_answers", joinColumns = @JoinColumn(name = "referendum_id"))
    @Column(name = "answer", nullable = false)
    private List<String> allowedAnswers;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String adminPublicKeyPem;

    @Column(columnDefinition = "TEXT")
    private String adminPrivateKeyPem;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String tallyPublicKeyPem;

    @Column(length = 64, nullable = false)
    private String tallyPublicKeyFingerprint;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String encryptedTallyPrivateKey;

    @Column(columnDefinition = "TEXT")
    private String revealedTallyPrivateKeyPem;

    @Column(nullable = false)
    private int tallySharesTotal;

    @Column(nullable = false)
    private int tallyThreshold;

    public Referendum(
            String title,
            String question,
            List<String> allowedAnswers,
            RsaKeys adminKeys,
            String tallyPublicKeyPem,
            String tallyPublicKeyFingerprint,
            String encryptedTallyPrivateKey,
            int tallySharesTotal,
            int tallyThreshold
    ) {
        this.title = title;
        this.question = question;
        this.status = ReferendumStatus.KEY_CEREMONY;
        this.allowedAnswers = new ArrayList<>(allowedAnswers);
        this.adminPublicKeyPem = adminKeys.publicKeyPem();
        this.adminPrivateKeyPem = adminKeys.privateKeyPem();
        this.tallyPublicKeyPem = tallyPublicKeyPem;
        this.tallyPublicKeyFingerprint = tallyPublicKeyFingerprint;
        this.encryptedTallyPrivateKey = encryptedTallyPrivateKey;
        this.tallySharesTotal = tallySharesTotal;
        this.tallyThreshold = tallyThreshold;
    }

    public boolean isPollsOpen() {
        return status == ReferendumStatus.OPEN;
    }

    public void openPolls() {
        this.status = ReferendumStatus.OPEN;
    }

    public void closePolls() {
        this.status = ReferendumStatus.CLOSED;
        this.adminPrivateKeyPem = null;
    }

    public void markTallied(String revealedTallyPrivateKeyPem) {
        this.status = ReferendumStatus.TALLIED;
        this.revealedTallyPrivateKeyPem = revealedTallyPrivateKeyPem;
    }
}
