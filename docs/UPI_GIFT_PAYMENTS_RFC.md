# SnapShare Planned Feature RFC: Host UPI Gift Payments & API Security Architecture

> **Status:** Planned Architecture / Design RFC (**Not yet implemented**)  
> **Target Stack:** FastAPI (`apps/api`), PostgreSQL/Prisma (`prisma/schema.prisma`), React + Vite (`apps/web`), Shared Packages (`packages/api-client`, `packages/shared`)  
> **Scope:** Allow occasion hosts (`OWNER`) to optionally accept monetary wedding/event gifts via UPI and allow attending guests to send gifts securely without exposing APIs or funds to third-party abuse or tampering.

---

## 1. Product Requirements

1. **Host Opt-In During Occasion Creation (and Settings):**
   - While creating an occasion ([`NewOccasionPage.tsx`](../apps/web/src/pages/NewOccasionPage.tsx)), the host can toggle **"Accept monetary gifts from guests"** (`giftsEnabled: true | false`, default `false`).
   - If enabled, the host registers their **UPI ID (VPA)** (e.g., `name@okaxis`), **Account Holder / Payee Name**, and optional **preset gift amounts** (e.g., `₹501`, `₹1,001`, `₹2,501`) plus optional **thank-you note**.
   - Hosts can update or disable gift acceptance later from [`OccasionDetailPage.tsx`](../apps/web/src/pages/OccasionDetailPage.tsx), subject to strict `OWNER`-only authorization and re-authentication rules.
2. **Guest Gift Flow (Attending Guests & Group Members):**
   - When `giftsEnabled === true` and the occasion is active & non-expired, guests on [`GuestGalleryPage.tsx`](../apps/web/src/pages/GuestGalleryPage.tsx) and approved members on [`GroupGalleryPage.tsx`](../apps/web/src/pages/GroupGalleryPage.tsx) see a **"Send Gift to Host"** action.
   - Guests select a preset or custom amount (in INR paise bounds enforced by the backend), optionally enter their name and wish message, and complete payment via UPI apps (GPay, PhonePe, Paytm, BHIM) or dynamic QR.
3. **Host Gift Ledger & Notifications:**
   - Only the `OWNER` (never `EDITOR` collaborators or guests) can inspect the full received-gift ledger, contributor messages, total amount, and verification status.

---

## 2. Payment Architecture Options (Pre-Implementation Decision Gate)

Under Indian **NPCI / RBI** rules, there are two distinct ways to settle UPI gifts. Choice of Option A vs Option B must be finalized before implementation begins.

| Dimension | Option A: Payment Gateway Split Settlement *(Recommended)* | Option B: Direct P2P UPI QR / Intent (`upi://pay?...`) |
| :--- | :--- | :--- |
| **Providers / Mechanism** | **Razorpay Route**, **Cashfree Easy Split**, or **PayU Split** | Backend-generated dynamic `upi://pay` URI + QR image |
| **Cryptographic Payment Proof** | **Yes** — Webhook (`HMAC-SHA256`) + server-to-server order fetch verification | **No** — NPCI raw `upi://` intents have no callback/webhook; guests can only self-declare a UTR/note |
| **Tampering Resistance** | **Very High** — Server locks order amount & linked destination; client cannot spoof `CAPTURED` state | **Medium** — QR shows host destination; server cannot distinguish real payments from fake clicks |
| **NPCI Mobile Deep-Link Reliability** | **High** — Certified Merchant Checkout works across GPay/PhonePe/Paytm up to standard UPI limits | **Limited** — Unverified P2P `upi://` intents clicked in mobile browsers are often blocked/capped (~₹2,000) unless scanned via QR |
| **Regulatory / KYC Burden** | Requires SnapShare merchant account + host Linked-Account/Beneficiary KYC via gateway | Zero gateway onboarding; funds move directly Guest UPI -> Host UPI without touching SnapShare |
| **Transaction Fee** | Standard gateway/split fee | **₹0** |

