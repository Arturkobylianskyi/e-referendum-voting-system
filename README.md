# E-Referendum System

> **Academic Prototype Notice:** This repository contains an educational and research simulation of an anonymous electronic referendum system developed as a diploma thesis project. It is not an official government voting platform and does not collect or process real personal identification numbers.

Full-stack web application implementing an anonymous online referendum system. The system solves the fundamental challenge of electronic voting — **verifying voter eligibility while preserving complete ballot secrecy** — by combining **Chaum's RSA Blind Signatures** (FOO / Sensus protocol), **Threshold Tally Decryption (Shamir 2-of-3 Secret Sharing)**, and a tamper-evident **Blockchain** ballot ledger stored in **PostgreSQL**.

## Key Features

- **External Identity & Role Management (Keycloak)** - Delegates user authentication and eligibility verification to an OAuth2/OIDC identity provider (`ADMIN`, `COMMISSION`, and `VOTER` roles) without storing sensitive personal data in the voting application.
- **Cryptographic Ballot Secrecy** - Voters blind their vote commitment in the browser before requesting an RSA blind signature from the `ElectionAdmin`, ensuring the administrator never sees the voter's choice.
- **Unlinkable Anonymous Ballot Submission** - The voter unblinds the RSA signature locally in the browser and submits the signed commitment to the public blockchain endpoint without any user token, separating *who voted* from *how they voted*.
- **Threshold Tally Decryption (Shamir 2-of-3)** - Each referendum has its own 2048-bit Tally RSA key pair wrapped with AES-256-GCM; the AES key is split into `n = 3` Shamir shares (`k = 2` threshold) over $GF(2^{256} + 297)$ and distributed to `COMMISSION` members. While voting is `OPEN`, neither `ADMIN` nor the backend/database holds the decryption key.
- **Tamper-Evident Multi-Referendum Blockchain** - Supports multiple concurrent referendums stored in PostgreSQL, with public SHA-256 hash-chain auditing (`isChainValid`) and post-tally publication of the referendum's `revealedTallyPrivateKeyPem` so external auditors can independently verify `[INVALID]` ballots.

## Referendum Lifecycle & Threat Model

```text
KEY_CEREMONY ──(all 3 COMMISSION members claim shares)──▶ OPEN
                                                            │ (POST /close by ADMIN)
                                                            ▼
                                                          CLOSED
                                                            │ (2 of 3 valid shares submitted)
                                                            ▼
                                                         TALLIED
```

1. **`KEY_CEREMONY`:** `ADMIN` creates a referendum. The backend generates per-referendum Admin and Tally RSA key pairs, encrypts the Tally private key with a random AES-256-GCM key bound via AAD to the Tally public key fingerprint, splits the AES key into 3 Shamir shares, and stores SHA-256 share hashes. Voting is rejected (`403`). As each `COMMISSION` member claims a share, its plaintext `pendingShareValue` is wiped from PostgreSQL immediately. Once all 3 shares are claimed, the referendum transitions to `OPEN`.
2. **`OPEN`:** Zero plaintext decryption keys or shares exist on the server or in PostgreSQL. Voters obtain blind signatures and submit sealed ballots (`[SEALED]`).
3. **`CLOSED`:** `ADMIN` closes polls, freezing the ballot box and wiping `adminPrivateKeyPem` without decrypting votes.
4. **`TALLIED`:** Once 2 distinct `COMMISSION` members submit verified shares, the AES key is reconstructed in memory, the Tally RSA private key is decrypted, all ballots are revealed or marked `[INVALID]`, all `submittedShareValue` fields are wiped, and `revealedTallyPrivateKeyPem` is published for independent auditing.

> **Threat-Model Boundary (Trusted Dealer vs. DKG):** Key splitting occurs inside `createReferendum` during `KEY_CEREMONY` before any ballots exist (Trusted Dealer model). Once all shares are claimed and status becomes `OPEN`, zero decryption key material exists on the server or in PostgreSQL. In a production deployment, the Trusted Dealer step would be replaced by Distributed Key Generation (DKG).

## Tech Stack

- **Backend:** Java 25, Spring Boot 4.1.2 (Spring Web, Spring Data JPA, Spring Security OAuth2 Resource Server), Lombok, Maven
- **Database & Identity Provider:** PostgreSQL 18, Keycloak (Docker Compose)
- **Frontend:** React, Vite, Web Crypto API & native JavaScript `BigInt`
- **Testing:** JUnit Jupiter 6, Mockito, Spring WebMvcTest, Testcontainers (PostgreSQL 18)

