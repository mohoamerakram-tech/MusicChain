# MusicChain

<p align="left">
  <img src="https://img.shields.io/badge/Hyperledger_Fabric-2.5.16-2F3134?style=flat-square&logo=hyperledger&logoColor=white" alt="Hyperledger Fabric 2.5.16">
  <img src="https://img.shields.io/badge/Node.js-Chaincode_%26_Gateway-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js Chaincode and Gateway">
  <img src="https://img.shields.io/badge/gRPC-TLS_Authenticated-1E293B?style=flat-square" alt="gRPC TLS Authenticated">
  <img src="https://img.shields.io/badge/Access_Control-MSP_RBAC-0F766E?style=flat-square" alt="MSP RBAC">
  <img src="https://img.shields.io/badge/Worldline-1.048596-111827?style=flat-square" alt="Worldline 1.048596">
</p>

> *"No matter which worldline shifts, an immutable ledger keeps Reading Steiner intact: every state transition remains verifiable, attributed, and impossible to silently rewrite."*

**MusicChain** is a permissioned distributed application built on **Hyperledger Fabric 2.5** for music copyright traceability, strict cross-organization access control, and deterministic royalty distribution between **Artists / Labels (`Org1MSP`)** and **Streaming Platforms (`Org2MSP`)**.

Unlike centralized royalty black boxes where rights holders must blindly trust a single platform's database, MusicChain replaces unilateral accounting with an adversarial-resistant consortium ledger: every write is cryptographically signed by an X.509 MSP identity, validated by on-chain chaincode invariants, endorsed by both organizations, and permanently indexed by transaction ID.

---

## Security Architecture & Trust Model

MusicChain is designed around a **zero-single-party-trust** consortium model on a private Fabric channel (`mychannel`).

### 1. Permissioned Network & Channel Isolation
- **No public mempool, no anonymous peers, no gas griefing:** Only entities enrolled under trusted Certificate Authorities (`Org1MSP` and `Org2MSP`) can join `mychannel` or submit proposals.
- **Containerized execution boundary:** Each peer (`peer0.org1.example.com:7051`, `peer0.org2.example.com:9051`), the Raft orderer (`orderer.example.com:7050`), and each organization's chaincode runtime (`dev-peer0.org1...`, `dev-peer0.org2...`) executes in isolated Docker containers.

<p align="center">
  <img src="docs/diagrams/fig1_architecture_distribuee.png" alt="MusicChain Distributed Hyperledger Fabric Architecture" width="820">
</p>

### 2. Cryptographic Identity & Transport Security (`fabricClient.js`)
Every backend call to Fabric is authenticated at both the transport and identity layers in [`backend/src/fabricClient.js`](backend/src/fabricClient.js):
- **TLS over gRPC:** Each Gateway connection loads the target peer's TLS root CA (`peers/<peer>/tls/ca.crt`) via `grpc.credentials.createSsl(tlsRootCert)` and validates the peer's host alias (`grpc.ssl_target_name_override`).
- **X.509 ECDSA Transaction Signing:** Proposals are signed client-side using the organization's X.509 certificate (`msp/signcerts`) and private key (`msp/keystore`) through `@hyperledger/fabric-gateway`'s `signers.newPrivateKeySigner`.
- **Key Hygiene:** All generated MSP private keys and TLS artifacts live in `network-certs/` and are strictly excluded from version control via `.gitignore`.

### 3. On-Chain Access Control (MSP-Level Separation of Duties)
Authorization is enforced **inside the smart contract itself** ([`chaincode/music-royalties/lib/musicRoyaltiesContract.js`](chaincode/music-royalties/lib/musicRoyaltiesContract.js)), never solely in the frontend or REST API. Even if a compromised client or rogue organization bypasses the UI and invokes the peer directly, the chaincode inspects `ctx.clientIdentity.getMSPID()` from the verified X.509 certificate and rejects unauthorized calls before endorsement:

