"""Local Studio FTP-to-HTTPS relay for forwarding camera FTP shots to cloud deployments."""

import argparse
import asyncio
import logging
import secrets
from pathlib import Path

import httpx

from app.domains.ftp.ingest import CameraIngestOutcome
from app.domains.ftp.server import CameraFtpServer, FtpAuthIdentity

logger = logging.getLogger(__name__)


async def run_ftp_bridge(
    *,
    api_url: str,
    username: str,
    password: str,
    bind_host: str = "0.0.0.0",
    port: int = 2121,
) -> None:
    """Listen on a local FTP port and forward incoming camera shots via HTTPS /ingest/ftp-push."""
    push_endpoint = f"{api_url.rstrip('/')}/api/v1/ingest/ftp-push"
    client = httpx.AsyncClient(timeout=120.0)
    srv = CameraFtpServer()

    async def auth_cb(user_in: str, pass_in: str) -> FtpAuthIdentity | None:
        ok_user = secrets.compare_digest(user_in.strip(), username)
        ok_pass = secrets.compare_digest(pass_in, password)
        if ok_user and ok_pass:
            return FtpAuthIdentity(cred_id="bridge", occasion_id="cloud", username=username)
        return None

    async def upload_cb(
        _ident: FtpAuthIdentity,
        filename: str,
        payload: bytes,
        _client_ip: str | None,
    ) -> CameraIngestOutcome:
        safe_name = Path(filename.replace("\\", "/")).name or "camera_shot.jpg"
        try:
            resp = await client.post(
                push_endpoint,
                auth=(username, password),
                files={"file": (safe_name, payload, "application/octet-stream")},
            )
            if resp.status_code in {200, 201}:
                data = resp.json()
                return CameraIngestOutcome(
                    status=str(data.get("status", "uploaded")),
                    file_name=str(data.get("fileName", safe_name)),
                    photo_id=data.get("photoId"),
                    duplicate=bool(data.get("duplicate", False)),
                    skipped_raw=bool(data.get("skippedRaw", False)),
                    queued_for_ai=bool(data.get("faceIndexedQueued", False)),
                    message=f"Forwarded {safe_name}",
                )
            return CameraIngestOutcome(
                status="rejected",
                file_name=safe_name,
                message=f"Cloud API rejected ({resp.status_code})",
            )
        except httpx.HTTPError as exc:
            logger.warning("Bridge upload failed for %s: %s", safe_name, exc)
            return CameraIngestOutcome(
                status="rejected",
                file_name=safe_name,
                message="Upstream HTTP relay error",
            )

    try:
        bound_port = await srv.start(
            bind_host=bind_host,
            port=port,
            public_host="",
            passive_port_min=0,
            passive_port_max=0,
            auth_callback=auth_cb,
            upload_callback=upload_cb,
        )
        logger.info(
            "SnapShare Studio FTP Relay running on %s:%s -> %s",
            bind_host,
            bound_port,
            push_endpoint,
        )
        await asyncio.Event().wait()
    finally:
        await srv.stop()
        await client.aclose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Relay camera FTP uploads on local Wi-Fi/hotspot to SnapShare Cloud."
    )
    parser.add_argument("--api-url", required=True, help="Base API origin (e.g. https://...)")
    parser.add_argument("--user", required=True, help="Occasion camera FTP username")
    parser.add_argument("--password", required=True, help="Occasion camera FTP password")
    parser.add_argument("--host", default="0.0.0.0", help="Local bind IP (default 0.0.0.0)")
    parser.add_argument("--port", type=int, default=2121, help="Local FTP port (default 2121)")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO)
    asyncio.run(
        run_ftp_bridge(
            api_url=args.api_url,
            username=args.user,
            password=args.password,
            bind_host=args.host,
            port=args.port,
        )
    )


if __name__ == "__main__":
    main()
