#!/usr/bin/env bash
# Optional Playwright benchmark. Always builds an isolated local copy; never
# instruments deployable assets or accepts a production URL.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/sword-stride.XXXXXX")
out="$root/.tmp/stride"
port=${STRIDE_PORT:-8798}
[[ "$port" =~ ^[0-9]+$ ]] && ((port>=1024 && port<60000)) || exit 2
cd "$root"; mkdir -p "$out"
cp -R src scripts index.html package.json wrangler.jsonc vite.config.ts "$sandbox/"
ln -s "$root/node_modules" "$sandbox/node_modules"
cd "$sandbox"
# Only the local copied bundle exposes the scene to the postrender probe.
python3 - <<'PY'
from pathlib import Path
p = Path("src/client/main.ts")
s = p.read_text()
assert "const $ = " in s and "type: Phaser.AUTO," in s
p.write_text(s.replace("const $ = ", "(window as any).__scene = () => bridge.scene;\nconst $ = ", 1)
             .replace("type: Phaser.AUTO,", 'fps: { limit: location.search === "?stride30" ? 30 : 0 },\n    type: Phaser.AUTO,', 1))
PY
npm run build > "$out/build.log"
if curl -sS --max-time 2 "http://127.0.0.1:$port/" >/dev/null 2>&1; then
  echo "Choose an unused STRIDE_PORT" >&2; exit 1
fi
./node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port "$port" --inspector-port "$((port+750))" > "$out/worker.log" 2>&1 &
srv=$!
trap 'kill "$srv" 2>/dev/null || true' EXIT
for i in {1..60}; do
  kill -0 "$srv"
  if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
STRIDE_OUTPUT="$out" python3 "$root/scripts/bench-stride.py" local "$port" "$@" | tee "$out/results.jsonl"
