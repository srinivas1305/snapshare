# SnapShare Architecture & Phased Migration Plan

> **Goal**: Evolve SnapShare from a monolithic Next.js 14 application into a multi-client platform powered by a standalone **Python (FastAPI) REST API**, a **React + Vite web client**, and future **React Native (Expo) Android (Play Store) & iOS (App Store) mobile apps** — without modifying `main` until all phases are validated end-to-end.

---

## Branching & Deployment Workflow

All restructuring phases are developed and deployed iteratively on a single integration branch **`feat/v2-restructure`** (branched from `origin/main` at `8a95a3d`). This lets `main` stay completely untouched while staging deployments always contain the compatible API + Web + AI + Mobile stack as each phase lands.

```text
main (stable baseline — untouched until v2 restructure passes full staging QA)
 └── feat/v2-restructure
      ├── Commit milestone 1: Phase 1 — Python 3.13 FastAPI backend (`apps/api`)
      ├── Commit milestone 2: Phase 2 — React Web SPA (`apps/web`) + typed SDK (`packages/*`)
      ├── Commit milestone 3: Phase 3 — Server-side InsightFace + pgvector + SSE queue
      └── Commit milestone 4: Phase 4 — Expo React Native iOS & Android apps (`apps/mobile`)
```

### Phase Lifecycle on `feat/v2-restructure`
1. Implement each phase cleanly with automated tests and update its dedicated phase doc (`docs/PHASE_<N>_*.md`), `docs/FEATURES_SPEC.md`, and this roadmap.
2. Commit with phase-scoped messages (`feat(phase-2): ...`) and push to `origin/feat/v2-restructure`.
3. Deploy `feat/v2-restructure` to staging (Render/Railway/Fly for `apps/api`, Vercel/Cloudflare Pages for `apps/web`) and verify before starting the next phase.
4. Once all phases pass final end-to-end verification, open one Pull Request from `feat/v2-restructure` targeting `origin/main` and merge.

---

## Phase Tracker

| Phase | Branch / Milestone | Status | Target Scope | Documentation |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | `main` (`8a95a3d`) | Merged | Warm-minimalist Next.js 14 app, 7 event features, bulk direct upload, bulk delete, face-matched guest downloads, parallel post-upload indexing | [`IMPLEMENTATION.md`](../IMPLEMENTATION.md) |
| **Phase 1** | `feat/v2-restructure` (`feat(phase-1)`) | Implemented | Standalone Python 3.13 FastAPI API (`apps/api`) sharing exact Prisma Postgres/SQLite schema, JWT Access + Refresh tokens, direct-to-R2 presigned uploads, feature-sliced domain routers, pytest suite, Dockerfile | [`docs/PHASE_1_PYTHON_API.md`](./PHASE_1_PYTHON_API.md) |
| **Phase 2** | `feat/v2-restructure` (`feat(phase-2)`) | Implemented | React 19 + Vite + Tailwind + React Router + TanStack Query (`apps/web`) + shared TypeScript OpenAPI SDK & utilities (`packages/api-client`, `packages/shared`) swapping cleanly onto `apps/api` | [`docs/PHASE_2_REACT_WEB.md`](./PHASE_2_REACT_WEB.md) |
| **Phase 3** | `feat/v2-restructure` (`feat(phase-3)`) | Implemented | Server-side InsightFace ONNX (`SCRFD` + `ArcFace 512-d`) + `pgvector` HNSW cosine similarity search + `FaceIndexJob` worker queue + SSE real-time indexing progress + `/face/match-image` | [`docs/PHASE_3_SERVER_FACE_AI.md`](./PHASE_3_SERVER_FACE_AI.md) |
| **Phase 4** | `feat/v2-restructure` (`feat(phase-4)`) | Implemented | React Native + Expo (`apps/mobile`) for Google Play Store & Apple App Store: camera roll direct-to-R2 upload, QR scanner, native selfie match, Save to Photos, group chat & reactions, in-app account deletion (`DELETE /auth/me`) | [`docs/PHASE_4_MOBILE_EXPO.md`](./PHASE_4_MOBILE_EXPO.md) |

---

## Target Monorepo Layout

```text
snapshare/
├── apps/
│   ├── api/                 # Phase 1: Python 3.13 + FastAPI + SQLAlchemy 2 + Alembic + uv
│   ├── web/                 # Phase 2: React + Vite + Tailwind + TanStack Query (Web SPA)
│   └── mobile/              # Phase 4: React Native (Expo) for Play Store & iOS App Store
├── packages/
│   ├── api-client/          # Phase 2+: Typed API client, auth refresh, & OpenAPI DTOs (Web & Mobile)
│   └── shared/              # Phase 2+: Shared validators, face vector math, constants
├── docs/                    # Living documentation per phase & feature
│   ├── MIGRATION_PLAN.md
│   ├── PHASE_1_PYTHON_API.md
│   ├── PHASE_2_REACT_WEB.md
│   ├── PHASE_3_SERVER_FACE_AI.md
│   ├── DEPLOYMENT_V2.md
│   └── FEATURES_SPEC.md
├── prisma/                  # Legacy Next.js 14 Prisma schema (kept intact until cutover PR)
└── src/                     # Legacy Next.js 14 fullstack app (kept intact until cutover PR)
```

---

## Design Guarantees Across Phases

1. **Zero-Downtime Database Continuity**: Phase 1 Python SQLAlchemy models map 1:1 to existing Prisma table and column names (`"User"`, `"Occasion"`, `"Photo"`, `"FaceDescriptor"`, `"Collaborator"`, `"ViewEvent"`, `"SmartAlbum"`, `"PhotoDelivery"`), and verify `bcrypt` `$2a$`/`$2b$` password hashes plus HMAC-SHA256 photo access tokens identically so both Next.js and FastAPI can run side-by-side against the same database and R2 bucket during transition.
2. **Mobile-First API Design**: Endpoints return explicit Bearer JWT access + refresh tokens (`POST /api/v1/auth/login`, `/refresh`), support direct-to-R2 presigned `PUT` uploads so mobile camera rolls don't bottleneck Python memory, and publish an OpenAPI schema at `/openapi.json`.
3. **Domain-Sliced Backend & Shared Client Core**: `apps/api/app/domains/` separates `auth`, `occasions`, `photos`, `faces`, `gallery`, `delivery`, and `analytics`, while `packages/api-client` & `packages/shared` feed both React Web and future Expo Mobile apps without duplicate business logic.
