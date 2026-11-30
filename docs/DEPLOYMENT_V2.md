# Deploying `feat/v2-restructure` (Python FastAPI + React Web)

This guide covers deploying the decoupled **v2 architecture** (`apps/api` + `apps/web`) from branch **`feat/v2-restructure`** to staging while keeping your existing Next.js app on `main` untouched.

---

## Architecture Overview

| Service | Source Directory | Runtime | Notes |
| :--- | :--- | :--- | :--- |
| **API (`snapshare-api-v2`)** | `apps/api/` | Python 3.13 Docker (`apps/api/Dockerfile`) | Connects to Neon PostgreSQL + Cloudflare R2; binds `$PORT` dynamically |
| **Web (`snapshare-web-v2`)** | `apps/web/` | Vite React SPA static bundle (`apps/web/dist`) | Connects to `VITE_API_BASE_URL`; bundles `public/models` & `face-api.min.js` |

> **Recommended Database Tip**: Create a free **staging branch in Neon** (or copy your `DATABASE_URL`) so you can test `feat/v2-restructure` cleanly without polluting production records. If sharing the database with Next.js (`main`), copy your existing `NEXTAUTH_SECRET` into `PHOTO_TOKEN_SECRET` as well.

---

## Option 1: One-Click Render Blueprint (`render.yaml`)

The repository includes [`render.yaml`](../render.yaml) pre-configured for branch `feat/v2-restructure`:

1. Go to **[dashboard.render.com/blueprints](https://dashboard.render.com/blueprints)** → **New Blueprint Instance**.
2. Select repository **`srinivas1305/snapshare`** and choose branch **`feat/v2-restructure`**.
3. Render detects both **`snapshare-api-v2`** (Docker) and **`snapshare-web-v2`** (Static Site with SPA rewrite).
4. Fill in the prompted environment variables:
   - On `snapshare-api-v2`:
     - `DATABASE_URL`: Neon PostgreSQL connection string (`postgresql://...`)
     - `PHOTO_TOKEN_SECRET`: Random 32+ char string (or your existing `NEXTAUTH_SECRET`)
     - `APP_BASE_URL`: Wait for `snapshare-web-v2`'s assigned URL (e.g. `https://snapshare-web-v2.onrender.com`) and update once provisioned
     - `CORS_ORIGINS`: Same frontend URL (`https://snapshare-web-v2.onrender.com`)
     - `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT`: Your Cloudflare R2 credentials
     - `RESEND_API_KEY`: Optional Resend key for direct email packs
   - On `snapshare-web-v2`:
     - `VITE_API_BASE_URL`: Set to your `snapshare-api-v2` URL (e.g. `https://snapshare-api-v2.onrender.com`) and trigger **Manual Deploy → Clear build cache & deploy**.

---

## Option 2: Render or Railway (`apps/api`) + Vercel (`apps/web`)

### Step A — Deploy Python API (`apps/api`) on Railway (Recommended)
1. Go to **[railway.com/new](https://railway.com/new)** → **Deploy from GitHub repo** → choose **`srinivas1305/snapshare`**.
2. Open the created service **Settings**:
   - **Branch**: `feat/v2-restructure`
   - **Root Directory**: `apps/api`
   - Railway automatically detects [`apps/api/railway.toml`](../apps/api/railway.toml) and [`apps/api/Dockerfile`](../apps/api/Dockerfile) (builds with Python 3.13 + `uv`, checks `/health`, binds `${PORT}`).
3. Open the service **Variables** tab and set:
   - `DATABASE_URL`: Neon PostgreSQL connection string (`postgresql://...`)
   - `AUTH_SECRET`: Long random 32+ char secret (e.g. `openssl rand -base64 32`)
   - `PHOTO_TOKEN_SECRET`: Same random secret (or your existing `NEXTAUTH_SECRET` if sharing the DB with `main`)
   - `APP_BASE_URL`: Your Vercel v2 frontend URL (add/update once Vercel deploys)
   - `CORS_ORIGINS`: Your Vercel v2 frontend URL (e.g. `https://snapshare-web-v2.vercel.app`)
   - `CORS_ORIGIN_REGEX`: `^https://.*\.vercel\.app$` *(lets Vercel preview URLs talk to your API)*
   - `S3_BUCKET_NAME`, `S3_REGION=auto`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
   - `RESEND_API_KEY`, `EMAIL_FROM`: Optional for direct Email delivery packs
4. Go to **Settings → Networking → Generate Domain** to get your `https://<service>.up.railway.app` URL.
5. Verify the API first by opening **`https://<your-railway-domain>/health`** (`status: "ok"`, `database: "connected"`, `storage: "s3"`) and **`https://<your-railway-domain>/docs`**.

### Step B — Deploy React Web (`apps/web`) on Vercel
Create a separate Vercel Project (keep your existing Next.js Vercel project on `main` untouched):
1. Import **`srinivas1305/snapshare`** at **[vercel.com/new](https://vercel.com/new)**.
2. Configure **Project Settings**:
   - **Root Directory**: `apps/web` *(ensure Vercel Project Settings → General → "Include files outside the Root Directory in the Build Step" is **ON**, which lets Vite read `packages/*` and `public/models`! SPA fallback rewrites come automatically from [`apps/web/vercel.json`](../apps/web/vercel.json))*
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add **Environment Variable**:
   - `VITE_API_BASE_URL=https://<your-api-domain>`
4. Under **Git → Production Branch** (or Deploy Branch), point the project to **`feat/v2-restructure`** and deploy.

---

## Cloudflare R2 CORS Configuration (For Direct Browser Presigned Uploads)

To let the React SPA upload directly from browser → R2 using `/uploads/presign`, open Cloudflare Dashboard → **R2 → your bucket → Settings → CORS Policy** and add:

```json
[
  {
    "AllowedOrigins": [
      "https://your-v2-web.vercel.app",
      "https://snapshare-web-v2.onrender.com",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

*(Even if R2 CORS isn't added yet, `PhotoUploader` automatically falls back to multipart upload through FastAPI so uploads never fail.)*

---

## Local Pre-Deploy Smoke Test

Run both servers locally in two terminals before or alongside staging checks:

```bash
# Terminal 1 (Python FastAPI)
cd apps/api
cp -n .env.example .env
.venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2 (React Vite Web)
cd apps/web
npm run dev
```

Verify locally:
1. Open `http://localhost:8000/health` → `{"status":"ok","database":"connected",...}`
2. Open `http://localhost:5173` → Register/login → Create occasion → Bulk upload photos → Confirm parallel indexing completes → Open `/gallery/<CODE>` in an incognito tab → Scan face & test ZIP download.
