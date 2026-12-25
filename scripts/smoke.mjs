// 联机冒烟测试：注册/登录、WebSocket、移动、聊天、组队、交易、拍卖、登出
// 用法: GAME_URL=https://你的域名 npm run test:smoke   （默认测 http://127.0.0.1:8787 本地 wrangler dev）
// 会在目标世界注册两个随机测试账号并产生少量金币，请只对测试/自己的世界执行。
import WebSocket from "ws";

const base = (process.env.GAME_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const wsBase = base.replace(/^http/i, "ws") + "/ws";
const ts = Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 5);
const userA = `smokeA_${ts}`;
const userB = `smokeB_${ts}`;
const pass = "secret123";

const results = [];
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " :: " + extra : ""}`);
}

async function api(path, body, cookie) {
  const headers = {};
  if (body) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + path, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined });
  const setCookies = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];
  const cookieHeader = setCookies.map((s) => s.split(";")[0]).join("; ");
  let json = null;
  try { json = await r.json(); } catch { /* ignore */ }
  return { status: r.status, json, cookie: cookieHeader };
}

class Client {
  constructor(name) {
    this.name = name;
    this.messages = [];
    this.waiters = [];
    this.ws = null;
  }
  connect(cookie, origin = base) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsBase, { headers: { Cookie: cookie, Origin: origin } });
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error(`${this.name} ws connect timeout`)), 5000);
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        this.messages.push(msg);
        for (const w of [...this.waiters]) {
          if (w.pred(msg)) {
            this.waiters.splice(this.waiters.indexOf(w), 1);
            clearTimeout(w.timer);
            w.resolve(msg);
          }
        }
      });
      ws.on("open", () => { clearTimeout(timer); resolve(); });
      ws.on("error", (e) => { clearTimeout(timer); reject(e); });
    });
  }
  send(msg) { this.ws.send(JSON.stringify(msg)); }
  waitFor(pred, ms = 5000, label = "message") {
    const hit = this.messages.find(pred);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(w);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`${this.name} timeout waiting for ${label}`));
      }, ms);
      const w = { pred, resolve, timer };
      this.waiters.push(w);
    });
  }
  clear() { this.messages = []; }
  latest() { const s = this.messages.filter((m) => m.t === "s"); return s[s.length - 1]; }
  player() { return this.latest()?.players?.find((p) => p.name === this.name); }
  close() { try { this.ws?.close(); } catch { /* ignore */ } }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasBoth = (m) => m.t === "s" && m.players.some((p) => p.name === userA) && m.players.some((p) => p.name === userB);

let A = null;
let B = null;
try {
  // --- auth ---
  let r = await api("/api/health");
  check("health 200 ok", r.status === 200 && r.json?.ok === true);
  r = await api("/api/me");
  check("me unauthenticated 401", r.status === 401);
  r = await api("/api/register", { username: userA, password: pass });
  check("register A", r.status === 200 && r.json?.ok === true, JSON.stringify(r.json));
  const cookieA = r.cookie;
  check("register sets session cookie", /(?:^|;\s*)(?:__Host-)?sm_session=/.test(cookieA));
  r = await api("/api/register", { username: userA, password: pass });
  check("duplicate register 409", r.status === 409);
  r = await api("/api/register", { username: userB, password: "123" });
  check("short password 400", r.status === 400);
  r = await api("/api/login", { username: userA, password: "wrongpass" });
  check("wrong password 401", r.status === 401);
  r = await api("/api/login", { username: userA, password: pass });
  check("login A", r.status === 200 && r.json?.ok === true);
  r = await api("/api/me", null, r.cookie);
  check("me authenticated", r.status === 200 && r.json?.username === userA);
  r = await api("/api/register", { username: userB, password: pass });
  const cookieB = r.cookie;
  check("register B", r.status === 200, JSON.stringify(r.json));
  const adminRes = await api("/api/admin/reset-password", { username: userA, newPassword: "newpass123" });
  check("admin reset without config/token refused", adminRes.status === 403 || adminRes.status === 503, `status=${adminRes.status}`);

  // --- connect ---
  A = new Client(userA);
  B = new Client(userB);
  await A.connect(cookieA);
  await B.connect(cookieB);
  const welcomeA = await A.waitFor((m) => m.t === "welcome", 4000, "welcome A");
  const syncA = await A.waitFor((m) => m.t === "sync", 4000, "sync A");
  await A.waitFor(hasBoth, 4000, "snapshot A with both players");
  const snapA1 = A.latest();
  check("A welcome/sync/snapshot", welcomeA.you === userA && Array.isArray(syncA.inventory) && hasBoth(snapA1));
  check("A starter gear", syncA.inventory.length === 3 && !!syncA.equipped.weapon && syncA.gold === 30, JSON.stringify({ inv: syncA.inventory.length, eq: syncA.equipped, gold: syncA.gold }));
  await B.waitFor(hasBoth, 4000, "snapshot B");
  check("enemies include boss", snapA1.enemies.some((e) => e.type === "boss"));
  check("world flags present", snapA1.flags && typeof snapA1.flags.vines === "boolean" && typeof snapA1.flags.boulder === "boolean");

  // --- movement ---
  const x0 = A.player().x;
  A.send({ t: "input", keys: { up: false, down: false, left: false, right: true }, aim: 0 });
  await sleep(1300);
  A.send({ t: "input", keys: { up: false, down: false, left: false, right: false }, aim: 0 });
  await sleep(500);
  const pAfter = A.player();
  check("movement right increases x", pAfter.x > x0 + 40, `x ${x0.toFixed(1)} -> ${pAfter.x.toFixed(1)}`);
  // walk back near B so face-to-face trade distance is satisfied
  A.send({ t: "input", keys: { up: false, down: false, left: true, right: false }, aim: 0 });
  await sleep(1100);
  A.send({ t: "input", keys: { up: false, down: false, left: false, right: false }, aim: 0 });
  await sleep(400);
  const backDist = Math.hypot(A.player().x - B.player().x, A.player().y - B.player().y);
  check("walked back near B", backDist < 120, `dist=${backDist.toFixed(1)}`);

  // --- chat ---
  B.clear();
  A.send({ t: "chat", text: `hello world ${ts}` });
  const chatB = await B.waitFor((m) => m.t === "chat" && m.from === userA, 3000, "chat broadcast");
  check("chat broadcast", chatB.text === `hello world ${ts}` && !chatB.private);
  A.clear();
  A.send({ t: "chat", text: `/w ${userB} secret hi` });
  const whisperB = await B.waitFor((m) => m.t === "chat" && m.private === true && m.from === userA, 3000, "whisper");
  check("whisper delivered privately", whisperB.text === "secret hi", JSON.stringify(whisperB));

  // --- social list ---
  A.clear();
  A.send({ t: "social", action: "list" });
  const online = await A.waitFor((m) => m.t === "online", 3000, "online list");
  check("social list contains both", online.players.includes(userA) && online.players.includes(userB));

  // --- party ---
  B.clear(); A.clear();
  A.send({ t: "party", action: "invite", target: userB });
  const invB = await B.waitFor((m) => m.t === "partyInvite" && m.from === userA, 3000, "party invite");
  check("party invite delivered", invB.from === userA);
  B.send({ t: "party", action: "accept" });
  const partyA = await A.waitFor((m) => m.t === "party" && m.party?.members?.length === 2, 3000, "party A formed");
  check("party formed with 2 members", partyA.party.leader === userA);
  A.send({ t: "party", action: "leave" });
  const partyAfterLeave = await B.waitFor((m) => m.t === "party" && m.party && m.party.leader === userB, 3000, "leader transferred");
  check("leader leaving transfers leadership to B", partyAfterLeave.party.members.length === 1 && partyAfterLeave.party.members[0].name === userB);
  B.send({ t: "party", action: "leave" });
  await B.waitFor((m) => m.t === "party" && m.party === null, 3000, "party dissolved");

  // --- trade ---
  B.clear(); A.clear();
  A.send({ t: "trade", action: "request", target: userB });
  const tReq = await B.waitFor((m) => m.t === "tradeRequest" && m.from === userA, 3000, "trade request");
  check("trade request delivered", tReq.from === userA);
  B.send({ t: "trade", action: "accept" });
  const tA = await A.waitFor((m) => m.t === "trade" && m.trade, 3000, "trade view A");
  await B.waitFor((m) => m.t === "trade" && m.trade, 3000, "trade view B");
  check("trade view has other name", tA.trade.other === userB);
  A.send({ t: "trade", action: "offer", items: [], gold: 0 });
  await sleep(200);
  A.send({ t: "trade", action: "confirm" });
  await sleep(150);
  A.clear(); B.clear();
  B.send({ t: "trade", action: "confirm" });
  const doneA = await A.waitFor((m) => m.t === "trade" && m.trade === null, 3000, "trade done A");
  const doneB = await B.waitFor((m) => m.t === "trade" && m.trade === null, 3000, "trade done B");
  check("trade completes on both confirms", doneA.trade === null && doneB.trade === null);

  // trade cancel path
  A.send({ t: "trade", action: "request", target: userB });
  await B.waitFor((m) => m.t === "tradeRequest" && m.from === userA, 3000, "trade request 2");
  B.send({ t: "trade", action: "accept" });
  await A.waitFor((m) => m.t === "trade" && m.trade, 3000, "trade view 2");
  A.send({ t: "trade", action: "cancel" });
  const cancelB = await B.waitFor((m) => m.t === "trade" && m.trade === null, 3000, "trade cancel");
  check("trade cancel clears both", cancelB.trade === null);

  // --- duel at village rejected ---
  B.clear();
  A.send({ t: "duel", action: "request", target: userB });
  const duelToast = await B.waitFor((m) => m.t === "duelInvite" || (m.t === "toast" && /安全区|决斗/.test(m.msg || "")), 1500, "duel response").catch(() => null);
  const aToast = A.messages.filter((m) => m.t === "toast").map((m) => m.msg);
  check("duel at village refused (no invite or toast reason)", !duelToast || duelToast.t === "toast", JSON.stringify({ duelToast, aToast }));

  // --- market list + sell/buy round trip ---
  A.clear();
  A.send({ t: "market", action: "list" });
  const market = await A.waitFor((m) => m.t === "marketList", 3000, "market list");
  check("market list responds array", Array.isArray(market.listings));

  const trinket = syncA.inventory.find((i) => i.itemId === "traveler_charm");
  A.clear();
  A.send({ t: "equip", uid: null, slot: "trinket" });
  const unequipped = await A.waitFor((m) => m.t === "sync" && !m.equipped.trinket && m.inventory.some((i) => i.uid === trinket.uid), 3000, "trinket unequipped");
  await sleep(350); // 等服务器输入主循环跑完一 tick，避免和上架竞态
  const goldABefore = unequipped.gold;
  A.clear(); B.clear();
  A.send({ t: "market", action: "sell", uid: trinket.uid, price: 10 });
  const listed = await A.waitFor((m) => m.t === "sync" && !m.inventory.some((i) => i.uid === trinket.uid), 3000, "item listed");
  check("market sell removes item from backpack", !listed.inventory.some((i) => i.uid === trinket.uid));
  const marketB = await B.waitFor((m) => m.t === "marketList" && m.listings.some((l) => l.seller === userA && l.itemId === "traveler_charm" && l.price === 10), 3000, "listing broadcast");
  const listing = marketB.listings.find((l) => l.seller === userA && l.itemId === "traveler_charm" && l.price === 10);
  check("market sell broadcasts listing", !!listing);
  const goldBBefore = B.messages.filter((m) => m.t === "sync").at(-1)?.gold ?? 30;
  A.clear(); B.clear();
  B.send({ t: "market", action: "buy", id: listing.id });
  const bought = await B.waitFor((m) => m.t === "sync" && m.inventory.some((i) => i.uid === trinket.uid), 3000, "buyer sync");
  const sold = await A.waitFor((m) => m.t === "sync" && m.gold === goldABefore + 9, 3000, "seller paid");
  check("market buyer receives item and pays price", bought.inventory.some((i) => i.uid === trinket.uid) && bought.gold === goldBBefore - 10, `gold ${goldBBefore} -> ${bought.gold}`);
  check("market seller receives price minus 5% fee", sold.gold === goldABefore + 9, `gold ${goldABefore} -> ${sold.gold}`);

  // --- interact far from chest does nothing ---
  A.clear();
  A.send({ t: "interact" });
  await sleep(300);
  const syncAfterInteract = A.messages.filter((m) => m.t === "sync");
  check("interact far from chest harmless", !syncAfterInteract.some((m) => (m.opened || []).length > 0));

  // --- logout invalidates session ---
  r = await api("/api/logout", {}, cookieA);
  check("logout 200", r.status === 200);
  r = await api("/api/me", null, cookieA);
  check("logged out cookie invalid", r.status === 401);
} catch (e) {
  console.error("SMOKE ERROR", e);
  results.push({ name: "exception", ok: false });
} finally {
  try { A?.close(); B?.close(); } catch { /* ignore */ }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nRESULT ${results.length - failed.length}/${results.length} passed`);
if (failed.length) console.log("FAILED:", failed.map((f) => f.name).join(", "));
setTimeout(() => process.exit(failed.length ? 1 : 0), 100);