| Chaincode Function | Allowed MSP | Security Rule Enforced On-Chain |
| --- | --- | --- |
| `RegisterTrack` | `Org1MSP` only | Rejects `Org2MSP`; enforces unique `trackId`, positive `royaltyPerStream`, and `SUM(sharePercent) === 100%` |
| `TransferRights` | `Org1MSP` only | Rejects `Org2MSP`; enforces `SUM(sharePercent) === 100%` while preserving prior `earnedAmount` per `holderId` |
| `RecordStreams` | `Org2MSP` only | Rejects `Org1MSP`; requires positive integer `streamsCount` and computes deterministic payouts on-chain |
| `ReadTrack`, `GetAllTracks`, `GetTrackHistory` | `Org1MSP` & `Org2MSP` | Shared read-only visibility and full immutable audit trail across both organizations |

When `Org2MSP` attempts to forge or register a musical work (`RegisterTrack`), chaincode endorsement fails deterministically with:

```text
Access denied: only Org1MSP (Artist/Label) can register tracks (caller: Org2MSP)
```

No rogue actor can alter the other party's jurisdiction—just as keeping SERN out of the Future Gadget Lab requires enforcing boundaries at the protocol layer rather than trusting polite clients.

### 4. Deterministic Consensus & Worldline Convergence
Hyperledger Fabric uses an **Execute-Order-Validate** lifecycle where both endorsing peers simulate the transaction independently and must produce identical read/write sets:
- **No nondeterministic clock drift:** Chaincode never calls `new Date()`. Instead, `_getTxIsoTime(ctx)` reads `ctx.stub.getTxTimestamp()` from the transaction proposal header so `peer0.org1` and `peer0.org2` always converge on the exact same state hash (worldline `1.048596`).
- **Dual-organization endorsement:** As confirmed by `peer lifecycle chaincode querycommitted`, `music-royalties` v1.0 requires endorsement approval from both `[Org1MSP: true, Org2MSP: true]` before the Raft orderer commits a block.
- **Floating-point integrity:** Payouts are normalized through `_round4()` and share allocations are bounded with a strict tolerance check (`Math.abs(totalPercent - 100) <= 0.0001`).

<p align="center">
  <img src="docs/diagrams/fig2_sequence_transaction.png" alt="Hyperledger Fabric Execute-Order-Validate Transaction Sequence" width="820">
</p>

### 5. Tamper-Evident Audit Trail ("Reading Steiner" for State History)
`GetTrackHistory(ctx, trackId)` queries Fabric's native `ctx.stub.getHistoryForKey(trackId)` index, returning every historical mutation of an asset along with its cryptographic `txId`, deterministic UTC `timestamp`, `isDelete` flag, and full JSON state snapshot. Even if rights splits are later transferred via `TransferRights` or seeded again via `InitLedger`, prior states are never erased from the blockchain—giving auditors full forensic replay across every version of a work.

---

## Security Verification & Proofs of Execution

### Container & Chaincode Endorsement Verification
Active Fabric peers, Raft orderer, and isolated chaincode containers (`docker ps`), plus `peer lifecycle chaincode querycommitted` confirming dual-org approval on `mychannel`:

<p align="center">
  <img src="docs/screenshots/term_01_docker_ps.png" alt="Docker containers running Hyperledger Fabric network" width="760">
</p>

<p align="center">
  <img src="docs/screenshots/term_02_fabric_cli.png" alt="Fabric Peer CLI querycommitted showing Org1MSP and Org2MSP approvals" width="760">
</p>

### Negative Security Test: Cross-Org Privilege Escalation Blocked
Attempting to invoke `RegisterTrack` while authenticated as `Org2MSP` (Streaming Platform) is rejected directly at the chaincode layer before any block is ordered or committed:

<p align="center">
  <img src="docs/screenshots/step4a_org2_access_denied.png" alt="Org2MSP access denied by smart contract when attempting RegisterTrack" width="760">
</p>

### Cryptographic Audit Trail (`getHistoryForKey`)
Inspecting a track's complete on-chain lifecycle from `Org1MSP` registration through `Org2MSP` stream reporting and `Org1MSP` rights transfer, each anchored to its unique Fabric transaction ID (`TxID`):

<p align="center">
  <img src="docs/screenshots/proof_04_history_txid.png" alt="Immutable blockchain transaction history with TxIDs" width="760">
</p>

---

