"""Tests for Camera Direct FTP/FTPS server, credential encryption, and HTTP push ingest."""

import asyncio
import base64
import time

from app.domains.faces.ai_engine import ExtractedFace, face_ai_engine
from app.domains.ftp.crypto import decrypt_camera_password, encrypt_camera_password
from app.domains.ftp.server import CameraFtpServer
from tests.conftest import make_test_image_bytes, register_and_auth_headers


class _InMemoryStreamWriter:
    """Minimal asyncio.StreamWriter test double capturing control/data bytes in memory."""

    def __init__(self, sockname: tuple[str, int] = ("127.0.0.1", 2121)) -> None:
        self.buffer = bytearray()
        self._sockname = sockname
        self.closed = False

    def write(self, data: bytes) -> None:
        self.buffer.extend(data)

    async def drain(self) -> None:
        return None

    def get_extra_info(self, name: str, default=None):
        if name == "peername":
            return ("192.168.1.50", 51234)
        if name == "sockname":
            return self._sockname
        return default

    def close(self) -> None:
        self.closed = True

    async def wait_closed(self) -> None:
        return None


def test_camera_password_encrypt_decrypt_roundtrip_and_tamper_resistance() -> None:
    secret = "K7P9W3M2XA"
    token = encrypt_camera_password(secret)
    assert token.startswith("v1:")
    assert secret not in token
    assert decrypt_camera_password(token) == secret
    tampered = token[:-2] + ("AA" if not token.endswith("AA") else "BB")
    assert decrypt_camera_password(tampered) is None