### Recommended Path
- Use **Option A (Razorpay Route or Cashfree Easy Split)** for production if you want verified gift receipts, instant host notifications backed by real money settlement, and reliable GPay/PhonePe/Paytm deep linking.
- Choose **Option B** only as a zero-fee, self-declared `"Shagun / Gift QR"` mode where guests scan the QR code and optionally submit a `PENDING_HOST_CONFIRMATION` note (never auto-marked verified).

---

## 3. Seven-Layer Security Architecture (Preventing 3rd-Party API Abuse & Hacking)

SnapShare's current FastAPI setup in [`apps/api/app/main.py`](../apps/api/app/main.py) uses `CORSMiddleware`, which **only restricts browser cross-origin reads**—it does **not** stop automated scripts, `curl`, bots, or attackers from hitting public endpoints directly. Implementing real payment endpoints requires defense-in-depth across edge, auth, database, and browser layers:

### Layer 1: Edge Protection & Anti-Bot Defense (Blocking Direct 3rd-Party Traffic)
1. **Cloudflare Proxy + WAF in front of Railway API:**
   - Route production API traffic through a custom domain proxied by **Cloudflare** (e.g., `api.<yourdomain>` -> Railway) with Bot Fight Mode and WAF rate-limiting rules enabled.
   - Inject a private **`X-Origin-Verify`** secret header via Cloudflare Transform Rules and enforce a FastAPI middleware check in [`apps/api/app/main.py`](../apps/api/app/main.py) so callers bypassing Cloudflare by hitting `*.up.railway.app` directly receive `403`.
2. **Application Rate Limiting:**
   - Enforce per-IP, per-visitor, and per-occasion sliding-window rate limits (e.g., Redis or `slowapi`) on auth endpoints, selfie match, gift order initiation (e.g., `<= 5/min`), and gift config edits.
3. **Turnstile / Invisible CAPTCHA on Unauthenticated Guest Payment Initiation:**
   - Verify a short-lived single-use Cloudflare Turnstile token before issuing a payment order for anonymous gallery guests.

### Layer 2: Strict Endpoint Scopes & Proof of Attendance
1. **No Public Unauthenticated Payment Order Endpoints:**
   - Creating a gift order (`POST /api/v1/gifts/orders`) MUST require valid proof that the guest belongs to the occasion:
     - Either an authenticated **Approved Group Member JWT** (`OccasionGroupMember.status == "APPROVED"`), **OR**
     - A short-lived **HMAC-signed Guest Gift Session Token** minted by extending [`apps/api/app/core/security.py`](../apps/api/app/core/security.py) (`_sign_hmac_payload`), issued **only** when the caller unlocks an active, non-expired gallery `accessCode` (or passes selfie verification), bound to `{ scope: "gift", occasionId, visitorHash, exp: +15m }`.
2. **Strict `OWNER`-Only Payout Controls:**
   - Accepted `EDITOR` collaborators can view photos/albums via `get_occasion_access(...)`, but **must receive `403 Forbidden`** when reading raw UPI settings, modifying gift configs, or reading the private gift ledger (`occasion.userId == current_user.id` required).

### Layer 3: Encryption at Rest & Payout Anti-Hijack Protection
1. **Encrypt UPI IDs in PostgreSQL:**
   - Never store plaintext `upiId` in the `Occasion` table.
   - Encrypt `encryptedUpiId` with authenticated encryption (AES-256-GCM / Fernet) using a dedicated `PAYMENT_ENCRYPTION_KEY` stored **only** on Railway (separate from `AUTH_SECRET` and `PHOTO_TOKEN_SECRET`).
   - Store only a masked preview (`upiMasked`, e.g., `sr***@okaxis`) and a normalized SHA-256 lookup hash (`upiHash`) for safe UI rendering and deduplication.
2. **Step-Up Re-Authentication & Immutable Audit Trail for UPI Edits:**
   - Enabling gifting or modifying `encryptedUpiId` on an existing occasion must require **password re-verification** (or verified email OTP) + record an immutable row in `GiftConfigAuditLog` (`actorUserId`, `previousUpiHash`, `newUpiHash`, `ipHash`, `userAgent`, `createdAt`).
   - Optionally notify the occasion owner via email immediately whenever payout UPI details are updated (defends against stolen-JWT payout redirection).

