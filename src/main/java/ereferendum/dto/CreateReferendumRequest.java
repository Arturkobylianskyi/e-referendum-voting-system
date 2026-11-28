package ereferendum.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Request payload sent by an Admin to create a new referendum
 * @param title
 * @param question
 * @param allowedAnswers
 */
public record CreateReferendumRequest(
        @NotBlank(message = "Title cannot be blank")
        String title,

        @NotBlank(message = "Question cannot be blank")
        String question,

        @NotNull(message = "Allowed answers are required")
        @Size(min = 2, message = "Referendum needs at least 2 answers")
        List<@NotBlank(message = "Answer cannot be blank") String> allowedAnswers
) {
}
