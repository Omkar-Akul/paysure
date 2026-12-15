# PaySure — Blockchain-Secured Delegated UPI PWA

PaySure is a Progressive Web App (PWA) combining UPI payments, **mutually consented payment forwarding**, and an immutable **SHA-256 + Ed25519 blockchain ledger** for both personal users and merchants.

## Core Features

- **Scan Merchant QR & Choose How to Pay:**
  - **Pay By Myself:** Authorize with your 4/6-digit UPI PIN to settle directly and mine a signed block.
  - **Forward to Trusted User:** Forward a verified merchant bill (with an optional note) to a user with whom you share **mutual payment-sharing consent**.
- **Real-Time In-App Popup & Push Alerts:**
  - The trusted user immediately receives a live WebSocket popup (plus browser/PWA notification) displaying who is requesting, the exact amount, verified merchant details, and the requester's note.
  - Approving with a message & UPI PIN triggers an instant **Green Tick** confirmation (with the payer's message and block hash) on the requester's phone.
  - Declining with a reason triggers an instant **Red Cross** notification displaying the exact rejection reason.
- **Utmost Cryptographic Security:**
  - Salted `scrypt` password & UPI PIN hashing with automatic brute-force lockouts.
  - Per-account `Ed25519` keypairs encrypted at rest via `AES-256-GCM`.
  - Binary Merkle-tree blocks with `SHA-256` Proof-of-Integrity nonces, Authority `Ed25519` block signatures, and a live **Blockchain Integrity Verifier**.
  - `HMAC-SHA256` signed QR payloads (`paysure://pay?...`) to block QR tampering.
  - **Google / Gmail Sign-In** (RS256 JWKS verification), **RFC 6238 Authenticator 2FA**, **IFSC-validated Bank Account Linking**, configurable UPI spending limits, and active session management.
- **Merchant Portal:** Generate static or dynamic bill QR codes (downloadable PNG or signed link) and monitor real-time settlements.

## Setup & Run

```bash
npm install
cp .env.example .env   # Optional: add GOOGLE_CLIENT_ID for Google Sign-In
npm run build
npm start              # Runs on http://localhost:3001
```
