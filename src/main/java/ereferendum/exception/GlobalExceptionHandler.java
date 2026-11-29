package ereferendum.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;

/**
 * Global exception handler
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    // Returns 400 Bad Request when input arguments or referendum parameters are invalid
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleIllegalArgumentException(IllegalArgumentException ex) {
        return errorResponse(HttpStatus.BAD_REQUEST, ex.getMessage());
    }

    // Returns 400 Bad Request when request JSON is malformed or path/query parameter has invalid type
    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Map<String, String>> handleMalformedRequest(Exception ex) {
        return errorResponse(HttpStatus.BAD_REQUEST, "Malformed request payload or parameter");
    }

    // Returns 400 Bad Request with per-field errors when @Valid DTO validation fails
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, Object>> handleValidationException(MethodArgumentNotValidException ex) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        for (FieldError error : ex.getBindingResult().getFieldErrors()) {
            String message = (error.getDefaultMessage() != null) ? error.getDefaultMessage() : "Invalid value";
            fieldErrors.put(error.getField(), message);
        }
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(Map.of("error", "Validation failed", "details", fieldErrors));
    }

    // Returns 403 Forbidden when cryptographic verification or voter authorization fails
    @ExceptionHandler(SecurityException.class)
    public ResponseEntity<Map<String, String>> handleSecurityException(SecurityException ex) {
        return errorResponse(HttpStatus.FORBIDDEN, ex.getMessage());
    }

    // Returns 404 Not Found when a requested referendum does not exist
    @ExceptionHandler(NoSuchElementException.class)
    public ResponseEntity<Map<String, String>> handleNotFoundException(NoSuchElementException ex) {
        return errorResponse(HttpStatus.NOT_FOUND, ex.getMessage());
    }

    // Returns 409 Conflict when an operation violates the current referendum state
    @ExceptionHandler(ReferendumStateException.class)
    public ResponseEntity<Map<String, String>> handleReferendumStateException(ReferendumStateException ex) {
        return errorResponse(HttpStatus.CONFLICT, ex.getMessage());
    }

    // Returns 409 Conflict when a database uniqueness constraint is violated (e.g. concurrent duplicate vote)
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> handleDataIntegrityViolation(DataIntegrityViolationException ex) {
        return errorResponse(HttpStatus.CONFLICT, "Operation conflicted with existing data");
    }

    // Returns 500 Internal Server Error for unexpected internal state failures without leaking details
    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<Map<String, String>> handleIllegalStateException(IllegalStateException ex) {
        log.error("Unexpected internal state error", ex);
        return errorResponse(HttpStatus.INTERNAL_SERVER_ERROR, "Internal server error");
    }

    private ResponseEntity<Map<String, String>> errorResponse(HttpStatus status, String message) {
        String safeMessage = (message != null && !message.isBlank()) ? message : status.getReasonPhrase();
        return ResponseEntity.status(status).body(Map.of("error", safeMessage));
    }


}
