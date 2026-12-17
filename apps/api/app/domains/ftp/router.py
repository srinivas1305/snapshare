"""FastAPI endpoints for per-occasion Camera Direct FTP setup and HTTP relay ingest."""

from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user, require_occasion_access, to_iso
from app.core.security import hash_password
from app.domains.ftp.crypto import (
    decrypt_camera_password,
    encrypt_camera_password,
    generate_camera_password,
    generate_camera_username,
)
from app.domains.ftp.ingest import authenticate_camera_ftp, ingest_camera_photo
from app.domains.ftp.schemas import (
    CameraFtpConfigResponse,
    CameraFtpPushResponse,
    CameraFtpSetupRequest,
    CameraFtpUpdateRequest,
)
from app.domains.ftp.server import camera_ftp_server
from app.models.db_models import CameraFtpCredential, Occasion, User

router = APIRouter(tags=["Camera FTP Ingest"])
basic_security = HTTPBasic(auto_error=False)


def _allocate_unique_username(occasion: Occasion, db: Session) -> str:
    candidate = generate_camera_username(occasion.accessCode)
    if (
        db.scalar(select(CameraFtpCredential.id).where(CameraFtpCredential.username == candidate))
        is None
    ):
        return candidate
    for idx in range(2, 50):
        suffixed = generate_camera_username(occasion.accessCode, f"-{idx}")
        if (
            db.scalar(
                select(CameraFtpCredential.id).where(CameraFtpCredential.username == suffixed)
            )
            is None
        ):
            return suffixed
    return f"cam-{occasion.id[-8:]}"


def _serialize_ftp_config(
    occasion_id: str,
    cred: CameraFtpCredential | None,
    plain_password_override: str | None = None,
) -> CameraFtpConfigResponse:
    settings = get_settings()
    host = settings.effective_ftp_host
    port = camera_ftp_server.bound_port or settings.ftp_port
    tls_supported = bool(
        settings.ftp_tls_cert_path.strip()
        and settings.ftp_tls_key_path.strip()
        and Path(settings.ftp_tls_cert_path.strip()).is_file()
        and Path(settings.ftp_tls_key_path.strip()).is_file()
    )
    ingest_push_url = f"{settings.api_base_url.rstrip('/')}{settings.api_v1_prefix}/ingest/ftp-push"

    if cred is None:
        return CameraFtpConfigResponse(
            configured=False,
            occasionId=occasion_id,
            host=host,
            port=port,
            ftpEnabled=settings.ftp_enabled,
            serverRunning=camera_ftp_server.is_running,
            tlsSupported=tls_supported,
            ingestPushUrl=ingest_push_url,
        )

    plain_password = plain_password_override or decrypt_camera_password(cred.passwordEncrypted)
    return CameraFtpConfigResponse(
        configured=True,
        occasionId=occasion_id,
        enabled=cred.enabled,
        autoIndex=cred.autoIndex,
        ignoreRawFiles=cred.ignoreRawFiles,
        host=host,
        port=port,
        ftpEnabled=settings.ftp_enabled,
        serverRunning=camera_ftp_server.is_running,
        tlsSupported=tls_supported,
        username=cred.username,
        password=plain_password,
        ftpUrl=f"ftp://{host}:{port}",
        ingestPushUrl=ingest_push_url,
        uploadedCount=cred.uploadedCount,
        rawSkippedCount=cred.rawSkippedCount,
        failedCount=cred.failedCount,
        lastFileName=cred.lastFileName,
        lastUploadAt=to_iso(cred.lastUploadAt),
    )


