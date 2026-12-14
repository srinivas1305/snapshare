"""Server-side face detection & ArcFace 512-d extraction using InsightFace ONNX models."""

import io
import logging
import threading
import zipfile
from dataclasses import dataclass
from pathlib import Path

import cv2
import httpx
import numpy as np
import onnxruntime as ort
import pillow_heif
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings

pillow_heif.register_heif_opener()

logger = logging.getLogger(__name__)

BUFFALO_SC_URLS = [
    "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_sc.zip",
    "https://huggingface.co/vladmandic/insightface-faceanalysis/resolve/main/buffalo_sc.zip",
]

ARCFACE_DST = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)


@dataclass(frozen=True)
class ExtractedFace:
    """Normalized bounding box, detection score, and L2-normalized 512-d embedding."""

    descriptor: list[float]
    confidence: float
    x: float
    y: float
    width: float
    height: float


def _nms(boxes: np.ndarray, scores: np.ndarray, iou_thresh: float = 0.40) -> list[int]:
    """Pure-NumPy Non-Maximum Suppression on (N, 4) xyxy boxes."""
    if len(boxes) == 0:
        return []
    x1, y1, x2, y2 = boxes[:, 0], boxes[:, 1], boxes[:, 2], boxes[:, 3]
    areas = np.maximum(0.0, x2 - x1 + 1.0) * np.maximum(0.0, y2 - y1 + 1.0)
    order = scores.argsort()[::-1]
    keep: list[int] = []

    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        if order.size == 1:
            break
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        inter = np.maximum(0.0, xx2 - xx1 + 1.0) * np.maximum(0.0, yy2 - yy1 + 1.0)
        iou = inter / (areas[i] + areas[order[1:]] - inter + 1e-6)
        inds = np.where(iou <= iou_thresh)[0]
        order = order[inds + 1]
    return keep


def _decode_image_bgr(image_bytes: bytes, max_dim: int = 2048) -> np.ndarray:
    """Decode JPEG/PNG/WebP/HEIC/AVIF honoring EXIF orientation and capping longest side."""
    if not image_bytes:
        raise ValueError("Empty image payload (0 bytes)")

    try:
        with Image.open(io.BytesIO(image_bytes)) as pil_img:
            oriented = ImageOps.exif_transpose(pil_img).convert("RGB")
            w, h = oriented.size
            scale = min(1.0, max_dim / max(w, h))
            if scale < 1.0:
                oriented = oriented.resize(
                    (max(1, round(w * scale)), max(1, round(h * scale))),
                    Image.Resampling.LANCZOS,
                )
            rgb = np.asarray(oriented, dtype=np.uint8)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except (UnidentifiedImageError, OSError, ValueError):
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img_bgr is not None:
            h, w = img_bgr.shape[:2]
            scale = min(1.0, max_dim / max(w, h))
            if scale < 1.0:
                img_bgr = cv2.resize(
                    img_bgr,
                    (max(1, round(w * scale)), max(1, round(h * scale))),
                    interpolation=cv2.INTER_AREA,
                )
            return img_bgr
        raise ValueError(
            f"Unsupported or unreadable image format ({len(image_bytes)} bytes, "
            f"magic={image_bytes[:12].hex()})"
        ) from None


