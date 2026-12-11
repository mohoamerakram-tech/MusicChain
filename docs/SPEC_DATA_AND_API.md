# Music Copyright & Royalties — Data Model & API Contract

This document defines the shared ledger asset schema, chaincode access-control invariants, and REST API contract between the **Hyperledger Fabric Gateway Backend** and the **Web Client**.

---

## 1. Organizations (Hyperledger Fabric)

| Fabric Org | MSP ID | Business Role | What They Can Do |
| :--- | :--- | :--- | :--- |
| **Org1** | `Org1MSP` | **Artist / Label** | Register songs, update/transfer rights splits, view songs & royalties, view history |
| **Org2** | `Org2MSP` | **Streaming Platform** | Report stream counts (automatically calculates & credits royalties), view songs & royalties, view history |

- **Channel name:** `mychannel` (default Fabric test-network channel, easy to deploy and demo)
- **Chaincode name:** `music-royalties`

---

## 2. Song Data Model (Stored on the Blockchain)

Each song stored in the Hyperledger Fabric ledger is a JSON object with this exact structure:

```json
{
  "trackId": "TRACK001",
  "title": "Midnight Echoes",
  "isrc": "FR-ABC-26-00001",
  "artistName": "Amina K.",
  "royaltyPerStream": 0.004,
  "totalStreams": 10000,
  "totalRoyalties": 40.0,
  "rightsHolders": [
    {
      "holderId": "ARTIST01",
      "name": "Amina K.",
      "role": "Artist",
      "sharePercent": 70,
      "earnedAmount": 28.0
    },
    {
      "holderId": "PROD01",
      "name": "Youssef Beats",
      "role": "Producer",
      "sharePercent": 30,
      "earnedAmount": 12.0
    }
  ],
  "status": "ACTIVE",
  "createdBy": "Org1MSP",
  "createdAt": "2026-12-08T18:00:00.000Z",
  "updatedAt": "2026-12-08T18:30:00.000Z"
}
```

### Business Rules Enforced by the Smart Contract (Chaincode)
1. **Unique `trackId`:** Cannot register two songs with the same `trackId`.
2. **Valid Royalty Split:** The sum of `sharePercent` across all `rightsHolders` **must equal exactly 100**.
3. **Positive Streams & Rate:** `royaltyPerStream > 0` and reported `streamsCount > 0`.
4. **Role-Based Access Control (Org Check):**
   - Only **Org1 (`Org1MSP` — Artist/Label)** can register a new song (`RegisterTrack`) or update/transfer rights splits (`TransferRights`).
   - Only **Org2 (`Org2MSP` — Streaming Platform)** can report streams (`RecordStreams`).
   - **Both Org1 and Org2** can read songs (`ReadTrack`, `GetAllTracks`) and audit full transaction history (`GetTrackHistory`).
5. **Automatic Royalty Calculation:** When Org2 reports `streamsCount`, the chaincode computes `addedRoyalties = streamsCount * royaltyPerStream` and credits each rights holder `addedRoyalties * (sharePercent / 100)`.

---

## 3. REST API Contract

Base URL: `http://localhost:3001/api` (or `http://<host-ip>:3001/api` over a local network)

Every request can specify which organization is acting via the header:
- `x-org: org1` (Artist / Label — default for reads)
- `x-org: org2` (Streaming Platform)

| Method | Endpoint | Acting Org | Description | Request Body (JSON) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Any | Check if backend & Fabric are ready | *(none)* |
| `POST` | `/api/tracks/init` | `org1` | Seed 2 sample songs into the ledger | *(none)* |
| `GET` | `/api/tracks` | `org1` or `org2` | Get all registered songs | *(none)* |
| `GET` | `/api/tracks/:id` | `org1` or `org2` | Get one song by `trackId` | *(none)* |
| `GET` | `/api/tracks/:id/history` | `org1` or `org2` | Get full blockchain audit history of a song | *(none)* |
| `POST` | `/api/tracks` | `org1` | Register a new song + royalty split | `{"trackId","title","isrc","artistName","royaltyPerStream","rightsHolders":[...]}` |
| `POST` | `/api/tracks/:id/streams` | `org2` | Report new streams & split royalties | `{"streamsCount": 10000}` |
| `PUT` | `/api/tracks/:id/rights` | `org1` | Update/transfer rights holders & percentages | `{"rightsHolders":[...]}` |

---

## 4. End-to-End Verification Scenario

1. **Org1 (Artist)** registers `"TRACK003"` with a 70% / 30% royalty split.
2. **Org2 (Platform)** queries `"TRACK003"` to verify it exists on the shared ledger.
3. **Org2 (Platform)** reports `10,000` streams on `"TRACK003"`.
4. **Org1 (Artist)** queries `"TRACK003"` and its **history** — confirming the new stream count, automatic 70/30 royalty earnings, and immutable audit trail across both organizations.
