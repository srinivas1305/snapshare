# Phase 3: Server-Side Face AI, pgvector Search & SSE Indexing

> **Branch**: `feat/v2-restructure` (Phase 3 milestone)  
> **Status**: Implemented & Verified Locally (Staging Ready)  
> **Owner Stack**: Python 3.13, `onnxruntime`, `opencv-python-headless`, `numpy`, `Pillow`, PostgreSQL `pgvector` HNSW, ThreadPool Worker Queue, FastAPI `StreamingResponse` (SSE)

---

## 1. Objectives & Scope

Phase 3 eliminates client-side ML bottlenecks (downloading `face-api.js` model weights and running browser inference across large DSLR/phone photo sets) by moving face detection and embedding extraction onto the Python API server while preserving full backward compatibility with legacy 128-d FaceNet vectors.

1. **Pure-Python InsightFace ONNX Engine (`apps/api/app/domains/faces/ai_engine.py`)**:
   - Uses **`onnxruntime`** + **`opencv-python-headless`** + **`numpy`** + **`Pillow`** (avoiding Cython/C++ `insightface` build failures on Python 3.13 while producing identical normalized 512-d embeddings).
   - Lazily downloads and caches `buffalo_sc.zip` (`det_500m.onnx` SCRFD detector + `w600k_mbf.onnx` MobileFaceNet ArcFace recognizer) into `MODEL_CACHE_DIR` (defaults to `apps/api/models_cache`, set to `/app/models_cache` in `apps/api/Dockerfile`).
   - Handles EXIF orientation (`ImageOps.exif_transpose`), caps longest edge at `2048px`, performs 5-point `LMEDS` affine face alignment (`cv2.estimateAffinePartial2D`), and returns L2-normalized 512-d vectors (`modelVersion = "arcface_512"`).

2. **`pgvector` HNSW Search & Dual-Model Compatibility (`apps/api/app/core/database.py`, `vector.py`)**:
   - Startup helper `ensure_phase3_schema()` idempotently adds `"FaceDescriptor"."modelVersion"` (`DEFAULT 'facenet_128'`), enables `CREATE EXTENSION IF NOT EXISTS vector`, adds `"FaceDescriptor"."embedding512" vector(512)`, and creates HNSW index `idx_facedescriptor_embedding512_hnsw` (`vector_cosine_ops`, `m = 16`, `ef_construction = 64`) on PostgreSQL (including Neon).
   - SQLite local test/dev databases automatically fall back to JSON cosine similarity without requiring `pgvector`.
   - ArcFace cosine similarity minimums (`ARCFACE_SIMILARITY_THRESHOLDS`):
     - `strict`: `0.45`
     - `balanced` *(default)*: `0.36`
     - `broad`: `0.28`
   - Smart Albums (`POST /api/v1/occasions/{id}/albums`) clusters `arcface_512` descriptors using `SMART_ALBUM_ARCFACE_SIMILARITY = 0.40` (and seamlessly supports `facenet_128` at `SMART_ALBUM_ASSIGN_THRESHOLD = 0.54`).

3. **Background Worker Queue & Real-Time SSE Progress (`apps/api/app/domains/faces/jobs.py`, `router.py`)**:
   - New ORM model **`FaceIndexJob`** tracks per-photo status (`QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`), `facesDetected`, and `error`.
   - `FaceIndexQueueManager` (`face_index_queue`) executes indexing in a bounded `ThreadPoolExecutor` (`FACE_INDEX_WORKERS`, clamped `1..4`, default `2`) with isolated DB sessions and broadcasts live progress snapshots to connected subscribers.
   - New & enhanced API endpoints:
     - `POST /api/v1/occasions/{occasion_id}/photos?autoIndex=true` & `POST /api/v1/occasions/{occasion_id}/uploads/complete?autoIndex=true` — optional automatic background indexing trigger immediately after upload (defaults to `false` for explicit API callers).
     - `POST /api/v1/occasions/{occasion_id}/index` — enqueue unindexed or `reindexAll: true` photos.
     - `GET /api/v1/occasions/{occasion_id}/index/status` — return current snapshot & recent jobs.
     - `GET /api/v1/occasions/{occasion_id}/index/stream` — Server-Sent Events (`text/event-stream`) stream authenticating via Bearer JWT or `?token=<mediaToken>` with 15s keepalive heartbeats.
     - `POST /api/v1/face/match-image` — guest multipart selfie upload endpoint extracting an ArcFace vector on the server, querying HNSW `<=>` on Postgres (or Python cosine similarity on SQLite), and returning a signed HMAC `matchToken`.

