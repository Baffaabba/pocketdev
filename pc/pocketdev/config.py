"""Load pocketdev.yaml and the pairing token."""

from __future__ import annotations

import os
import re
import secrets
import socket
from dataclasses import dataclass, field
from pathlib import Path

import yaml

HOME_DIR = Path(os.environ.get("POCKETDEV_HOME", Path.home() / ".pocketdev"))


@dataclass
class JobSpec:
    id: str
    project_index: int
    name: str
    cmd: str
    cwd: str
    kind: str = "service"  # "service" keeps running, "task" runs once
    port: int | None = None
    auto_start: bool = False
    restart: bool = False
    env: dict[str, str] = field(default_factory=dict)


@dataclass
class ProjectSpec:
    index: int
    name: str
    path: str
    jobs: list[JobSpec] = field(default_factory=list)


@dataclass
class Config:
    pc_name: str
    port: int
    bind: str  # "tailscale", "localhost" or an IP address
    vscode_tunnel: str | None
    projects: list[ProjectSpec]
    path: Path | None = None

    def job(self, job_id: str) -> JobSpec | None:
        for p in self.projects:
            for j in p.jobs:
                if j.id == job_id:
                    return j
        return None

    @property
    def vscode_tunnel_url(self) -> str | None:
        if not self.vscode_tunnel:
            return None
        return f"https://vscode.dev/tunnel/{self.vscode_tunnel}"


class ConfigError(ValueError):
    pass


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "job"


def _jobs_from(raw: list | None, kind: str, project_index: int, project_path: str,
               used: set[str]) -> list[JobSpec]:
    jobs: list[JobSpec] = []
    for item in raw or []:
        if not isinstance(item, dict) or "name" not in item or "cmd" not in item:
            raise ConfigError(f"Each {kind} needs a 'name' and a 'cmd': {item!r}")
        base = f"p{project_index}-{_slug(str(item['name']))}"
        job_id, n = base, 2
        while job_id in used:
            job_id, n = f"{base}-{n}", n + 1
        used.add(job_id)
        port = item.get("port")
        cwd = item.get("cwd") or project_path
        if not os.path.isabs(cwd):
            cwd = os.path.join(project_path, cwd)
        jobs.append(JobSpec(
            id=job_id,
            project_index=project_index,
            name=str(item["name"]),
            cmd=str(item["cmd"]),
            cwd=cwd,
            kind=kind,
            port=int(port) if port else None,
            auto_start=bool(item.get("auto_start", False)) and kind == "service",
            restart=bool(item.get("restart", False)) and kind == "service",
            env={str(k): str(v) for k, v in (item.get("env") or {}).items()},
        ))
    return jobs


def parse_config(data: dict, path: Path | None = None) -> Config:
    if not isinstance(data, dict):
        raise ConfigError("The config file must be a YAML mapping.")
    projects: list[ProjectSpec] = []
    used: set[str] = set()
    for i, p in enumerate(data.get("projects") or []):
        if not isinstance(p, dict) or "name" not in p or "path" not in p:
            raise ConfigError(f"Each project needs a 'name' and a 'path': {p!r}")
        ppath = os.path.expanduser(str(p["path"]))
        proj = ProjectSpec(index=i, name=str(p["name"]), path=ppath)
        proj.jobs += _jobs_from(p.get("services"), "service", i, ppath, used)
        proj.jobs += _jobs_from(p.get("tasks"), "task", i, ppath, used)
        projects.append(proj)
    return Config(
        pc_name=str(data.get("pc_name") or socket.gethostname()),
        port=int(data.get("port") or 8765),
        bind=str(data.get("bind") or "tailscale"),
        vscode_tunnel=(str(data["vscode_tunnel"]) if data.get("vscode_tunnel") else None),
        projects=projects,
        path=path,
    )


def find_config(explicit: str | None = None) -> Path:
    candidates = []
    if explicit:
        candidates.append(Path(explicit))
    candidates += [Path.cwd() / "pocketdev.yaml", HOME_DIR / "pocketdev.yaml"]
    for c in candidates:
        if c.is_file():
            return c
    raise ConfigError(
        "No pocketdev.yaml found. Copy pocketdev.example.yaml to pocketdev.yaml (here or in "
        f"{HOME_DIR}) and edit it."
    )


def load_config(path: Path) -> Config:
    with open(path, encoding="utf-8") as fh:
        data = yaml.safe_load(fh) or {}
    return parse_config(data, path)


def load_token(reset: bool = False) -> str:
    """Return the pairing token, making one the first time."""
    HOME_DIR.mkdir(parents=True, exist_ok=True)
    f = HOME_DIR / "token"
    if f.is_file() and not reset:
        tok = f.read_text(encoding="utf-8").strip()
        if len(tok) >= 32:
            return tok
    tok = secrets.token_urlsafe(32)
    f.write_text(tok, encoding="utf-8")
    try:
        os.chmod(f, 0o600)
    except OSError:
        pass
    return tok
