// Local workerd is created by the test; there is no URL override or remote binding.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import WebSocket from "ws";

const store = await mkdtemp(join(tmpdir(), "sword-lifecycle-"));
const code = (await build({
  entryPoints: ["src/server/index.ts"], bundle: true, format: "esm",
  target: "es2022", external: ["cloudflare:workers"], write: false,
})).outputFiles[0].text;
const worker = "sword-local-test", world = { name: "world" }, peers = [];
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
  assert.equal(new URL(base).hostname, "127.0.0.1");
}
async function register(user) {
  const res = await fetch(base + "/api/register", {
    method: "POST", redirect: "error", headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: user, password: "local-test-only" }),
  });
  assert.equal(res.status, 200);
  return { user, cookie: res.headers.get("set-cookie").split(";")[0] };
}
async function until(p, predicate, ms = 4000) {
  const end = Date.now() + ms;
  do {
    const message = p.events.find(predicate);
    if (message) return message;
    await sleep(25);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + p.user + ": " + predicate);
}
async function connect(p) {
  const events = p.events = [];
  const url = new URL("/ws", base); url.protocol = "ws:";
  const ws = p.ws = new WebSocket(url, { headers: { Origin: base, Cookie: p.cookie } });
  ws.on("message", data => events.push(JSON.parse(data)));
  ws.on("error", () => {}); // deliberate workerd disposal closes live sockets
  await until(p, m => m.t === "welcome");
  await until(p, m => m.t === "s");
}
const send = (p, m) => p.ws.send(JSON.stringify(m));
const snap = p => p.events.findLast(m => m.t === "s");
const pos = p => snap(p).players.find(it => it.name === p.user);
function check(cond, message) { assert.ok(cond, message); console.log("PASS", message); }
const sqlHandle = () => mf.unsafeGetDurableObjectStorage(worker, "World", world);
async function fixture(sql, p, change) {
  const [row] = await sql.exec("SELECT data FROM players WHERE username=?", p.user);
  const data = JSON.parse(row.data); change(data);
  await sql.exec("UPDATE players SET data=? WHERE username=?", JSON.stringify(data), p.user);
}
async function extended(peers) {
  const [a, b, c, f] = peers;
  for (const p of peers) p.events.length = 0;
  send(a, { t: "party", action: "invite", target: b.user });
  await until(b, m => m.t === "partyInvite");
  send(b, { t: "party", action: "accept" });
  await until(b, m => m.t === "party" && m.party?.members.length === 2);
  await sleep(32_000);
  send(b, { t: "chat", text: "/p after-watchdog" });
  await until(a, m => m.t === "chat" && m.text === "after-watchdog");
  check(!c.events.some(m => m.t === "chat" && m.text === "after-watchdog"), "party survives watchdog; party chat stays private");
  send(b, { t: "party", action: "leave" });

  const clean = await sqlHandle();
  // This is a real listing with a local fixture deadline; no market polling.
  const [{ data }] = await clean.exec("SELECT data FROM players WHERE username=?", f.user);
  const uid = JSON.parse(data).equipped.trinket;
  send(f, { t: "equip", slot: "trinket", uid: null });
  await until(f, m => m.t === "sync" && !m.equipped.trinket);
  send(f, { t: "market", action: "sell", uid, price: 73 });
  await until(f, m => m.t === "marketList" && m.listings.some(it => it.seller === f.user));
  await clean.exec("UPDATE market SET expires_at=? WHERE seller=?", Date.now() + 37_000, f.user);
  f.events.length = 0;
  await until(f, m => m.t === "sync" && m.inventory.some(it => it.uid === uid), 70_000);
  console.log("PASS parked market returns original UID at its deadline without a client poll");

  send(c, { t: "input", aim: 0, keys: { right: true } }); // do not send a release
  await sleep(3100);
  const stopped = pos(c).x;
  await sleep(900);
  check(stopped > 436 && Math.abs(pos(c).x - stopped) < 1, "silent client stops without input renewal");
  send(c, { t: "input", aim: Math.PI, keys: { left: true } }); await sleep(200);
  send(c, { t: "input", aim: Math.PI, keys: {} }); await sleep(200);
  check(pos(c).x < stopped, "fresh intent starts movement after an expired lease");
}

