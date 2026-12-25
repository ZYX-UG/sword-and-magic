// v0.7 星陨天宫专项：星盘点亮、结界开启、首领在场、通关称号持久化。
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import WebSocket from "ws";

const store = await mkdtemp(join(tmpdir(), "sword-starpalace-"));
const code = (await build({
  entryPoints: ["src/server/index.ts"], bundle: true, format: "esm",
  target: "es2022", external: ["cloudflare:workers"], write: false,
})).outputFiles[0].text;
const worker = "sword-local-test", world = { name: "world" };
let mf, base;
async function boot() {
  mf = new Miniflare({
    ...convertV4MiniflareOptions({
      name: worker, modules: true, script: code, compatibilityDate: "2026-12-01",
      host: "127.0.0.1", port: 0, cf: false, durableObjectsPersist: store,
      durableObjects: { WORLD: { className: "World", useSQLite: true } },
    }),
    unsafeInspectDurableObjects: true, resourcePersistencePath: store,
  });
  base = (await mf.ready).origin;
}
const send = (p, m) => p.ws.send(JSON.stringify(m));
async function until(p, pred, ms = 5000) {
  const end = Date.now() + ms;
  do {
    const m = p.events.find(pred);
    if (m) return m;
    await sleep(30);
  } while (Date.now() < end);
  throw Error("Timed out: " + pred + " last=" + JSON.stringify(p.events.slice(-4)));
}
const sqlHandle = () => mf.unsafeGetDurableObjectStorage(worker, "World", world);
async function fixture(sql, user, change) {
  const [row] = await sql.exec("SELECT data FROM players WHERE username=?", user);
  const data = JSON.parse(row.data); change(data);
  await sql.exec("UPDATE players SET data=? WHERE username=?", JSON.stringify(data), user);
}
async function register(user) {
  const res = await fetch(base + "/api/register", {
    method: "POST", redirect: "error", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: user, password: "local-test-only" }),
  });
  assert.equal(res.status, 200);
  return { user, cookie: res.headers.get("set-cookie").split(";")[0] };
}
async function connect(p) {
  p.events = [];
  const url = new URL("/ws", base); url.protocol = "ws:";
  const ws = p.ws = new WebSocket(url, { headers: { Origin: base, Cookie: p.cookie } });
  ws.on("message", d => p.events.push(JSON.parse(d)));
  ws.on("error", () => {});
  await until(p, m => m.t === "welcome");
  await until(p, m => m.t === "s");
}

try {
  await boot();
  const p = await register("StarTester");
  await connect(p);
  check(snap(p).enemies.some(e => e.type === "starlord" && e.maxHp === 2200 && e.isBoss), "星陨守望·阿斯特拉 以 2200 血首领存在于共享世界");
  const sql = await sqlHandle();
  await sql.exec("INSERT OR REPLACE INTO meta (key,value) VALUES ('flags', ?)", JSON.stringify({
    vines: true, boulder: true, mireGate: true, seal1: true, seal2: true, seal3: true, caveGate: true,
    starGate: true, starA: false, starB: false, starC: false, starCore: false,
  }));
  p.ws.terminate(); await sleep(350);
  await mf.dispose(); await boot();
  const STAR = [{ x: 32 * 32 + 16, y: 62 * 32 + 16 }, { x: 40 * 32 + 16, y: 62 * 32 + 16 }, { x: 36 * 32 + 16, y: 64 * 32 + 16 }];
  const ids = ["starA", "starB", "starC"];
  for (let i = 0; i < 3; i++) {
    if (i > 0) { p.ws.terminate(); await sleep(350); }
    await fixture(await sqlHandle(), p.user, d => { d.x = STAR[i].x; d.y = STAR[i].y + 8; delete d.combat; });
    await connect(p);
    p.events.length = 0;
    send(p, { t: "interact" });
    const fx = await until(p, m => m.t === "fx" && m.kind === "starSeal");
    check(fx.count === i + 1, `星盘 ${i + 1}/3 点亮并广播进度`);
    const pushed = await until(p, m => m.t === "flags" && m.flags && m.flags[ids[i]] === true);
    if (i === 2) {
      check(pushed.flags.starCore === true, "三枚星盘全部点亮后星盘结界开启（starCore=true）");
      await until(p, m => m.t === "fx" && m.kind === "gate" && m.gate === "starCore");
      console.log("PASS 结界开启特效广播");
    } else check(pushed.flags.starCore === false, `只点亮 ${i + 1} 枚时结界保持关闭`);
  }
  p.ws.terminate(); await sleep(350);
  await fixture(await sqlHandle(), p.user, d => { d.title = "星陨守望者"; d.cleared = true; delete d.combat; });
  await connect(p);
  const done = await until(p, m => m.t === "sync" && m.cleared === true);
  check(done.title === "星陨守望者", "通关称号与 cleared 经重连后保持");
  console.log("ALL v0.7 WORLD CHECKS PASSED");
} finally {
  try { mf && await mf.dispose(); } catch {}
  await rm(store, { recursive: true, force: true });
}
function check(cond, msg) { assert.ok(cond, msg); console.log("PASS", msg); }
function snap(p) { return p.events.findLast(m => m.t === "s"); }
