package ereferendum.controller;

import ereferendum.dto.*;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.math.BigInteger;
import java.security.Principal;
import java.util.List;

/**
 * REST controller exposing public, voter, and admin endpoints
 */
@RestController
@RequestMapping("/api/referendums")
public class ReferendumController {

    private final ElectionAdmin admin;
    private final VotingBlockchain blockchain;

    public ReferendumController(ElectionAdmin admin, VotingBlockchain blockchain) {
        this.admin = admin;
        this.blockchain = blockchain;
    }

    // Public: list all referendums
    @GetMapping
    public List<ReferendumSummaryResponse> getAllReferendums() {
        return blockchain.getAllReferendums().stream()
                .map(ReferendumSummaryResponse::from)
                .toList();
    }

    // Public: get full referendum details, public RSA keys, blockchain blocks, and results
    @GetMapping("/{id}")
    public ReferendumDetailsResponse getReferendumDetails(@PathVariable Long id) {
        return blockchain.getReferendumDetails(id);
    }

    // Admin: create a new referendum
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ReferendumSummaryResponse createReferendum(@RequestBody CreateReferendumRequest request) {
        return ReferendumSummaryResponse.from(
                blockchain.createReferendum(request.title(), request.question(), request.allowedAnswers())
        );
    }

    // Voter: request an RSA blind signature on a blinded vote commitment
    @PostMapping("/{id}/authorize")
    public BlindSignResponse authorizeAndSign(
            @PathVariable Long id,
            @RequestBody BlindSignRequest request,
            Principal principal
    ) {
        String voterId = (principal != null) ? principal.getName() : null;
        BigInteger blindedMsg = new BigInteger(request.blindedMessage());
        BigInteger blindSig = admin.authorizeAndSign(id, voterId, blindedMsg);

        return new BlindSignResponse(blindSig.toString());
    }

    // Public: submit an unblinded signed ballot to the referendum blockchain
    @PostMapping("/{id}/ballots")
    @ResponseStatus(HttpStatus.CREATED)
    public BallotSubmitResponse submitBallot(@PathVariable Long id, @RequestBody BallotSubmitRequest request) {
        int blockIndex = blockchain.submitBallot(
                id,
                new BigInteger(request.commitmentX()),
                new BigInteger(request.cleanSignature()),
                new BigInteger(request.encryptedOpening())
        );

        return new BallotSubmitResponse(blockIndex);
    }

    // Admin: close the referendum, automatically decrypt all ballots, and return final results
    @PostMapping("/{id}/close")
    public ReferendumDetailsResponse closeReferendum(@PathVariable Long id) {
        blockchain.closePollsAndRevealAll(id);
        return blockchain.getReferendumDetails(id);
    }
}