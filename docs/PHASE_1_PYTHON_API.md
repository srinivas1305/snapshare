# Phase 1: Standalone Python FastAPI Backend (`apps/api`)

> **Branch**: `feat/phase-1-python-api` (branched from `origin/main` at `8a95a3d`)  
> **Status**: Implemented & Verified Locally (Ready for Staging Deploy / PR Review)  
> **Owner Stack**: Python 3.13, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, bcrypt, boto3, Pillow, qrcode, uv, pytest, ruff

---

## 1. Objectives & Scope

Phase 1 introduces the standalone Python backend at [`apps/api`](../apps/api) **without altering or breaking the existing Next.js application**. It establishes:

1. **Exact Database Compatibility**: SQLAlchemy 2.0 ORM models mapped 1:1 to the 8 Prisma tables and camelCase columns (`"User"`, `"Occasion"`, `"Photo"`, `"FaceDescriptor"`, `"Collaborator"`, `"ViewEvent"`, `"SmartAlbum"`, `"PhotoDelivery"`) across both PostgreSQL (Neon) and SQLite (`prisma/dev.db`), plus Alembic migrations ready for future schema additions (Phase 3 `pgvector`, Phase 4 device push tokens).
2. **Mobile-Ready JWT Auth**: Short-lived `accessToken` + long-lived `refreshToken` JWT Bearer authentication (`HS256`), plus `bcrypt` verification compatible with existing Next.js `bcryptjs` (`$2a$`/`$2b$`) password hashes, and automatic linking of pending collaborator invitations on register/login.
3. **Direct-to-R2 Presigned Uploads (Web & Mobile)**:
   - `POST /api/v1/occasions/{occasion_id}/uploads/presign` issues short-lived S3/R2 `PUT` presigned URLs so iOS, Android, and React clients upload directly to object storage.
   - `POST /api/v1/occasions/{occasion_id}/uploads/complete` downloads/inspects or validates metadata, builds a `400x400` thumbnail in R2 (`thumbnails/thumb_<uuid>.ext`), and inserts the `Photo` row.
   - Classic `POST /api/v1/occasions/{occasion_id}/photos` multipart upload remains supported for local disk (`UPLOAD_DIR`) fallback and seamless compatibility.
4. **Full Feature Parity Across 7 Event Domains**:
   - Occasion CRUD, custom studio branding (`brandName`, `accentColor`, `photographerBio`), PNG logo processing (`<= 256px` transparent-padded square PNG via Pillow), slideshow toggle & interval, and QR code generator (`qrcode`).
   - Multi-photographer invitations (`OWNER` / `EDITOR` / `PENDING` / `ACCEPTED` / `DECLINED`).
   - Direct bulk photo uploads, single delete (`DELETE /api/v1/photos/{photo_id}`), and batch multi-select bulk delete (`POST /api/v1/photos/bulk-delete`).
   - Face descriptor storage/indexing (`POST /api/v1/photos/{photo_id}/faces`), guest vector matching (`POST /api/v1/face/match` validating signed 128-d FaceNet vectors with `strict: 0.50`, `balanced: 0.56`, `broad: 0.62`), and HMAC-SHA256 signed `matchToken` minting (`base64url(payload).base64url(sig)`, 7-day TTL, interoperable with Next.js `access-token.ts`).
   - Smart Albums deterministic clustering (`ASSIGN_THRESHOLD = 0.54`, Person / Portraits / Groups / Details) & album renaming.
   - Strict guest privacy gallery endpoint (`GET /api/v1/gallery/{code}` strips `photos` unless `slideshowEnabled` with `?mode=slideshow` or authenticated collaborator/owner) + tokenized single & zero-compression ZIP downloads (`POST /api/v1/gallery/{code}/download`).
   - Analytics event ingestion (`POST /api/v1/gallery/{code}/events`) and dashboard aggregation (`GET /api/v1/occasions/{occasion_id}/analytics`).
   - Email (Resend HTTPS API) & WhatsApp deep-link `PhotoDelivery` pack creation and lookup.

---

## 2. Backend Directory Structure (`apps/api/`)

