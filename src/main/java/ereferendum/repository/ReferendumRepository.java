package ereferendum.repository;

import ereferendum.model.Referendum;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA repository managing Referendum entities in PostgreSQL
 */
public interface ReferendumRepository extends JpaRepository<Referendum, Long> {
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT r FROM Referendum r WHERE r.id = :id")
    Optional<Referendum> findByIdForShare(@Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM Referendum r WHERE r.id = :id")
    Optional<Referendum> findByIdForUpdate(@Param("id") Long id);

    @Query("SELECT r.adminPublicKeyPem FROM Referendum r WHERE r.id = :id")
    Optional<String> findAdminPublicKeyPemById(@Param("id") Long id);

    @Query("SELECT r FROM Referendum r LEFT JOIN FETCH r.allowedAnswers ORDER BY r.id")
    List<Referendum> findAllWithAllowedAnswersOrderById();
}
