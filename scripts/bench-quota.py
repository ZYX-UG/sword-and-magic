"""Optional local-only browser + workerd benchmark. Use Node 24 / Python 3.11+ / Playwright."""
import argparse
import collections
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def instrument(world):
    """Only the temporary copy is instrumented; capture real cursor row counters, not SQL text."""
    source = world.read_text()
    source = source.replace("this.ctx.storage.sql", "this._benchSql")
    source = source.replace("this.ctx.storage.setAlarm(", "this._benchSet(")
    source, count = re.subn(r"(async alarm\(\): Promise<void> \{)", r'\1 console.log("QUOTA", Date.now(), "fire", 1);', source)
    if count != 1 or "  constructor(ctx:" not in source:
        raise ValueError("Unsupported source layout: refusing to report partial counters")
    source = source.replace("  constructor(ctx:", '''
  private async _benchSet(t: number) {
    await this.ctx.storage.setAlarm(t);
    console.log("QUOTA", Date.now(), "set", 1);
  }
  private get _benchSql() {
    const sql = this.ctx.storage.sql;
    return { exec: (q, ...args) => {
      const c = sql.exec(q, ...args);
      queueMicrotask(() => console.log("QUOTA", Date.now(), "rows", c.rowsRead, c.rowsWritten));
      return c;
    }};
  }
  constructor(ctx:''', 1)
    world.write_text(source)


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run(source, work, seconds):
    for file in ("index.html", "package.json", "vite.config.ts"):
        shutil.copy2(source / file, work / file)
    shutil.copytree(source / "src", work / "src")
    # This fixed test-only config has no remote bindings, routes, secrets, or production state.
    (work / "wrangler.jsonc").write_text(json.dumps({
        "name": "sword-local-bench", "main": "src/server/index.ts", "compatibility_date": "2026-12-01",
        "assets": {"directory": "./dist/client", "binding": "ASSETS", "run_worker_first": ["/api/*", "/ws"]},
        "durable_objects": {"bindings": [{"name": "WORLD", "class_name": "World"}]},
        "migrations": [{"tag": "v1", "new_sqlite_classes": ["World"]}],
    }))
    (work / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
    instrument(work / "src/server/world.ts")
    bins = ROOT / "node_modules/.bin"
    subprocess.run([str(bins / "vite"), "build"], cwd=work, check=True, stdout=sys.stderr)
    server_port, inspector = port(), port()
    while inspector == server_port:
        inspector = port()
    base = f"http://127.0.0.1:{server_port}"
    env = {**os.environ, "WRANGLER_SEND_METRICS": "false", "GAME_URL": base}
    with (work / "local.log").open("w+") as log:
        cmd = [str(bins / "wrangler"), "dev", "--local", "--ip", "127.0.0.1", "--port", str(server_port),
               "--inspector-port", str(inspector), "--persist-to", str(work / "state")]
        server = subprocess.Popen(cmd, cwd=work, env=env, stdout=log, stderr=subprocess.STDOUT)
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for _ in range(90):
                if server.poll() is not None:
                    raise RuntimeError("Wrangler exited before serving loopback")
                try:
                    with opener.open(base + "/api/health", timeout=1) as res:
                        if res.status == 200:
                            break
                except OSError:
                    time.sleep(0.5)
            else:
                raise RuntimeError("local health check timed out")
            output = subprocess.check_output([sys.executable, str(ROOT / "scripts/bench-browser.py"),
                                              "--seconds", str(seconds)], env=env, text=True)
        finally:
            server.terminate()
            try:
                server.wait(10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
        log.seek(0)
        probes = re.findall(r"QUOTA (\d+) (rows|set|fire) (\d+)(?: (\d+))?", log.read())
    if not probes or not any(p[1] == "rows" for p in probes):
        raise RuntimeError("no local SQL measurement; refusing to report zero")
    for line in output.splitlines():
        row = json.loads(line)
        totals = collections.Counter({"sqlReads": 0, "sqlWrites": 0, "alarmCalls": 0, "setAlarms": 0})
        for ts, kind, a, b in probes:
            if row["lo"] <= int(ts) < row["hi"]:
                if kind == "rows":
                    totals.update(sqlReads=int(a), sqlWrites=int(b))
                else:
                    totals["setAlarms" if kind == "set" else "alarmCalls"] += 1
        row.update(totals)
        print(json.dumps(row, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Copy local sources into a fresh instrumented world. No production URL.")
    parser.add_argument("--source", type=Path, default=ROOT, help="checkout of this game, e.g. the baseline worktree")
    parser.add_argument("--seconds", type=int, default=14, choices=range(5, 601), metavar="5..600")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="sword-quota-bench-") as name:
        run(args.source.resolve(), Path(name), args.seconds)