```text
apps/api/
├── pyproject.toml              # uv / PEP 621 project config, runtime & dev dependencies
├── .env.example                # Documented environment variables
├── Dockerfile                  # Production multi-stage image (Python 3.13 slim + uv)
├── alembic.ini                 # Alembic CLI configuration
├── alembic/
│   ├── env.py                  # Loads Settings.database_url & ORM Base.metadata
│   └── versions/               # Future schema migrations (starting from Prisma baseline)
├── app/
│   ├── __init__.py
│   ├── main.py                 # FastAPI app factory, CORS, OpenAPI metadata, routers, /health
│   ├── core/
│   │   ├── config.py           # Pydantic v2 Settings (DB URL normalizer, JWT, R2, Resend)
│   │   ├── database.py         # SQLAlchemy engine, SessionLocal, get_db dependency
│   │   ├── deps.py             # Auth dependencies & Occasion role/access helpers
│   │   ├── security.py         # bcrypt hash/verify, JWT access/refresh, HMAC photo match tokens
│   │   └── storage.py          # R2/S3 boto3 (presign PUT/GET, get/put/delete) + local disk + Pillow thumbs/logos
│   ├── models/
│   │   ├── __init__.py
│   │   └── db_models.py        # 8 SQLAlchemy 2.0 ORM models matching prisma/schema.prisma
│   └── domains/
│       ├── auth/               # /api/v1/auth/* (register, login, refresh, me)
│       ├── occasions/          # /api/v1/occasions/* (CRUD, branding, logo, qr, collaborators)
│       ├── photos/             # /api/v1/occasions/{id}/uploads/presign|complete, /photos/*, bulk-delete
│       ├── faces/              # /api/v1/photos/{id}/faces, /face/match, /occasions/{id}/albums*
│       ├── gallery/            # /api/v1/gallery/{code}, download (single/ZIP), events
│       ├── delivery/           # /api/v1/gallery/{code}/deliver, /delivery/{id}
│       └── analytics/          # /api/v1/occasions/{id}/analytics
└── tests/                      # Automated pytest integration & security test suite
```

---

## 3. API Endpoint Reference (`/api/v1`)

| Domain | Method & Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| **System** | `GET /health` | Public | Liveness & DB connectivity check |
| **Auth** | `POST /api/v1/auth/register` | Public | Create photographer account + link pending invites + issue JWT pair |
| **Auth** | `POST /api/v1/auth/login` | Public | Verify credentials (`bcrypt`) + link invites + issue JWT access/refresh pair |
| **Auth** | `POST /api/v1/auth/refresh` | Refresh Token | Rotate/mint new access & refresh JWTs |
| **Auth** | `GET /api/v1/auth/me` | Bearer JWT | Return current authenticated user profile |
| **Occasions** | `GET /api/v1/occasions` | Bearer JWT | List owned + accepted-collaboration occasions with photo counts |
| **Occasions** | `POST /api/v1/occasions` | Bearer JWT | Create occasion with unique access code & branding |
| **Occasions** | `GET /api/v1/occasions/{id}` | Owner / Editor | Full occasion details + role + photo/face stats |
| **Occasions** | `PATCH /api/v1/occasions/{id}` | Owner / Editor* | Update metadata, slideshow (`OWNER`), branding (`OWNER`) |
| **Occasions** | `DELETE /api/v1/occasions/{id}` | Owner | Delete occasion + storage files + all child records |
| **Occasions** | `GET /api/v1/occasions/{id}/qr` | Owner / Editor | Generate QR code PNG or JSON base64 data URL for guest link |
| **Occasions** | `POST /api/v1/occasions/{id}/logo` | Owner | Upload & normalize `<=256px` transparent PNG studio logo |
| **Occasions** | `DELETE /api/v1/occasions/{id}/logo` | Owner | Remove custom branding logo |
| **Collaborators** | `GET /api/v1/occasions/{id}/collaborators` | Owner / Editor | List collaborators |
| **Collaborators** | `POST /api/v1/occasions/{id}/collaborators` | Owner | Invite photographer by email (`EDITOR` / `OWNER`) |
| **Collaborators** | `DELETE /api/v1/occasions/{id}/collaborators/{collab_id}` | Owner | Revoke invitation or collaborator |
| **Collaborators** | `GET /api/v1/collaborations` | Bearer JWT | List current user's invitations (pending & accepted) |
| **Collaborators** | `PATCH /api/v1/collaborations/{collab_id}` | Bearer JWT | Accept or decline collaboration invitation |
| **Photos** | `GET /api/v1/occasions/{id}/photos` | Owner / Editor | Paginated / full catalog of photos with descriptor counts |
| **Photos** | `POST /api/v1/occasions/{id}/photos` | Owner / Editor | Direct multipart upload (no face gate) + Pillow 400x400 thumbnail |
| **Photos** | `POST /api/v1/occasions/{id}/uploads/presign` | Owner / Editor | Mint presigned R2/S3 `PUT` URLs for direct Web/Mobile uploads |
| **Photos** | `POST /api/v1/occasions/{id}/uploads/complete` | Owner / Editor | Finalize presigned R2 upload, generate thumbnail & persist `Photo` |
| **Photos** | `DELETE /api/v1/photos/{photo_id}` | Owner / Uploader | Delete single photo + original & thumbnail objects |
| **Photos** | `POST /api/v1/photos/bulk-delete` | Owner / Uploader | Delete batch of selected `photoIds` + storage cleanup |
| **Photos** | `GET /api/v1/photos/{photo_id}/serve` | Auth or `token` | Serve thumbnail (`?type=thumb`) or full photo (`403` without match token/auth) |
| **Faces** | `POST /api/v1/photos/{photo_id}/faces` | Owner / Editor | Store extracted face descriptors (`replace=true` supported) & mark indexed |
| **Faces** | `DELETE /api/v1/photos/{photo_id}/faces` | Owner / Editor | Reset descriptors so photo can be re-indexed |
| **Faces** | `POST /api/v1/face/match` | Public | Match 128-d FaceNet selfie vector (`strict`/`balanced`/`broad`) + mint `matchToken` |
| **Smart Albums** | `GET /api/v1/occasions/{id}/albums` | Owner / Editor | List Smart Albums with cover URLs & matched photo counts |
| **Smart Albums** | `POST /api/v1/occasions/{id}/albums` | Owner / Editor | Cluster indexed faces into Person, Portraits, Groups, Details albums |
| **Smart Albums** | `PATCH /api/v1/occasions/{id}/albums` | Owner / Editor | Rename a Smart Album |
| **Gallery** | `GET /api/v1/gallery/{code}` | Public / Optional Auth | Guest metadata & branding (`photos` withheld unless `?mode=slideshow` + `slideshowEnabled` or team auth) |
| **Gallery** | `POST /api/v1/gallery/{code}/download` | Auth or `token` | Stream single authorized image or zero-compression ZIP bundle |
| **Gallery** | `POST /api/v1/gallery/{code}/events` | Public | Record `GALLERY_VIEW`, `PHOTO_VIEW`, `DOWNLOAD`, `FACE_MATCH`, `QR_SCAN`, `SHARE`, `DELIVERY` |
| **Delivery** | `POST /api/v1/gallery/{code}/deliver` | Public (`token`) / Team | Create WhatsApp or Email `PhotoDelivery` pack & send via Resend when configured |
| **Delivery** | `GET /api/v1/delivery/{delivery_id}` | Public | Inspect shared delivery pack details & tokenized download links |
| **Analytics** | `GET /api/v1/occasions/{id}/analytics` | Owner / Editor | Summary counters, 7-day trend, storage usage, top photos, contributors |