class InsightFaceOnnxEngine:
    """Thread-safe SCRFD + ArcFace ONNX inference engine (no C++ compilation needed)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._det_session: ort.InferenceSession | None = None
        self._rec_session: ort.InferenceSession | None = None
        self._center_cache: dict[tuple[int, int, int], np.ndarray] = {}

    def _ensure_models_downloaded(self, cache_dir: Path) -> tuple[Path, Path]:
        pack_dir = cache_dir / "buffalo_sc"
        det_path = pack_dir / "det_500m.onnx"
        rec_path = pack_dir / "w600k_mbf.onnx"
        if det_path.is_file() and rec_path.is_file():
            return det_path, rec_path

        pack_dir.mkdir(parents=True, exist_ok=True)
        zip_path = cache_dir / "buffalo_sc.zip"

        last_err: Exception | None = None
        for url in BUFFALO_SC_URLS:
            try:
                logger.info("Downloading InsightFace buffalo_sc ONNX weights from %s", url)
                with (
                    httpx.stream("GET", url, follow_redirects=True, timeout=120.0) as resp,
                    zip_path.open("wb") as out_file,
                ):
                    resp.raise_for_status()
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        out_file.write(chunk)

                with zipfile.ZipFile(zip_path, "r") as zf:
                    for member in zf.namelist():
                        name = Path(member).name
                        if name in ("det_500m.onnx", "w600k_mbf.onnx"):
                            (pack_dir / name).write_bytes(zf.read(member))

                zip_path.unlink(missing_ok=True)
                if det_path.is_file() and rec_path.is_file():
                    return det_path, rec_path
            except (httpx.HTTPError, OSError, zipfile.BadZipFile) as exc:
                last_err = exc
                logger.warning("Failed downloading model pack from %s: %s", url, exc)
                zip_path.unlink(missing_ok=True)

        raise RuntimeError(f"Unable to obtain InsightFace ONNX models: {last_err}")

    def _ensure_loaded(self) -> tuple[ort.InferenceSession, ort.InferenceSession]:
        if self._det_session is not None and self._rec_session is not None:
            return self._det_session, self._rec_session

        with self._lock:
            if self._det_session is not None and self._rec_session is not None:
                return self._det_session, self._rec_session

            settings = get_settings()
            cache_dir = settings.resolved_model_cache_dir
            det_path, rec_path = self._ensure_models_downloaded(cache_dir)
            opts = ort.SessionOptions()
            threads_per_session = 1 if settings.face_index_workers > 1 else 2
            opts.inter_op_num_threads = threads_per_session
            opts.intra_op_num_threads = threads_per_session
            self._det_session = ort.InferenceSession(
                str(det_path), sess_options=opts, providers=["CPUExecutionProvider"]
            )
            self._rec_session = ort.InferenceSession(
                str(rec_path), sess_options=opts, providers=["CPUExecutionProvider"]
            )
            return self._det_session, self._rec_session

    def _anchor_centers(self, height: int, width: int, stride: int) -> np.ndarray:
        key = (height, width, stride)
        with self._lock:
            cached = self._center_cache.get(key)
            if cached is not None:
                return cached
        centers = np.stack(np.mgrid[:height, :width][::-1], axis=-1).astype(np.float32)
        centers = (centers * stride).reshape((-1, 2))
        computed = np.stack([centers, centers], axis=1).reshape((-1, 2))
        with self._lock:
            return self._center_cache.setdefault(key, computed)

    def _detect_faces(
        self,
        det_session: ort.InferenceSession,
        img_bgr: np.ndarray,
        score_thresh: float = 0.36,
        input_size: int = 960,
    ) -> tuple[np.ndarray, np.ndarray]:
        img_h, img_w = img_bgr.shape[:2]
        im_ratio = float(img_h) / img_w
        if im_ratio > 1.0:
            new_h = input_size
            new_w = max(1, int(new_h / im_ratio))
        else:
            new_w = input_size
            new_h = max(1, int(new_w * im_ratio))

        det_scale = float(new_h) / img_h
        resized = cv2.resize(img_bgr, (new_w, new_h))
        canvas = np.zeros((input_size, input_size, 3), dtype=np.uint8)
        canvas[:new_h, :new_w, :] = resized

        blob = cv2.dnn.blobFromImage(
            canvas, 1.0 / 128.0, (input_size, input_size), (127.5, 127.5, 127.5), swapRB=True
        )
        input_name = det_session.get_inputs()[0].name
        outputs = det_session.run(None, {input_name: blob})

        fmc = 3
        strides = [8, 16, 32]
        scores_list, boxes_list, kps_list = [], [], []

        for idx, stride in enumerate(strides):
            scores = outputs[idx].reshape(-1)
            bbox_preds = outputs[idx + fmc].reshape((-1, 4)) * stride
            kps_preds = outputs[idx + fmc * 2].reshape((-1, 10)) * stride

            feat_h = input_size // stride
            feat_w = input_size // stride
            centers = self._anchor_centers(feat_h, feat_w, stride)

            pos_inds = np.where(scores >= score_thresh)[0]
            if len(pos_inds) == 0:
                continue

            c = centers[pos_inds]
            bp = bbox_preds[pos_inds]
            kp = kps_preds[pos_inds]

            decoded_boxes = np.stack(
                [c[:, 0] - bp[:, 0], c[:, 1] - bp[:, 1], c[:, 0] + bp[:, 2], c[:, 1] + bp[:, 3]],
                axis=-1,
            )
            decoded_kps = np.empty((len(pos_inds), 5, 2), dtype=np.float32)
            for p_idx in range(5):
                decoded_kps[:, p_idx, 0] = c[:, 0] + kp[:, p_idx * 2]
                decoded_kps[:, p_idx, 1] = c[:, 1] + kp[:, p_idx * 2 + 1]

            scores_list.append(scores[pos_inds])
            boxes_list.append(decoded_boxes)
            kps_list.append(decoded_kps)

        if not scores_list:
            return np.zeros((0, 5), dtype=np.float32), np.zeros((0, 5, 2), dtype=np.float32)

        all_scores = np.concatenate(scores_list)
        all_boxes = np.concatenate(boxes_list, axis=0) / det_scale
        all_kps = np.concatenate(kps_list, axis=0) / det_scale

        keep = _nms(all_boxes, all_scores, iou_thresh=0.40)
        kept_boxes = np.column_stack([all_boxes[keep], all_scores[keep]])
        kept_kps = all_kps[keep]
        return kept_boxes, kept_kps

    def _embed_face(
        self,
        rec_session: ort.InferenceSession,
        img_bgr: np.ndarray,
        landmarks_5x2: np.ndarray,
    ) -> list[float]:
        tform, _ = cv2.estimateAffinePartial2D(
            landmarks_5x2.astype(np.float32), ARCFACE_DST, method=cv2.LMEDS
        )
        if tform is None:
            aligned = cv2.resize(img_bgr, (112, 112))
        else:
            aligned = cv2.warpAffine(img_bgr, tform, (112, 112), borderValue=0.0)

        blob = cv2.dnn.blobFromImage(
            aligned, 1.0 / 127.5, (112, 112), (127.5, 127.5, 127.5), swapRB=True
        )
        input_name = rec_session.get_inputs()[0].name
        emb = rec_session.run(None, {input_name: blob})[0][0].astype(np.float32)
        norm = float(np.linalg.norm(emb))
        if norm > 1e-12:
            emb = emb / norm
        return emb.astype(float).tolist()

    def extract_faces(self, image_bytes: bytes, max_faces: int = 50) -> list[ExtractedFace]:
        """Detect all faces in image bytes and return normalized boxes + 512-d vectors."""
        det_session, rec_session = self._ensure_loaded()
        img_bgr = _decode_image_bgr(image_bytes)
        img_h, img_w = img_bgr.shape[:2]

        boxes, kps = self._detect_faces(det_session, img_bgr, score_thresh=0.36, input_size=960)
        if len(boxes) == 0 and max(img_h, img_w) >= 1200:
            # High-res crowd or wide shot fallback at 1280px input for smaller distant faces.
            boxes, kps = self._detect_faces(
                det_session, img_bgr, score_thresh=0.32, input_size=1280
            )
        if len(boxes) == 0:
            return []

        min_pixel_face = 12.0 if max(img_w, img_h) >= 400 else 4.0
        results: list[ExtractedFace] = []
        for idx in range(len(boxes)):
            if len(results) >= max_faces:
                break
            x1, y1, x2, y2, score = boxes[idx]
            x1_c = max(0.0, min(float(img_w), float(x1)))
            y1_c = max(0.0, min(float(img_h), float(y1)))
            x2_c = max(0.0, min(float(img_w), float(x2)))
            y2_c = max(0.0, min(float(img_h), float(y2)))
            if (x2_c - x1_c) < min_pixel_face or (y2_c - y1_c) < min_pixel_face:
                continue
            bw = max(0.0, (x2_c - x1_c) / img_w)
            bh = max(0.0, (y2_c - y1_c) / img_h)
            if bw <= 0 or bh <= 0:
                continue

            descriptor = self._embed_face(rec_session, img_bgr, kps[idx])
            results.append(
                ExtractedFace(
                    descriptor=descriptor,
                    confidence=round(float(score), 4),
                    x=round(x1_c / img_w, 5),
                    y=round(y1_c / img_h, 5),
                    width=round(bw, 5),
                    height=round(bh, 5),
                )
            )
        return results

    def extract_primary_face(self, image_bytes: bytes) -> ExtractedFace | None:
        """Extract the largest high-confidence foreground face from a guest selfie."""
        faces = self.extract_faces(image_bytes, max_faces=10)
        if not faces:
            return None
        return max(faces, key=lambda f: f.width * f.height * f.confidence)


face_ai_engine = InsightFaceOnnxEngine()
