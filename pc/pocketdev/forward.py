"""Open a port on the Tailscale address that leads to a port on localhost.

Dev servers usually listen on localhost only. A forward lets the phone reach
them over Tailscale without exposing them to Wi-Fi or the internet.
"""

from __future__ import annotations

import asyncio
import errno
import logging

log = logging.getLogger("pocketdev.forward")

LOCAL_TARGETS = ("127.0.0.1", "::1")


async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionError, OSError, asyncio.CancelledError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def _open_local(port: int):
    last: Exception | None = None
    for host in LOCAL_TARGETS:
        try:
            return await asyncio.wait_for(asyncio.open_connection(host, port), timeout=3)
        except (OSError, asyncio.TimeoutError) as exc:
            last = exc
    raise ConnectionRefusedError(f"Nothing is listening on port {port}") from last


class Forward:
    def __init__(self, bind_ip: str, listen_port: int, target_port: int):
        self.bind_ip = bind_ip
        self.listen_port = listen_port
        self.target_port = target_port
        self.server: asyncio.base_events.Server | None = None

    async def start(self) -> None:
        self.server = await asyncio.start_server(self._handle, self.bind_ip, self.listen_port)

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            lreader, lwriter = await _open_local(self.target_port)
        except OSError as exc:
            log.info("forward %s: %s", self.listen_port, exc)
            writer.close()
            return
        await asyncio.gather(_pipe(reader, lwriter), _pipe(lreader, writer))

    async def stop(self) -> None:
        if self.server is not None:
            self.server.close()
            await self.server.wait_closed()
            self.server = None


class ForwardManager:
    """Keeps one forward per port, all on the same address."""

    def __init__(self, bind_ip: str | None, reserved: set[int] | None = None):
        self.bind_ip = bind_ip
        self.reserved = reserved or set()
        self.forwards: dict[int, Forward] = {}

    def url(self, port: int) -> str | None:
        if not self.bind_ip:
            return None
        host = f"[{self.bind_ip}]" if ":" in self.bind_ip else self.bind_ip
        return f"http://{host}:{port}"

    async def open(self, port: int) -> dict:
        """Open a forward. Returns {url, mode} where mode says how it is reached."""
        if not self.bind_ip:
            return {"url": None, "mode": "none",
                    "message": "No Tailscale address found on this PC."}
        if port in self.reserved:
            return {"url": None, "mode": "none", "message": "That port is used by PocketDev itself."}
        if port in self.forwards:
            return {"url": self.url(port), "mode": "forward"}
        fwd = Forward(self.bind_ip, port, port)
        try:
            await fwd.start()
        except OSError as exc:
            if exc.errno in (errno.EADDRINUSE, 10048, 10013):
                # The app already listens on all addresses, so it can be reached directly.
                return {"url": self.url(port), "mode": "direct"}
            return {"url": None, "mode": "none", "message": str(exc)}
        self.forwards[port] = fwd
        return {"url": self.url(port), "mode": "forward"}

    async def close(self, port: int) -> bool:
        fwd = self.forwards.pop(port, None)
        if fwd is None:
            return False
        await fwd.stop()
        return True

    async def close_all(self) -> None:
        for port in list(self.forwards):
            await self.close(port)

    def list(self) -> list[dict]:
        return [{"port": p, "url": self.url(p)} for p in sorted(self.forwards)]
