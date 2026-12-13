"""Read-only git status for a project folder."""

from __future__ import annotations

import os
import shutil
import subprocess


def _git(path: str, *args: str) -> str:
    out = subprocess.run(
        ["git", "-C", path, *args], capture_output=True, text=True, timeout=10,
        encoding="utf-8", errors="replace",
    )
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip() or "git failed")
    return out.stdout


def status(path: str) -> dict:
    if not shutil.which("git"):
        return {"ok": False, "message": "git is not installed on this PC."}
    if not os.path.isdir(path):
        return {"ok": False, "message": f"Folder not found: {path}"}
    try:
        head = _git(path, "status", "--porcelain=v1", "-b").splitlines()
    except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
        return {"ok": False, "message": str(exc)}
    branch = head[0][3:] if head and head[0].startswith("## ") else ""
    files = []
    for line in head[1:]:
        if len(line) > 3:
            files.append({"status": line[:2].strip() or "?", "path": line[3:]})
    commits = []
    try:
        for line in _git(path, "log", "-8", "--pretty=format:%h\x1f%s\x1f%cr").splitlines():
            parts = line.split("\x1f")
            if len(parts) == 3:
                commits.append({"hash": parts[0], "subject": parts[1], "when": parts[2]})
    except (RuntimeError, OSError, subprocess.SubprocessError):
        pass
    try:
        stat = _git(path, "diff", "--stat", "HEAD").strip()
    except (RuntimeError, OSError, subprocess.SubprocessError):
        stat = ""
    return {"ok": True, "branch": branch, "files": files[:200], "commits": commits,
            "diff_stat": stat[-4000:]}


def diff(path: str, file: str) -> str:
    """Diff of one changed file, as text."""
    root = os.path.realpath(path)
    target = os.path.realpath(os.path.join(root, file))
    if not target.startswith(root):
        raise ValueError("File is outside the project.")
    try:
        text = _git(path, "diff", "HEAD", "--", file)
    except RuntimeError:
        text = ""
    if not text and os.path.isfile(target):
        with open(target, encoding="utf-8", errors="replace") as fh:
            text = "New file\n\n" + fh.read(20000)
    return text[:60000]