## Threat Model & Production Hardening Roadmap

Because this repository is an academic & portfolio consortium prototype built for multi-org live demonstrations, two intentional demo shortcuts exist and should be hardened before any production deployment:

| Area | Current Prototype Implementation | Production Hardening Path |
| --- | --- | --- |
| **API-to-Org Routing** | Express routes select the Fabric Gateway identity via the `x-org: org1 \| org2` header for single-host multi-org demos | Deploy **separate backend instances per organization**, each holding only its own MSP key material, fronted by OAuth2/JWT or client mTLS authentication |
| **Key Storage** | X.509 signing keys read from local `network-certs/` filesystem | Store signing keys inside a **PKCS#11 HSM** or KMS and enroll per-user identities via Fabric CA with Attribute-Based Access Control (ABAC) |
| **InitLedger Seeding** | Open seeding helper for rapid network bootstrap | Gate behind an admin-only MSP attribute or remove after genesis initialization |
| **CORS & Rate Limiting** | Permissive local CORS for LAN two-PC demonstrations | Restrict allowed origins, enforce Helmet security headers, and apply per-IP / per-identity rate limiting |

---

## Data Model & Repository Structure

<p align="center">
  <img src="docs/diagrams/fig3_modele_donnees.png" alt="MusicChain Ledger Data Model" width="780">
</p>

```text
MusicChain/
├── chaincode/music-royalties/
│   ├── index.js
│   ├── package.json
│   └── lib/musicRoyaltiesContract.js   # Smart contract: MSP RBAC, invariants, deterministic payouts, history
├── backend/
│   ├── package.json
│   └── src/
│       ├── fabricClient.js             # gRPC TLS + Fabric Gateway X.509 signing client
│       └── server.js                   # Express REST API bridging Org1MSP & Org2MSP
├── frontend/
│   ├── index.html
│   ├── styles.css
│   └── app.js                          # Dual-org workspace UI + security test trigger + audit inspector
├── scripts/
│   ├── setup-fabric.sh                 # One-time Hyperledger Fabric 2.5.16 installation (WSL/Linux)
│   ├── start-network.sh                # Boots test-network, mychannel, deploys chaincode, syncs certs
│   ├── stop-network.sh                 # Clean teardown of containers & stale compose volumes
│   └── test-e2e.ps1                    # Automated 9-step cross-org & negative-security E2E test suite
└── docs/
    ├── SPEC_DATA_AND_API.md            # Asset schema & REST API contract
    ├── diagrams/                       # Architecture, sequence, and data-model diagrams
    └── screenshots/                    # Real CLI & application verification captures
```

---

## Quick Start (WSL 2 / Linux + Node.js)

1. **Install Hyperledger Fabric 2.5.16 binaries & images (one-time, WSL Ubuntu / Linux):**
   ```bash
   bash scripts/setup-fabric.sh
   ```
2. **Start the consortium network (`Org1MSP`, `Org2MSP`, `Orderer`), deploy `music-royalties`, and sync MSP certs locally:**
   ```bash
   bash scripts/start-network.sh
   ```
   > **WSL 2 Note:** Keep one WSL terminal open while the Fabric containers are running so WSL does not auto-suspend the Docker daemon.
3. **Install dependencies and launch the Fabric Gateway backend + frontend:**
   ```bash
   cd backend
   npm install
   npm start
   ```
   Open `http://localhost:3001` (supports locked single-org demo views via `?org=org1&lock=true` and `?org=org2&lock=true`).
4. **Run the automated end-to-end cross-org and access-control verification suite:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/test-e2e.ps1
   ```
5. **Tear down the network cleanly:**
   ```bash
   bash scripts/stop-network.sh
   ```

---

## Team & Academic Context

Built at **ENSA El Jadida (Université Chouaïb Doukkali)** — *Filière CCN-3 (Cybersécurité et Confiance Numérique)*, Module *Blockchain & Applications Distribuées*, supervised by **Pr. Douiba**.

**Contributors:** Akram Moho Amer · Abderahmane Saouf · El Bayaz Adnane · Eladnany Youssef · Saif Bensat

---

*Divergence Meter: `1.048596` — El Psy Kongroo.*