### Layer 4: Zero Client Trust (Amounts, Destinations & State Machine)
1. **Integer Minor Units Only (`BIGINT` Paise):**
   - Store every amount strictly as integer **paise** (e.g., `₹501 = 50100`). Reject `<= 0` or values outside configured min/max limits (`e.g., ₹11 to ₹1,00,000`).
2. **Server-Authoritative Destination Resolution:**
   - Guest requests send only `{ amountPaise, guestName, message, idempotencyKey }`—never a UPI ID, merchant account ID, or payment status.
   - FastAPI resolves `encryptedUpiId` / `gatewayAccountId` directly from DB only after validating `occasion.giftsEnabled == true`, `occasion.isActive == true`, and `not is_occasion_expired(occasion)`.
3. **Database Idempotency & Monotonic State Machine:**
   - Enforce `UNIQUE(occasionId, idempotencyKey)` on `OccasionGift`.
   - Enforce valid transitions only:
     - Option A: `CREATED -> PENDING -> CAPTURED | FAILED | EXPIRED` (plus `REFUNDED` via verified refund webhook only).
     - Option B: `PENDING_CONFIRMATION -> CONFIRMED_BY_HOST | DISMISSED`.
   - Frontend can **never** call an endpoint to mark a gateway payment as `CAPTURED`.

### Layer 5: Cryptographic Webhook & Server Double-Verification (Option A)
1. **Raw-Body Constant-Time HMAC Verification:**
   - On `POST /api/v1/webhooks/payments/{provider}`, read raw bytes (`raw_body = await request.body()`) before JSON decoding, compute expected HMAC-SHA256 with `PAYMENT_WEBHOOK_SECRET`, and compare using `hmac.compare_digest`. Reject invalid signatures with `401`/`400`.
2. **Out-of-Band Gateway Re-Verification:**
   - Even after webhook signature verification, call the gateway API server-to-server (`GET /orders/{providerOrderId}` and `GET /payments/{providerPaymentId}`) using server-only API credentials to verify `status == "paid"`, `currency == "INR"`, and `amount_paid == gift.amountPaise`.
3. **Replay Protection:**
   - Persist `providerEventId` in a unique index (`WebhookEventLog`) and ignore already-processed terminal orders atomically inside a DB transaction.

### Layer 6: Browser & Frontend Hardening (Preventing QR/Script Tampering)
1. **Strict Content-Security-Policy (CSP) in `apps/web/vercel.json`:**
   - Lock `script-src`, `connect-src`, and `frame-src` explicitly to SnapShare Web origin, SnapShare Railway API domain, and the chosen payment gateway's official checkout origin (`https://checkout.razorpay.com` or `https://sdk.cashfree.com`).
   - Set `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.
2. **Zero Secrets in Frontend Env Vars:**
   - Never expose `PAYMENT_ENCRYPTION_KEY`, `RAZORPAY_KEY_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `CLOUDFLARE_ORIGIN_SECRET`, or `GOOGLE_MAPS_API_KEY` via `VITE_*`.

### Layer 7: UPI Input Validation & Format Sanity Checks
- Validate VPA format strictly (`^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$`), trim whitespace, reject URLs/whitespace/control characters, and validate UPI handle suffixes / run Gateway VPA validation if using Option A so typos (`name@gamil`) fail fast during registration.

---

## 4. Proposed Data Model Extensions

All timestamps in UTC ISO-8601; currency amounts in integer paise (`BIGINT`).

