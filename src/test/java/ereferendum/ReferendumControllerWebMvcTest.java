package ereferendum;

import ereferendum.config.SecurityConfig;
import ereferendum.controller.ReferendumController;
import ereferendum.crypto.RsaKeys;
import ereferendum.dto.BlockDto;
import ereferendum.dto.ReferendumDetailsResponse;
import ereferendum.dto.ReferendumKeysResponse;
import ereferendum.exception.GlobalExceptionHandler;
import ereferendum.exception.ReferendumStateException;
import ereferendum.model.Block;
import ereferendum.model.Referendum;
import ereferendum.service.ElectionAdmin;
import ereferendum.service.VotingBlockchain;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigInteger;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(ReferendumController.class)
@Import({SecurityConfig.class, GlobalExceptionHandler.class})
class ReferendumControllerWebMvcTest {

    private static final RsaKeys TEST_KEYS = RsaKeys.generate();

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private ElectionAdmin admin;

    @MockitoBean
    private VotingBlockchain blockchain;

    @MockitoBean
    private JwtDecoder jwtDecoder;

    private Jwt mockJwt(String tokenValue, String subject, String... roles) {
        Jwt jwt = Jwt.withTokenValue(tokenValue)
                .header("alg", "none")
                .subject(subject)
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300))
                .claim("realm_access", Map.of("roles", List.of(roles)))
                .build();
        when(jwtDecoder.decode(tokenValue)).thenReturn(jwt);
        return jwt;
    }

    @Test
    void shouldAllowPublicAccessToListReferendums() throws Exception {
        Referendum ref = new Referendum(
                "Referendum 2026", "Czy jesteś za?", List.of("TAK", "NIE"), TEST_KEYS, TEST_KEYS.publicKeyFingerprint()
        );
        when(blockchain.getAllReferendums()).thenReturn(List.of(ref));

        mockMvc.perform(get("/api/referendums"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title").value("Referendum 2026"))
                .andExpect(jsonPath("$[0].pollsOpen").value(true))
                .andExpect(jsonPath("$[0].allowedAnswers[0]").value("TAK"));
    }

    @Test
    void shouldAllowPublicAccessToReferendumKeysWithoutFullAudit() throws Exception {
        ReferendumKeysResponse keys = new ReferendumKeysResponse(
                1L, "Test", "Q?", true, List.of("TAK", "NIE"),
                "12345", "65537", "dGFsbHlQdWJsaWNLZXk="
        );
        when(blockchain.getReferendumKeys(1L)).thenReturn(keys);

        mockMvc.perform(get("/api/referendums/1/keys"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Test"))
                .andExpect(jsonPath("$.pollsOpen").value(true))
                .andExpect(jsonPath("$.adminModulusN").value("12345"))
                .andExpect(jsonPath("$.adminPublicExponentE").value("65537"))
                .andExpect(jsonPath("$.tallyPublicKey").value("dGFsbHlQdWJsaWNLZXk="));

        verify(blockchain).getReferendumKeys(1L);
        verify(blockchain, never()).getReferendumDetails(any());
    }

    @Test
    void shouldAllowAnonymousBallotSubmission() throws Exception {
        when(blockchain.submitBallot(eq(1L), eq(BigInteger.valueOf(111)), eq(BigInteger.valueOf(222)), eq("YWJjMTIz")))
                .thenReturn(0);

        mockMvc.perform(post("/api/referendums/1/ballots")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "commitmentX": "111",
                                  "cleanSignature": "222",
                                  "encryptedOpening": "YWJjMTIz"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.blockIndex").value(0));
    }

    @Test
    void shouldRejectCreatingReferendumWithoutToken() throws Exception {
        mockMvc.perform(post("/api/referendums")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Test",
                                  "question": "Question?",
                                  "allowedAnswers": ["TAK", "NIE"]
                                }
                                """))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void shouldRejectCreatingReferendumForVoterRole() throws Exception {
        mockJwt("voter-token", "voter-1", "VOTER");

        mockMvc.perform(post("/api/referendums")
                        .header("Authorization", "Bearer voter-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Test",
                                  "question": "Question?",
                                  "allowedAnswers": ["TAK", "NIE"]
                                }
                                """))
                .andExpect(status().isForbidden());
    }

    @Test
    void shouldAllowAdminToCreateReferendum() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");
        Referendum created = new Referendum(
                "Test", "Question?", List.of("TAK", "NIE"), TEST_KEYS, TEST_KEYS.publicKeyFingerprint()
        );
        when(blockchain.createReferendum("Test", "Question?", List.of("TAK", "NIE"))).thenReturn(created);

        mockMvc.perform(post("/api/referendums")
                        .header("Authorization", "Bearer admin-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Test",
                                  "question": "Question?",
                                  "allowedAnswers": ["TAK", "NIE"]
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Test"))
                .andExpect(jsonPath("$.question").value("Question?"));
    }

    @Test
    void shouldAllowVoterToAuthorizeAndUseJwtSubjectAsVoterId() throws Exception {
        mockJwt("voter-token", "voter-42", "VOTER");
        when(admin.authorizeAndSign(1L, "voter-42", BigInteger.valueOf(98765)))
                .thenReturn(BigInteger.valueOf(54321));

        mockMvc.perform(post("/api/referendums/1/authorize")
                        .header("Authorization", "Bearer voter-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "blindedMessage": "98765"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.blindSignature").value("54321"));

        verify(admin).authorizeAndSign(1L, "voter-42", BigInteger.valueOf(98765));
    }

    @Test
    void shouldRejectAuthorizeForAdminWithoutVoterRole() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");

        mockMvc.perform(post("/api/referendums/1/authorize")
                        .header("Authorization", "Bearer admin-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "blindedMessage": "98765"
                                }
                                """))
                .andExpect(status().isForbidden());
    }

    @Test
    void shouldReturn400WithFieldErrorsWhenValidationFails() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");

        mockMvc.perform(post("/api/referendums")
                        .header("Authorization", "Bearer admin-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "",
                                  "question": "Question?",
                                  "allowedAnswers": ["ONLY_ONE"]
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Validation failed"))
                .andExpect(jsonPath("$.details.title").exists())
                .andExpect(jsonPath("$.details.allowedAnswers").exists());
    }

    @Test
    void shouldReturn400WhenBallotContainsNonNumericValues() throws Exception {
        mockMvc.perform(post("/api/referendums/1/ballots")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "commitmentX": "not-a-number",
                                  "cleanSignature": "222",
                                  "encryptedOpening": "333"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.commitmentX").exists());
    }

    @Test
    void shouldReturn404WhenReferendumNotFound() throws Exception {
        when(blockchain.getReferendumDetails(999L))
                .thenThrow(new NoSuchElementException("Referendum not found: 999"));

        mockMvc.perform(get("/api/referendums/999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Referendum not found: 999"));
    }

    @Test
    void shouldReturn409WhenClosingAlreadyClosedReferendum() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");
        when(blockchain.closePollsAndRevealAll(1L))
                .thenThrow(new ReferendumStateException("Polls are already closed"));

        mockMvc.perform(post("/api/referendums/1/close")
                        .header("Authorization", "Bearer admin-token"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Polls are already closed"));
    }

    @Test
    void shouldReturn500WithoutLeakingDetailsOnInternalKeyError() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");
        when(blockchain.closePollsAndRevealAll(1L))
                .thenThrow(new IllegalStateException("Failed to decode RSA private key from PEM"));

        mockMvc.perform(post("/api/referendums/1/close")
                        .header("Authorization", "Bearer admin-token"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error").value("Internal server error"))
                .andExpect(content().string(not(containsString("PEM"))));
    }

    @Test
    void shouldAllowAdminToCloseReferendum() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");
        ReferendumDetailsResponse details = new ReferendumDetailsResponse(
                1L, "Test", "Q?", false, List.of("TAK", "NIE"),
                "1", "2", "dGFsbHlQdWJsaWNLZXk=", true, Map.of("TAK", 1, "NIE", 0), 0, List.of()
        );
        when(blockchain.closePollsAndRevealAll(1L)).thenReturn(details);

        mockMvc.perform(post("/api/referendums/1/close")
                        .header("Authorization", "Bearer admin-token"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pollsOpen").value(false))
                .andExpect(jsonPath("$.results.TAK").value(1));

        verify(blockchain).closePollsAndRevealAll(1L);
        verify(blockchain, never()).getReferendumDetails(any());
    }

    @Test
    void shouldDenyUnknownEndpointsByDefault() throws Exception {
        mockJwt("admin-token", "admin-1", "ADMIN");

        mockMvc.perform(get("/api/unknown")
                        .header("Authorization", "Bearer admin-token"))
                .andExpect(status().isForbidden());
    }

    @Test
    void shouldAllowCorsPreflightFromFrontendOrigin() throws Exception {
        mockMvc.perform(options("/api/referendums")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }

    @Test
    void shouldRejectOversizedBallotFields() throws Exception {
        String tooLongCommitment = "1".repeat(81);

        mockMvc.perform(post("/api/referendums/1/ballots")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "commitmentX": "%s",
                                  "cleanSignature": "222",
                                  "encryptedOpening": "333"
                                }
                                """.formatted(tooLongCommitment)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.commitmentX").exists());
    }

    @Test
    void shouldHandleExceptionWithNullMessageSafely() throws Exception {
        when(blockchain.getReferendumDetails(404L))
                .thenThrow(new NoSuchElementException());

        mockMvc.perform(get("/api/referendums/404"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Not Found"));
    }

    @Test
    void shouldReturn400WhenEncryptedOpeningIsNotBase64() throws Exception {
        mockMvc.perform(post("/api/referendums/1/ballots")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "commitmentX": "111",
                                  "cleanSignature": "222",
                                  "encryptedOpening": "not valid base64!"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.encryptedOpening").exists());
    }

    @Test
    void shouldReturn400WhenJsonBodyIsMalformed() throws Exception {
        mockMvc.perform(post("/api/referendums/1/ballots")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{bad"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Malformed request payload or parameter"));
    }

    @Test
    void shouldReturn400WhenReferendumIdIsNotNumeric() throws Exception {
        mockMvc.perform(get("/api/referendums/abc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Malformed request payload or parameter"));
    }

    @Test
    void shouldExposeVerifiableCryptographicFieldsInBlockDto() throws Exception {
        Referendum ref = new Referendum(
                "Test", "Q?", List.of("TAK", "NIE"), TEST_KEYS, TEST_KEYS.publicKeyFingerprint()
        );
        Block sealed = new Block(ref, 0, BigInteger.valueOf(255), BigInteger.valueOf(98765), "c2VhbGVk", "0000000000000000");

        Block revealed = new Block(ref, 1, BigInteger.valueOf(256), BigInteger.valueOf(54321), "cmV2ZWFsZWQ=", sealed.getCurrentHash());
        revealed.reveal("TAK", "deadbeef");

        Block invalid = new Block(ref, 2, BigInteger.valueOf(257), BigInteger.valueOf(12345), "aW52YWxpZA==", revealed.getCurrentHash());
        invalid.markInvalid("corrupted payload format");

        ReferendumDetailsResponse details = new ReferendumDetailsResponse(
                1L, "Test", "Q?", false, List.of("TAK", "NIE"),
                "1", "2", "dGFsbHlQdWJsaWNLZXk=", true, Map.of("TAK", 1, "NIE", 0), 1,
                List.of(BlockDto.from(sealed), BlockDto.from(revealed), BlockDto.from(invalid))
        );
        when(blockchain.getReferendumDetails(1L)).thenReturn(details);

        mockMvc.perform(get("/api/referendums/1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.blocks[0].commitmentHex").value("ff"))
                .andExpect(jsonPath("$.blocks[0].cleanSignature").value("98765"))
                .andExpect(jsonPath("$.blocks[0].encryptedOpening").value("c2VhbGVk"))
                .andExpect(jsonPath("$.blocks[0].status").value("[SEALED]"))
                .andExpect(jsonPath("$.blocks[0].revealedSalt").value(nullValue()))
                .andExpect(jsonPath("$.blocks[1].cleanSignature").value("54321"))
                .andExpect(jsonPath("$.blocks[1].encryptedOpening").value("cmV2ZWFsZWQ="))
                .andExpect(jsonPath("$.blocks[1].status").value("TAK"))
                .andExpect(jsonPath("$.blocks[1].revealedSalt").value("deadbeef"))
                .andExpect(jsonPath("$.blocks[2].cleanSignature").value("12345"))
                .andExpect(jsonPath("$.blocks[2].encryptedOpening").value("aW52YWxpZA=="))
                .andExpect(jsonPath("$.blocks[2].status").value("[INVALID: corrupted payload format]"))
                .andExpect(jsonPath("$.blocks[2].revealedSalt").value(nullValue()));
    }
}