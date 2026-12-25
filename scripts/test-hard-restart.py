"""Optional POSIX integration test: pip install 'websockets>=15'; npm run build first."""
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[1]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for(sock, predicate):
    end = time.monotonic() + 6
    while time.monotonic() < end:
        message = json.loads(sock.recv(timeout=6))
        if predicate(message):
            return message
    raise AssertionError("missing server acknowledgement")


def test(state, log):
    port, inspector = free_port(), free_port()
    while port == inspector:
        inspector = free_port()
    base = f"http://127.0.0.1:{port}"
    command = [str(ROOT / "node_modules/.bin/wrangler"), "dev", "--local", "--ip", "127.0.0.1",
               "--port", str(port), "--inspector-port", str(inspector), "--persist-to", str(state)]
    proc = None

    def boot():
        nonlocal proc
        proc = subprocess.Popen(command, cwd=ROOT, start_new_session=True, stdout=log, stderr=log,
                                env={**os.environ, "WRANGLER_SEND_METRICS": "false"})
        end = time.monotonic() + 45
        while time.monotonic() < end and proc.poll() is None:
            try:
                with opener.open(base + "/api/health", timeout=1) as res:
                    if res.status == 200:
                        return
            except OSError:
                time.sleep(0.25)
        raise RuntimeError("temporary workerd did not start")

    def crash():
        nonlocal proc
        if proc and proc.poll() is None:
            # Only the fresh process group above, never any pre-existing Wrangler.
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=10)
        proc = None

    try:
        boot()
        body = json.dumps({"username": "LocalCrash", "password": "local-crash-only"}).encode()
        with opener.open(urllib.request.Request(base + "/api/register", data=body,
                         headers={"Origin": base, "Content-Type": "application/json"})) as res:
            cookie = res.getheader("Set-Cookie").split(";")[0]

        def ws():
            return connect(f"ws://127.0.0.1:{port}/ws", origin=base, additional_headers={"Cookie": cookie}, proxy=None)

        with ws() as sock:
            wait_for(sock, lambda m: m["t"] == "sync")
            sock.send(json.dumps({"t": "equip", "slot": "trinket", "uid": None}))
            ack = wait_for(sock, lambda m: m["t"] == "sync" and not m["equipped"].get("trinket"))
            crash()  # no disconnect callback or graceful flush first
        boot()
        with ws() as sock:
            restored = wait_for(sock, lambda m: m["t"] == "sync")
            for key in ("equipped", "inventory", "gold", "bounty", "checkpoint"):
                assert restored[key] == ack[key], key
        print("PASS SIGKILL after acknowledged equipment change: old session, UIDs, gold, quest and checkpoint.")
    finally:
        crash()


if __name__ == "__main__":
    if os.name != "posix":
        raise SystemExit("This hard-kill integration test requires POSIX process groups.")
    with tempfile.TemporaryDirectory(prefix="sword-local-crash-") as tmp, tempfile.TemporaryFile() as log:
        test(Path(tmp) / "state", log)