@router.get("/occasions/{occasion_id}/ftp", response_model=CameraFtpConfigResponse)
def get_camera_ftp_config(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CameraFtpConfigResponse:
    """Inspect per-occasion Camera FTP status, connection settings, and transfer counters."""
    require_occasion_access(occasion_id, current_user, db)
    cred = db.scalar(
        select(CameraFtpCredential).where(CameraFtpCredential.occasionId == occasion_id)
    )
    return _serialize_ftp_config(occasion_id, cred)


@router.post("/occasions/{occasion_id}/ftp", response_model=CameraFtpConfigResponse)
def setup_camera_ftp(
    occasion_id: str,
    payload: CameraFtpSetupRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CameraFtpConfigResponse:
    """Enable and provision (or update) direct Camera FTP credentials for an occasion."""
    access = require_occasion_access(occasion_id, current_user, db)
    cred = db.scalar(
        select(CameraFtpCredential).where(CameraFtpCredential.occasionId == occasion_id)
    )

    plain_password: str | None = None
    if cred is None:
        plain_password = generate_camera_password()
        cred = CameraFtpCredential(
            occasionId=occasion_id,
            createdById=current_user.id,
            username=_allocate_unique_username(access.occasion, db),
            passwordHash=hash_password(plain_password),
            passwordEncrypted=encrypt_camera_password(plain_password),
            enabled=payload.enabled,
            autoIndex=payload.autoIndex,
            ignoreRawFiles=payload.ignoreRawFiles,
        )
        db.add(cred)
    else:
        cred.enabled = payload.enabled
        cred.autoIndex = payload.autoIndex
        cred.ignoreRawFiles = payload.ignoreRawFiles
        if payload.rotatePassword:
            plain_password = generate_camera_password()
            cred.passwordHash = hash_password(plain_password)
            cred.passwordEncrypted = encrypt_camera_password(plain_password)

    db.commit()
    db.refresh(cred)
    return _serialize_ftp_config(occasion_id, cred, plain_password_override=plain_password)


@router.patch("/occasions/{occasion_id}/ftp", response_model=CameraFtpConfigResponse)
def update_camera_ftp(
    occasion_id: str,
    payload: CameraFtpUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CameraFtpConfigResponse:
    """Pause, resume, or toggle auto-index and RAW skipping for Camera FTP ingest."""
    require_occasion_access(occasion_id, current_user, db)
    cred = db.scalar(
        select(CameraFtpCredential).where(CameraFtpCredential.occasionId == occasion_id)
    )
    if cred is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Camera FTP is not configured for this occasion yet",
        )

    if payload.enabled is not None:
        cred.enabled = payload.enabled
    if payload.autoIndex is not None:
        cred.autoIndex = payload.autoIndex
    if payload.ignoreRawFiles is not None:
        cred.ignoreRawFiles = payload.ignoreRawFiles

    db.commit()
    db.refresh(cred)
    return _serialize_ftp_config(occasion_id, cred)


@router.post("/occasions/{occasion_id}/ftp/rotate", response_model=CameraFtpConfigResponse)
def rotate_camera_ftp_password(
    occasion_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CameraFtpConfigResponse:
    """Generate a new Camera FTP password, immediately invalidating older camera sessions."""
    require_occasion_access(occasion_id, current_user, db)
    cred = db.scalar(
        select(CameraFtpCredential).where(CameraFtpCredential.occasionId == occasion_id)
    )
    if cred is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Camera FTP is not configured for this occasion yet",
        )

    new_password = generate_camera_password()
    cred.passwordHash = hash_password(new_password)
    cred.passwordEncrypted = encrypt_camera_password(new_password)
    db.commit()
    db.refresh(cred)
    return _serialize_ftp_config(occasion_id, cred, plain_password_override=new_password)


@router.post("/ingest/ftp-push", response_model=CameraFtpPushResponse)
async def ingest_camera_ftp_push(
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    credentials: HTTPBasicCredentials | None = Depends(basic_security),
    db: Session = Depends(get_db),
) -> CameraFtpPushResponse:
    """Ingest a camera image over HTTPS using per-occasion FTP Basic credentials."""
    if credentials is None or not credentials.username or not credentials.password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Camera FTP Basic credentials required",
            headers={"WWW-Authenticate": 'Basic realm="SnapShare Camera FTP"'},
        )

    cred = authenticate_camera_ftp(db, credentials.username, credentials.password)
    if cred is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or disabled camera FTP credentials",
            headers={"WWW-Authenticate": 'Basic realm="SnapShare Camera FTP"'},
        )

    data = await file.read()
    client_ip = request.client.host if request.client else None
    outcome = ingest_camera_photo(
        db=db,
        cred_id=cred.id,
        filename=file.filename or "camera_shot.jpg",
        data=data,
        client_ip=client_ip,
    )

    if outcome.status == "rejected":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=outcome.message,
        )

    response.status_code = (
        status.HTTP_201_CREATED if outcome.status == "uploaded" else status.HTTP_200_OK
    )
    return CameraFtpPushResponse(
        status=outcome.status,
        photoId=outcome.photo_id,
        fileName=outcome.file_name,
        duplicate=outcome.duplicate,
        skippedRaw=outcome.skipped_raw,
        faceIndexedQueued=outcome.queued_for_ai,
    )
