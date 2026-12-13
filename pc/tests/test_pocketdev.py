import asyncio
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pocketdev.config import ConfigError, parse_config  # noqa: E402
from pocketdev.forward import ForwardManager  # noqa: E402
from pocketdev.procs import ProcessManager  # noqa: E402
from pocketdev.server import State, create_app  # noqa: E402

PY = sys.executable


def make_config(tmp_path):
    return parse_config({
        "pc_name": "Test PC",
        "projects": [{
            "name": "Demo",
            "path": str(tmp_path),
            "services": [
                {"name": "Ticker", "cmd": f'"{PY}" -c "import time;[print(\'tick\', i, flush=True) or time.sleep(0.05) for i in range(1000)]"'},
                {"name": "Url", "cmd": f'"{PY}" -c "print(\'open https://example.com/x now\')"', "port": 9},
            ],
            "tasks": [{"name": "Hello", "cmd": f'"{PY}" -c "print(\'hello\')"'}],
        }],
    })


def wait_for(cond, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.05)
    return False


def test_config_ids_and_errors(tmp_path):
    cfg = make_config(tmp_path)
    ids = [j.id for j in cfg.projects[0].jobs]
    assert ids == ["p0-ticker", "p0-url", "p0-hello"]
    assert cfg.projects[0].jobs[2].kind == "task"
    with pytest.raises(ConfigError):
        parse_config({"projects": [{"name": "x"}]})


def test_process_start_logs_stop(tmp_path):
    pm = ProcessManager(make_config(tmp_path))
    pm.start("p0-ticker")
    assert wait_for(lambda: any("tick 3" in ln["text"] for ln in pm.logs("p0-ticker")))
    pm.stop("p0-ticker")
    assert pm.jobs["p0-ticker"].state == "stopped"
    pm.start("p0-hello")
    assert wait_for(lambda: pm.jobs["p0-hello"].state == "exited")
    assert any(ln["text"] == "hello" for ln in pm.logs("p0-hello"))
    pm.start("p0-url")
    assert wait_for(lambda: pm.jobs["p0-url"].urls == ["https://example.com/x"])


def test_forward(tmp_path):
    async def run():
        async def echo(reader, writer):
            data = await reader.read(100)
            writer.write(b"got:" + data)
            await writer.drain()
            writer.close()

        target = await asyncio.start_server(echo, "127.0.0.1", 0)
        port = target.sockets[0].getsockname()[1]
        fm = ForwardManager("127.0.0.2" if sys.platform.startswith("linux") else "127.0.0.1")
        # Different address, same port number, just like Tailscale IP vs localhost.
        res = await fm.open(port)
        assert res["mode"] in ("forward", "direct")
        if res["mode"] == "forward":
            r, w = await asyncio.open_connection(fm.bind_ip, port)
            w.write(b"hi")
            await w.drain()
            assert await r.read(100) == b"got:hi"
            w.close()
        await fm.close_all()
        target.close()

    asyncio.run(run())


def test_api(tmp_path):
    state = State(make_config(tmp_path), "t" * 40, None)
    with TestClient(create_app(state)) as client:
        assert client.get("/api/info").status_code == 401
        h = {"Authorization": "Bearer " + "t" * 40}
        assert client.get("/api/info", headers=h).json()["pc_name"] == "Test PC"
        projects = client.get("/api/projects", headers=h).json()
        assert projects[0]["jobs"][0]["id"] == "p0-ticker"
        assert client.post("/api/jobs/p0-hello/start", headers=h).status_code == 200
        assert wait_for(lambda: state.procs.jobs["p0-hello"].state == "exited")
        logs = client.get("/api/jobs/p0-hello/logs", headers=h).json()
        assert any(ln["text"] == "hello" for ln in logs["lines"])
        with client.websocket_connect("/api/jobs/p0-hello/stream?token=" + "t" * 40) as ws:
            msg = ws.receive_json()
            assert msg["type"] == "lines"
        assert client.get("/api/ports", headers=h).status_code == 200
        assert client.post("/api/jobs/nope/start", headers=h).status_code == 404
        git = client.get("/api/projects/0/git", headers=h).json()
        assert "ok" in git