## Project Structure

```text
eReferendumTest/
├── docker-compose.yml               # PostgreSQL 18 and Keycloak containers
├── ereferendum-realm.json           # Auto-imported Keycloak realm, roles, and test accounts
├── pom.xml                          # Maven configuration (Spring Boot 4.1.2, Java 25)
├── src/
│   ├── main/java/ereferendum/
│   │   ├── config/                  # SecurityConfig, OpenApiConfig
│   │   ├── controller/              # ReferendumController (REST API endpoints)
│   │   ├── crypto/                  # RsaKeys, BlindSignatureMath, VoteCommitment, AesGcmCrypto, ShamirSecretSharing
│   │   ├── dto/                     # Request and response JSON records
│   │   ├── exception/               # GlobalExceptionHandler, ReferendumStateException
│   │   ├── model/                   # JPA entities (Referendum, ReferendumStatus, Block, VoterAuthorization, CommissionKeyShare)
│   │   ├── repository/              # Spring Data JPA repositories
│   │   ├── service/                 # ElectionAdmin, VotingBlockchain
│   │   └── EreferendumApplication.java
│   └── test/java/ereferendum/
│       ├── ThresholdCryptoTest.java
│       ├── FooProtocolSecurityTest.java
│       ├── ReferendumControllerWebMvcTest.java
│       └── ReferendumDatabaseIntegrationTest.java
└── frontend/                        # React (Vite) web application
```

## REST API Overview

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/referendums` | Public | List all referendums with lifecycle status and threshold parameters |
| `GET` | `/api/referendums/{id}/keys` | Public | Get lightweight metadata and public RSA keys for ballot submission |
| `GET` | `/api/referendums/{id}` | Public | Get referendum details, public RSA keys, share status, blocks, and results |
| `POST` | `/api/referendums` | `ROLE_ADMIN` | Create a new referendum in `KEY_CEREMONY` state |
| `POST` | `/api/referendums/{id}/shares/claim` | `ROLE_COMMISSION` | Claim one Shamir key share during `KEY_CEREMONY` (transitions to `OPEN` on final claim) |
| `POST` | `/api/referendums/{id}/authorize` | `ROLE_VOTER` | Verify voter eligibility and issue an RSA blind signature while `OPEN` |
| `POST` | `/api/referendums/{id}/ballots` | Public (Anonymous) | Submit an unblinded signed ballot to the blockchain while `OPEN` |
| `POST` | `/api/referendums/{id}/close` | `ROLE_ADMIN` | Freeze polls (`OPEN → CLOSED`) and wipe `adminPrivateKeyPem` without decrypting ballots |
| `POST` | `/api/referendums/{id}/shares/submit` | `ROLE_COMMISSION` | Submit a verified Shamir key share while `CLOSED` (decrypts and tallies once threshold is met) |

## Running the Project

### 1. Environment Variables & Docker Containers
Create a `.env` file in the project root:
```properties
DB_NAME=ereferendum
DB_USER=postgres
DB_PASSWORD=password
KEYCLOAK_ADMIN=admin
KEYCLOAK_ADMIN_PASSWORD=admin
```

Start PostgreSQL 18 and Keycloak (if upgrading from an older local setup, reset volumes first so PostgreSQL schema and Keycloak realm re-import cleanly):
```bash
docker compose down -v && docker compose up -d
```
Keycloak automatically imports `ereferendum-realm.json` on `http://localhost:8081` with pre-configured test accounts:
- **Admin (`ROLE_ADMIN`):** `admin` / `admin123`
- **Commission (`ROLE_COMMISSION`):** `commission1` / `commission123`, `commission2` / `commission123`, `commission3` / `commission123`
- **Voters (`ROLE_VOTER`):** `voter1` / `voter123`, `voter2` / `voter123`

### 2. Backend (Spring Boot)
Run the Spring Boot server on `http://localhost:8080` via IntelliJ IDEA (`EreferendumApplication`) or Maven:
```bash
mvn spring-boot:run
```

### 3. Frontend (React)
Start the Vite development server on `http://localhost:5173`:
```bash
cd frontend
npm run dev
```

### 4. Unit, Security, & Integration Tests
```bash
mvn test
```
