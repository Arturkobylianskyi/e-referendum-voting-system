package ereferendum.controller;

import ereferendum.dto.*;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;

import java.math.BigInteger;
import java.security.Principal;
import java.util.List;

/**
 * REST controller exposing public, voter, and admin endpoints
 */
@RestController
@RequestMapping("/api/referendums")
@Tag(name = "Referendums", description = "e-Referendum FOO protocol endpoints")
public class ReferendumController {

    private final ElectionAdmin admin;
    private final VotingBlockchain blockchain;

    public ReferendumController(ElectionAdmin admin, VotingBlockchain blockchain) {
        this.admin = admin;
        this.blockchain = blockchain;
    }

    // Public: list all referendums
    @GetMapping
    @Operation(summary = "List all referendums")
    public List<ReferendumSummaryResponse> getAllReferendums() {
        return blockchain.getAllReferendums().stream()
                .map(ReferendumSummaryResponse::from)
                .toList();
    }

    // Public: get referendum metadata and public RSA keys without full-chain verification
    @GetMapping("/{id}/keys")
    @Operation(summary = "Get referendum metadata and public RSA keys for ballot submission")
    public ReferendumKeysResponse getReferendumKeys(@PathVariable Long id) {
        return blockchain.getReferendumKeys(id);
    }

    // Public: get full referendum details, public RSA keys, blockchain blocks, and results
    @GetMapping("/{id}")
    @Operation(summary = "Get referendum details, public RSA keys, blockchain ledger, and tally results")
    public ReferendumDetailsResponse getReferendumDetails(@PathVariable Long id) {
        return blockchain.getReferendumDetails(id);
    }

    // Admin: create a new referendum
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a new referendum (ADMIN)")
    @SecurityRequirement(name = "bearerAuth")
    public ReferendumSummaryResponse createReferendum(@Valid @RequestBody CreateReferendumRequest request) {
        return ReferendumSummaryResponse.from(
                blockchain.createReferendum(request.title(), request.question(), request.allowedAnswers())
        );
    }

    // Voter: request an RSA blind signature on a blinded vote commitment
    @PostMapping("/{id}/authorize")
    @Operation(summary = "Request an RSA blind signature on a blinded vote commitment (VOTER)")
    @SecurityRequirement(name = "bearerAuth")
    public BlindSignResponse authorizeAndSign(
            @PathVariable Long id,
            @Valid @RequestBody BlindSignRequest request,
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
    @Operation(summary = "Submit an anonymous signed ballot to the blockchain")
    public BallotSubmitResponse submitBallot(@PathVariable Long id, @Valid @RequestBody BallotSubmitRequest request) {
        int blockIndex = blockchain.submitBallot(
                id,
                new BigInteger(request.commitmentX()),
                new BigInteger(request.cleanSignature()),
                request.encryptedOpening()
        );

        return new BallotSubmitResponse(blockIndex);
    }

    // Admin: close the referendum, automatically decrypt all ballots, and return final results
    @PostMapping("/{id}/close")
    @Operation(summary = "Close referendum polls and reveal all ballots (ADMIN)")
    @SecurityRequirement(name = "bearerAuth")
    public ReferendumDetailsResponse closeReferendum(@PathVariable Long id) {
        return blockchain.closePollsAndRevealAll(id);
    }
}