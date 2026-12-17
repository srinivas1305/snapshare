"""Pydantic request and response schemas for Camera Direct FTP ingest."""

from pydantic import BaseModel


class CameraFtpSetupRequest(BaseModel):
    enabled: bool = True
    autoIndex: bool = True
    ignoreRawFiles: bool = True
    rotatePassword: bool = False


class CameraFtpUpdateRequest(BaseModel):
    enabled: bool | None = None
    autoIndex: bool | None = None
    ignoreRawFiles: bool | None = None


class CameraFtpConfigResponse(BaseModel):
    configured: bool
    occasionId: str
    enabled: bool = False
    autoIndex: bool = True
    ignoreRawFiles: bool = True
    host: str
    port: int
    ftpEnabled: bool = False
    serverRunning: bool = False
    tlsSupported: bool = False
    username: str | None = None
    password: str | None = None
    ftpUrl: str | None = None
    ingestPushUrl: str
    uploadedCount: int = 0
    rawSkippedCount: int = 0
    failedCount: int = 0
    lastFileName: str | None = None
    lastUploadAt: str | None = None


class CameraFtpPushResponse(BaseModel):
    status: str
    photoId: str | None = None
    fileName: str
    duplicate: bool = False
    skippedRaw: bool = False
    faceIndexedQueued: bool = False
