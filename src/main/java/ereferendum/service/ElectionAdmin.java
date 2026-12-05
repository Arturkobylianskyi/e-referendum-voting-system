package ereferendum.service;

import ereferendum.crypto.BlindSignatureMath;
import ereferendum.crypto.RsaKeys;
import ereferendum.model.Referendum;
import ereferendum.model.VoterAuthorization;
import ereferendum.repository.ReferendumRepository;
import ereferendum.repository.VoteAuthorizationRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigInteger;
import java.security.interfaces.RSAPrivateKey;
import java.util.NoSuchElementException;

/**
 * Registration authority responsible for verifying voter eligibility
 * and issuing per-referendum RSA blind signatures on blinded vote commitments
 */
@Service
public class ElectionAdmin {

    private final ReferendumRepository referendumRepository;
    private final VoteAuthorizationRepository authRepository;

    public ElectionAdmin(
            ReferendumRepository referendumRepository,
            VoteAuthorizationRepository authRepository
    ) {
        this.referendumRepository = referendumRepository;
        this.authRepository = authRepository;
    }

    // Verifies voter eligibility and blind-signs their commitment using this referendum's Admin RSA key
    @Transactional
    public BigInteger authorizeAndSign(Long referendumId, String voterId, BigInteger blindedMsg) throws SecurityException {
        if (voterId == null || voterId.isBlank()) {
            throw new SecurityException("Rejected: Voter ID cannot be blank");
        }

        Referendum referendum = referendumRepository.findByIdForShare(referendumId)
                .orElseThrow(() -> new NoSuchElementException("Referendum not found: " + referendumId));

        if (!referendum.isPollsOpen()) {
            throw new SecurityException("Rejected: polls are not open");
        }

        RSAPrivateKey adminPrivateKey = RsaKeys.privateKeyFromPem(referendum.getAdminPrivateKeyPem());
        BigInteger modulusN = adminPrivateKey.getModulus();
        if (blindedMsg == null
                || blindedMsg.compareTo(BigInteger.ONE) <= 0
                || blindedMsg.compareTo(modulusN) >= 0) {
            throw new SecurityException("Rejected: blinded message out of range");
        }

        if (authRepository.existsByReferendumIdAndVoterId(referendumId, voterId)) {
            throw new SecurityException("Rejected: Voter " + voterId + " has already received a blind signature!");
        }

        authRepository.save(new VoterAuthorization(referendum, voterId));
        return BlindSignatureMath.blindSign(blindedMsg, adminPrivateKey.getPrivateExponent(), modulusN);
    }

    // Checks whether the voter has already been authorized for this referendum without revealing any ballot
    @Transactional(readOnly = true)
    public boolean hasVoterAuthorized(Long referendumId, String voterId) {
        if (voterId == null || voterId.isBlank()) {
            throw new SecurityException("Rejected: Voter ID cannot be blank");
        }
        if (!referendumRepository.existsById(referendumId)) {
            throw new NoSuchElementException("Referendum not found: " + referendumId);
        }
        return authRepository.existsByReferendumIdAndVoterId(referendumId, voterId);
    }
}