4. **Frontend Integration (`packages/api-client`, `apps/web`)**:
   - `@snapshare/api-client`: Added `ServerIndexJobItem`, `ServerIndexStatusResponse`, `EnqueueIndexResponse`, `{ autoIndex?: boolean }` upload options, and `api.faces.{matchGuestSelfieImage, enqueueServerIndex, getIndexStatus, getIndexStreamUrl}`.
   - `PhotoUploader.tsx`: Passes `{ autoIndex }` on upload completion/multipart upload so the server worker begins indexing immediately.
   - `OccasionDetailPage.tsx` & `useServerIndexProgress.ts`: Subscribes to `/index/stream` SSE for live progress/per-photo badges (`Queued`, `Indexing…`, `Failed`, `${count}f`) and queues `Index new` / `Re-index all` via `/index`.
   - `CameraCapture.tsx` & `GuestGalleryPage.tsx`: Captures camera/portrait JPEG `File` directly and sends it to `/api/v1/face/match-image`, removing browser model downloads for guests.

---

## 2. Environment Variables (`apps/api`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MODEL_CACHE_DIR` | `apps/api/models_cache` (Container: `/app/models_cache`) | Local cache path for `buffalo_sc` ONNX weights (`det_500m.onnx`, `w600k_mbf.onnx`) |
| `FACE_INDEX_WORKERS` | `2` | Worker threads for parallel server-side face indexing (`1..4`) |
| `FACE_AI_ENABLED` | `true` | Enables server ONNX extraction (`/health` also reports `"faceAi"` and `"pgvector"`) |

---

## 3. Verification Checklist

- [x] `cd apps/api && .venv/bin/ruff format --check . && .venv/bin/ruff check .` passes with zero errors
- [x] `cd apps/api && .venv/bin/pytest -v` passes all unit/E2E tests including `test_phase3_server_face_ai.py` (with `face_ai_engine` mocked in API queue E2E tests and real OpenCV/NumPy decode & NMS verification)
- [x] `cd apps/web && npm test` (Vitest) passes `8/8` tests across [sharedAndClient.test.ts](../apps/web/src/test/sharedAndClient.test.ts) and [webApp.test.tsx](../apps/web/src/test/webApp.test.tsx)
- [x] `cd apps/web && npm run build` (`tsc -b && vite build`) compiles cleanly with zero TypeScript or bundler errors
- [x] Root `npx tsc --noEmit` compiles cleanly
- [ ] Deploy `feat/v2-restructure` to Railway + Vercel and verify `/health` (`"pgvector": true`, `"faceAi": true`) and live InsightFace indexing + selfie match in production staging

---

## 4. Phase 4 Handoff Notes

Next milestone on `feat/v2-restructure`:
- **Phase 4 (Expo React Native iOS & Android — `apps/mobile`)**: Reuse `@snapshare/shared` and `@snapshare/api-client` directly (`api.photos.presignUploads(..., { autoIndex: true })` / `completeUploads(..., { autoIndex: true })`, `api.faces.matchGuestSelfieImage`), replacing browser `<input>` / `EventSource` adapters with native camera capture (`expo-camera`), `expo-secure-store`, camera roll save (`expo-media-library`), and native Share Sheet.
