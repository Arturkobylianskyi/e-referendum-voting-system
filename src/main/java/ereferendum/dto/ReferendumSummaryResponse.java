package ereferendum.dto;

import ereferendum.model.Referendum;

import java.util.List;

/**
 * Public summary representation of a referendum
 * @param id
 * @param title
 * @param question
 * @param pollsOpen
 * @param allowedAnswers
 */
public record ReferendumSummaryResponse(
        Long id,
        String title,
        String question,
        boolean pollsOpen,
        List<String> allowedAnswers
) {

    public static ReferendumSummaryResponse from(Referendum referendum){
        return new ReferendumSummaryResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers())
        );
    }

}
