"""Start, stop and watch the commands listed in pocketdev.yaml."""

from __future__ import annotations

import asyncio
import collections
import os
import re
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field

import psutil

from .config import Config, JobSpec

ANSI_RE = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\r")
URL_RE = re.compile(r"https?://[^\s'\"<>`]+")
MAX_LINES = 2000
IS_WINDOWS = sys.platform == "win32"


@dataclass
class Job:
    spec: JobSpec
    state: str = "stopped"  # stopped, running, exited, failed
    pid: int | None = None
    started_at: float | None = None
    ended_at: float | None = None
    exit_code: int | None = None
    lines: collections.deque = field(default_factory=lambda: collections.deque(maxlen=MAX_LINES))
    seq: int = 0
    urls: list[str] = field(default_factory=list)
    proc: subprocess.Popen | None = None
    stopping: bool = False
    restarts: list[float] = field(default_factory=list)

    def public(self) -> dict:
        s = self.spec
        return {
            "id": s.id,
            "name": s.name,
            "kind": s.kind,
            "cmd": s.cmd,
            "port": s.port,
            "state": self.state,
            "pid": self.pid,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "exit_code": self.exit_code,
            "urls": list(self.urls),
            "last_line": self.lines[-1]["text"] if self.lines else "",
        }


class ProcessManager:
    def __init__(self, config: Config):
        self.config = config
        self.jobs: dict[str, Job] = {}
        self.lock = threading.RLock()
        self.subscribers: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = {}
        self.apply_config(config)

    # ----- config -----
    def apply_config(self, config: Config) -> None:
        with self.lock:
            self.config = config
            fresh: dict[str, Job] = {}
            for p in config.projects:
                for spec in p.jobs:
                    old = self.jobs.get(spec.id)
                    if old is not None:
                        old.spec = spec  # keeps a running process and its logs
                        fresh[spec.id] = old
                    else:
                        fresh[spec.id] = Job(spec=spec)
            for job_id, old in self.jobs.items():
                if job_id not in fresh and old.state == "running":
                    self._stop(old)
            self.jobs = fresh

    # ----- logs -----
    def _add_line(self, job: Job, text: str, stream: str = "out") -> None:
        text = ANSI_RE.sub("", text).rstrip("\n")
        with self.lock:
            job.seq += 1
            line = {"seq": job.seq, "t": time.time(), "text": text, "stream": stream}
            job.lines.append(line)
            for url in URL_RE.findall(text):
                url = url.rstrip(".,);]")
                if url in job.urls:
                    job.urls.remove(url)
                job.urls.append(url)
                del job.urls[:-5]
            subs = list(self.subscribers.get(job.spec.id, ()))
        for loop, queue in subs:
            try:
                loop.call_soon_threadsafe(queue.put_nowait, line)
            except RuntimeError:
                pass  # loop closed

    def subscribe(self, job_id: str, loop: asyncio.AbstractEventLoop) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=5000)
        with self.lock:
            self.subscribers.setdefault(job_id, set()).add((loop, q))
        return q

    def unsubscribe(self, job_id: str, loop: asyncio.AbstractEventLoop, q: asyncio.Queue) -> None:
        with self.lock:
            self.subscribers.get(job_id, set()).discard((loop, q))

    def logs(self, job_id: str, after: int = 0, limit: int = 500) -> list[dict]:
        job = self.jobs[job_id]
        with self.lock:
            out = [ln for ln in job.lines if ln["seq"] > after]
        return out[-limit:]

    def clear(self, job_id: str) -> None:
        with self.lock:
            self.jobs[job_id].lines.clear()

    # ----- run -----
    def start(self, job_id: str) -> Job:
        job = self.jobs[job_id]
        with self.lock:
            if job.state == "running":
                return job
            spec = job.spec
            if not os.path.isdir(spec.cwd):
                self._add_line(job, f"[pocketdev] Folder not found: {spec.cwd}", "sys")
                job.state = "failed"
                return job
            env = os.environ.copy()
            env.update({"PYTHONUNBUFFERED": "1", "BROWSER": "none", "FORCE_COLOR": "0"})
            env.update(spec.env)
            kwargs: dict = {}
            if IS_WINDOWS:
                kwargs["creationflags"] = (
                    subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
                )
            else:
                kwargs["start_new_session"] = True
            self._add_line(job, f"[pocketdev] $ {spec.cmd}", "sys")
            try:
                proc = subprocess.Popen(
                    spec.cmd,
                    shell=True,
                    cwd=spec.cwd,
                    env=env,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    **kwargs,
                )
            except OSError as exc:
                self._add_line(job, f"[pocketdev] Could not start: {exc}", "sys")
                job.state = "failed"
                return job
            job.proc = proc
            job.pid = proc.pid
            job.state = "running"
            job.started_at = time.time()
            job.ended_at = None
            job.exit_code = None
            job.stopping = False
        threading.Thread(target=self._pump, args=(job, proc), daemon=True).start()
        return job

    def _pump(self, job: Job, proc: subprocess.Popen) -> None:
        assert proc.stdout is not None
        for raw in iter(proc.stdout.readline, b""):
            self._add_line(job, raw.decode("utf-8", errors="replace"))
        code = proc.wait()
        with self.lock:
            if job.proc is not proc:
                return
            job.exit_code = code
            job.ended_at = time.time()
            job.pid = None
            job.proc = None
            if job.stopping:
                job.state = "stopped"
            else:
                job.state = "exited" if code == 0 else "failed"
            stopping = job.stopping
        self._add_line(job, f"[pocketdev] Ended with code {code}", "sys")
        if job.spec.restart and not stopping and code != 0:
            now = time.time()
            job.restarts = [t for t in job.restarts if now - t < 600] + [now]
            if len(job.restarts) <= 5:
                self._add_line(job, "[pocketdev] Restarting in 3 seconds", "sys")
                time.sleep(3)
                if job.state in ("failed", "exited"):
                    self.start(job.spec.id)
            else:
                self._add_line(job, "[pocketdev] Stopped restarting after 5 tries in 10 minutes", "sys")

    def _stop(self, job: Job, timeout: float = 5.0) -> None:
        proc = job.proc
        if proc is None:
            return
        job.stopping = True
        try:
            parent = psutil.Process(proc.pid)
            procs = parent.children(recursive=True) + [parent]
        except psutil.NoSuchProcess:
            return
        for p in procs:
            try:
                p.terminate()
            except psutil.NoSuchProcess:
                pass
        _, alive = psutil.wait_procs(procs, timeout=timeout)
        for p in alive:
            try:
                p.kill()
            except psutil.NoSuchProcess:
                pass

    def stop(self, job_id: str) -> Job:
        job = self.jobs[job_id]
        if job.state == "running":
            self._add_line(job, "[pocketdev] Stopping", "sys")
            self._stop(job)
            for _ in range(50):
                if job.state != "running":
                    break
                time.sleep(0.1)
        return job

    def restart(self, job_id: str) -> Job:
        self.stop(job_id)
        return self.start(job_id)

    def stop_all(self) -> None:
        for job in list(self.jobs.values()):
            if job.state == "running":
                self._stop(job, timeout=3)

    def auto_start(self) -> None:
        for job in self.jobs.values():
            if job.spec.auto_start:
                self.start(job.spec.id)