### `Occasion` Table Additions ([`prisma/schema.prisma`](../prisma/schema.prisma) & [`db_models.py`](../apps/api/app/models/db_models.py))
| Column | Type | Notes |
| :--- | :--- | :--- |
| `giftsEnabled` | `BOOLEAN` (default `false`) | Host opt-in toggle |
| `giftMode` | `VARCHAR` (`GATEWAY_SPLIT` \| `DIRECT_UPI_QR`) | Server-controlled active settlement mode |
| `encryptedUpiId` | `TEXT` (nullable) | AES-256-GCM / Fernet encrypted UPI VPA; never sent to public API |
| `upiMasked` | `VARCHAR` (nullable) | Safe masked preview (`sr***@okaxis`) shown only to `OWNER` |
| `upiHash` | `VARCHAR` (nullable, indexed) | HMAC/SHA-256 fingerprint for audit comparisons |
| `upiPayeeName` | `VARCHAR` (nullable) | Verified payee display name |
| `gatewayAccountId` | `VARCHAR` (nullable) | Linked sub-merchant / beneficiary ID (Option A) |
| `giftPresetsJson` | `TEXT` (nullable) | JSON array of allowed preset paise values (default `[10100, 50100, 100100, 200100]`) |
| `giftMinPaise` | `INTEGER` (default `1100`) | Minimum gift amount (`₹11`) |
| `giftMaxPaise` | `BIGINT` (default `10000000`) | Maximum gift amount (`₹1,00,000`) |

### New Table: `OccasionGift`
| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `STRING` PK | `generate_id("cg_")` |
| `occasionId` | `STRING` FK -> `Occasion.id` (`CASCADE`) | Indexed |
| `guestUserId` | `STRING` FK -> `User.id` (`SET NULL`, nullable) | Populated when sent by logged-in group member |
| `guestName` | `VARCHAR(120)` | Sender display name |
| `guestNote` | `VARCHAR(500)` (nullable) | Optional blessing / wish note |
| `amountPaise` | `BIGINT` | Integer paise amount (`> 0`) |
| `currency` | `VARCHAR(3)` | Default `"INR"` |
| `provider` | `VARCHAR(32)` | `"razorpay"`, `"cashfree"`, or `"direct_upi"` |
| `providerOrderId` | `VARCHAR(128)` (unique, nullable) | Gateway order reference |
| `providerPaymentId` | `VARCHAR(128)` (unique, nullable) | Gateway payment reference |
| `idempotencyKey` | `VARCHAR(128)` | `UNIQUE(occasionId, idempotencyKey)` |
| `status` | `VARCHAR(32)` | `CREATED`, `PENDING`, `CAPTURED`, `FAILED`, `EXPIRED`, `PENDING_CONFIRMATION`, `CONFIRMED_BY_HOST` |
| `ipHash` | `VARCHAR(64)` | Privacy-preserving SHA-256 IP hash (via `hash_ip`) |
| `createdAt` | `DATETIME` | Creation timestamp |
| `capturedAt` | `DATETIME` (nullable) | Verified completion timestamp |

### New Table: `GiftConfigAuditLog`
- `id`, `occasionId` (`CASCADE`), `actorUserId`, `action` (`ENABLED`, `UPI_UPDATED`, `DISABLED`), `previousUpiHash`, `newUpiHash`, `ipHash`, `createdAt`.

---

## 5. Proposed API Contracts (`/api/v1`)

| Method & Path | Auth & Access Rule | Purpose |
| :--- | :--- | :--- |
| `POST /occasions` | Studio JWT | Accepts optional `giftsEnabled`, `upiId`, `upiPayeeName` when creating occasion; encrypts UPI before save |
| `PATCH /occasions/{occasionId}/gift-config` | `OWNER`-only JWT + `currentPassword` (if modifying existing UPI) | Toggle `giftsEnabled`, update/verify UPI VPA, write `GiftConfigAuditLog` |
| `GET /occasions/{occasionId}/gifts` | `OWNER`-only JWT | Paginated gift ledger, totals (`capturedTotalPaise`, `giftCount`), masked payer metadata |
| `PATCH /occasions/{occasionId}/gifts/{giftId}/confirm` | `OWNER`-only JWT | *(Option B only)* Host marks/dismisses a self-declared direct UPI transfer |
| `POST /gallery/{accessCode}/gifts/session` | Active occasion + Turnstile / group JWT | Mints short-lived HMAC `giftSessionToken` bound to `occasionId` + `visitorId` |
| `POST /gifts/orders` | Approved Group JWT **or** valid `giftSessionToken` | Creates gateway order (Option A) or signed QR intent (Option B); enforces idempotency & rate limits |
| `GET /gifts/orders/{giftId}` | Matching `giftSessionToken` / creator JWT | Poll order state safely (`CREATED`/`PENDING`/`CAPTURED`) — exposes no other guests' info |
| `POST /webhooks/payments/{provider}` | **Webhook HMAC-SHA256** + server fetch | Verifies gateway events idempotently, updates `OccasionGift`, notifies host |

