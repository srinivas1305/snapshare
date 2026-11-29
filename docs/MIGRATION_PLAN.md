# SnapShare Architecture & Phased Migration Plan

> **Goal**: Evolve SnapShare from a monolithic Next.js 14 application into a multi-client platform powered by a standalone **Python (FastAPI) REST API**, a **React + Vite web client**, and future **React Native (Expo) Android (Play Store) & iOS (App Store) mobile apps** — without breaking `main` at any intermediate step.

---

## Branching & Deployment Workflow

Every phase and feature lives on its own branch created from fresh `origin/main` so it can be deployed, tested in staging/preview, and reviewed independently before merging into `main`:

```text
main (stable baseline — untouched until a phase passes verification)
 ├── feat/phase-1-python-api        ← Phase 1: FastAPI backend + Alembic + OpenAPI + R2 presign
 ├── feat/phase-2-react-web         ← Phase 2: React (Vite + TanStack) web SPA + OpenAPI SDK
 ├── feat/phase-3-server-face-ai    ← Phase 3: Server-side InsightFace + pgvector + background SSE
 └── feat/phase-4-mobile-expo       ← Phase 4: Expo React Native iOS & Android apps + Share Target
```

### Phase Lifecycle
1. Branch from `origin/main` (`git checkout -b feat/phase-<n>-<slug> origin/main`).
2. Implement code + comprehensive automated tests + update the phase markdown file (`docs/PHASE_<N>_*.md`) and `docs/FEATURES_SPEC.md`.
3. Deploy the phase branch independently to preview/staging and verify end-to-end.
4. Open a Pull Request targeting `origin/main`, review, and merge only once validated.

---

## Phase Tracker

| Phase | Branch | Status | Target Scope | Documentation |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | `main` (`8a95a3d`) | Merged | Warm-minimalist Next.js 14 app, 7 event features, bulk direct upload, bulk delete, face-matched guest downloads, parallel post-upload indexing | [`IMPLEMENTATION.md`](../IMPLEMENTATION.md) |
| **Phase 1** | `feat/phase-1-python-api` | Ready for Staging / PR | Standalone Python 3.13 FastAPI API (`apps/api`) sharing exact Prisma Postgres/SQLite schema, JWT Access + Refresh tokens, direct-to-R2 presigned uploads, feature-sliced domain routers, pytest suite, Dockerfile | [`docs/PHASE_1_PYTHON_API.md`](./PHASE_1_PYTHON_API.md) |
| **Phase 2** | `feat/phase-2-react-web` | Planned | Monorepo `apps/web` (React 19 + Vite + React Router + TanStack Query + generated TypeScript OpenAPI SDK + `packages/shared`) swapping off Next.js API routes cleanly | `docs/PHASE_2_REACT_WEB.md` *(to be created)* |
| **Phase 3** | `feat/phase-3-server-face-ai` | Planned | Server-side face extraction (`InsightFace` / ONNX) + `pgvector` HNSW similarity search + Redis/arq async worker queue + SSE real-time indexing progress + push notification hooks | `docs/PHASE_3_SERVER_FACE_AI.md` *(to be created)* |
| **Phase 4** | `feat/phase-4-mobile-expo` | Planned | React Native + Expo (`apps/mobile`) for Google Play Store & Apple App Store: camera direct-to-R2 background upload, native selfie match, push alerts, offline album cache, native Share Sheet | `docs/PHASE_4_MOBILE_EXPO.md` *(to be created)* |

---

## Target Monorepo Layout (End State)

```text
snapshare/
├── apps/
│   ├── api/                 # Phase 1: Python 3.13 + FastAPI + SQLAlchemy 2 + Alembic + uv
│   ├── web/                 # Phase 2: React + Vite + Tailwind + TanStack Query (Web SPA)
│   └── mobile/              # Phase 4: React Native (Expo) for Play Store & iOS App Store
├── packages/
│   ├── api-client/          # Phase 2+: Generated OpenAPI TypeScript SDK + types (Web & Mobile)
│   └── shared/              # Phase 2+: Shared validators, color/date utils, face threshold constants
├── docs/                    # Living documentation per phase & feature
│   ├── MIGRATION_PLAN.md
│   ├── PHASE_1_PYTHON_API.md
│   └── FEATURES_SPEC.md
├── prisma/                  # Legacy Next.js 14 Prisma schema (kept compatible through Phase 1–2)
└── src/                     # Legacy Next.js 14 fullstack app (kept intact during Phase 1)
```

---

## Design Guarantees Across Phases

1. **Zero-Downtime Database Continuity**: Phase 1 Python SQLAlchemy models map 1:1 to existing Prisma table and column names (`"User"`, `"Occasion"`, `"Photo"`, `"FaceDescriptor"`, `"Collaborator"`, `"ViewEvent"`, `"SmartAlbum"`, `"PhotoDelivery"`), and verify `bcrypt` `$2a$`/`$2b$` password hashes plus HMAC-SHA256 photo access tokens identically so both Next.js and FastAPI can run side-by-side against the same database and R2 bucket during transition.
2. **Mobile-First API Design**: From Day 1 of Phase 1, endpoints return explicit Bearer JWT access + refresh tokens (`POST /api/v1/auth/login`, `/refresh`) instead of cookie-only sessions, support direct-to-R2 presigned `PUT` uploads so mobile camera rolls don't bottleneck Python memory, and publish a clean OpenAPI schema at `/openapi.json`.
3. **Domain-Sliced Backend**: `apps/api/app/domains/` separates `auth`, `occasions`, `photos`, `faces`, `gallery`, `delivery`, and `analytics` cleanly, making future extraction of heavy AI workers (Phase 3) straightforward.

---

## Independent Phase 1 Deployment Topology

During Phase 1, you can deploy `apps/api` completely independently without touching the live Next.js deployment on `main`:
- **Next.js (`main`)** continues serving Vercel / Node traffic against your existing Neon PostgreSQL + Cloudflare R2 bucket.
- **FastAPI (`feat/phase-1-python-api`)** deploys to **Render / Railway / Fly.io / Cloud Run** using `apps/api/Dockerfile`, pointing at a staging Neon branch (recommended first) or the shared Neon `DATABASE_URL` + R2 bucket + matching `AUTH_SECRET` / `PHOTO_TOKEN_SECRET`.
- Verify `/health`, Swagger UI at `/docs`, login, presigned uploads, face matching, smart albums, analytics, and downloads before cutting over in Phase 2.
