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
        @Size(max = 200, message = "Title must be at most 200 characters")
        String title,

        @NotBlank(message = "Question cannot be blank")
        @Size(max = 255, message = "Question must be at most 255 characters")
        String question,

        @NotNull(message = "Allowed answers are required")
        @Size(min = 2, max = 20, message = "Referendum must have between 2 and 20 answers")
        List<@NotBlank(message = "Answer cannot be blank") @Size(max = 80, message = "Answer must be at most 80 characters") String> allowedAnswers
) {
}