try {
  await boot();
  for (let i = 0; i < 5; i++) peers.push(await register("Local" + i));
  const [a, b] = peers;
  await fixture(await sqlHandle(), a, d => { d.bounty = { index: 1, type: "wolf", need: 3, have: 2, gold: 50 }; });
  for (const p of peers) await connect(p);
  check(snap(peers[4]).players.length === 5, "five authenticated WebSockets");
  check((await until(a, m => m.t === "sync")).bounty.have === 2, "old bounty loads");

  check(!("q" in pos(a)) && !("mt" in pos(a)), "legacy clients need no movement acknowledgment");
  const before = pos(a).x;
  send(a, { t: "input", q: 4, aim: 0, keys: { right: true } }); await sleep(170);
  const applied = pos(a);
  check(applied.q === 4 && Number.isSafeInteger(applied.mt) && applied.mt <= snap(a).now, "touch edge echoed with server simulation time");
  send(a, { t: "input", q: 4, aim: 1, keys: { right: true } }); await sleep(180);
  check(pos(a).mt === applied.mt, "same intent renewal/aim does not reset the acknowledged edge");
  send(a, { t: "input", q: 5, aim: 0, keys: {} }); await sleep(150);
  check(pos(a).q === 5 && pos(a).mt >= applied.mt, "stop acknowledged without extra packets");
  const x = pos(a).x;
  check(x > before + 15, "authoritative movement, no repeat input");
  a.events.length = 0;
  send(a, { t: "equip", slot: "trinket", uid: null });
  await until(a, m => m.t === "sync" && !m.equipped.trinket);
  const [member1,member2] = peers.slice(3);
  send(member1,{t:"party",action:"invite",target:member2.user});await until(member2,m=>m.t==="partyInvite");
  send(member2,{t:"party",action:"accept"});const parkedParty=(await until(member1,m=>m.party?.members?.length===2)).party;
  await sleep(11_000); // the settled village must not stream unchanged snapshots
  for (const p of peers) p.events.length = 0;
  send(b, { t: "ping" }); await until(b, m => m.t === "pong");
  await sleep(300);
  check(peers.every(p => !snap(p)), "parked sockets: heartbeat without redundant snapshots");

  await mf.unsafeEvictDurableObject(worker, "World", { ...world, webSockets: "hibernate" });
  send(b, { t: "chat", text: "after-eviction" });
  for (const p of peers) await until(p, m => m.t === "chat" && m.text === "after-eviction");
  const restored = await until(a, m => m.t === "s");
  check(restored.players.length === 5 && Math.abs(pos(a).x - x) < 1, "one waking sender restores all five peers and last position");
  send(member2,{t:"chat",partyId:parkedParty.id,text:"/p after-party-hibernate"});
  await until(member1,m=>m.channel==="party"&&m.text==="after-party-hibernate");
  check(!a.events.some(m=>m.text==="after-party-hibernate"),"village party really hibernates and restores its original private audience");
  send(member2,{t:"party",action:"leave"});send(member1,{t:"party",action:"leave"});
  a.events.length = 0;
  send(a, { t: "input", aim: 0, keys: { right: true } }); await sleep(300);
  send(a, { t: "input", aim: 0, keys: {} }); await sleep(200);
  check(pos(a).x > x, "movement resumes on original socket");
  const postX = pos(a).x;
  a.ws.terminate(); await sleep(300); await connect(a);
  const after = await until(a, m => m.t === "sync");
  check(!after.equipped.trinket && after.inventory.length === 3 && after.bounty.have === 2, "network disconnect/reconnect retains equipment and bounty");

  await mf.dispose(); await boot(); // same SQLite, new process, no logout
  for (const p of peers) await connect(p);
  const sync = await until(a, m => m.t === "sync");
  check(!sync.equipped.trinket && sync.bounty.have === 2 && sync.gold === 30 && Math.abs(pos(a).x - postX) <= 1,
    "restart: old session, checkpoint, gold, equipment and bounty intact");
  if (process.argv.includes("--extended")) await extended(peers);
  const old = a.ws; await connect(a); await sleep(300);
  check(old.readyState >= WebSocket.CLOSING && a.ws.readyState === WebSocket.OPEN, "same-account takeover leaves replacement in control");
  old.terminate();
  for (const p of peers) p.ws.terminate();
  await sleep(350);
  // A stationary player at a slime spawn is NOT safe to hibernate.
  await fixture(await sqlHandle(), a, d => { d.x = 5 * 32 + 16; d.y = 19 * 32 + 16; });
  await connect(a);
  check(snap(a).players.length === 1, "last disconnect drops other avatars");
  await until(a, m => m.t === "s" && m.players.some(p => p.name === a.user && p.hp < p.maxHp));
  console.log("PASS combat continues without a single client frame");
} finally {
  for (const p of peers) p.ws?.terminate();
  if (mf) await mf.dispose();
  await rm(store, { recursive: true, force: true });
}
