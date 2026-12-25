// Local real-DO integration checks for v0.10 PvE assist, hit acks and enemy windup.
// No external endpoint: each account lives in this temporary Miniflare world.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";

const script = (await build({ entryPoints: ["src/server/index.ts"], bundle: true, format: "esm", target: "es2022", external: ["cloudflare:workers"], write: false })).outputFiles[0].text;
const name = "pve-local";
const mf = new Miniflare({
  ...convertV4MiniflareOptions({ name, modules: true, script, compatibilityDate: "2026-12-01", host: "127.0.0.1", port: 0, cf: false, durableObjects: { WORLD: { className: "World", useSQLite: true } } }),
  unsafeInspectDurableObjects: true,
});
const peers = [];
try {
  const base = (await mf.ready).origin;
  const sql = await mf.unsafeGetDurableObjectStorage(name, "World", { name: "world" });

  async function register(username) {
    const r = await fetch(base + "/api/register", { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: "local-check-1" }) });
    assert.equal(r.status, 200);
    return { username, cookie: r.headers.get("set-cookie").split(";")[0], events: [] };
  }
  async function place(p, mutate) {
    const row = (await sql.exec("select data from players where username=?", p.username))[0];
    const d = JSON.parse(row.data);
    mutate(d);
    await sql.exec("UPDATE players SET data=? WHERE username=?", JSON.stringify(d), p.username);
  }
  async function until(p, fn, ms = 5000) {
    for (const end = Date.now() + ms; Date.now() < end;) {
      const m = p.events.find(fn);
      if (m) return m;
      await sleep(8);
    }
    throw Error("Missing event: " + fn);
  }
  async function waitFor(fn, ms = 5000) {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (fn()) return;
      await sleep(8);
    }
    throw Error("Condition timed out");
  }
  async function connect(p) {
    p.events = [];
    p.ws = new WebSocket(base.replace("http:", "ws:") + "/ws", { headers: { Cookie: p.cookie, Origin: base } });
    p.ws.on("message", raw => p.events.push(JSON.parse(raw)));
    p.ws.on("error", () => {});
    await until(p, m => m.t === "s");
  }
  const send = (p, m) => p.ws.send(JSON.stringify(m));
  const SLIME = { x: 5 * 32 + 16, y: 19 * 32 + 16 }; // slime_0 spawn

  // --- 1) Assist lets a PvE swing connect from just past the strict reach ---
  const a = await register("PveAssistA");
  peers.push(a);
  await place(a, d => { d.x = SLIME.x - 74; d.y = SLIME.y; d.aim = 0; });
  await connect(a);
  send(a, { t: "attack", aid: 11, aim: 0 });
  const swing = await until(a, m => m.kind === "swing" && m.aid === 11);
  assert.deepEqual(swing.hits, ["slime_0"], "assisted reach hits slime from 74px, beyond strict 58+11");
  const hit = await until(a, m => m.kind === "hit" && m.aid === 11);
  assert.equal(hit.target, "slime_0");
  assert.equal(hit.by, a.username);
  assert.ok(hit.dmg === 14 || hit.dmg === 25, `non-crit 14 or crit 25, got ${hit.dmg}`);
  console.log("PASS PvE assist hit reach + hit/swing share aid", { dmg: hit.dmg });

  // --- 2) Same swing beyond assisted reach never predicts or hits ---
  const b = await register("PveAssistB");
  peers.push(b);
  await place(b, d => { d.x = SLIME.x - 96; d.y = SLIME.y; d.aim = 0; });
  await connect(b);
  send(b, { t: "attack", aid: 12, aim: 0 });
  const swingB = await until(b, m => m.kind === "swing" && m.aid === 12);
  assert.deepEqual(swingB.hits, [], "assist has a bounded reach");
  await sleep(120);
  assert.equal(b.events.some(m => m.kind === "hit" && m.aid === 12), false, "no hit ack when out of reach");
  console.log("PASS PvE assist bounded reach (no hit beyond 66.7+radius)");

  // --- 3) Enemy melee has a real windup before damage ---
  const c = await register("PveWindupC");
  peers.push(c);
  await place(c, d => { d.x = SLIME.x - 32; d.y = SLIME.y; d.aim = 0; });
  await connect(c);
  const cast = await until(c, m => m.kind === "enemyCast" && m.id === "slime_0", 6000);
  assert.equal(cast.windup, 320, "slime melee windup is 320ms");
  const castAt = Date.now();
  await sleep(150);
  assert.equal(c.events.some(m => m.kind === "hit" && m.target === c.username), false, "no damage 150ms into a 320ms windup");
  const enemySwing = await until(c, m => m.kind === "enemySwing" && m.id === "slime_0", 1500);
  const elapsed = Date.now() - castAt;
  assert.ok(elapsed >= 240, `windup respected, elapsed ${elapsed}ms`);
  assert.ok(enemySwing, "enemy swing fx broadcasts when windup ends");
  console.log("PASS enemy melee windup", { castToSwingMs: elapsed });
  await sleep(80);
  const tookHit = c.events.some(m => m.kind === "hit" && m.target === c.username);
  const dodged = c.events.some(m => m.kind === "miss" && m.target === c.username);
  console.log("INFO player hit after windup", { tookHit, dodged });

  // --- 4) Walking out during the windup avoids the blow ---
  const hitsBefore = () => c.events.filter(m => m.kind === "hit" && m.target === c.username).length;
  const castsBefore = c.events.filter(m => m.kind === "enemyCast" && m.id === "slime_0").length;
  await waitFor(() => c.events.filter(m => m.kind === "enemyCast" && m.id === "slime_0").length > castsBefore, 5000);
  const hitsAtCast = hitsBefore();
  send(c, { t: "input", q: 901, keys: { left: true } });
  await sleep(400);
  send(c, { t: "input", q: 902, keys: {} });
  await waitFor(() => c.events.filter(m => m.kind === "enemySwing" && m.id === "slime_0").length >= 2, 1500);
  await sleep(100);
  assert.equal(hitsBefore(), hitsAtCast, "no damage after leaving range during windup");
  console.log("PASS walking out of enemy melee windup avoids damage");
} finally {
  for (const p of peers) p.ws?.terminate();
  await mf.dispose();
}
