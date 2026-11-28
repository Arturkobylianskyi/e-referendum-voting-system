package ereferendum.model;

import ereferendum.crypto.VoteCommitment;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.math.BigInteger;

/**
 * Represents a single block in the voting blockchain storing one sealed ballot
 * and its revealed state after polls close
 */
@Entity
@Table(
        name = "blocks",
        uniqueConstraints = {
                @UniqueConstraint(columnNames = {"referendum_id", "block_index"}),
                @UniqueConstraint(columnNames = {"referendum_id", "commitment_x"})
        }
)
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Block{

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "referendum_id", nullable = false)
    private Referendum referendum;

    @Column(name = "block_index", nullable = false)
    private int index;

    @Column(name = "commitment_x", precision = 700, nullable = false)
    private BigInteger commitmentX;

    @Column(precision = 700, nullable = false)
    private BigInteger cleanSignature;

    @Column(precision = 700, nullable = false)
    private BigInteger encryptedOpening;

    @Column(nullable = false)
    private String previousHash;

    @Column(nullable = false)
    private String currentHash;

    private String revealedCandidate = null;
    private String revealedSalt = null;

    private boolean invalid = false;
    private String invalidReason = null;




    public Block(int index, BigInteger commitmentX, BigInteger cleanSignature, BigInteger encryptedOpening, String previousHash){
        this.index = index;
        this.commitmentX =commitmentX;
        this.cleanSignature = cleanSignature;
        this.encryptedOpening = encryptedOpening;
        this.previousHash = previousHash;
        this.currentHash = calculateHash();
    }

    public Block(Referendum referendum, int index, BigInteger commitmentX, BigInteger cleanSignature, BigInteger encryptedOpening, String previousHash){
        this(index, commitmentX, cleanSignature, encryptedOpening, previousHash);
        this.referendum =  referendum;
    }

    // Computes SHA-256 hash of the block's immutable fields
    public String calculateHash() {
        String blockData = index + ":" + commitmentX.toString(16) + ":" + cleanSignature.toString(16) + ":" + encryptedOpening.toString(16);
        return VoteCommitment.createCommitment(blockData, previousHash).toString(16);
    }

    // Stores the decrypted vote and salt once the ballot is verified
    public void reveal(String candidate, String salt){
        this.revealedCandidate = candidate;
        this.revealedSalt = salt;
    }

    // Mark the ballot as invalid with a reason if decryption or verification fails
    public void markInvalid(String reason){
        this.invalid = true;
        this.invalidReason = reason;
    }

    // Returns readable ballot status
    public String formatStatus(){
        if(revealedCandidate != null){
            return revealedCandidate;
        }

        if(invalid){
            return String.format("[INVALID: %s]", invalidReason);
        }

        return "[SEALED]";
    }


}