# SnapShare Features & Cross-Platform Specification

> **Purpose**: Living feature catalog documenting what every SnapShare feature does, its data contracts, security rules, and implementation status across **Legacy Next.js (`main`)**, **Python API (`apps/api`, Phases 1 & 3)**, **React Web (`apps/web`, Phases 2 & 3)**, and **Mobile (`apps/mobile`, Phase 4)**.

---

## Feature Matrix

| Feature | Legacy Next.js | Python API (`apps/api`) | React Web (`apps/web`) | Mobile App (`apps/mobile`) |
| :--- | :---: | :---: | :---: | :---: |
| **Photographer Auth & Invites** | NextAuth Cookies | JWT Access + Refresh | Phase 2 (`AuthContext`) | Planned (Phase 4) |
| **Event Occasions & QR Codes** | Done | Phase 1 | Phase 2 | Planned (Phase 4) |
| **Studio Branding & Logo Upload** | Done | Phase 1 | Phase 2 | Planned (Phase 4) |
| **Bulk Direct Photo Upload** | Done | Phase 1 (Multipart + R2 Presign) | Phase 2 (`PhotoUploader`) | Planned (Phase 4 Background Upload) |
| **Parallel Post-Upload Face Indexing** | Done | Phase 3 (`FaceIndexQueueManager` + SSE `/index/stream`) | Phase 3 (`useServerIndexProgress` + `autoIndex=true`) | Phase 3 Server Worker (`autoIndex=true`) |
| **Single & Multi-Select Bulk Delete** | Done | Phase 1 (`DELETE`, `POST /bulk-delete`) | Phase 2 (`OccasionDetailPage`) | Planned (Phase 4) |
| **Guest Selfie Face Matching** | Done (Browser FaceNet) | Phase 3 (`/face/match-image` ONNX + `pgvector` HNSW) | Phase 3 (`GuestGalleryPage` + `CameraCapture`) | Phase 4 Camera Selfie -> `/face/match-image` |
| **Matched-Only Guest Downloads (Single + ZIP)** | Done (HMAC `matchToken`) | Phase 1 (`base64url` HMAC Parity) | Phase 2 | Planned (Phase 4 Camera Roll Save) |
| **Smart Albums (Person / Portraits / Groups / Details)** | Done | Phase 1 (`/albums`) | Phase 2 (`SmartAlbumsSection`) | Planned (Phase 4) |
| **Live Event Slideshow Mode** | Done | Phase 1 (`?mode=slideshow`) | Phase 2 (`SlideshowPage`) | TV / Kiosk Cast (Future) |
| **Email & WhatsApp Photo Delivery Packs** | Done (Resend + wa.me) | Phase 1 (`/deliver`) | Phase 2 (`DeliveryPanel` + `DeliveryPackPage`) | Native Share Sheet (Phase 4) |
| **Multi-Photographer Collaboration** | Done (`OWNER` / `EDITOR`) | Phase 1 | Phase 2 | Planned (Phase 4) |
| **Engagement Analytics Dashboard** | Done | Phase 1 (`/analytics`) | Phase 2 (`AnalyticsPanel`) | Planned (Phase 4) |
| **Host UPI Money Gifting** | — | Planned ([UPI Gift RFC](./UPI_GIFT_PAYMENTS_RFC.md)) | Planned ([UPI Gift RFC](./UPI_GIFT_PAYMENTS_RFC.md)) | Planned (Future) |

---

## Core Feature Invariants (Must Not Regress Across Phases)

### 1. Decoupled Direct Upload & Non-Blocking Indexing
- **Rule**: Photo uploads MUST succeed directly without running synchronous face detection as a prerequisite. All selected photos (including scenes without faces such as food, decor, landscapes, or large groups) are persisted immediately.
- **Indexing**: Face detection/descriptor extraction runs separately in parallel immediately after each upload (or manually on demand via "Index Faces"), writing `FaceDescriptor` rows and setting `Photo.faceProcessed = True`.

### 2. Guest Privacy & Face-Matched-Only Downloads
- **Rule**: Public guests visiting `/gallery/{code}` NEVER receive full catalog `photos` in `GET /api/v1/gallery/{code}` unless either:
  - the viewer is an authenticated owner/accepted collaborator of the occasion, **OR**
  - `occasion.slideshowEnabled == true` and `?mode=slideshow` is requested explicitly for venue projection.
- **Rule**: Every `serve` and `download` request validates either owner/collaborator authentication OR a signed HMAC-SHA256 `matchToken` scoped specifically to the `(occasionId, photoIds)` returned by `/face/match`. Guests can **only** preview and download photos matched to their selfie (and authorized ZIP downloads return zero-compression bundles for maximum speed and photo quality).

### 3. Dual-Model Vector Integrity (128-d FaceNet & 512-d ArcFace)
- **Rule (Legacy `facenet_128`)**: Client-extracted FaceNet descriptors must contain 128 finite floats with at least one negative value (`min < 0`).
  - Euclidean distance thresholds: `strict`: `0.50`, `balanced` *(default)*: `0.56`, `broad`: `0.62`.
- **Rule (Phase 3 `arcface_512`)**: Server InsightFace (`det_500m.onnx` + `w600k_mbf.onnx`) descriptors are L2-normalized 512-d finite vectors indexed into `pgvector` HNSW (`vector_cosine_ops`) on PostgreSQL with Python cosine fallback on SQLite.
  - Cosine similarity minimums: `strict`: `0.45`, `balanced` *(default)*: `0.36`, `broad`: `0.28`.
- **Smart Album Clustering**: Deterministic greedy centroid clustering supporting both models (`SMART_ALBUM_ARCFACE_SIMILARITY = 0.40` for `arcface_512`, `SMART_ALBUM_ASSIGN_THRESHOLD = 0.54` for `facenet_128`), automatically adding smart buckets for **Solo Portraits** (`1–2` faces), **Group Moments** (`3+` faces), and **Details & Decor** (`0` faces).