def test_camera_ftp_provisioning_push_ingest_rotation_and_protocol_session(
    test_env, monkeypatch
) -> None:
    client, testing_session_local = test_env

    def fake_extract_faces(data: bytes, max_faces: int = 50) -> list[ExtractedFace]:
        _ = data, max_faces
        return []

    monkeypatch.setattr(face_ai_engine, "extract_faces", fake_extract_faces)

    headers, _ = register_and_auth_headers(client, "FTP Studio", "ftpstudio@snap.dev")
    occ = client.post(
        "/api/v1/occasions",
        headers=headers,
        json={"name": "Live Sony Reception", "date": "2027-02-14T18:00:00Z"},
    ).json()
    occ_id = occ["id"]

    # Initially unconfigured
    init_cfg = client.get(f"/api/v1/occasions/{occ_id}/ftp", headers=headers)
    assert init_cfg.status_code == 200
    assert init_cfg.json()["configured"] is False

    # Enable Camera FTP
    setup_resp = client.post(
        f"/api/v1/occasions/{occ_id}/ftp",
        headers=headers,
        json={"enabled": True, "autoIndex": True, "ignoreRawFiles": True},
    )
    assert setup_resp.status_code == 200, setup_resp.text
    cfg = setup_resp.json()
    assert cfg["configured"] is True
    assert cfg["enabled"] is True
    assert cfg["username"].startswith("cam-")
    password = cfg["password"]
    assert password and len(password) == 10

    # HTTP Basic /ingest/ftp-push rejects wrong credentials cleanly
    bad_basic = base64.b64encode(f"{cfg['username']}:WRONGPASS".encode()).decode()
    bad_resp = client.post(
        "/api/v1/ingest/ftp-push",
        headers={"Authorization": f"Basic {bad_basic}"},
        files={"file": ("DSC0001.JPG", make_test_image_bytes(320, 240), "image/jpeg")},
    )
    assert bad_resp.status_code == 401

    # HTTP Basic /ingest/ftp-push accepts JPEG & triggers Face AI indexing
    good_basic = base64.b64encode(f"{cfg['username']}:{password}".encode()).decode()
    jpeg_bytes = make_test_image_bytes(480, 320, "JPEG", (210, 140, 100))
    push_ok = client.post(
        "/api/v1/ingest/ftp-push",
        headers={"Authorization": f"Basic {good_basic}"},
        files={"file": ("DSC_HTTP_01.JPG", jpeg_bytes, "image/jpeg")},
    )
    assert push_ok.status_code == 201, push_ok.text
    assert push_ok.json()["status"] == "uploaded"
    assert push_ok.json()["faceIndexedQueued"] is True

    # RAW files sent alongside JPEG are skipped cleanly without rejecting camera queue
    raw_resp = client.post(
        "/api/v1/ingest/ftp-push",
        headers={"Authorization": f"Basic {good_basic}"},
        files={"file": ("DSC_HTTP_01.ARW", b"SONY-RAW-BYTES", "application/octet-stream")},
    )
    assert raw_resp.status_code == 200
    assert raw_resp.json()["skippedRaw"] is True

    # Exercise RFC-959 CameraFtpServer control + passive data state machine end-to-end
    camera_jpg = make_test_image_bytes(640, 480, "JPEG", (120, 170, 210))
    queued_payloads: list[bytes] = [
        camera_jpg,  # STOR DSC_FTP_02.JPG
        camera_jpg,  # Duplicate retry DSC_FTP_02.JPG
        b"CANON-CR3-RAW",  # STOR DSC_FTP_02.CR3 (skipped cleanly)
    ]

    async def exercise_ftp_protocol() -> str:
        srv = CameraFtpServer()
        bound_port = await srv.start(
            bind_host="127.0.0.1",
            port=0,
            public_host="127.0.0.1",
            passive_port_min=0,
            passive_port_max=0,
            session_factory=testing_session_local,
        )
        assert srv.is_running and bound_port > 0

        class _DummyListener:
            def close(self) -> None:
                return None

            async def wait_closed(self) -> None:
                return None

        async def fake_open_passive(_use_tls: bool):
            payload = queued_payloads.pop(0) if queued_payloads else b""
            d_reader = asyncio.StreamReader()
            d_reader.feed_data(payload)
            d_reader.feed_eof()
            d_writer = _InMemoryStreamWriter()
            fut: asyncio.Future[tuple[asyncio.StreamReader, _InMemoryStreamWriter]] = (
                asyncio.get_running_loop().create_future()
            )
            fut.set_result((d_reader, d_writer))  # type: ignore[arg-type]
            return _DummyListener(), 50001, fut

        srv._open_passive_listener = fake_open_passive  # type: ignore[method-assign]

        ctrl_reader = asyncio.StreamReader()
        commands = (
            "SYST\r\n"
            "FEAT\r\n"
            "OPTS UTF8 ON\r\n"
            f"USER {cfg['username']}\r\n"
            "PASS WRONGPASS\r\n"
            f"PASS {password}\r\n"
            "TYPE I\r\n"
            "MKD 100MSDCF\r\n"
            "CWD 100MSDCF\r\n"
            "PWD\r\n"
            "PASV\r\n"
            "STOR DSC_FTP_02.JPG\r\n"
            "EPSV\r\n"
            "STOR DSC_FTP_02.JPG\r\n"
            "SIZE DSC_FTP_02.JPG\r\n"
            "EPSV\r\n"
            "STOR DSC_FTP_02.CR3\r\n"
            "QUIT\r\n"
        )
        ctrl_reader.feed_data(commands.encode("utf-8"))
        ctrl_reader.feed_eof()
        ctrl_writer = _InMemoryStreamWriter()

        await srv._handle_client(ctrl_reader, ctrl_writer)  # type: ignore[arg-type]
        await srv.stop()
        assert not srv.is_running
        return ctrl_writer.buffer.decode("utf-8")

    transcript = asyncio.run(exercise_ftp_protocol())
    assert "220 SnapShare Camera FTP Ready" in transcript
    assert "530 Login incorrect" in transcript
    assert "230 Logged in to SnapShare occasion" in transcript
    assert '257 "/100MSDCF" is current directory' in transcript
    assert "227 Entering Passive Mode (127,0,0,1," in transcript
    assert "229 Entering Extended Passive Mode (|||50001|)" in transcript
    assert f"213 {len(camera_jpg)}" in transcript
    assert "226 Uploaded DSC_FTP_02.JPG" in transcript
    assert "226 Already in catalog: DSC_FTP_02.JPG" in transcript
    assert "226 Ignored RAW/sidecar file DSC_FTP_02.CR3" in transcript
    assert "221 Goodbye" in transcript

    # Wait for background indexing jobs triggered by FTP ingest to finish
    for _ in range(30):
        st = client.get(f"/api/v1/occasions/{occ_id}/index/status", headers=headers).json()
        if st["queuedJobs"] == 0 and st["runningJobs"] == 0:
            break
        time.sleep(0.05)

    photos = client.get(f"/api/v1/occasions/{occ_id}/photos", headers=headers).json()["photos"]
    names = {p["fileName"] for p in photos}
    assert names == {"DSC_HTTP_01.JPG", "DSC_FTP_02.JPG"}

    final_cfg = client.get(f"/api/v1/occasions/{occ_id}/ftp", headers=headers).json()
    assert final_cfg["uploadedCount"] == 2
    assert final_cfg["rawSkippedCount"] == 2
    assert final_cfg["lastFileName"] == "DSC_FTP_02.JPG"

    # Password rotation revokes old password immediately
    rotated = client.post(f"/api/v1/occasions/{occ_id}/ftp/rotate", headers=headers).json()
    assert rotated["password"] != password
    revoked_push = client.post(
        "/api/v1/ingest/ftp-push",
        headers={"Authorization": f"Basic {good_basic}"},
        files={"file": ("DSC_03.JPG", jpeg_bytes, "image/jpeg")},
    )
    assert revoked_push.status_code == 401

    # Pausing FTP disables access even with valid password
    paused = client.patch(
        f"/api/v1/occasions/{occ_id}/ftp",
        headers=headers,
        json={"enabled": False},
    ).json()
    assert paused["enabled"] is False
    new_basic = base64.b64encode(f"{cfg['username']}:{rotated['password']}".encode()).decode()
    paused_push = client.post(
        "/api/v1/ingest/ftp-push",
        headers={"Authorization": f"Basic {new_basic}"},
        files={"file": ("DSC_04.JPG", jpeg_bytes, "image/jpeg")},
    )
    assert paused_push.status_code == 401
