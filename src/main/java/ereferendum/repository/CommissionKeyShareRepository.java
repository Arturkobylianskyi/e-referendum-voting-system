package ereferendum.repository;

import ereferendum.model.CommissionKeyShare;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA repository managing per-referendum Shamir key shares held by commission members.
 */
public interface CommissionKeyShareRepository extends JpaRepository<CommissionKeyShare, Long> {
    List<CommissionKeyShare> findByReferendumIdOrderByShareIndexAsc(Long referendumId);

    boolean existsByReferendumIdAndMemberId(Long referendumId, String memberId);

    Optional<CommissionKeyShare> findByReferendumIdAndMemberId(Long referendumId, String memberId);

    Optional<CommissionKeyShare> findFirstByReferendumIdAndClaimedFalseOrderByShareIndexAsc(Long referendumId);
}