---

## 6. Proposed Frontend & Client Changes (Future)

1. **`packages/shared` & `packages/api-client`:**
   - Currency formatting helpers (`formatInrFromPaise`) and strict VPA validator (`isValidUpiVpa`).
   - Gift config + order + ledger client methods under `client.gifts.*` (`createSession`, `createOrder`, `status`, `listForOccasion`, `updateConfig`).
2. **`apps/web` Studio Views:**
   - [`NewOccasionPage.tsx`](../apps/web/src/pages/NewOccasionPage.tsx): Optional **"Monetary Gifts (UPI)"** collapsible section with opt-in toggle, VPA input + live format feedback, payee name, and preset suggestions.
   - [`OccasionDetailPage.tsx`](../apps/web/src/pages/OccasionDetailPage.tsx): `OWNER`-only **Gifts** tab displaying `upiMasked`, password-protected edit dialog, total verified gifts received, and contributor wishes. Never render UPI settings or gift ledger for `EDITOR` collaborators.
3. **`apps/web` Guest Views:**
   - [`GuestGalleryPage.tsx`](../apps/web/src/pages/GuestGalleryPage.tsx) & [`GroupGalleryPage.tsx`](../apps/web/src/pages/GroupGalleryPage.tsx): Show **"Send Gift"** button when `giftsEnabled === true` (with preset pills, wish note, Turnstile check if unauthenticated, and Gateway Checkout / QR drawer).

---

## 7. Required Environment Secrets (Railway Only — Never Client-Side)

```bash
# Encrypting host UPI VPAs at rest (32-byte URL-safe base64 key for Fernet/AES-GCM)
PAYMENT_ENCRYPTION_KEY=

# Origin lock between Cloudflare WAF and Railway FastAPI
CLOUDFLARE_ORIGIN_SECRET=

# Cloudflare Turnstile server verification secret
TURNSTILE_SECRET_KEY=

# Payment Gateway credentials (if Option A is chosen)
PAYMENT_PROVIDER=razorpay   # or cashfree
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
```

---

## 8. Pre-Implementation Checklist & Threat Test Matrix

When ready to implement this feature cleanly in a dedicated sprint:

1. **Decide Option A vs Option B** (Gateway split settlement vs Direct UPI QR with host-confirmed notes).
2. **Provision Cloudflare WAF + `api.<domain>` custom hostname + `CLOUDFLARE_ORIGIN_SECRET`** before opening public payment routes.
3. **Implement mandatory security tests in `apps/api/tests/test_gifts_security.py`:**
   - `EDITOR` collaborator receives `403` on reading `upiMasked`, updating UPI config, and reading gift ledger.
   - Changing a live `encryptedUpiId` fails without `currentPassword` verification and creates a `GiftConfigAuditLog` entry.
   - Public `GET /api/v1/gallery/{code}` and `GET /api/v1/groups/invite/{code}` never expose `upiId` or `upiMasked`.
   - Creating a gift order without a valid `giftSessionToken` / approved group JWT returns `401`/`403`; expired occasions return `410`/`403`.
   - Replaying the same `idempotencyKey` returns the same order without creating duplicates.
   - Webhook requests with tampered signatures fail HMAC check (`401`/`400`), and duplicate `CAPTURED` webhooks do not double-credit totals.
   - Raw DB row inspection confirms `encryptedUpiId` does not contain plaintext UPI strings.
