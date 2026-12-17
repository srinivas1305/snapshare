"""Background server-side face indexing worker queue and SSE progress broker."""

import asyncio
import contextlib
import json
import logging
import threading
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.core.deps import to_iso
from app.core.storage import storage
from app.domains.faces.ai_engine import face_ai_engine
from app.domains.faces.vector import MODEL_ARCFACE_512, format_pgvector_literal
from app.models.db_models import FaceDescriptor, FaceIndexJob, Photo

logger = logging.getLogger(__name__)


@dataclass
class IndexStatusSnapshot:
    occasionId: str
    totalPhotos: int
    indexedPhotos: int
    queuedJobs: int
    runningJobs: int
    completedJobs: int
    failedJobs: int
    jobs: list[dict]


class FaceIndexQueueManager:
    """Bounded thread-pool queue executing SCRFD + ArcFace indexing in the background."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._executor: ThreadPoolExecutor | None = None
        self._inflight_job_ids: set[str] = set()
        self._occasion_locks: dict[str, threading.Lock] = {}
        self._subscribers: dict[
            str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict]]]
        ] = defaultdict(list)

    def _get_occasion_lock(self, occasion_id: str) -> threading.Lock:
        with self._lock:
            lock = self._occasion_locks.get(occasion_id)
            if lock is None:
                lock = threading.Lock()
                self._occasion_locks[occasion_id] = lock
            return lock

    def _get_executor(self) -> ThreadPoolExecutor:
        with self._lock:
            if self._executor is None:
                workers = max(1, min(4, get_settings().face_index_workers))
                self._executor = ThreadPoolExecutor(
                    max_workers=workers, thread_name_prefix="face-index"
                )
            return self._executor

    def shutdown(self) -> None:
        with self._lock:
            if self._executor is not None:
                self._executor.shutdown(wait=False, cancel_futures=True)
                self._executor = None

    def subscribe(self, occasion_id: str, loop: asyncio.AbstractEventLoop) -> asyncio.Queue[dict]:
        queue: asyncio.Queue[dict] = asyncio.Queue(maxsize=100)
        with self._lock:
            self._subscribers[occasion_id].append((loop, queue))
        return queue

    def unsubscribe(self, occasion_id: str, queue: asyncio.Queue[dict]) -> None:
        with self._lock:
            listeners = self._subscribers.get(occasion_id, [])
            self._subscribers[occasion_id] = [(lp, q) for (lp, q) in listeners if q is not queue]

    def _publish(self, occasion_id: str, event: dict) -> None:
        with self._lock:
            listeners = list(self._subscribers.get(occasion_id, []))
        for loop, queue in listeners:
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(self._safe_put, queue, event)

    def notify_catalog_changed(self, occasion_id: str, db: Session) -> None:
        """Broadcast updated photo counts to open SSE studio subscribers immediately."""
        snapshot = self.build_status_snapshot(db, occasion_id)
        self._publish(occasion_id, {"type": "progress", **asdict(snapshot)})

    @staticmethod
    def _safe_put(queue: asyncio.Queue[dict], event: dict) -> None:
        if queue.full():
            with contextlib.suppress(asyncio.QueueEmpty):
                queue.get_nowait()
        with contextlib.suppress(asyncio.QueueFull):
            queue.put_nowait(event)

    def build_status_snapshot(self, db: Session, occasion_id: str) -> IndexStatusSnapshot:
        total_photos = (
            db.scalar(select(func.count(Photo.id)).where(Photo.occasionId == occasion_id)) or 0
        )
        indexed_photos = (
            db.scalar(
                select(func.count(Photo.id)).where(
                    Photo.occasionId == occasion_id,
                    Photo.faceProcessed.is_(True),
                )
            )
            or 0
        )
        counts_rows = db.execute(
            select(FaceIndexJob.status, func.count(FaceIndexJob.id))
            .where(FaceIndexJob.occasionId == occasion_id)
            .group_by(FaceIndexJob.status)
        ).all()
        counts = {row[0]: int(row[1]) for row in counts_rows}

        recent_jobs = db.scalars(
            select(FaceIndexJob)
            .where(FaceIndexJob.occasionId == occasion_id)
            .order_by(FaceIndexJob.updatedAt.desc())
            .limit(40)
        ).all()

        return IndexStatusSnapshot(
            occasionId=occasion_id,
            totalPhotos=int(total_photos),
            indexedPhotos=int(indexed_photos),
            queuedJobs=counts.get("QUEUED", 0),
            runningJobs=counts.get("RUNNING", 0),
            completedJobs=counts.get("COMPLETED", 0),
            failedJobs=counts.get("FAILED", 0),
            jobs=[
                {
                    "id": j.id,
                    "photoId": j.photoId,
                    "status": j.status,
                    "facesDetected": j.facesDetected,
                    "error": j.error,
                    "createdAt": to_iso(j.createdAt),
                    "completedAt": to_iso(j.completedAt),
                }
                for j in recent_jobs
            ],
        )

    def enqueue_photos(
        self,
        db: Session,
        occasion_id: str,
        photo_ids: list[str] | None = None,
        reindex_all: bool = False,
        session_factory: sessionmaker[Session] | None = None,
    ) -> list[FaceIndexJob]:
        """Queue background InsightFace jobs for pending (or all) photos in an occasion."""
        stmt = select(Photo).where(Photo.occasionId == occasion_id)
        if photo_ids:
            stmt = stmt.where(Photo.id.in_(photo_ids))
        elif not reindex_all:
            stmt = stmt.where(Photo.faceProcessed.is_(False))

        photos = list(db.scalars(stmt.order_by(Photo.createdAt.asc())).all())
        if not photos:
            return []

        if reindex_all:
            target_ids = [p.id for p in photos]
            db.execute(delete(FaceDescriptor).where(FaceDescriptor.photoId.in_(target_ids)))
            for p in photos:
                p.faceProcessed = False

        active_jobs = list(
            db.scalars(
                select(FaceIndexJob).where(
                    FaceIndexJob.occasionId == occasion_id,
                    FaceIndexJob.status.in_(["QUEUED", "RUNNING"]),
                )
            ).all()
        )
        stale_cutoff = datetime.now(UTC) - timedelta(seconds=90)
        stale_job_ids: list[str] = []
        active_photo_ids: set[str] = set()
        with self._lock:
            inflight_snapshot = set(self._inflight_job_ids)

        for existing_job in active_jobs:
            created_at = existing_job.createdAt
            if created_at is not None and created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=UTC)
            is_inflight = existing_job.id in inflight_snapshot
            is_stale = not is_inflight and (
                reindex_all or (created_at is not None and created_at <= stale_cutoff)
            )
            if is_stale:
                stale_job_ids.append(existing_job.id)
            else:
                active_photo_ids.add(existing_job.photoId)

        if stale_job_ids:
            db.execute(delete(FaceIndexJob).where(FaceIndexJob.id.in_(stale_job_ids)))

        created_jobs: list[FaceIndexJob] = []
        queued_photo_ids: list[str] = []
        for photo in photos:
            if photo.id in active_photo_ids:
                continue
            job = FaceIndexJob(
                occasionId=occasion_id,
                photoId=photo.id,
                status="QUEUED",
            )
            db.add(job)
            created_jobs.append(job)
            queued_photo_ids.append(photo.id)

        if queued_photo_ids:
            db.execute(
                delete(FaceIndexJob).where(
                    FaceIndexJob.photoId.in_(queued_photo_ids),
                    FaceIndexJob.status == "FAILED",
                )
            )

        db.commit()
        for job in created_jobs:
            db.refresh(job)

        if created_jobs:
            snapshot = self.build_status_snapshot(db, occasion_id)
            self._publish(occasion_id, {"type": "progress", **asdict(snapshot)})

            factory = session_factory or sessionmaker(
                bind=db.get_bind(), autoflush=False, autocommit=False, future=True
            )
            executor = self._get_executor()
            with self._lock:
                for job in created_jobs:
                    self._inflight_job_ids.add(job.id)
            for job in created_jobs:
                executor.submit(self._run_job, job.id, factory)

        return created_jobs

    def recover_orphaned_jobs(self, session_factory: sessionmaker[Session]) -> int:
        """Re-queue unindexed photos whose background jobs were interrupted by a server restart."""
        if not get_settings().face_ai_enabled:
            return 0
        recovered = 0
        with session_factory() as db:
            orphaned = list(
                db.scalars(
                    select(FaceIndexJob).where(FaceIndexJob.status.in_(["QUEUED", "RUNNING"]))
                ).all()
            )
            if not orphaned:
                return 0
            occasion_to_photos: dict[str, list[str]] = defaultdict(list)
            for job in orphaned:
                occasion_to_photos[job.occasionId].append(job.photoId)
            db.execute(delete(FaceIndexJob).where(FaceIndexJob.status.in_(["QUEUED", "RUNNING"])))
            db.commit()

            for occ_id, pids in occasion_to_photos.items():
                pending_pids = list(
                    db.scalars(
                        select(Photo.id).where(
                            Photo.occasionId == occ_id,
                            Photo.id.in_(pids),
                            Photo.faceProcessed.is_(False),
                        )
                    ).all()
                )
                if pending_pids:
                    jobs = self.enqueue_photos(
                        db=db,
                        occasion_id=occ_id,
                        photo_ids=pending_pids,
                        session_factory=session_factory,
                    )
                    recovered += len(jobs)
        return recovered

    def _run_job(self, job_id: str, session_factory: sessionmaker[Session]) -> None:
        occasion_id: str | None = None
        try:
            with session_factory() as db:
                job = db.get(FaceIndexJob, job_id)
                if job is None:
                    return
                occasion_id = job.occasionId
                job.status = "RUNNING"
                job.error = None
                db.commit()
                self._publish(
                    occasion_id,
                    {"type": "progress", **asdict(self.build_status_snapshot(db, occasion_id))},
                )

                debug_ctx = f"photoId={job.photoId}"
                try:
                    photo = db.get(Photo, job.photoId)
                    if photo is None:
                        raise FileNotFoundError("Photo no longer exists")
                    debug_ctx = (
                        f"photoId={photo.id} file={photo.fileName} "
                        f"mime={photo.mimeType} key={photo.originalPath}"
                    )

                    data = storage.get_file_bytes(photo.originalPath)
                    if data is None:
                        raise FileNotFoundError(f"Missing image bytes at {photo.originalPath}")
                    debug_ctx += f" bytes={len(data)} magic={data[:12].hex()}"

                    if not photo.thumbnailPath:
                        thumb_key, width, height = storage.ensure_thumbnail(
                            original_key=photo.originalPath,
                            content_type=photo.mimeType or "image/jpeg",
                            data=data,
                        )
                        if thumb_key:
                            photo.thumbnailPath = thumb_key
                        if photo.width is None and width is not None:
                            photo.width = width
                        if photo.height is None and height is not None:
                            photo.height = height

                    faces = face_ai_engine.extract_faces(data)
                    db.execute(delete(FaceDescriptor).where(FaceDescriptor.photoId == photo.id))

                    saved_rows: list[tuple[FaceDescriptor, list[float]]] = []
                    for face in faces:
                        row = FaceDescriptor(
                            photoId=photo.id,
                            descriptor=json.dumps([float(v) for v in face.descriptor]),
                            modelVersion=MODEL_ARCFACE_512,
                            x=float(face.x),
                            y=float(face.y),
                            width=float(face.width),
                            height=float(face.height),
                        )
                        db.add(row)
                        saved_rows.append((row, face.descriptor))

                    db.flush()

                    if db.bind is not None and db.bind.dialect.name == "postgresql" and saved_rows:
                        try:
                            for row, vec in saved_rows:
                                db.execute(
                                    text(
                                        'UPDATE "FaceDescriptor" '
                                        'SET "embedding512" = CAST(:vec AS vector) '
                                        "WHERE id = :fid"
                                    ),
                                    {"vec": format_pgvector_literal(vec), "fid": row.id},
                                )
                        except SQLAlchemyError as pg_exc:
                            logger.warning("Could not write pgvector embedding512: %s", pg_exc)

                    db.execute(
                        delete(FaceIndexJob).where(
                            FaceIndexJob.photoId == photo.id,
                            FaceIndexJob.status == "FAILED",
                        )
                    )
                    photo.faceProcessed = True
                    job.status = "COMPLETED"
                    job.facesDetected = len(saved_rows)
                    job.completedAt = datetime.now(UTC)
                    db.commit()
                except Exception as exc:
                    logger.exception(
                        "Background face indexing failed for job %s (%s)", job_id, debug_ctx
                    )
                    db.rollback()
                    failed_job = db.get(FaceIndexJob, job_id)
                    if failed_job is not None:
                        failed_job.status = "FAILED"
                        failed_job.error = str(exc)[:500]
                        failed_job.completedAt = datetime.now(UTC)
                        db.commit()

            if occasion_id is not None:
                with session_factory() as db:
                    snapshot = self.build_status_snapshot(db, occasion_id)
                batch_done = snapshot.queuedJobs == 0 and snapshot.runningJobs == 0
                if batch_done and snapshot.indexedPhotos > 0:
                    from app.domains.faces.smart_albums import rebuild_occasion_smart_albums

                    with (
                        self._get_occasion_lock(occasion_id),
                        session_factory() as rebuild_db,
                    ):
                        try:
                            rebuild_occasion_smart_albums(occasion_id, rebuild_db)
                        except (SQLAlchemyError, RuntimeError, ValueError, OSError) as album_exc:
                            logger.warning(
                                "Auto smart-album refresh skipped for occasion %s: %s",
                                occasion_id,
                                album_exc,
                            )
                event_type = "completed" if batch_done else "progress"
                self._publish(occasion_id, {"type": event_type, **asdict(snapshot)})
        finally:
            with self._lock:
                self._inflight_job_ids.discard(job_id)


face_index_queue = FaceIndexQueueManager()
