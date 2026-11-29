# Phase 2: React Web SPA & Shared Cross-Platform Packages

> **Branch**: `feat/v2-restructure` (Phase 2 milestone)  
> **Status**: Implemented & Verified Locally (Staging Ready)  
> **Owner Stack**: React 19, TypeScript, Vite 6, React Router v7, TanStack Query v5, Tailwind CSS v3, Vitest, Testing Library

---

## 1. Objectives & Scope

Phase 2 builds the standalone React Single-Page Application (`apps/web`) backed entirely by the Python FastAPI backend (`apps/api`), while extracting reusable API and domain logic into shared TypeScript packages (`packages/shared` and `packages/api-client`) so Phase 4 Expo mobile clients (iOS & Android) share one client core.

1. **`packages/shared` (`@snapshare/shared`)**:
   - Cross-platform constants (`FACE_MATCH_THRESHOLDS`, `SENSITIVITY_OPTIONS`, `ALLOWED_PHOTO_MIME_TYPES`, `MAX_UPLOAD_BYTES`, `DEFAULT_ACCENT_COLOR`)
   - Signed 128-d FaceNet vector validator & distance/confidence helpers (`isValidFaceNetVector`, `euclideanDistance`, `distanceToConfidence`)
   - Formatters & helpers (`formatBytes`, `formatEventDate`, `isValidHexColor`, `getInitials`, `appendQueryToken`)

2. **`packages/api-client` (`@snapshare/api-client`)**:
   - Complete typed TypeScript DTOs matching `apps/api` Pydantic schemas
   - Pluggable `TokenStorage` interface (`MemoryTokenStorage`, `createWebTokenStorage()` for browsers, ready for `expo-secure-store` in Phase 4)
   - `SnapShareApiClient` with automatic Bearer JWT injection, single-flight `/api/v1/auth/refresh` rotation on `401`, and typed methods for `auth`, `occasions`, `collaborations`, `photos` (presigned R2 & multipart), `faces`, `albums`, `gallery`, `delivery`, and `analytics`

3. **`apps/web` (`@snapshare/web`)**:
   - **Routes**:
     - `/` (`HomePage`) — Warm-minimalist editorial landing page + guest gallery code lookup
     - `/login`, `/register` (`LoginPage`, `RegisterPage`) — Studio JWT authentication
     - `/dashboard` (`DashboardPage`) — Occasions overview + pending team collaboration invitations (`Accept` / `Decline`)
     - `/occasions/new` (`NewOccasionPage`) — Event creation with studio branding & live slideshow defaults
     - `/occasions/:id` (`OccasionDetailPage`) — Studio hub: Catalog grid (single & multi-select bulk delete, lightbox), `PhotoUploader` (R2 presign + multipart fallback, zero upload face gate) + `useBackgroundFaceIndexer` parallel indexing queue + manual `Index new` / `Re-index all`, `SmartAlbumsSection` (cluster + rename + filter), Branding & QR panel, Team collaborator invites, and `AnalyticsPanel`
     - `/gallery/:code` (`GuestGalleryPage`) — Privacy-locked guest gallery (zero catalog exposure before selfie scan), live `CameraCapture` + portrait picker, sensitivity selector (`strict` / `balanced` / `broad`), matched-only thumbnails/lightbox/downloads (Single & ZIP), Email/WhatsApp `DeliveryPanel`, and Social Share
     - `/gallery/:code/slideshow` (`SlideshowPage`) — Dark venue projector mode with 8s incremental `since` polling, keyboard shortcuts (`Space`, `Arrows`, `Q`, `F`), and code overlay
     - `/gallery/:code/delivery/:deliveryId` (`DeliveryPackPage`) — Personal Photo Pack recipient view with single & ZIP exports
   - **Studio Image Rendering with JWT Auth**:
     - Authenticated studio responses (`GET /api/v1/occasions/{id}`, `GET /api/v1/occasions/{id}/photos`, `POST /api/v1/occasions/{id}/photos`, `GET /api/v1/occasions/{id}/analytics`) include a compact 12-hour HMAC `mediaToken`.
     - `/api/v1/photos/{id}/serve?token=...` validates `mediaToken` and live-checks collaborator membership in DB, enabling fast native `<img src>` rendering while preserving instant collaborator revocation and strict guest privacy.
   - **Static Face Assets Reuse**:
     - `apps/web/vite.config.ts` sets `publicDir: '../../public'`, bundling existing `face-api.min.js` and 12 MB SSD MobileNet/FaceNet weights directly into `apps/web/dist/` without duplicating large binaries in git.

---

## 2. Local Setup & Running (`apps/web`)

Run both the Python API (`:8000`) and Vite React app (`:5173`):

```bash
# Terminal 1: FastAPI backend
cd apps/api
.venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2: React Web SPA (proxies /api & /health to :8000)
cd apps/web
npm install
npm run dev
```

Open `http://localhost:5173`. For standalone staging deployment against a remote API origin, set `VITE_API_BASE_URL=https://api.yourdomain.com` and include that frontend URL in `apps/api`'s `CORS_ORIGINS`.

---

## 3. Verification Checklist

- [x] `apps/web` TypeScript project compiles cleanly (`tsc -b`) with `@snapshare/shared` and `@snapshare/api-client`
- [x] `npm test` (Vitest) passes `6/6` tests across [sharedAndClient.test.ts](../apps/web/src/test/sharedAndClient.test.ts) and [webApp.test.tsx](../apps/web/src/test/webApp.test.tsx)
- [x] `npm run build` (`vite build`) produces production `apps/web/dist/` including `face-api.min.js` and `/models` weights
- [x] Backend `apps/api` linter (`ruff check .`) and pytest suite (`8/8` passing including `mediaToken` + collaborator revocation coverage) verified after studio token support was added
- [ ] Deploy `apps/api` + `apps/web` together from `feat/v2-restructure` to staging and test end-to-end against real browser camera + R2

---

## 4. Phase 3 Handoff Notes

Next milestone on `feat/v2-restructure`:
- **Phase 3 (Server-Side Face AI + Vector Search)**: Move face descriptor extraction from the browser to a Python worker (`InsightFace` / ONNX Runtime) backed by `pgvector` HNSW similarity search and Server-Sent Events (SSE) progress updates, unlocking mobile & DSLR RAW workflows while keeping the React UI responsive.
