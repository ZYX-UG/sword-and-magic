// Local-only Miniflare world: PvP uses the remote player's presentation delay
// (`lagP`), independent of the PvE rewind (`lag`). No external endpoints.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import WebSocket from "ws";

const name = "mixed-pvp-local";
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

  // Three real sockets stand in the ranked arena. B and C move side by side
  // from within melee reach to just outside. A sees their different buffers.
  const a=await create("MixedA",620,145),b=await create("MixedB",663,141),c=await create("MixedC",663,149);
  await connect(a);await connect(b);await connect(c);
  await wait(a,m=>m.t==="s"&&m.players?.some(p=>p.name===c.name));
  for(const p of [b,c])tx(p,{t:"input",q:1,keys:{right:true}});
  await wait(a,m=>m.t==="s"&&[b,c].every(w=>m.players?.find(p=>p.name===w.name)?.x>=710));
  tx(a,{t:"attack",aim:0,aid:43,lag:0,lagP:0,lagTargets:[[b.name,300],[c.name,0]]});
  await wait(a,m=>m.kind==="hit"&&m.target===b.name);
  await sleepMs(100);assert(!a.events.some(m=>m.kind==="hit"&&m.target===c.name));
  console.log("PASS real same swing, target B(300ms) hit, equally moving C(0ms) missed");
  for(const p of [a,b,c])p.ws.terminate();
  // Friendly duel beside a live slime; manually aim midway between the slime
  // and the duelist. The duelist is outside the monster-assist angle's strict PvP arc.
  const aa=await create("MixedAimA",133,624),bb=await create("MixedAimB",153,589);
  await connect(aa);await connect(bb);
  tx(aa,{t:"duel",action:"requestPractice",target:bb.name});
  const inv=await wait(bb,m=>m.t==="practiceInvite");
  tx(bb,{t:"duel",action:"acceptPractice",ref:inv.ref});
  await wait(aa,m=>m.kind==="duelStart");
  const snap=await wait(aa,m=>m.t==="s" && m.players.some(e=>e.name===bb.name) && m.enemies.some(e=>e.id==="slime_0")),ap=snap.players.find(e=>e.name===aa.name),bp=snap.players.find(e=>e.name===bb.name),mob=snap.enemies.find(e=>e.id==="slime_0");
  const towards=(v)=>Math.atan2(v.y-ap.y,v.x-ap.x);
  const raw=towards(bp)+.5,mobAngle=towards(mob);
  assert(Math.abs(raw-mobAngle)<1.1 && Math.abs(towards(bp)-mobAngle)>.77,"fixture keeps strict PvP distinguishable");
  tx(aa,{t:"attack",aim:raw,aid:99,pveAssist:1,lag:0,lagP:0});
  const swing=await wait(aa,m=>m.kind==="swing"&&m.aid===99);
  assert(swing.hits.includes("slime_0"));assert(Math.abs(swing.aim-raw)<.001);
  await wait(aa,m=>m.kind==="hit"&&m.target===bb.name);
  console.log("PASS real mixed PvE/PvP swing: slime and manually aimed duelist are hit; confirmed swing angle stays manual");
} finally {
  for (const p of peers) p.ws?.terminate();
  await mf.dispose();
}
