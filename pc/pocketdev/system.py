"""Facts about the PC, the Tailscale address, open ports and keeping awake."""

from __future__ import annotations

import ipaddress
import platform
import shutil
import socket
import subprocess
import sys
import threading
import time

import psutil

TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")
BOOT = psutil.boot_time()


def tailscale_ip() -> str | None:
    """Find this PC's Tailscale IPv4 address (100.64.0.0/10)."""
    exe = shutil.which("tailscale")
    if exe:
        try:
            out = subprocess.run([exe, "ip", "-4"], capture_output=True, text=True, timeout=5)
            for line in out.stdout.split():
                if _is_tailnet(line):
                    return line.strip()
        except (OSError, subprocess.SubprocessError):
            pass
    for name, addrs in psutil.net_if_addrs().items():
        for a in addrs:
            if a.family == socket.AF_INET and _is_tailnet(a.address):
                return a.address
    return None


def _is_tailnet(text: str) -> bool:
    try:
        return ipaddress.ip_address(text.strip()) in TAILSCALE_NET
    except ValueError:
        return False


def listening_ports() -> list[dict]:
    """TCP ports something is listening on, with the program name."""
    seen: dict[int, dict] = {}
    try:
        conns = psutil.net_connections(kind="tcp")
    except (psutil.AccessDenied, OSError):
        return []
    for c in conns:
        if c.status != psutil.CONN_LISTEN or not c.laddr:
            continue
        port = c.laddr.port
        ip = c.laddr.ip
        entry = seen.setdefault(port, {"port": port, "addresses": [], "pid": c.pid, "program": None})
        if ip not in entry["addresses"]:
            entry["addresses"].append(ip)
        if c.pid and not entry["program"]:
            try:
                entry["program"] = psutil.Process(c.pid).name()
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
    return sorted(seen.values(), key=lambda e: e["port"])


def info() -> dict:
    vm = psutil.virtual_memory()
    bat = None
    try:
        b = psutil.sensors_battery()
        if b is not None:
            bat = {"percent": round(b.percent), "plugged": bool(b.power_plugged)}
    except (AttributeError, NotImplementedError, OSError):
        pass
    return {
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "uptime_s": int(time.time() - BOOT),
        "cpu_percent": psutil.cpu_percent(interval=None),
        "ram_percent": vm.percent,
        "battery": bat,
    }


class KeepAwake:
    """Stops the PC from going to sleep while PocketDev runs (Windows and macOS)."""

    def __init__(self) -> None:
        self._stop: threading.Event | None = None
        self._proc: subprocess.Popen | None = None

    @property
    def supported(self) -> bool:
        return sys.platform == "win32" or (sys.platform == "darwin" and bool(shutil.which("caffeinate")))

    @property
    def on(self) -> bool:
        return self._stop is not None or self._proc is not None

    def set(self, on: bool) -> bool:
        if on and not self.on:
            if sys.platform == "win32":
                self._stop = threading.Event()
                threading.Thread(target=self._win_loop, args=(self._stop,), daemon=True).start()
            elif sys.platform == "darwin" and shutil.which("caffeinate"):
                self._proc = subprocess.Popen(["caffeinate", "-i"])
            else:
                return False
        elif not on and self.on:
            if self._stop is not None:
                self._stop.set()
                self._stop = None
            if self._proc is not None:
                self._proc.terminate()
                self._proc = None
        return self.on

    @staticmethod
    def _win_loop(stop: threading.Event) -> None:
        import ctypes

        ES_CONTINUOUS = 0x80000000
        ES_SYSTEM_REQUIRED = 0x00000001
        kernel = ctypes.windll.kernel32  # type: ignore[attr-defined]
        kernel.SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
        stop.wait()
        kernel.SetThreadExecutionState(ES_CONTINUOUS)
