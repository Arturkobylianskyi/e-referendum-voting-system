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
 * question, allowed answers, open/closed status, and dedicated Admin RSA key pair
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

    @Column(nullable = false)
    private boolean pollsOpen = true;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "referendum_answers", joinColumns = @JoinColumn(name = "referendum_id"))
    @Column(name = "answer", nullable = false)
    private List<String> allowedAnswers;

    @Column(columnDefinition = "TEXT", nullable = false)
    private String adminPublicKeyPem;

    @Column(columnDefinition = "TEXT")
    private String adminPrivateKeyPem;

    public Referendum(String title, String question, List<String> allowedAnswers, RsaKeys adminKeys) {
        this.title = title;
        this.question = question;
        this.allowedAnswers = new ArrayList<>(allowedAnswers);
        this.adminPublicKeyPem = adminKeys.publicKeyPem();
        this.adminPrivateKeyPem = adminKeys.privateKeyPem();
    }

    public void closePolls() {
        this.pollsOpen = false;
        this.adminPrivateKeyPem = null;
    }
}