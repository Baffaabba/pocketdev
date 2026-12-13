"""Command line: python -m pocketdev [run|pair|check] [--config FILE]."""

from __future__ import annotations

import argparse
import asyncio
import logging
import socket
import sys
from urllib.parse import quote

from . import __version__
from .config import ConfigError, find_config, load_config, load_token
from .forward import Forward
from .system import tailscale_ip


def pick_bind_ip(bind: str) -> str | None:
    if bind == "tailscale":
        return tailscale_ip()
    if bind == "localhost":
        return None
    return bind


def pair_text(name: str, url: str, token: str) -> str:
    return f"pocketdev://pair?name={quote(name)}&url={quote(url, safe='')}&token={quote(token)}"


def show_pairing(name: str, url: str | None, token: str) -> None:
    if not url:
        print("\nNo Tailscale address found, so the phone cannot connect yet.")
        print("Install Tailscale on this PC and sign in, then run PocketDev again.\n")
        return
    text = pair_text(name, url, token)
    print("\nScan this with the PocketDev app (Connect > Scan QR code):\n")
    try:
        import qrcode

        qr = qrcode.QRCode(border=1)
        qr.add_data(text)
        qr.make(fit=True)
        qr.print_ascii(invert=True)
    except Exception as exc:  # the QR is a convenience
        print(f"(Could not draw the QR code: {exc})")
    print("Or type these into the app by hand:")
    print(f"  Address: {url}")
    print(f"  Token:   {token}\n")


async def serve(args) -> int:
    import uvicorn

    from .server import State, create_app

    cfg = load_config(find_config(args.config))
    token = load_token()
    bind_ip = pick_bind_ip(cfg.bind)
    state = State(cfg, token, bind_ip)
    app = create_app(state)

    url = f"http://{bind_ip}:{cfg.port}" if bind_ip else None
    print(f"PocketDev {__version__} for '{cfg.pc_name}', config: {cfg.path}")
    print(f"Projects: {', '.join(p.name for p in cfg.projects) or 'none yet'}")
    show_pairing(cfg.pc_name, url, token)

    config = uvicorn.Config(app, host="127.0.0.1", port=cfg.port, log_level="warning")
    server = uvicorn.Server(config)
    api_forward = None
    if bind_ip:
        api_forward = Forward(bind_ip, cfg.port, cfg.port)
        try:
            await api_forward.start()
        except OSError as exc:
            print(f"Could not listen on {bind_ip}:{cfg.port}: {exc}")
            return 1
    print("PocketDev is running. Press Ctrl+C to stop (this also stops your servers).")
    try:
        await server.serve()
    finally:
        if api_forward:
            await api_forward.stop()
    return 0


def check(args) -> int:
    ok = True
    try:
        path = find_config(args.config)
        cfg = load_config(path)
        print(f"[ok] Config: {path} ({len(cfg.projects)} projects)")
        import os

        for p in cfg.projects:
            if not os.path.isdir(p.path):
                ok = False
                print(f"[!!] Project folder not found: {p.path}")
    except (ConfigError, OSError, ValueError) as exc:
        print(f"[!!] Config: {exc}")
        return 1
    ip = pick_bind_ip(cfg.bind)
    if ip:
        print(f"[ok] Phone will connect to: http://{ip}:{cfg.port}")
    else:
        ok = False
        print("[!!] No Tailscale address. Install Tailscale and sign in.")
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", cfg.port))
            print(f"[ok] Port {cfg.port} is free")
        except OSError:
            ok = False
            print(f"[!!] Port {cfg.port} is busy. Is PocketDev already running? Or change 'port'.")
    import shutil

    for tool in ("git", "code", "claude", "tailscale"):
        print(f"[{'ok' if shutil.which(tool) else '--'}] '{tool}' command "
              f"{'found' if shutil.which(tool) else 'not found (optional)'}")
    return 0 if ok else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pocketdev", description="PocketDev PC companion")
    parser.add_argument("command", nargs="?", default="run", choices=["run", "pair", "check"])
    parser.add_argument("--config", help="path to pocketdev.yaml")
    parser.add_argument("--new-token", action="store_true",
                        help="make a new pairing token (the phone must pair again)")
    args = parser.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    logging.basicConfig(level=logging.WARNING)
    if args.new_token:
        load_token(reset=True)
        print("Made a new token. Pair the phone again.")
    try:
        if args.command == "check":
            return check(args)
        if args.command == "pair":
            cfg = load_config(find_config(args.config))
            ip = pick_bind_ip(cfg.bind)
            show_pairing(cfg.pc_name, f"http://{ip}:{cfg.port}" if ip else None, load_token())
            return 0
        return asyncio.run(serve(args))
    except ConfigError as exc:
        print(exc)
        return 1
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
