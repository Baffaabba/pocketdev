"""The HTTP and WebSocket API the phone app talks to."""

from __future__ import annotations

import asyncio
import hmac
import shutil
import subprocess
import sys
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from . import __version__, gitinfo, system
from .config import Config, ConfigError, load_config
from .forward import ForwardManager
from .procs import ProcessManager


class State:
    def __init__(self, config: Config, token: str, bind_ip: str | None):
        self.config = config
        self.token = token
        self.bind_ip = bind_ip
        self.procs = ProcessManager(config)
        self.forwards = ForwardManager(bind_ip, reserved={config.port})
        self.awake = system.KeepAwake()


class AwakeBody(BaseModel):
    on: bool


def create_app(state: State) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        system.info()  # primes the CPU reading
        state.procs.auto_start()
        yield
        state.procs.stop_all()
        await state.forwards.close_all()
        state.awake.set(False)

    app = FastAPI(title="PocketDev", version=__version__, lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)
    app.state.pocketdev = state

    def check_token(given: str | None) -> bool:
        return bool(given) and hmac.compare_digest(given.encode(), state.token.encode())

    async def auth(request: Request) -> None:
        header = request.headers.get("authorization", "")
        given = header[7:] if header.lower().startswith("bearer ") else None
        if not check_token(given):
            raise HTTPException(status_code=401, detail="Wrong or missing token")

    def job_or_404(job_id: str):
        if job_id not in state.procs.jobs:
            raise HTTPException(status_code=404, detail="No such job")
        return job_id

    def project_or_404(index: int):
        if index < 0 or index >= len(state.config.projects):
            raise HTTPException(status_code=404, detail="No such project")
        return state.config.projects[index]

    @app.get("/api/ping")
    async def ping():
        return {"app": "pocketdev", "version": __version__}

    @app.get("/api/info", dependencies=[Depends(auth)])
    async def info():
        data = system.info()
        data.update({
            "pc_name": state.config.pc_name,
            "version": __version__,
            "tailscale_ip": state.bind_ip,
            "keep_awake": state.awake.on,
            "keep_awake_supported": state.awake.supported,
            "vscode_tunnel_url": state.config.vscode_tunnel_url,
            "has_code_cli": bool(shutil.which("code")),
        })
        return data

    @app.post("/api/keep-awake", dependencies=[Depends(auth)])
    async def keep_awake(body: AwakeBody):
        on = await asyncio.to_thread(state.awake.set, body.on)
        return {"keep_awake": on, "supported": state.awake.supported}

    @app.get("/api/projects", dependencies=[Depends(auth)])
    async def projects():
        out = []
        for p in state.config.projects:
            out.append({
                "index": p.index,
                "name": p.name,
                "path": p.path,
                "jobs": [state.procs.jobs[j.id].public() for j in p.jobs if j.id in state.procs.jobs],
            })
        return out

    @app.post("/api/jobs/{job_id}/{action}", dependencies=[Depends(auth)])
    async def job_action(job_id: str, action: str):
        job_or_404(job_id)
        if action == "start":
            job = await asyncio.to_thread(state.procs.start, job_id)
        elif action == "stop":
            job = await asyncio.to_thread(state.procs.stop, job_id)
        elif action == "restart":
            job = await asyncio.to_thread(state.procs.restart, job_id)
        elif action == "clear":
            state.procs.clear(job_id)
            job = state.procs.jobs[job_id]
        else:
            raise HTTPException(status_code=400, detail="Use start, stop, restart or clear")
        return job.public()

    @app.get("/api/jobs/{job_id}/logs", dependencies=[Depends(auth)])
    async def job_logs(job_id: str, after: int = 0, limit: int = 500):
        job_or_404(job_id)
        return {"job": state.procs.jobs[job_id].public(),
                "lines": state.procs.logs(job_id, after, min(max(limit, 1), 2000))}

    @app.websocket("/api/jobs/{job_id}/stream")
    async def job_stream(ws: WebSocket, job_id: str, token: str = "", after: int = 0):
        if not check_token(token):
            await ws.close(code=4401)
            return
        if job_id not in state.procs.jobs:
            await ws.close(code=4404)
            return
        await ws.accept()
        loop = asyncio.get_running_loop()
        queue = state.procs.subscribe(job_id, loop)
        try:
            backlog = state.procs.logs(job_id, after, 500)
            last = after
            for line in backlog:
                last = line["seq"]
            await ws.send_json({"type": "lines", "lines": backlog,
                                "job": state.procs.jobs[job_id].public()})
            while True:
                try:
                    line = await asyncio.wait_for(queue.get(), timeout=2)
                except asyncio.TimeoutError:
                    await ws.send_json({"type": "job", "job": state.procs.jobs[job_id].public()})
                    continue
                batch = [line] if line["seq"] > last else []
                while not queue.empty() and len(batch) < 200:
                    ln = queue.get_nowait()
                    if ln["seq"] > last:
                        batch.append(ln)
                if batch:
                    last = batch[-1]["seq"]
                    await ws.send_json({"type": "lines", "lines": batch,
                                        "job": state.procs.jobs[job_id].public()})
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            state.procs.unsubscribe(job_id, loop, queue)

    @app.get("/api/ports", dependencies=[Depends(auth)])
    async def ports():
        found = await asyncio.to_thread(system.listening_ports)
        hidden = {state.config.port}
        return {
            "ports": [p for p in found if p["port"] not in hidden],
            "previews": state.forwards.list(),
        }

    @app.post("/api/preview/{port}", dependencies=[Depends(auth)])
    async def open_preview(port: int):
        if not 1 <= port <= 65535:
            raise HTTPException(status_code=400, detail="Bad port")
        return await state.forwards.open(port)

    @app.delete("/api/preview/{port}", dependencies=[Depends(auth)])
    async def close_preview(port: int):
        return {"closed": await state.forwards.close(port)}

    @app.get("/api/projects/{index}/git", dependencies=[Depends(auth)])
    async def git_status(index: int):
        p = project_or_404(index)
        return await asyncio.to_thread(gitinfo.status, p.path)

    @app.get("/api/projects/{index}/diff", dependencies=[Depends(auth)])
    async def git_diff(index: int, file: str):
        p = project_or_404(index)
        try:
            text = await asyncio.to_thread(gitinfo.diff, p.path, file)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        return {"file": file, "diff": text}

    @app.post("/api/projects/{index}/open-vscode", dependencies=[Depends(auth)])
    async def open_vscode(index: int):
        p = project_or_404(index)
        exe = shutil.which("code")
        if not exe:
            raise HTTPException(status_code=400, detail="The 'code' command is not on this PC's PATH.")
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
        subprocess.Popen([exe, p.path], creationflags=flags,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"opened": p.path}

    @app.post("/api/reload", dependencies=[Depends(auth)])
    async def reload_config():
        if state.config.path is None:
            raise HTTPException(status_code=400, detail="No config file to reload.")
        try:
            cfg = load_config(state.config.path)
        except (ConfigError, OSError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"Config error: {exc}")
        cfg.port = state.config.port  # the port cannot change while running
        state.config = cfg
        await asyncio.to_thread(state.procs.apply_config, cfg)
        return {"projects": len(cfg.projects)}

    return app
