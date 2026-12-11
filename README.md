# SnapShare

Event photo delivery platform for photographers and guests. Photographers upload full-resolution event galleries and share one QR code; guests scan, take a quick selfie to match their face against the catalog, browse auto-grouped Smart Albums, and export originals directly or via Email and WhatsApp.

## Key Features

- **Private Face-Matched Guest Delivery**: Guests scan a QR code, match via live selfie or uploaded portrait, and can only view and download photos matched to their own face (`strict`/`balanced`/`broad` sensitivity + signed HMAC tokens).
- **Direct Bulk Upload + Server-Side Face AI Indexing**: Fast 1-per-request photo uploads optionally trigger server-side background face indexing (`FaceIndexJob` worker threads running ONNX SCRFD + ArcFace 512-d) with live SSE progress updates (`useServerIndexProgress`), while keeping manual **Index new** / **Re-index all**, `pgvector` HNSW search, and individual or multi-select photo deletion across catalog and R2/S3 storage.
- **Smart Albums**: Photographer-side face clustering into person albums alongside `Portraits & Couples`, `Group Shots`, and `Details & Venue` filters, with custom naming.
- **Live Slideshow Mode**: Dedicated dark-canvas projector route (`/gallery/[code]/slideshow`) with 8-second incremental upload polling, keyboard shortcuts, and an optional scannable venue QR overlay.
- **Email & WhatsApp Delivery + Manual Downloads**: Generates permanent Personal Photo Pack URLs (`/gallery/[code]/delivery/[deliveryId]`), supports direct Resend email delivery (with `mailto:` fallback), prefilled WhatsApp sharing, and uncompressed single/ZIP archive downloads.
- **Social Sharing**: Supports Web Share API (`navigator.share`), WhatsApp, X, Email, copyable links, and `?photo=` lightbox deep-linking.
- **Analytics Dashboard**: Tracks gallery views, unique guests, photo views, face matches, downloads, shares, deliveries, 7-day activity, top photos, and per-photographer contributions.
- **Multi-Photographer Collaboration**: Owner-controlled email invitations, accept/decline workflow on Dashboard, shared catalog access, and per-photo shooter attribution.
- **Custom Branding**: Configurable studio/brand name, uploaded PNG/WebP/JPEG logo mark, photographer bio, and gallery accent color applied across guest galleries, delivery packs, and slideshows.
- **Dual Storage**: Local filesystem in development and S3-compatible object storage (Cloudflare R2 / AWS S3) in production, including full asset cleanup on occasion deletion.

## Documentation

- [docs/MIGRATION_PLAN.md](./docs/MIGRATION_PLAN.md) — Phased architecture migration roadmap (Python API -> React Web -> Server Face AI -> Expo iOS/Android) & branch workflow.
- [docs/PHASE_1_PYTHON_API.md](./docs/PHASE_1_PYTHON_API.md) — Phase 1 standalone Python FastAPI backend (`apps/api`) specification, endpoints, and setup guide.
- [docs/PHASE_2_REACT_WEB.md](./docs/PHASE_2_REACT_WEB.md) — Phase 2 React + Vite web client (`apps/web`) and shared packages (`packages/shared`, `packages/api-client`).
- [docs/PHASE_3_SERVER_FACE_AI.md](./docs/PHASE_3_SERVER_FACE_AI.md) — Phase 3 server-side InsightFace ONNX engine, `pgvector` HNSW index, background indexing worker queue, and live SSE progress.
- [docs/PHASE_4_MOBILE_EXPO.md](./docs/PHASE_4_MOBILE_EXPO.md) — Phase 4 Expo React Native mobile app (`apps/mobile`) for Google Play Store & Apple App Store.
- [docs/DEPLOYMENT_V2.md](./docs/DEPLOYMENT_V2.md) — Deploying `feat/v2-restructure` (`apps/api` + `apps/web`) to Render, Railway, Vercel, Neon, and Cloudflare R2.
- [docs/FEATURES_SPEC.md](./docs/FEATURES_SPEC.md) — Cross-platform feature matrix and security/privacy invariants.
- [docs/UPI_GIFT_PAYMENTS_RFC.md](./docs/UPI_GIFT_PAYMENTS_RFC.md) — Planned specification & 7-layer security architecture for host UPI money gifting (deferred for future implementation).
- [IMPLEMENTATION.md](./IMPLEMENTATION.md) — Legacy Next.js 14 architecture, design system, Prisma models, and API reference.
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Step-by-step Vercel, Neon PostgreSQL, and Cloudflare R2 setup.

## Local Development

### Web (Legacy Next.js 14 — runs alongside Phase 1)

```bash
npm install
cp .env.example .env   # Configure DATABASE_URL=file:./dev.db and NEXTAUTH_SECRET
npx prisma generate
npx prisma db push
npm run dev
```

Open `http://localhost:3000`.

### Python API (`apps/api` — Phase 1)

```bash
cd apps/api
uv venv .venv --python 3.13
uv pip install --python .venv/bin/python -e ".[dev]"
cp .env.example .env
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Open `http://localhost:8000/docs` (Swagger OpenAPI UI).

### React Web (`apps/web` — Phase 2)

```bash
cd apps/web
npm install
npm run dev
```

Open `http://localhost:5173` (proxies `/api` to FastAPI on `:8000`).
