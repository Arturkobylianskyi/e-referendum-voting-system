package ereferendum.dto;

import ereferendum.model.Referendum;
import ereferendum.model.ReferendumStatus;

import java.util.List;

/**
 * Public summary representation of a referendum.
 */
public record ReferendumSummaryResponse(
        Long id,
        String title,
        String question,
        ReferendumStatus status,
        boolean pollsOpen,
        List<String> allowedAnswers,
        int tallySharesTotal,
        int tallyThreshold
) {

    public static ReferendumSummaryResponse from(Referendum referendum) {
        return new ReferendumSummaryResponse(
                referendum.getId(),
                referendum.getTitle(),
                referendum.getQuestion(),
                referendum.getStatus(),
                referendum.isPollsOpen(),
                List.copyOf(referendum.getAllowedAnswers()),
                referendum.getTallySharesTotal(),
                referendum.getTallyThreshold()
        );
    }
}
