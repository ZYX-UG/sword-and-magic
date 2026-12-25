// Local-only Miniflare world: PvP uses the remote player's presentation delay
// (`lagP`), independent of the PvE rewind (`lag`). No external endpoints.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import WebSocket from "ws";

const name = "lag-pvp-local";
const bundled = (await build({ entryPoints: ["src/server/index.ts"], bundle: true, format: "esm", target: "es2022", external: ["cloudflare:workers"], write: false })).outputFiles[0].text;
const mf = new Miniflare({ ...convertV4MiniflareOptions({ name, modules: true, script: bundled, compatibilityDate: "2026-12-01", host: "127.0.0.1", port: 0, cf: false, durableObjects: { WORLD: { className: "World", useSQLite: true } } }), unsafeInspectDurableObjects: true });
const peers = [];
const sleepMs = (ms) => sleep(ms);
try {
  const base = (await mf.ready).origin;
  assert.equal(new URL(base).hostname, "127.0.0.1");
  const db = await mf.unsafeGetDurableObjectStorage(name, "World", { name: "world" });
  async function create(username, x, y) {
    const r = await fetch(base + "/api/register", { method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: "local-lag-check-1" }) });
    assert.equal(r.status, 200);
    const p = { name: username, cookie: r.headers.get("set-cookie").split(";")[0], events: [] };
    const [row] = await db.exec("SELECT data FROM players WHERE username=?", username);
    const d = JSON.parse(row.data);
    Object.assign(d, { x, y, checkpoint: { x, y } });
    await db.exec("UPDATE players SET data=? WHERE username=?", JSON.stringify(d), username);
    peers.push(p);
    return p;
  }
  function wait(p, pred, ms = 5000) {
    return new Promise((resolve, reject) => {
      const end = Date.now() + ms;
      const tick = () => {
        const hit = p.events.findLast(pred);
        if (hit) resolve(hit);
        else if (Date.now() > end) reject(new Error("timeout waiting for event; last=" + JSON.stringify(p.events.slice(-3)).slice(0, 400)));
        else setTimeout(tick, 8);
      };
      tick();
    });
  }
  async function connect(p) {
    p.events = [];
    p.ws = new WebSocket(base.replace("http:", "ws:") + "/ws?practice=1", { headers: { Cookie: p.cookie, Origin: base } });
    p.ws.on("message", (raw) => p.events.push(JSON.parse(raw)));
    p.ws.on("error", () => {});
    await wait(p, (m) => m.t === "s");
  }
  const tx = (p, m) => p.ws.send(JSON.stringify(m));
  const latest = (p) => p.events.findLast((m) => m.t === "s");
  const snapPlayer = (p, who) => latest(p)?.players?.find((x) => x.name === who);
  const hitsOnB = () => b.events.filter((m) => m.kind === "hit" && m.target === b.name).length;

  const a = await create("LagA", 594, 274);
  const b = await create("LagB", 640, 274);
  await connect(a); await connect(b);
  assert.equal((await wait(a, (m) => m.t === "welcome")).combatTiming, 1, "server announces lag-compatible combat");
  await wait(a, (m) => m.t === "s" && (m.players ?? []).some((p) => p.name === b.name));
  const a0 = snapPlayer(a, a.name), b0 = snapPlayer(a, b.name);
  assert(a0 && b0, "snapshot has both players");
  const startDx = b0.x - a0.x;
  assert(startDx > 20 && startDx < 68, `fixture distance ${startDx}`);

  // Friendly duel enables PvP damage without arena/score side effects.
  tx(a, { t: "duel", action: "requestPractice", target: b.name });
  const invite = await wait(b, (m) => m.t === "practiceInvite");
  tx(b, { t: "duel", action: "acceptPractice", ref: invite.ref });
  await wait(a, (m) => m.kind === "duelStart");

  // Target runs east along an open lane; wait until live distance is outside
  // sword reach (68px) while 300ms-ago distance is still inside it.
  tx(b, { t: "input", q: 1, aim: 0, keys: { right: true } });
  let trigger = null;
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    const ap = snapPlayer(a, a.name), bp = snapPlayer(a, b.name);
    if (ap && bp && bp.x - ap.x >= 96) { trigger = { dx: bp.x - ap.x, hp: bp.hp }; break; }
    await sleepMs(6);
  }
  assert(trigger, `target never reached 96px live distance (last dx=${snapPlayer(a, b.name)?.x - snapPlayer(a, a.name)?.x})`);
  const hpBefore = trigger.hp;
  assert(hpBefore > 0);
  tx(a, { t: "attack", aim: 0, aid: 1, lag: 0, lagP: 300 });
  await wait(b, (m) => m.kind === "hit" && m.target === b.name, 1200);
  const hitCount = hitsOnB();
  assert.equal(hitCount, 1, "rewound sword hit lands on the moving target");
  await wait(a, (m) => m.t === "s" && (m.players ?? []).find((p) => p.name === b.name)?.hp < hpBefore, 1200);
  console.log("PASS lagP=300 alone rewinds a moving PvP target; lag=0 does not disable it (dx at trigger", Math.round(trigger.dx), "px)");

  // Control: once the target is clearly outside live reach, an unlagged attack
  // at the same live distance must miss and not change HP.
  let liveDx = 0;
  const deadline2 = Date.now() + 1500;
  while (Date.now() < deadline2) {
    const ap = snapPlayer(a, a.name), bp = snapPlayer(a, b.name);
    liveDx = (bp?.x ?? 0) - (ap?.x ?? 0);
    if (liveDx >= 90) break;
    await sleepMs(10);
  }
  await sleepMs(650); // sword cooldown
  const hp2 = snapPlayer(a, b.name)?.hp;
  tx(a, { t: "attack", aim: 0, aid: 2, lag: 300, lagP: 0 }); // PvE rewound, PvP live
  await sleepMs(450);
  assert.equal(hitsOnB(), hitCount, "lagP=0 PvP attack at out-of-reach live distance must miss even if PvE lag=300");
  assert.equal(snapPlayer(a, b.name)?.hp, hp2, "HP unchanged after miss");
  tx(b, { t: "input", q: 2, aim: 0, keys: {} });
  console.log("PASS control: lagP=0 swing at live distance", Math.round(liveDx), "px misses; PvE lag does not move the PvP target; no HP change");
} finally {
  for (const p of peers) p.ws?.terminate();
  await mf.dispose();
}