\* Collaborators with `EDITOR` role can manage occasion photos/details depending on action; `OWNER` exclusively controls branding, slideshow toggles, collaborator invites, and occasion deletion.

---

## 4. Local Setup & Running (`uv` + Python 3.13)

```bash
cd apps/api

# 1. Create Python 3.13 virtual environment & install dependencies
uv venv .venv --python 3.13
uv pip install --python .venv/bin/python -e ".[dev]"

# 2. Configure environment variables
cp .env.example .env

# 3. Run FastAPI dev server (http://localhost:8000, docs at /docs)
.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# 4. Run full pytest suite
.venv/bin/pytest -v
```

---

## 5. Verification Checklist

- [x] `apps/api` package & `.venv` installed cleanly on Python `3.13.18` via `uv` (`53` packages resolved cleanly)
- [x] `ruff check .` passes with zero lint errors across `apps/api`
- [x] All `8` `pytest` integration tests pass (`test_auth_and_occasions.py`, `test_photos_and_presign.py`, `test_faces_gallery_delivery_analytics.py`):
  - Legacy `$2a$` bcrypt password compatibility, JWT access + refresh rotation, `/auth/me`
  - Occasion CRUD, studio branding, <=256px RGBA PNG logo normalization, QR PNG/JSON
  - Multi-photographer invites, auto-linking on registration, `OWNER` vs `EDITOR` permission enforcement (including own-photo-only delete rule)
  - Direct bulk upload with zero face-gate blocking + mocked R2 presign/complete workflow + single/bulk delete
  - Signed 128-d FaceNet descriptor validation, `strict`/`balanced`/`broad` matching + HMAC `matchToken`, Smart Album clustering + rename preservation
  - Guest gallery privacy lockdown + `?mode=slideshow&since=...` gating, matched-only serve/single/ZIP downloads, WhatsApp delivery pack, analytics aggregation, OpenAPI schema routes
- [x] `alembic heads` verifies migration configuration loads `Base.metadata` and `DATABASE_URL` cleanly
- [x] Existing Next.js TypeScript check (`npx tsc --noEmit`) remains green with zero regressions
- [ ] Deploy `apps/api/Dockerfile` on `feat/phase-1-python-api` to staging and test against live Neon PostgreSQL + R2 before merging PR to `main`

---

## 6. Phase 2 Handoff Notes

1. Once `feat/phase-1-python-api` is deployed and smoke-tested on staging (`/health`, `/docs`, login, R2 presign upload, face match), merge PR into `origin/main`.
2. Next branch: `feat/phase-2-react-web` off updated `origin/main`.
3. Phase 2 will generate typed TypeScript API hooks from `apps/api`'s `/openapi.json` into `packages/api-client` and scaffold `apps/web` (React + Vite + React Router + TanStack Query), keeping `docs/PHASE_2_REACT_WEB.md` and `docs/MIGRATION_PLAN.md` updated.
