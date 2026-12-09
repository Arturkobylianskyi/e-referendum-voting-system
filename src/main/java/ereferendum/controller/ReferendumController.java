package ereferendum.controller;

import ereferendum.dto.*;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.math.BigInteger;
import java.security.Principal;
import java.util.List;

/**
 * REST controller exposing public, voter, commission, and admin endpoints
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

    // Admin: create a new referendum in KEY_CEREMONY state
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a new referendum (ADMIN)")
    @SecurityRequirement(name = "bearerAuth")
    public ReferendumSummaryResponse createReferendum(@Valid @RequestBody CreateReferendumRequest request) {
        return ReferendumSummaryResponse.from(
                blockchain.createReferendum(request.title(), request.question(), request.allowedAnswers())
        );
    }

    // Commission: check whether the authenticated member already claimed and/or submitted a key share
    @GetMapping("/{id}/shares/status")
    @Operation(summary = "Check whether the authenticated commission member already claimed or submitted a key share (COMMISSION)")
    @SecurityRequirement(name = "bearerAuth")
    public KeyShareStatusResponse getKeyShareStatus(@PathVariable Long id, Principal principal) {
        String memberId = (principal != null) ? principal.getName() : null;
        return blockchain.getMemberShareStatus(id, memberId);
    }

    // Commission: claim a Shamir key share during KEY_CEREMONY (opens polls once all N shares are claimed)
    @PostMapping("/{id}/shares/claim")
    @Operation(summary = "Claim a threshold decryption key share during the key ceremony (COMMISSION)")
    @SecurityRequirement(name = "bearerAuth")
    public KeyShareClaimResponse claimKeyShare(@PathVariable Long id, Principal principal) {
        String memberId = (principal != null) ? principal.getName() : null;
        return blockchain.claimKeyShare(id, memberId);
    }

    // Voter: check whether the authenticated voter has already been authorized in this referendum
    @GetMapping("/{id}/authorization")
    @Operation(summary = "Check whether the authenticated voter already received a blind signature (VOTER)")
    @SecurityRequirement(name = "bearerAuth")
    public VoterAuthorizationStatusResponse getAuthorizationStatus(@PathVariable Long id, Principal principal) {
        String voterId = (principal != null) ? principal.getName() : null;
        return new VoterAuthorizationStatusResponse(admin.hasVoterAuthorized(id, voterId));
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

    // Admin: close voting (OPEN -> CLOSED) without decrypting ballots
    @PostMapping("/{id}/close")
    @Operation(summary = "Close referendum polls without decrypting ballots (ADMIN)")
    @SecurityRequirement(name = "bearerAuth")
    public ReferendumDetailsResponse closeReferendum(@PathVariable Long id) {
        return blockchain.closePolls(id);
    }

    // Commission: submit a verified Shamir key share while CLOSED (decrypts and tallies once K shares are received)
    @PostMapping("/{id}/shares/submit")
    @Operation(summary = "Submit a threshold decryption key share after polls close (COMMISSION)")
    @SecurityRequirement(name = "bearerAuth")
    public KeyShareSubmitResponse submitKeyShare(
            @PathVariable Long id,
            @Valid @RequestBody SubmitKeyShareRequest request,
            Principal principal
    ) {
        String memberId = (principal != null) ? principal.getName() : null;
        return blockchain.submitKeyShare(id, memberId, request.shareIndex(), request.shareValue());
    }
}
