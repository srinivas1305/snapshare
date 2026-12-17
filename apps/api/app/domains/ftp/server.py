"""Zero-dependency asyncio Camera FTP/FTPS server supporting Sony, Canon, Nikon, and Fujifilm."""

import asyncio
import contextlib
import logging
import posixpath
import socket
import ssl
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.domains.ftp.ingest import (
    CameraIngestOutcome,
    authenticate_camera_ftp,
    ingest_camera_photo,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class FtpAuthIdentity:
    cred_id: str
    occasion_id: str
    username: str


AuthCallback = Callable[[str, str], Awaitable[FtpAuthIdentity | None]]
UploadCallback = Callable[[FtpAuthIdentity, str, bytes, str | None], Awaitable[CameraIngestOutcome]]


def _resolve_ipv4_octets(host_hint: str, sockname: tuple | None) -> tuple[str, str, str, str]:
    candidates = []
    if host_hint and host_hint not in {"0.0.0.0", "::", ""}:
        candidates.append(host_hint)
    if sockname and len(sockname) >= 1 and isinstance(sockname[0], str):
        candidates.append(sockname[0])

    for candidate in candidates:
        if candidate in {"0.0.0.0", "::", "::1"}:
            continue
        try:
            resolved = socket.gethostbyname(candidate)
            parts = resolved.split(".")
            if len(parts) == 4:
                return parts[0], parts[1], parts[2], parts[3]
        except OSError:
            continue
    return ("127", "0", "0", "1")


def _build_ssl_context(cert_path: str, key_path: str) -> ssl.SSLContext | None:
    cpath = cert_path.strip()
    kpath = key_path.strip()
    if not cpath or not kpath or not Path(cpath).is_file() or not Path(kpath).is_file():
        return None
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(certfile=cpath, keyfile=kpath)
    return ctx


class CameraFtpServer:
    """Async RFC-959 + EPSV + optional AUTH TLS server streaming camera shots straight in."""

    def __init__(self) -> None:
        self._server: asyncio.AbstractServer | None = None
        self._client_tasks: set[asyncio.Task[None]] = set()
        self._bind_host = "127.0.0.1"
        self._bound_port: int | None = None
        self._public_host = ""
        self._passive_min = 0
        self._passive_max = 0
        self._max_upload_bytes = 50 * 1024 * 1024
        self._ssl_ctx: ssl.SSLContext | None = None
        self._auth_cb: AuthCallback | None = None
        self._upload_cb: UploadCallback | None = None

    @property
    def is_running(self) -> bool:
        return self._server is not None and self._server.is_serving()

    @property
    def bound_port(self) -> int | None:
        return self._bound_port

    async def start(
        self,
        *,
        bind_host: str = "0.0.0.0",
        port: int = 2121,
        public_host: str = "",
        passive_port_min: int = 50000,
        passive_port_max: int = 50050,
        max_upload_bytes: int = 50 * 1024 * 1024,
        tls_cert_path: str = "",
        tls_key_path: str = "",
        auth_callback: AuthCallback | None = None,
        upload_callback: UploadCallback | None = None,
        session_factory: sessionmaker | None = None,
    ) -> int:
        if self.is_running and self._bound_port is not None:
            return self._bound_port

        self._bind_host = bind_host
        self._public_host = public_host
        self._passive_min = passive_port_min
        self._passive_max = passive_port_max
        self._max_upload_bytes = max_upload_bytes
        self._ssl_ctx = _build_ssl_context(tls_cert_path, tls_key_path)

        if auth_callback is not None and upload_callback is not None:
            self._auth_cb = auth_callback
            self._upload_cb = upload_callback
        else:
            if session_factory is None:
                raise ValueError("session_factory is required when callbacks are omitted")
            self._auth_cb, self._upload_cb = self._make_db_callbacks(session_factory)

        self._server = await asyncio.start_server(
            self._spawn_client_session,
            host=bind_host,
            port=port,
        )
        sockets = self._server.sockets or []
        if sockets:
            self._bound_port = int(sockets[0].getsockname()[1])
        else:
            self._bound_port = port
        logger.info("Camera FTP server listening on %s:%s", bind_host, self._bound_port)
        return self._bound_port

    def _make_db_callbacks(
        self, session_factory: sessionmaker
    ) -> tuple[AuthCallback, UploadCallback]:
        def _sync_auth(username: str, password: str) -> FtpAuthIdentity | None:
            with session_factory() as db:
                cred = authenticate_camera_ftp(db, username, password)
                if cred is None:
                    return None
                return FtpAuthIdentity(
                    cred_id=cred.id,
                    occasion_id=cred.occasionId,
                    username=cred.username,
                )

        def _sync_upload(
            ident: FtpAuthIdentity,
            filename: str,
            payload: bytes,
            client_ip: str | None,
        ) -> CameraIngestOutcome:
            with session_factory() as db:
                return ingest_camera_photo(
                    db=db,
                    cred_id=ident.cred_id,
                    filename=filename,
                    data=payload,
                    client_ip=client_ip,
                )

        async def _auth(username: str, password: str) -> FtpAuthIdentity | None:
            return await asyncio.to_thread(_sync_auth, username, password)

        async def _upload(
            ident: FtpAuthIdentity,
            filename: str,
            payload: bytes,
            client_ip: str | None,
        ) -> CameraIngestOutcome:
            return await asyncio.to_thread(_sync_upload, ident, filename, payload, client_ip)

        return _auth, _upload

    async def stop(self) -> None:
        server = self._server
        self._server = None
        self._bound_port = None
        if server is not None:
            server.close()
            await server.wait_closed()
        tasks = list(self._client_tasks)
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._client_tasks.clear()

    def _spawn_client_session(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
    ) -> None:
        task = asyncio.create_task(self._handle_client(reader, writer))
        self._client_tasks.add(task)
        task.add_done_callback(self._client_tasks.discard)

    async def _open_passive_listener(
        self,
        use_tls: bool,
    ) -> tuple[
        asyncio.AbstractServer,
        int,
        asyncio.Future[tuple[asyncio.StreamReader, asyncio.StreamWriter]],
    ]:
        loop = asyncio.get_running_loop()
        conn_future: asyncio.Future[tuple[asyncio.StreamReader, asyncio.StreamWriter]] = (
            loop.create_future()
        )

        def on_data_connect(
            d_reader: asyncio.StreamReader,
            d_writer: asyncio.StreamWriter,
        ) -> None:
            if not conn_future.done():
                conn_future.set_result((d_reader, d_writer))
            else:
                d_writer.close()

        ssl_opt = self._ssl_ctx if use_tls else None
        ports: list[int]
        if self._passive_min > 0 and self._passive_max >= self._passive_min:
            ports = list(range(self._passive_min, self._passive_max + 1))
        else:
            ports = [0]

        last_err: OSError | None = None
        for p in ports:
            try:
                srv = await asyncio.start_server(
                    on_data_connect,
                    host=self._bind_host,
                    port=p,
                    ssl=ssl_opt,
                )
                sock_port = int(srv.sockets[0].getsockname()[1]) if srv.sockets else p
                return srv, sock_port, conn_future
            except OSError as exc:
                last_err = exc
                continue
        raise last_err or OSError("Unable to open passive FTP data socket")

    @staticmethod
    async def _send_reply(writer: asyncio.StreamWriter, line: str) -> None:
        writer.write(f"{line}\r\n".encode())
        await writer.drain()

    async def _handle_client(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
    ) -> None:
        peer = writer.get_extra_info("peername")
        client_ip = str(peer[0]) if isinstance(peer, tuple) and len(peer) >= 1 else None
        pending_user: str | None = None
        identity: FtpAuthIdentity | None = None
        failed_attempts = 0
        cwd = "/"
        tls_active = False
        prot_private = False
        session_files: dict[str, int] = {}

        pasv_server: asyncio.AbstractServer | None = None
        pasv_future: asyncio.Future[tuple[asyncio.StreamReader, asyncio.StreamWriter]] | None = None

        async def close_pasv() -> None:
            nonlocal pasv_server, pasv_future
            if pasv_future is not None and not pasv_future.done():
                pasv_future.cancel()
            pasv_future = None
            if pasv_server is not None:
                pasv_server.close()
                with contextlib.suppress(OSError):
                    await pasv_server.wait_closed()
                pasv_server = None

        try:
            await self._send_reply(writer, "220 SnapShare Camera FTP Ready")

            while True:
                try:
                    raw_line = await asyncio.wait_for(reader.readline(), timeout=120.0)
                except TimeoutError:
                    await self._send_reply(writer, "421 Idle timeout")
                    break

                if not raw_line:
                    break

                line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                if not line.strip():
                    continue

                cmd, _, arg = line.partition(" ")
                verb = cmd.upper().strip()
                arg = arg.strip()

                if verb == "QUIT":
                    await self._send_reply(writer, "221 Goodbye")
                    break

                if verb == "NOOP":
                    await self._send_reply(writer, "200 OK")
                    continue

                if verb == "SYST":
                    await self._send_reply(writer, "215 UNIX Type: L8")
                    continue

                if verb == "FEAT":
                    tls_line = " AUTH TLS\r\n PBSZ\r\n PROT\r\n" if self._ssl_ctx else ""
                    feat_body = (
                        f"211-Features:\r\n PASV\r\n EPSV\r\n SIZE\r\n UTF8\r\n"
                        f"{tls_line}211 End\r\n"
                    )
                    writer.write(feat_body.encode("utf-8"))
                    await writer.drain()
                    continue

                if verb == "OPTS":
                    await self._send_reply(writer, "200 Options updated")
                    continue

                if verb == "AUTH":
                    if (
                        arg.upper() in {"TLS", "SSL"}
                        and self._ssl_ctx is not None
                        and not tls_active
                    ):
                        if hasattr(writer, "start_tls"):
                            await self._send_reply(writer, "234 Proceed with TLS negotiation")
                            await writer.start_tls(self._ssl_ctx)
                            tls_active = True
                        else:
                            await self._send_reply(writer, "502 TLS upgrade unavailable")
                    else:
                        await self._send_reply(writer, "502 Explicit TLS not configured")
                    continue

                if verb == "PBSZ":
                    await self._send_reply(writer, "200 PBSZ=0")
                    continue

                if verb == "PROT":
                    if arg.upper() == "P" and tls_active:
                        prot_private = True
                        await self._send_reply(writer, "200 Data protection set to Private")
                    elif arg.upper() == "C":
                        prot_private = False
                        await self._send_reply(writer, "200 Data protection set to Clear")
                    else:
                        await self._send_reply(writer, "536 Protection level unavailable")
                    continue

                if verb == "USER":
                    pending_user = arg
                    identity = None
                    await self._send_reply(writer, f"331 Password required for {pending_user}")
                    continue

                if verb == "PASS":
                    if not pending_user or self._auth_cb is None:
                        await self._send_reply(writer, "503 Send USER first")
                        continue
                    authed = await self._auth_cb(pending_user, arg)
                    if authed is None:
                        failed_attempts += 1
                        await asyncio.sleep(0.35)
                        await self._send_reply(writer, "530 Login incorrect")
                        if failed_attempts >= 5:
                            break
                        continue
                    identity = authed
                    failed_attempts = 0
                    await self._send_reply(writer, "230 Logged in to SnapShare occasion")
                    continue

                if identity is None:
                    await self._send_reply(writer, "530 Please login with USER and PASS")
                    continue

                if verb in {"TYPE", "MODE", "STRU"}:
                    await self._send_reply(writer, "200 OK")
                    continue

                if verb in {"PWD", "XPWD"}:
                    await self._send_reply(writer, f'257 "{cwd}" is current directory')
                    continue

                if verb in {"CWD", "XCWD"}:
                    target = arg or "/"
                    joined = target if target.startswith("/") else posixpath.join(cwd, target)
                    cwd = posixpath.normpath(joined)
                    if not cwd.startswith("/"):
                        cwd = "/"
                    await self._send_reply(writer, f'250 Directory changed to "{cwd}"')
                    continue

                if verb == "CDUP":
                    cwd = posixpath.dirname(cwd.rstrip("/")) or "/"
                    await self._send_reply(writer, f'250 Directory changed to "{cwd}"')
                    continue

                if verb in {"MKD", "XMKD"}:
                    await self._send_reply(writer, f'257 "{arg or cwd}" created')
                    continue

                if verb == "SIZE":
                    fname = Path(arg.replace("\\", "/")).name
                    if fname in session_files:
                        await self._send_reply(writer, f"213 {session_files[fname]}")
                    else:
                        await self._send_reply(writer, "550 File not found")
                    continue

                if verb == "PASV":
                    await close_pasv()
                    pasv_server, data_port, pasv_future = await self._open_passive_listener(
                        prot_private
                    )
                    h1, h2, h3, h4 = _resolve_ipv4_octets(
                        self._public_host, writer.get_extra_info("sockname")
                    )
                    p1, p2 = data_port // 256, data_port % 256
                    await self._send_reply(
                        writer, f"227 Entering Passive Mode ({h1},{h2},{h3},{h4},{p1},{p2})"
                    )
                    continue

                if verb == "EPSV":
                    await close_pasv()
                    pasv_server, data_port, pasv_future = await self._open_passive_listener(
                        prot_private
                    )
                    await self._send_reply(
                        writer, f"229 Entering Extended Passive Mode (|||{data_port}|)"
                    )
                    continue

                if verb in {"LIST", "NLST"}:
                    if pasv_future is None:
                        await self._send_reply(writer, "425 Use PASV or EPSV first")
                        continue
                    await self._send_reply(writer, "150 Opening directory listing")
                    try:
                        _, d_writer = await asyncio.wait_for(pasv_future, timeout=20.0)
                        listing = "".join(f"{name}\r\n" for name in sorted(session_files))
                        d_writer.write(listing.encode("utf-8"))
                        await d_writer.drain()
                        d_writer.close()
                        with contextlib.suppress(OSError):
                            await d_writer.wait_closed()
                        await self._send_reply(writer, "226 Directory send OK")
                    except (TimeoutError, OSError):
                        await self._send_reply(writer, "426 Transfer aborted")
                    finally:
                        await close_pasv()
                    continue

                if verb == "STOR":
                    if pasv_future is None or self._upload_cb is None:
                        await self._send_reply(writer, "425 Use PASV or EPSV first")
                        continue
                    if not arg:
                        await self._send_reply(writer, "501 Missing file name")
                        await close_pasv()
                        continue

                    await self._send_reply(writer, f"150 Opening binary data connection for {arg}")
                    try:
                        d_reader, d_writer = await asyncio.wait_for(pasv_future, timeout=30.0)
                        chunks: list[bytes] = []
                        total_bytes = 0
                        too_large = False
                        limit = self._max_upload_bytes + 4096
                        while True:
                            chunk = await asyncio.wait_for(d_reader.read(65536), timeout=30.0)
                            if not chunk:
                                break
                            total_bytes += len(chunk)
                            if total_bytes > limit:
                                too_large = True
                                break
                            chunks.append(chunk)
                        d_writer.close()
                        with contextlib.suppress(OSError):
                            await d_writer.wait_closed()
                    except (TimeoutError, OSError):
                        await self._send_reply(writer, "426 Data connection lost")
                        continue
                    finally:
                        await close_pasv()

                    if too_large:
                        await self._send_reply(writer, "552 File exceeds maximum upload size")
                        continue

                    payload = b"".join(chunks)
                    outcome = await self._upload_cb(identity, arg, payload, client_ip)
                    if outcome.status in {"uploaded", "duplicate", "skipped_raw"}:
                        session_files[outcome.file_name] = len(payload)
                        await self._send_reply(writer, f"226 {outcome.message}")
                    else:
                        await self._send_reply(writer, f"550 {outcome.message}")
                    continue

                await self._send_reply(writer, f"502 Command {verb} not implemented")
        except (asyncio.CancelledError, ConnectionResetError, BrokenPipeError, EOFError):
            pass
        finally:
            await close_pasv()
            writer.close()
            with contextlib.suppress(OSError):
                await writer.wait_closed()


camera_ftp_server = CameraFtpServer()


async def _run_standalone() -> None:
    from app.core.database import SessionLocal, engine, ensure_phase3_schema

    settings = get_settings()
    ensure_phase3_schema(engine)
    await camera_ftp_server.start(
        bind_host=settings.ftp_bind_host,
        port=settings.ftp_port,
        public_host=settings.effective_ftp_host,
        passive_port_min=settings.ftp_passive_port_min,
        passive_port_max=settings.ftp_passive_port_max,
        max_upload_bytes=settings.max_file_size_bytes,
        tls_cert_path=settings.ftp_tls_cert_path,
        tls_key_path=settings.ftp_tls_key_path,
        session_factory=SessionLocal,
    )
    await asyncio.Event().wait()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(_run_standalone())
