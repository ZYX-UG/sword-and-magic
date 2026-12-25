import { SnapshotReceiver, NEED_FULL } from "../shared/snapshot-wire";
import { sequenced } from "../shared/economy-command";
import "./style.css";
import Phaser from "phaser";
import {
  ITEMS, SLOT_NAMES, EQUIP_SLOTS, deriveStats, itemName,
  QUALITY_NAMES, MAX_PLUS, affixText, enhanceCost,
} from "../shared/items";
import type { DerivedStats, EquipSlot, ItemInstance } from "../shared/items";
import { MAP, MAP_W, MAP_H, TILE, T, inBossArea, SHRINE_POS_LIST, CHEST_POS, SEALS, SEAL_POS, STAR_SEAL_POS, defaultFlags, TOTEM_POS } from "../shared/map";
import type { WorldFlags } from "../shared/map";
import { GameScene, bridge, ENEMY_NAMES } from "./game";
import { itemIcon } from "./textures";
import { sfx } from "./audio";
import { initComfort, bindComfort } from "./comfort";
import { createFieldParty } from "./field-party";
import { combatClock } from "./combat-timeline";
import { motionDiag } from "./motion-diagnostics";
import { bindThumbs, touchLayout } from "./touch";

const $ = (id: string) => document.getElementById(id) as HTMLElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------- state ----------
let username: string | null = null;
let socket: WebSocket | null = null;
let connected = false;
let reconnectTimer: any = null;
let reconnectAttempts = 0, signingOut = false;
let currentModal: string | null = null;
let snapshot: any = null;
let inventory: ItemInstance[] = [];
let equipped: Record<string, string | undefined> = {};
let bagSelectedUid: string | null = null;
let gold = 0;
let hp = 0;
let mp = 0;
let stats: DerivedStats = deriveStats([], {});
let opened: string[] = [];
let bossKills = 0;
let bounty: any = null;
let party: any = null;
let firstFireball = false;
let supportsPractice = false;
const fieldParty = createFieldParty(send, text => toast(text), drawMinimap);
let trade: any = null;
let market: any[] = [];
let marketSales: any[] = [];
let arenaBoard: any[] = [];
let arenaRating = 1000;
let arenaWins = 0;
let arenaLosses = 0;
let online: string[] = [];
let wasDead = false;
let spellReadyAt = 0;
let dashReadyAt = 0;
let flags: WorldFlags = defaultFlags();
let bossClears: string[] = [];
let waygates: string[] = ["village"];
let title = "";
let cleared = false;

// ---------- helpers ----------
function iconFor(itemId: string | null | undefined, size = 30): HTMLElement {
  if (!itemId || !ITEMS[itemId]) {
    const d = el("div", "icon empty", "·");
    d.style.width = `${size}px`; d.style.height = `${size}px`;
    return d;
  }
  const im = el("img", "icon");
  im.src = itemIcon(itemId);
  im.alt = itemName(itemId);
  im.draggable = false;
  im.style.width = `${size}px`; im.style.height = `${size}px`;
  return im;
}

function instName(inst: ItemInstance | null | undefined): string {
  if (!inst) return "";
  const def = ITEMS[inst.itemId];
  return `${def ? def.name : inst.itemId}${inst.plus ? ` +${inst.plus}` : ""}`;
}

function qualitySpan(q: number | undefined): HTMLElement | null {
  if (!q) return null;
  return el("span", `quality q-${q}`, QUALITY_NAMES[q] ?? "精良");
}

const BOUNTY_NAMES: Record<string, string> = {
  slime: "绿色史莱姆", wolf: "森林狼", skeleton: "遗迹骷髅兵", archer: "遗迹弓手", troll: "森林巨魔", boss: "遗迹守卫·摩洛克",
};

function localPlayer(): any | null {
  if (!username || !snapshot?.players) return null;
  return snapshot.players.find((p: any) => p.name === username) ?? null;
}

function isDead(): boolean {
  return !!localPlayer()?.dead;
}

function toast(text: string, cls = "") {
  const box = $("toasts");
  while (box.children.length >= 5) box.removeChild(box.firstChild!);
  const t = el("div", `toast ${cls}`.trim(), text);
  box.appendChild(t);
  window.setTimeout(() => { if (t.parentNode === box) box.removeChild(t); }, 3600);
}

function appendChat(m: any) {
  const box = $("chatLog");
  const line = el("div", "chat-line");
  if (m.system) { line.classList.add("sys"); line.textContent = `※ ${m.text}`; }
  else if (m.private) { line.classList.add("whisper"); line.textContent = `[私聊] ${m.from} → 你：${m.text}`; }
  else if (m.channel === "party") { line.classList.add("party"); line.textContent = `[队伍] ${m.from}：${m.text}`; }
  else line.textContent = `${m.from}：${m.text}`;
  box.appendChild(line);
  while (box.children.length > 80) box.removeChild(box.firstChild!);
  box.scrollTop = box.scrollHeight;
}

type FieldPanel = "menu" | "chat" | null;
let fieldPanel: FieldPanel = null;
let resetThumbs = () => {};
function setFieldPanel(panel: FieldPanel) {
  fieldPanel = touchLayout.matches ? panel : null;
  $("hud").dataset.panel = fieldPanel || "";
  if (fieldPanel === "menu") drawMinimap(); else fieldParty.cancelPick();
  $("menuToggle").setAttribute("aria-expanded", String(fieldPanel === "menu"));
  $("chatToggle").setAttribute("aria-expanded", String(fieldPanel === "chat"));
  if (fieldPanel !== "chat" && document.activeElement === $("chatInput")) $("chatInput").blur();
  refreshEnabled();
}
function focusChat() {
  if (touchLayout.matches) setFieldPanel("chat");
  $("chatInput").focus();
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
}
function refreshEnabled() {
  const typing = document.activeElement === $("chatInput");
  // Local-first controls remain live while the socket reconnects. send()
  // already drops packets when closed, and prediction reconciles on welcome.
  const enabled = !!username && !joining && !isDead() && !currentModal && !typing && !fieldPanel;
  if (bridge.enabled && !enabled) resetThumbs();
  bridge.enabled = enabled;
}

let economyStream = "", economySeq = 0;
function send(msg: any) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    if (economyStream && sequenced(msg.t, msg.action)) msg = { ...msg, op: { stream: economyStream, seq: ++economySeq } };
    socket.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

function syncFlags(f: any) {
  flags = { ...defaultFlags(), ...(f || {}) };
  bridge.flags = { ...flags };
  if (bridge.scene) bridge.scene.applyFlags(flags);
}

// The small entry owns account state and the visible launch/retry card.
interface LaunchUI {
  ready(): void;
  connectionFailed(): void;
  signedOut(reason: string, retryLogout?: () => void): void;
}
let launchUI: LaunchUI;
let initialized = false, sceneReady = false, joining = false;
export function startGame(name: string, ui: LaunchUI) {
  launchUI = ui;
  joining = true;
  if (!initialized) {
    bridge.onSceneReady = () => { sceneReady = true; finishJoin(); };
    boot();
    initialized = true;
  }
  enterWorld(name);
}
function finishJoin() {
  if (!joining || !sceneReady || !localPlayer()) return;
  joining = false;
  $("auth").classList.add("hidden");
  $("hud").classList.remove("hidden");
  launchUI.ready();
  refreshEnabled();
}

// ---------- boot ----------
function boot() {
  bridge.send = (msg: any) => { send(msg); };
  const mouseAim = (e: PointerEvent) => {
    if (e.pointerType === "touch" && touchLayout.matches) return;
    bridge.pointer.x = e.clientX; bridge.pointer.y = e.clientY;
    bridge.scene?.useMouseAim();
  };
  window.addEventListener("pointermove", mouseAim, { passive: true });
  window.addEventListener("pointerdown", mouseAim, { passive: true });
  window.addEventListener("pointerdown", () => sfx.unlock(), { once: true });
  window.addEventListener("keydown", () => sfx.unlock(), { once: true });


  new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: "#0c1118",
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [GameScene],
  });

  bindUI();
  window.setInterval(updateCooldowns, 60);
  window.setInterval(updateChatClock, 60 * 1000);


}

function bindUI() {
  fieldParty.bind(); initComfort();
  document.querySelectorAll<HTMLElement>("[data-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.open!;
      if (kind === "logout") { logout(); return; }
      if (currentModal === kind) closeModal(); else openModal(kind);
    });
  });
  $("logoutBtn")?.addEventListener("click", logout);
  $("modalClose").addEventListener("click", closeModal);
  $("modal").addEventListener("pointerdown", (e) => { if (e.target === $("modal")) closeModal(); });
  document.addEventListener("pointerdown", (e) => {
    const b = (e.target as HTMLElement).closest?.(".btn");
    if (b && !(b as HTMLButtonElement).disabled) sfx.play("click");
  });

  const chatInput = $("chatInput") as HTMLInputElement;
  resetThumbs = bindThumbs({
    enabled: () => bridge.enabled,
    move: (x, y, angle) => bridge.scene?.moveThumb(x, y, angle),
    stop: () => bridge.scene?.stopThumb(),
    action: kind => bridge.scene?.queueThumbAction(kind),
  });
  $("menuToggle").onclick = () => setFieldPanel(fieldPanel === "menu" ? null : "menu");
  $("chatToggle").onclick = focusChat;
  $("menuClose").onclick = $("chatClose").onclick = () => setFieldPanel(null);
  touchLayout.addEventListener("change", () => setFieldPanel(null));
  const submitChat = () => {
    const text = chatInput.value.trim();
    if (text) {
      const msg = fieldParty.chatPacket(text);
      if (!msg || !send(msg)) return;
    }
    chatInput.value = "";
    chatInput.blur();
    setFieldPanel(null);
  };
  $("chatSend").onclick = submitChat;
  chatInput.addEventListener("focus", refreshEnabled);
  chatInput.addEventListener("blur", refreshEnabled);
  chatInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") { e.preventDefault(); submitChat(); }
    else if (e.key === "Escape") { chatInput.blur(); setFieldPanel(null); }
  });

  document.querySelectorAll<HTMLElement>("#movePad [data-move]").forEach((btn) => {
    const dir = btn.dataset.move as keyof typeof bridge.pad;
    const set = (on: boolean) => { bridge.pad[dir] = on; btn.classList.toggle("active", on); };
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      set(true);
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(ev, () => set(false));
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  });
  window.addEventListener("blur", () => {
    for (const dir of ["up", "down", "left", "right"] as const) bridge.pad[dir] = false;
    document.querySelectorAll("#movePad [data-move]").forEach((b) => b.classList.remove("active"));
  });

  window.addEventListener("keydown", (e) => {
    if ($("auth").classList.contains("hidden") === false) return;
    const active = document.activeElement as HTMLElement | null;
    const typing = !!active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
    if (e.key === "Escape") {
      if (typing) { active!.blur(); return; }
      if (currentModal) { closeModal(); e.preventDefault(); }
      else if (fieldPanel) { setFieldPanel(null); e.preventDefault(); }
      return;
    }
    if (e.key === "Enter" && !typing && !currentModal && !isDead()) {
      e.preventDefault();
      focusChat();
    }
  });
}

// ---------- auth ----------
async function logout() {
  if (signingOut) return;
  signingOut = true; window.clearTimeout(reconnectTimer);
  if (socket?.readyState === WebSocket.OPEN) socket.close(4004, "主动退出");
  const ctl = new AbortController(), timeout = window.setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch("/api/logout", { method: "POST", signal: ctl.signal });
    if (!r.ok || !(await r.json()).ok) throw Error("logout unconfirmed");
    location.reload();
  } catch {
    showAuth("已离开此页面的游戏连接，账号登出尚未确认。请恢复网络后重试。", () => { void logout(); });
  } finally { clearTimeout(timeout); signingOut = false; }
}

function showAuth(reason: string, retryLogout?: () => void) {
  joining = false;
  username = null;
  setFieldPanel(null);
  connected = false;
  closeModal();
  clearInvites();
  party = null; firstFireball = false; fieldParty.reset(); trade = null; bridge.snapshot = snapshot = null; wasDead = false;
  marketSales = []; arenaBoard = [];
  title = ""; cleared = false;
  $("hud").classList.add("hidden");
  $("auth").classList.remove("hidden");
  $("chatLog").innerHTML = "";
  $("toasts").innerHTML = "";
  $("partyHud").innerHTML = "";
  launchUI.signedOut(reason, retryLogout);
  refreshEnabled();
}

function enterWorld(name: string) {
  username = name;
  bridge.localName = name;
  bridge.scene?.setLocalName(name);
  // 登录表单隐藏后仍可能持有焦点，浏览器会把键盘事件送给输入框而不是游戏
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body) active.blur();
  appendChat({ system: true, text: `欢迎，${name}。按回车聊天，/w 玩家名 内容 私聊，/p 内容 队伍频道。` });
  connect();
}

// ---------- network ----------
function connect() {
  if (!username) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const sock = new WebSocket(`${proto}//${location.host}/ws?practice=1&snap=1`);
  socket = sock; economyStream = ""; economySeq = 0;
  const receiver = new SnapshotReceiver();
  const dialingAt = performance.now();
  let heartbeat = 0, waitingForPong = false, pingAt = 0;
  sock.onopen = () => {
    if (socket !== sock) return;
    connected = true;
    refreshEnabled();
  };
  sock.onerror = () => { /* onclose 处理重连 */ };
  sock.onclose = (event) => {
    window.clearInterval(heartbeat);
    if (socket !== sock) return;
    connected = false; bridge.combatTiming = false;
    refreshEnabled();
    if (!username || signingOut || event.code === 4004) return;
    if (event.code === 4003) { showAuth("登录已失效，请重新登录。"); return; }
    if (event.code === 4001) {
      showAuth("账号已在其他页面打开；如要接管，请重新登录。");
      return;
    }
    if (joining) { launchUI.connectionFailed(); return; }
    toast("与服务器断开连接，正在重连…", "warn");
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(async () => {
      if (!username) return;
      try {
        const r = await fetch("/api/me");
        if (r.status === 401) showAuth("登录已过期，请重新登录。"); else connect();
      } catch { connect(); }
    }, Math.min(30_000, 1800 * 2 ** Math.min(5, reconnectAttempts++)) + Math.random() * 700);
  };
  sock.onmessage = (ev) => {
    if (socket !== sock) return;
    let msg: any;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.t === "pong") {
      if (waitingForPong) combatClock.roundTrip(performance.now() - pingAt);
      waitingForPong = false; return;
    }
    if (msg.t === "welcome") {
      combatClock.reset(); combatClock.roundTrip(performance.now()-dialingAt,true);
      bridge.combatTiming = msg.combatTiming === 1;
    }
    if (msg.t === "welcome" && msg.heartbeat && !heartbeat) {
      heartbeat = window.setInterval(() => {
        if (document.hidden || sock.readyState !== WebSocket.OPEN) { waitingForPong = false; return; }
        if (waitingForPong) { sock.close(4000, "heartbeat timeout"); return; }
        waitingForPong = true; pingAt = performance.now();
        sock.send('{"t":"ping"}'); // exact auto-response pair; does not wake a parked world
      }, 8_000);
    }
    if (msg.t === "s" || msg.t === "sd") {
      const state = receiver.read(msg);
      if (state === NEED_FULL) { if (sock.readyState === WebSocket.OPEN) sock.send('{"t":"snapshotFull"}'); return; }
      if (!state) return;
      msg = state;
    }
    // Both legacy fulls and successfully reconstructed deltas feed the authoritative clock.
    if ((msg.t === "welcome" || msg.t === "s") && Number.isFinite(msg.now))
      combatClock.observe(msg.now,performance.now());
    onMessage(msg);
  };
}

function onMessage(msg: any) {
  switch (msg.t) {
    case "welcome":
      supportsPractice = msg.practiceDuels === true;
      trade = null; clearInvites();
      fieldParty.syncClock(msg.now);
      economyStream = msg.economyStream || "";
      reconnectAttempts = 0;
      bridge.scene?.resetInputSession();
      username = msg.you || msg.name;
      bridge.localName = username;
      bridge.scene?.setLocalName(username);
      connected = true;
      refreshEnabled();
      break;
    case "sync":
      applySync(msg);
      break;
    case "s":
      if (motionDiag.enabled) motionDiag.snapshot();
      // On a slow first paint welcome/snapshot can land before the Phaser scene
      // exists. A parked village deliberately won't send an identical second one.
      bridge.snapshot = snapshot = msg;
      if (msg.flags) syncFlags(msg.flags);
      bridge.scene?.applySnapshot(msg);
      finishJoin();
      updateDeathState();
      updateHud();
      break;
    case "marketList":
      market = Array.isArray(msg.listings) ? msg.listings : [];
      marketSales = Array.isArray(msg.sales) ? msg.sales : [];
      if (currentModal === "market") renderMarket();
      break;
    case "arenaList":
      arenaBoard = Array.isArray(msg.board) ? msg.board : [];
      if (currentModal === "social") renderSocial();
      break;
    case "online":
      online = Array.isArray(msg.players) ? msg.players : [];
      updateHud();
      if (currentModal === "social") renderSocial();
      else if (currentModal === "trade" && !trade) renderTrade();
      break;
    case "chat":
      appendChat(msg);
      break;
    case "toast":
      toast(String(msg.msg ?? ""));
      break;
    case "partyMark": fieldParty.receive(msg); break;
    case "party":
      party = msg.party || null;
      renderParty();
      if (currentModal === "social") renderSocial();
      break;
    case "partyInvite":
      showInvite("partyInvite", `${msg.from} 邀请你组队`, () => send({ t: "party", action: "accept" }), () => send({ t: "party", action: "decline" }));
      break;
    case "tradeRequest":
      showInvite("tradeInvite", `${msg.from} 想与你交易`, () => send({ t: "trade", action: "accept" }), () => send({ t: "trade", action: "decline" }));
      break;
    case "practiceCancel":
      if ($("duelInvite").dataset.practiceRef === String(msg.ref)) {
        $("duelInvite").classList.add("hidden"); $("duelInvite").replaceChildren();
      }
      break;
    case "practiceInvite":
    case "duelInvite": {
      const practice = msg.t === "practiceInvite";
      $("duelInvite").dataset.practiceRef = practice ? String(msg.ref) : "";
      showInvite("duelInvite", `${msg.from} 邀你${practice ? "友好切磋（不计积分／胜负）" : "计分决斗（影响积分／胜负）"}`,
        () => send({ t:"duel", action:practice ? "acceptPractice" : "accept", ref:msg.ref }),
        () => send({ t:"duel", action:"decline", ref:msg.ref }));
      break;
    }
    case "trade":
      trade = msg.trade || null;
      if (currentModal === "trade") renderTrade();
      if (!trade && msg.reason) {
        // 交易结束原因由服务器 toast 另行提示，这里只刷新界面
      }
      break;
    case "flags":
      if (msg.flags) {
        syncFlags(msg.flags);
        updateHud();
      }
      break;
    case "fx": {
      bridge.scene?.playFx(msg);
      if (msg.user === username) {
        if (msg.kind === "cast" && msg.spell === "fireball" && opened.includes("forest1") && !firstFireball) {
          firstFireball = true; updateHud();
        }
        if (msg.kind === "dash") dashReadyAt = Date.now() + 1000;
        if (msg.kind === "cast" || msg.kind === "heal" || msg.kind === "blink" || msg.kind === "chain" || msg.kind === "novaSpell" || msg.kind === "meteor") {
          const inst = inventory.find((i) => i.uid === equipped.spell);
          const sp = inst ? ITEMS[inst.itemId]?.spell : null;
          if (sp) spellReadyAt = Date.now() + sp.cd * 1000;
        }
      }
      break;
    }
    case "respawn":
      bridge.scene?.respawn(msg.x, msg.y);
      break;
    default:
      break;
  }
}

function applySync(msg: any) {
  inventory = Array.isArray(msg.inventory) ? msg.inventory : [];
  equipped = msg.equipped && typeof msg.equipped === "object" ? msg.equipped : {};
  gold = Number(msg.gold) || 0;
  stats = msg.stats || deriveStats(inventory, equipped);
  bridge.walkSpeed = stats.speed;
  bridge.weaponCd = stats.cd ?? 0.5;
  bridge.spellId = inventory.find((i) => i.uid === equipped.spell)?.itemId ?? null;
  bridge.stats = stats;
  if (typeof msg.hp === "number") hp = msg.hp;
  if (typeof msg.mp === "number") mp = msg.mp;
  opened = Array.isArray(msg.opened) ? msg.opened : [];
  bossKills = Number(msg.bossKills) || 0;
  if (Array.isArray(msg.bossClears)) bossClears = msg.bossClears;
  if (Array.isArray(msg.waygates)) waygates = msg.waygates;
  if (typeof msg.title === "string") title = msg.title;
  if (typeof msg.cleared === "boolean") cleared = msg.cleared;
  if (msg.flags) syncFlags(msg.flags);
  if (typeof msg.arenaRating === "number") arenaRating = msg.arenaRating;
  if (typeof msg.arenaWins === "number") arenaWins = msg.arenaWins;
  if (typeof msg.arenaLosses === "number") arenaLosses = msg.arenaLosses;
  if (typeof msg.firstFireball === "boolean") firstFireball = msg.firstFireball;
  bounty = msg.bounty || null;
  if ("party" in msg) { party = msg.party || null; renderParty(); }
  bridge.opened = [...opened];
  bridge.scene?.setOpened(opened);
  renderGearMini();
  updateHud();
  if (currentModal === "inventory") renderInventory();
  else if (currentModal === "trade") renderTrade();
  else if (currentModal === "market") renderMarket();
  else if (currentModal === "social") renderSocial();
  else if (currentModal === "bounty") renderBounty();
  else if (currentModal === "ending") renderEnding();
  if (cleared && username && !localStorage.getItem(`ending:${username}`)) {
    localStorage.setItem(`ending:${username}`, "1");
    openModal("ending");
  }
}

// ---------- HUD ----------
function updateDeathState() {
  const deadNow = isDead();
  if (deadNow === wasDead) return;
  wasDead = deadNow;
  $("deathBanner").classList.toggle("hidden", !deadNow);
  if (deadNow) {
    if (currentModal) closeModal();
    clearInvites();
  }
  refreshEnabled();
}

// Patch changing labels only; replacing text nodes every 20 Hz resets selection and
// creates needless style/accessibility work even when hp, mana, counts and cooldowns are stable.
function setHudText(id:string, value:string) { const n=$(id); if(n.textContent!==value)n.textContent=value; }
function setHudWidth(id:string, value:string) { const n=$(id); if(n.style.width!==value)n.style.width=value; }

function updateHud() {
  const me = localPlayer();
  if (me) { hp = me.hp; mp = me.mp; }
  const maxHp = Math.max(1, stats?.maxHp || me?.maxHp || 80);
  const maxMp = Math.max(1, stats?.maxMp || me?.maxMp || 100);
  const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  const mpPct = Math.max(0, Math.min(100, (mp / maxMp) * 100));
  setHudWidth("hpFill", `${hpPct}%`);
  setHudWidth("mpFill", `${mpPct}%`);
  setHudText("hpText", `${Math.max(0, Math.ceil(hp))} / ${maxHp}`);
  setHudText("mpText", `${Math.max(0, Math.ceil(mp))} / ${maxMp}`);
  setHudText("goldText", `金币 ${gold}`);
  setHudText("onlineText", `在线 ${online.length}`);

  const spInst = inventory.find((i) => i.uid === equipped.spell);
  setHudText("spellName", spInst ? itemName(spInst.itemId) : "未装备法术");

  const BOSS_TYPES = ["boss", "mireboss", "caveboss", "starlord"];
  const boss = (snapshot?.enemies || []).find((e: any) => !e.dead && BOSS_TYPES.includes(e.type) && !!me && inBossArea(e.type, me.x, me.y));
  $("hud").classList.toggle("with-boss", !!boss);
  const bossBar = $("bossBar");
  if (boss) {
    bossBar.classList.remove("hidden");
    const pct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));
    setHudWidth("bossFill", `${pct}%`);
    const bossName = bossBar.querySelector(".boss-name");
    const name = `${ENEMY_NAMES[boss.type] ?? "首领"}　阶段 ${boss.phase ?? 1}`;
    if (bossName && bossName.textContent !== name) bossName.textContent = name;
    setHudText("bossText", `${Math.ceil(boss.hp)} / ${boss.maxHp}`);
  } else {
    bossBar.classList.add("hidden");
  }

  let hint: string, step = 0, brief = "";
  if (!firstFireball && !opened.includes("forest1")) {
    step=1; brief="去村南森林西侧，靠近宝箱点「交互」。"; hint="目标：往南进入迷雾森林，找到西侧宝箱按 E 打开，拿到火球术。";
  } else if (!firstFireball && spInst?.itemId !== "fireball" && inventory.some(i => i.itemId === "fireball")) {
    step=2; brief="菜单 → 背包，给法术槽装备「火球术」。"; hint="练习 2/3：打开背包，在火球术条目点「装备」。";
  } else if (!firstFireball && spInst?.itemId === "fireball") {
    step=3; brief="轻点空地瞄准，点「施法」试一次火球。"; hint="练习 3/3：瞄准空地，施放一次火球（Q / 右键）。";
  }
  else if (!flags.vines) hint = "目标：到东边遗迹入口，用法术烧开藤蔓（Q / 右键）。";
  else if (!bossClears.includes("boss")) hint = "目标：穿过遗迹，在深处击败“遗迹守卫·摩洛克”。";
  else if (!flags.mireGate) hint = "目标：沿村南林道进入腐沼湿地，找到腐沼图腾按 E 转动，退去南部荆棘。";
  else if (!bossClears.includes("mireboss")) hint = "目标：进入腐沼南部的荆棘门，击败“腐沼领主·格鲁姆”。";
  else if (!(flags.seal1 && flags.seal2 && flags.seal3)) hint = "目标：从古树秘境东侧进入龙眠洞窟，按 E 点亮三座符文石柱。";
  else if (!bossClears.includes("caveboss")) hint = "目标：穿过符文门，在龙眠洞窟深处击败“地脉守卫·泰坦”。";
  else if (!flags.starGate) hint = "目标：穿过龙眠洞窟北侧新开启的星门。";
  else if (!(flags.starA && flags.starB && flags.starC)) hint = "目标：沿星桥进入观星台，按 E 点亮三枚星盘机关。";
  else if (!bossClears.includes("starlord")) hint = "目标：穿过星盘结界，在天宫核心击败“星陨守望·阿斯特拉”。";
  else hint = "主线通关！你已成为星陨守望者。可继续挑战竞技场、拍卖行与隐藏宝箱。";
  fieldParty.guide(step, brief);
  if (touchLayout.matches) hint = hint.replace("按 E", "点「交互」").replace("（Q / 右键）", "（点「施法」）");
  if ($("questHint").textContent !== hint) $("questHint").textContent = hint;
  // Snapshots arrive at 20 Hz while moving; a 10 Hz minimap is visually identical and much cheaper on phones.
  const miniNow = performance.now();
  if (miniNow - lastMinimapAt >= 100) { lastMinimapAt = miniNow; drawMinimap(); }
}

const MINI_COLORS: Record<number, string> = {
  [T.Grass]: "#2c5a3c", [T.Dirt]: "#7a5c3e", [T.Stone]: "#5d6470", [T.Water]: "#2b5d8a",
  [T.Tree]: "#17331f", [T.Wall]: "#24272e", [T.Vine]: "#3f8f4f", [T.Crack]: "#5d6470",
  [T.Sand]: "#b99b5f", [T.Flower]: "#3d7349", [T.Thorn]: "#1f4a2c", [T.RuneGate]: "#3f6fa8",
  [T.Void]: "#090c22", [T.StarFloor]: "#8e8bb7", [T.StarGate]: "#c49bff", [T.StarDoor]: "#f0c96a", [T.StarSeal]: "#ffe9a6",
};

let mapGround: HTMLCanvasElement | undefined;
let mapGroundKey = "";
let lastMinimapAt = 0;
function drawMinimap() {
  if (touchLayout.matches && fieldPanel !== "menu") return;
  const cv = document.getElementById("minimapCanvas") as HTMLCanvasElement | null;
  if (!cv) return;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  const s = cv.width / MAP_W;
  ctx.imageSmoothingEnabled = false;
  const key = [cv.width, cv.height, +flags.vines, +flags.boulder, +flags.mireGate, +flags.caveGate, +flags.starGate, +flags.starCore, +flags.starA, +flags.starB, +flags.starC].join(":");
  if (!mapGround || mapGroundKey !== key) {
    mapGround = document.createElement("canvas");
    mapGround.width = cv.width; mapGround.height = cv.height;
    const base = mapGround.getContext("2d")!;
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        let t: number = MAP[ty][tx];
        if (t === T.Vine && flags.vines) t = T.Dirt;
        if (t === T.Crack && flags.boulder) t = T.Stone;
        if (t === T.Thorn && flags.mireGate) t = T.Grass;
        if (t === T.RuneGate && flags.caveGate) t = T.Stone;
        if (t === T.StarGate && flags.starGate) t = T.StarFloor;
        if (t === T.StarDoor && flags.starCore) t = T.StarFloor;
        base.fillStyle = MINI_COLORS[t] ?? "#2c5a3c";
        base.fillRect(Math.floor(tx * s), Math.floor(ty * s), Math.ceil(s), Math.ceil(s));
      }
    }
    mapGroundKey = key;
  }
  ctx.drawImage(mapGround, 0, 0);
  const dot = (wx: number, wy: number, color: string, size = 3, border = "#000") => {
    const x = Math.round((wx / TILE) * s - size / 2);
    const y = Math.round((wy / TILE) * s - size / 2);
    ctx.fillStyle = border;
    ctx.fillRect(x - 1, y - 1, size + 2, size + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, size, size);
  };
  // 神龛、宝箱、封印石柱与图腾
  for (const s of SHRINE_POS_LIST) dot(s.x, s.y, waygates.includes(s.id) ? "#8fd3ff" : "#4a6f8a", 3);
  for (const c of CHEST_POS) if (!opened.includes(c.id)) dot(c.x, c.y, "#ffd166", 3);
  SEALS.forEach((s, i) => {
    dot(SEAL_POS[i].x, SEAL_POS[i].y, flags[s.id] ? "#8fe9ff" : "#586b82", 2);
  });
  for (const s of STAR_SEAL_POS) dot(s.x, s.y, flags[s.id] ? "#ffe08a" : "#6c6790", 3);
  dot(TOTEM_POS.x, TOTEM_POS.y, flags.mireGate ? "#b07cff" : "#d8b4fe", 2);
  // 敌人
  for (const e of snapshot?.enemies || []) {
    if (e.dead) continue;
    if (e.isBoss) dot(e.x, e.y, "#ff4d4d", 4);
    else dot(e.x, e.y, e.elite ? "#ff9f43" : "#e87461", 2, "rgba(0,0,0,0.5)");
  }
  // 玩家
  for (const p of snapshot?.players || []) {
    if (p.dead) continue;
    if (p.name === username) dot(p.x, p.y, "#ffe066", 4, "#000");
    else if (fieldParty.member(p.name)) {
      dot(p.x, p.y, "#9cf4c7", 5, "#213a3a");
      dot(p.x, p.y, "#203e38", 1, "#e5ffe7");
    } else dot(p.x, p.y, "#7fe7ff", 3, "#000");
  }
  fieldParty.draw(ctx, s);
}

function renderGearMini() {
  const box = $("gearMini");
  box.innerHTML = "";
  for (const slot of EQUIP_SLOTS) {
    const inst = inventory.find((i) => i.uid === equipped[slot]);
    const d = el("div", `gm${inst ? "" : " empty"}`);
    d.title = `${SLOT_NAMES[slot]}：${inst ? itemName(inst.itemId) : "空"}`;
    d.appendChild(iconFor(inst?.itemId, 26));
    box.appendChild(d);
  }
}

function updateCooldowns() {
  const now = Date.now();
  const live = bridge.scene?.remainingCooldowns();
  const d = live ? live.dash : Math.max(0, dashReadyAt - now);
  const s = live ? live.spell : Math.max(0, spellReadyAt - now);
  if (touchLayout.matches) {
    const mark = (id: string, ms: number) => {
      const label = ms > 0 ? (ms / 1000).toFixed(1) + "s" : "";
      if ($(id).textContent !== label) $(id).textContent = label;
    };
    mark("touchDash", d); mark("touchSpell", s);
  }
  setHudText("dashCd", d > 0 ? `翻滚 ${(d / 1000).toFixed(1)}s` : "翻滚就绪");
  setHudText("spellCd", s > 0 ? `法术 ${(s / 1000).toFixed(1)}s` : "法术就绪");
  $("dashCd").classList.toggle("cooling", d > 0);
  $("spellCd").classList.toggle("cooling", s > 0);
}

function updateChatClock() {
  if (currentModal === "market") renderMarket();
}

function renderParty() {
  fieldParty.setParty(party);
  const box = $("partyHud");
  box.innerHTML = "";
  if (!party || !Array.isArray(party.members)) return;
  const wrap = el("div", "party-panel");
  wrap.appendChild(el("div", "party-title", `队伍 ${party.members.length}/${party.maxMembers ?? 4}`));
  for (const m of party.members) {
    const row = el("div", "party-member");
    const label = `${m.name}${m.name === username ? "（我）" : ""}${m.name === party.leader ? " ★" : ""}`;
    row.appendChild(el("span", "pname", label));
    const bar = el("div", "bar mini");
    const fill = el("div", "fill");
    fill.style.width = `${Math.max(0, Math.min(100, m.maxHp ? (m.hp / m.maxHp) * 100 : 0))}%`;
    bar.appendChild(fill);
    row.appendChild(bar);
    if (m.rejoinUntil || m.dead) row.appendChild(el("span", "muted", m.rejoinUntil ? "重连中" : "倒下"));
    wrap.appendChild(row);
  }
  box.appendChild(wrap);
}

// ---------- invites ----------
function showInvite(boxId: string, text: string, accept: () => void, decline: () => void) {
  const box = $(boxId);
  box.innerHTML = "";
  box.classList.remove("hidden");
  const span = el("span", "invite-text", text);
  const yes = el("button", "btn small primary", "接受");
  yes.onclick = () => { box.classList.add("hidden"); box.innerHTML = ""; accept(); };
  const no = el("button", "btn small", "拒绝");
  no.onclick = () => { box.classList.add("hidden"); box.innerHTML = ""; decline(); };
  box.append(span, yes, no);
}

function clearInvites() {
  for (const id of ["partyInvite", "tradeInvite", "duelInvite"]) {
    const b = $(id);
    b.classList.add("hidden");
    b.innerHTML = "";
  }
}

// ---------- modal ----------
function openModal(kind: string) {
  if (kind === "trade" && isDead()) return;
  currentModal = kind;
  if (fieldPanel) setFieldPanel(null);
  const modal = $("modal");
  modal.classList.remove("hidden");
  const titles: Record<string, string> = { inventory: "背包与装备", social: "社交", trade: "面对面交易", market: "拍卖行", bounty: "赏金悬赏", travel: "神龛传送", help: "操作说明", ending: "通关纪念" };
  $("modalTitle").textContent = titles[kind] || "";
  refreshEnabled();
  if (kind === "inventory") {
    if (!bagSelectedUid || !inventory.some((i) => i.uid === bagSelectedUid)) bagSelectedUid = inventory[0]?.uid ?? null;
    renderInventory();
  }
  else if (kind === "social") { renderSocial(); send({ t: "social", action: "list" }); }
  else if (kind === "trade") renderTrade();
  else if (kind === "market") { renderMarket(); send({ t: "market", action: "list" }); }
  else if (kind === "bounty") renderBounty();
  else if (kind === "travel") renderTravel();
  else if (kind === "help") renderHelp();
  else if (kind === "ending") renderEnding();
}

function closeModal() {
  currentModal = null;
  bagSelectedUid = null;
  $("modal").classList.add("hidden");
  $("modalBody").innerHTML = "";
  refreshEnabled();
}

function renderTravel() {
  if (currentModal !== "travel") return;
  const body = $("modalBody");
  body.innerHTML = "";
  body.appendChild(el("p", "hint", "传送：在神龛按 E 休息会点亮它并解锁为传送目的地。传送后有 1.5 秒保护；决斗中无法传送。"));
  const list = el("div", "bag-list");
  for (const s of SHRINE_POS_LIST) {
    const unlocked = waygates.includes(s.id);
    const row = el("div", "bag-item");
    const info = el("div", "item-info");
    info.appendChild(el("div", "item-name", s.name));
    info.appendChild(el("div", "item-desc", unlocked ? "已点亮 · 可作为传送目的地" : "尚未点亮：亲自到该神龛按 E 休息"));
    row.appendChild(info);
    const btn = el("button", "btn small", unlocked ? "传送" : "未解锁") as HTMLButtonElement;
    btn.disabled = !unlocked || isDead();
    btn.onclick = () => { if (!connected || isDead() || !unlocked) return; send({ t: "travel", id: s.id }); closeModal(); };
    row.appendChild(btn);
    list.appendChild(row);
  }
  body.appendChild(list);
}

function renderInventory() {
  if (currentModal !== "inventory") return;
  const body = $("modalBody");
  if (bagSelectedUid && !inventory.some((i) => i.uid === bagSelectedUid)) bagSelectedUid = null;
  if (!bagSelectedUid) bagSelectedUid = inventory[0]?.uid ?? null;
  const selected = inventory.find((i) => i.uid === bagSelectedUid) ?? null;
  body.innerHTML = "";
  const st = stats || deriveStats(inventory, equipped);
  const wrap = el("div", "inv-grid");

  // 左列：装备槽 + 属性
  const left = el("section", "inv-col");
  left.appendChild(el("h3", "", "已装备"));
  const slots = el("div", "equip-slots");
  for (const slot of EQUIP_SLOTS) {
    const inst = inventory.find((i) => i.uid === equipped[slot]);
    const def = inst ? ITEMS[inst.itemId] : null;
    const row = el("div", "equip-slot");
    row.appendChild(iconFor(def?.id, 36));
    const info = el("div", "item-info");
    const eqName = el("div", "item-name", `${SLOT_NAMES[slot]}：${def ? instName(inst) : "空"}`);
    const eqQ = qualitySpan(inst?.q);
    if (eqQ) eqName.appendChild(eqQ);
    info.appendChild(eqName);
    const eqDesc = def ? def.desc + (inst?.affixes?.length ? ` ｜ ${inst.affixes.map(affixText).join("、")}` : "") : slot === "spell" ? "未装备法术。宝箱里可以找到火球术、治愈之光、闪现、连锁闪电与霜爆。" : "未装备";
    info.appendChild(el("div", "item-desc", eqDesc));
    row.appendChild(info);
    if (def) {
      const off = el("button", "btn small", "卸下");
      off.onclick = () => send({ t: "equip", uid: null, slot });
      row.appendChild(off);
    }
    slots.appendChild(row);
  }
  left.appendChild(slots);
  left.appendChild(el("h3", "", "当前属性"));
  const stBox = el("div", "stats");
  const statRows: [string, string][] = [
    ["武器伤害", `${st.dmg}${st.projectile === "arrow" ? "（箭矢）" : st.projectile === "bolt" ? "（奥术飞弹）" : ""}`],
    ["攻击间隔", `${st.cd.toFixed(2)} 秒`],
    ["暴击率", `${Math.round((st.crit || 0) * 100)}%`],
    ["攻击距离", st.projectile ? "远程" : `${Math.round(st.range || 0)} 码`],
    ["生命上限", `${st.maxHp}`],
    ["法力上限", `${st.maxMp}`],
    ["减伤", `${Math.round((st.dr || 0) * 100)}%`],
    ["闪避", `${Math.round((st.dodge || 0) * 100)}%`],
    ["吸血", `${Math.round((st.lifesteal || 0) * 100)}%`],
    ["濒死增伤", `${Math.round((st.lowHpBonus || 0) * 100)}%`],
    ["移动速度", `${Math.round(st.speed || 0)}`],
    ["法力回复", `${st.manaRegen}/秒`],
    ["法术强度", `×${(st.spellPower || 1).toFixed(2)}`],
  ];
  for (const [k, v] of statRows) {
    const r = el("div", "stat-row");
    r.append(el("span", "muted", k), el("span", "stat-val", v));
    stBox.appendChild(r);
  }
  if (st.slow && st.slowMs) {
    const r = el("div", "stat-row");
    r.append(el("span", "muted", "命中减速"), el("span", "stat-val", `${Math.round(st.slow * 100)}% · ${(st.slowMs / 1000).toFixed(1)} 秒`));
    stBox.appendChild(r);
  }
  left.appendChild(stBox);
  wrap.appendChild(left);

  // 右列：背包
  const right = el("section", "inv-col");
  right.appendChild(el("h3", "", `背包（${inventory.length} 件）`));
  right.appendChild(el("p", "muted bag-tip", "点击格子选择物品"));
  const grid = el("div", "bag-grid");
  for (const inst of inventory) {
    const def = ITEMS[inst.itemId];
    if (!def) continue;
    const isEquipped = equipped[def.slot] === inst.uid;
    const isSelected = selected?.uid === inst.uid;
    const slotBtn = el("button", `bag-slot q-${inst.q || 0}${isEquipped ? " equipped" : ""}${isSelected ? " selected" : ""}`) as HTMLButtonElement;
    slotBtn.type = "button";
    slotBtn.title = `${instName(inst)} · ${SLOT_NAMES[def.slot]} · ${def.desc}`;
    slotBtn.setAttribute("aria-label", `${instName(inst)}，${SLOT_NAMES[def.slot]}${inst.q ? `，${QUALITY_NAMES[inst.q] ?? ""}` : ""}${isEquipped ? "，已装备" : ""}`);
    slotBtn.setAttribute("aria-pressed", String(isSelected));
    slotBtn.appendChild(iconFor(def.id, 36));
    if (isEquipped) slotBtn.appendChild(el("span", "slot-equipped", "装"));
    if (inst.q) slotBtn.appendChild(el("span", `slot-q q-${inst.q}`, ""));
    if ((inst.plus || 0) > 0) slotBtn.appendChild(el("span", "slot-plus", `+${inst.plus}`));
    slotBtn.onclick = () => { if (bagSelectedUid === inst.uid) return; bagSelectedUid = inst.uid; renderInventory(); };
    grid.appendChild(slotBtn);
  }
  right.appendChild(grid);
  const detail = el("div", "bag-detail");
  if (selected && ITEMS[selected.itemId]) {
    const sdef = ITEMS[selected.itemId];
    const isSelEquipped = equipped[sdef.slot] === selected.uid;
    const head = el("div", "bag-detail-head");
    head.appendChild(iconFor(sdef.id, 32));
    const nm = el("div", "item-name", instName(selected));
    const qs = qualitySpan(selected.q);
    if (qs) nm.appendChild(qs);
    nm.appendChild(el("span", `slot-tag slot-${sdef.slot}`, SLOT_NAMES[sdef.slot]));
    head.appendChild(nm);
    detail.appendChild(head);
    detail.appendChild(el("div", "item-desc", sdef.desc));
    if (selected.affixes?.length) detail.appendChild(el("div", "affix-line", selected.affixes.map(affixText).join(" · ")));
    const actions = el("div", "bag-detail-actions");
    if (sdef.slot !== "spell") {
      const plus = selected.plus || 0;
      const er = el("div", "enhance-row");
      const cost = enhanceCost(selected);
      er.appendChild(el("span", "muted small-text", plus >= MAX_PLUS ? `已强化至 +${MAX_PLUS}` : `强化 +${plus + 1}：${cost} 金币`));
      const eb = el("button", "btn small", "强化") as HTMLButtonElement;
      eb.disabled = plus >= MAX_PLUS || gold < cost;
      eb.title = plus >= MAX_PLUS ? "已达最大强化等级" : `花费 ${cost} 金币提升一阶强化`;
      eb.onclick = () => send({ t: "enhance", uid: selected.uid });
      er.appendChild(eb);
      actions.appendChild(er);
    }
    const btn = el("button", "btn small", isSelEquipped ? "卸下" : "装备");
    btn.onclick = () => isSelEquipped ? send({ t: "equip", uid: null, slot: sdef.slot }) : send({ t: "equip", uid: selected.uid, slot: sdef.slot });
    actions.appendChild(btn);
    detail.appendChild(actions);
  } else {
    detail.appendChild(el("p", "muted", "背包空空如也。"));
  }
  right.appendChild(detail);
  wrap.appendChild(right);
  body.appendChild(wrap);
}

function renderSocial() {
  if (currentModal !== "social") return;
  const body = $("modalBody");
  body.innerHTML = "";
  const others = online.filter((n) => n !== username);
  body.appendChild(el("p", "hint", "同一片大世界。组队最多 5 人；交易需靠近。村外可约计分决斗；友好切磋限竞技场外，不计积分或胜负场，双方须使用新版。"));
  const cols = el("div", "social-cols");

  const onlineCol = el("section", "inv-col");
  onlineCol.appendChild(el("h3", "", `在线玩家（${online.length}）`));
  const list = el("div", "player-list");
  if (!others.length) list.appendChild(el("p", "muted", "暂无其他在线玩家，稍后再看看。"));
  for (const name of others) {
    const row = el("div", "player-row");
    row.appendChild(el("span", "pname", name));
    const btns = el("div", "row-btns");
    const mk = (label: string, fn: () => void) => { const b = el("button", "btn small", label); b.onclick = fn; btns.appendChild(b); };
    mk("组队", () => {
      if (party && party.leader !== username) { toast("只有队长可以邀请", "warn"); return; }
      send({ t: "party", action: "invite", target: name });
    });
    mk("交易", () => send({ t: "trade", action: "request", target: name }));
    mk("计分决斗", () => send({ t: "duel", action: "request", target: name }));
    if (supportsPractice) mk("友好切磋", () => send({ t: "duel", action: "requestPractice", target: name }));
    mk("私聊", () => { closeModal(); const input = $("chatInput") as HTMLInputElement; input.value = `/w ${name} `; focusChat(); });
    row.appendChild(btns);
    list.appendChild(row);
  }
  onlineCol.appendChild(list);
  cols.appendChild(onlineCol);

  const partyCol = el("section", "inv-col");
  partyCol.appendChild(el("h3", "", "我的队伍"));
  if (party && Array.isArray(party.members)) {
    partyCol.appendChild(el("p", "muted", `队长：${party.leader} · 成员 ${party.members.length}/${party.maxMembers ?? 4}`));
    const plist = el("div", "player-list");
    for (const m of party.members) {
      const row = el("div", "player-row");
      row.appendChild(el("span", "pname", m.name));
      row.appendChild(el("span", "muted", m.rejoinUntil ? "重连中（暂留队位）" : m.dead ? "倒下" : `${m.hp}/${m.maxHp}`));
      plist.appendChild(row);
    }
    partyCol.appendChild(plist);
    const leave = el("button", "btn small", "离开队伍");
    leave.onclick = () => send({ t: "party", action: "leave" });
    partyCol.appendChild(leave);
  } else {
    partyCol.appendChild(el("p", "muted", "你还没有队伍。点击在线玩家旁的“组队”发出邀请。"));
  }
  cols.appendChild(partyCol);
  body.appendChild(cols);

  body.appendChild(el("h3", "", "竞技场积分排行榜"));
  body.appendChild(el("p", "hint", `计分决斗和竞技场击杀结算积分；友好切磋不改变积分与胜负场。我的积分：${arenaRating}（${arenaWins} 胜 / ${arenaLosses} 负）`));
  const boardList = el("div", "player-list");
  if (!arenaBoard.length) boardList.appendChild(el("p", "muted", "还没有积分记录。"));
  arenaBoard.forEach((r: any, i: number) => {
    const row = el("div", "player-row" + (r?.name === username ? " me" : ""));
    row.appendChild(el("span", "pname", `#${i + 1} ${r?.name ?? "?"}`));
    row.appendChild(el("span", "muted", `积分 ${Number(r?.rating) || 0} · ${Number(r?.wins) || 0} 胜 ${Number(r?.losses) || 0} 负`));
    boardList.appendChild(row);
  });
  body.appendChild(boardList);
}

function renderTrade() {
  if (currentModal !== "trade") return;
  const body = $("modalBody");
  body.innerHTML = "";
  if (!trade) {
    body.appendChild(el("p", "hint", "面对面交易：需要靠近对方（同一屏幕），双方各放入物品和金币，双方都确认后才会成交。"));
    const list = el("div", "player-list");
    const others = online.filter((n) => n !== username);
    if (!others.length) list.appendChild(el("p", "muted", "暂无其他在线玩家。"));
    for (const name of others) {
      const row = el("div", "player-row");
      row.appendChild(el("span", "pname", name));
      const btn = el("button", "btn small", "请求交易");
      btn.onclick = () => send({ t: "trade", action: "request", target: name });
      row.appendChild(btn);
      list.appendChild(row);
    }
    body.appendChild(list);
    body.appendChild(el("p", "muted", "收到请求后在上方横幅点击“接受”即可开始。"));
    return;
  }
  const t = trade;
  const top = el("div", "trade-top");
  top.appendChild(el("span", "hint", `交易对象：${t.other}`));
  const cancel = el("button", "btn small danger", "取消交易");
  cancel.onclick = () => send({ t: "trade", action: "cancel", tradeId: t.id, revision: t.revision });
  top.appendChild(cancel);
  body.appendChild(top);

  const cols = el("div", "trade-cols");
  const mine = el("section", "trade-col");
  mine.appendChild(el("h3", "", "我要给出"));
  const myGoldInput = el("input", "input");
  myGoldInput.type = "number"; myGoldInput.min = "0"; myGoldInput.max = String(gold);
  myGoldInput.value = String(t.myGold ?? 0); myGoldInput.placeholder = "金币";

  const myList = el("div", "trade-items");
  if (!t.myItems.length) myList.appendChild(el("p", "muted", "（暂未放入物品）"));
  for (const uid of t.myItems) {
    const inst = inventory.find((i) => i.uid === uid);
    if (!inst) continue;
    const row = el("div", "trade-item");
    row.append(iconFor(inst.itemId, 26), el("span", "", instName(inst)));
    const rm = el("button", "btn small", "移除");
    rm.onclick = () => {
      const g = Math.max(0, Math.floor(Number(myGoldInput.value) || 0));
      send({ t: "trade", action: "offer", tradeId: t.id, revision: t.revision, items: t.myItems.filter((x: string) => x !== uid), gold: g });
    };
    row.appendChild(rm);
    myList.appendChild(row);
  }
  mine.appendChild(myList);

  const goldRow = el("div", "row trade-gold");
  goldRow.appendChild(el("span", "muted", `金币（持有 ${gold}）`));
  goldRow.appendChild(myGoldInput);
  const up = el("button", "btn small", "更新报价");
  up.onclick = () => {
    const g = Math.max(0, Math.floor(Number(myGoldInput.value) || 0));
    if (g > gold) { toast("金币不足", "warn"); return; }
    send({ t: "trade", action: "offer", tradeId: t.id, revision: t.revision, items: t.myItems, gold: g });
  };
  goldRow.appendChild(up);
  mine.appendChild(goldRow);

  mine.appendChild(el("h3", "", "背包（未装备物品可加入）"));
  const bag = el("div", "trade-items");
  const candidates = inventory.filter((i) => !Object.values(equipped).includes(i.uid) && !t.myItems.includes(i.uid));
  if (!candidates.length) bag.appendChild(el("p", "muted", "没有可加入的物品。"));
  for (const inst of candidates) {
    const row = el("div", "trade-item");
    row.append(iconFor(inst.itemId, 26), el("span", "", instName(inst)));
    const add = el("button", "btn small", "加入");
    add.onclick = () => {
      const g = Math.max(0, Math.floor(Number(myGoldInput.value) || 0));
      if (g > gold) { toast("金币不足", "warn"); return; }
      send({ t: "trade", action: "offer", tradeId: t.id, revision: t.revision, items: [...t.myItems, inst.uid], gold: g });
    };
    row.appendChild(add);
    bag.appendChild(row);
  }
  mine.appendChild(bag);
  cols.appendChild(mine);

  const theirs = el("section", "trade-col");
  theirs.appendChild(el("h3", "", `${t.other} 给出`));
  const theirList = el("div", "trade-items");
  const goods: any[] = Array.isArray(t.theirGoods) ? t.theirGoods : [];
  if (!goods.length && !t.theirGold) theirList.appendChild(el("p", "muted", "（对方暂未放入物品）"));
  for (const g of goods) {
    const row = el("div", "trade-item");
    row.append(iconFor(g.itemId, 26), el("span", "", g.name || "未知物品"));
    theirList.appendChild(row);
  }
  theirs.appendChild(theirList);
  theirs.appendChild(el("p", "trade-gold-view", `金币：${t.theirGold ?? 0}`));
  theirs.appendChild(el("p", `confirm-tag${t.theirConfirm ? " ok" : ""}`, t.theirConfirm ? "对方已确认 ✓" : "对方尚未确认"));
  theirs.appendChild(el("p", `confirm-tag${t.myConfirm ? " ok" : ""}`, t.myConfirm ? "我已确认 ✓" : "我尚未确认"));
  if (t.myConfirm) {
    const wait = el("button", "btn small", "等待对方确认…") as HTMLButtonElement;
    wait.disabled = true;
    theirs.appendChild(wait);
  } else {
    const ok = el("button", "btn primary", "锁定并确认交易");
    ok.onclick = () => send({ t: "trade", action: "confirm", tradeId: t.id, revision: t.revision });
    theirs.appendChild(ok);
  }
  theirs.appendChild(el("p", "muted", "修改报价会取消双方确认。对方确认前请核对物品与金币。"));
  cols.appendChild(theirs);
  body.appendChild(cols);
}

function renderMarket() {
  if (currentModal !== "market") return;
  const body = $("modalBody");
  body.innerHTML = "";
  body.appendChild(el("p", "hint", `全服拍卖行 · 我的金币：${gold} · 上架 48 小时，成交扣 5% 手续费，未售出自动退回背包。`));

  const sell = el("div", "sell-row");
  const sel = el("select", "input");
  const sellable = inventory.filter((i) => !Object.values(equipped).includes(i.uid));
  if (!sellable.length) {
    const o = el("option", "", "（没有可出售的未装备物品）");
    o.value = "";
    sel.appendChild(o);
  } else {
    for (const inst of sellable) {
      const o = el("option", "", `${instName(inst)}${inst.q ? `（${QUALITY_NAMES[inst.q]}）` : ""}（${SLOT_NAMES[ITEMS[inst.itemId]?.slot || "weapon"]}）`);
      o.value = inst.uid;
      sel.appendChild(o);
    }
  }
  const price = el("input", "input");
  price.type = "number"; price.min = "1"; price.max = "999999"; price.placeholder = "价格（金币）";
  const sellBtn = el("button", "btn small primary", "上架出售");
  sellBtn.onclick = () => {
    const uid = sel.value;
    if (!uid) { toast("没有可上架的物品", "warn"); return; }
    const p = Math.floor(Number(price.value));
    if (!Number.isFinite(p) || p < 1 || p > 999999) { toast("价格需在 1 到 999999 金币之间", "warn"); return; }
    send({ t: "market", action: "sell", uid, price: p });
  };
  sell.append(sel, price, sellBtn);
  body.appendChild(sell);

  body.appendChild(el("h3", "", `在售物品（${market.length}）`));
  const list = el("div", "market-list");
  if (!market.length) list.appendChild(el("p", "muted", "拍卖行暂时没有在售物品。"));
  for (const l of market) {
    if (!l || typeof l !== "object") continue;
    const def = ITEMS[l.itemId];
    const row = el("div", "market-row");
    row.appendChild(iconFor(def ? l.itemId : null, 32));
    const info = el("div", "item-info");
    const ln = el("div", "item-name");
    ln.append(el("span", "", def ? `${def.name}${l.plus ? ` +${l.plus}` : ""}` : "未知道具"));
    const lq = qualitySpan(l.q);
    if (lq) ln.appendChild(lq);
    info.appendChild(ln);
    info.appendChild(el("div", "item-desc", `卖家：${l.seller}`));
    if (Array.isArray(l.affixes) && l.affixes.length) info.appendChild(el("div", "affix-line", l.affixes.map(affixText).join(" · ")));
    row.appendChild(info);
    const rightBox = el("div", "market-right");
    rightBox.appendChild(el("div", "price-tag", `${l.price} 金币`));
    const left = Math.max(0, Number(l.expiresAt) - Date.now());
    const hrs = Math.floor(left / 3600000), mins = Math.floor((left % 3600000) / 60000);
    rightBox.appendChild(el("div", "muted small-text", `剩余 ${hrs} 小时 ${mins} 分`));
    const btn = el("button", "btn small", l.seller === username ? "下架" : "购买");
    if (l.seller !== username && gold < Number(l.price)) btn.disabled = true;
    btn.onclick = () => {
      if (l.seller === username) send({ t: "market", action: "cancel", id: l.id });
      else send({ t: "market", action: "buy", id: l.id });
    };
    rightBox.appendChild(btn);
    row.appendChild(rightBox);
    list.appendChild(row);
  }
  body.appendChild(list);

  body.appendChild(el("h3", "", `最近成交（${marketSales.length}）`));
  const salesList = el("div", "market-list");
  if (!marketSales.length) salesList.appendChild(el("p", "muted", "还没有成交记录。"));
  for (const s of marketSales) {
    if (!s || typeof s !== "object") continue;
    const def = ITEMS[s.itemId];
    const row = el("div", "market-row");
    row.appendChild(iconFor(def ? s.itemId : null, 28));
    const info = el("div", "item-info");
    const sn = el("div", "item-name");
    sn.append(el("span", "", def ? `${def.name}${s.plus ? ` +${s.plus}` : ""}` : "未知道具"));
    const sq = qualitySpan(Number(s.q) || 0);
    if (sq) sn.appendChild(sq);
    info.appendChild(sn);
    info.appendChild(el("div", "item-desc", `${s.seller} → ${s.buyer}`));
    const when = new Date(Number(s.at) || 0);
    const stamp = `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
    info.appendChild(el("div", "muted small-text", `${stamp} 成交`));
    row.appendChild(info);
    const rb = el("div", "market-right");
    rb.appendChild(el("div", "price-tag", `${s.price} 金币`));
    rb.appendChild(el("div", "muted small-text", `卖家到账 ${s.income}`));
    row.appendChild(rb);
    salesList.appendChild(row);
  }
  body.appendChild(salesList);
}

function renderBounty() {
  if (currentModal !== "bounty") return;
  const body = $("modalBody");
  body.innerHTML = "";
  body.appendChild(el("p", "hint", "悬赏只计最后击杀者，或最近 30 秒造成过伤害且仍在线的参与者。仅在线组队可以共享怪物奖励，但不自动推进悬赏。完成后领取金币并刷新下一份。"));
  if (!bounty) {
    body.appendChild(el("p", "muted", "正在获取悬赏信息……"));
    return;
  }
  const b = bounty;
  const label = ENEMY_NAMES[b.type] || BOUNTY_NAMES[b.type] || b.type;
  const need = Math.max(1, Number(b.need) || 1);
  const have = Math.min(need, Math.max(0, Number(b.have) || 0));
  const card = el("section", "bounty-card");
  card.appendChild(el("h3", "", `悬赏 #${Number(b.index) + 1} · 讨伐 ${label}`));
  card.appendChild(el("p", "", `进度：${have} / ${need}`));
  const bar = el("div", "bounty-bar");
  const fill = el("div", "bounty-fill");
  fill.style.width = `${Math.round((have / need) * 100)}%`;
  bar.appendChild(fill);
  card.appendChild(bar);
  card.appendChild(el("p", "bounty-reward", `赏金：${b.gold} 金币`));
  const done = have >= need;
  const btn = el("button", "btn primary", done ? `领取 ${b.gold} 金币` : "尚未完成") as HTMLButtonElement;
  btn.disabled = !done;
  btn.onclick = () => send({ t: "bounty", action: "claim" });
  card.appendChild(btn);
  body.appendChild(card);
}

function renderHelp() {
  const body = $("modalBody");
  body.innerHTML = `
  <div class="help">
    <div id="comfortPanel"></div>
    <h3>行走诊断</h3>
    <button class="btn" id="motionDiagToggle" aria-pressed="${motionDiag.enabled}">${motionDiag.enabled ? "关闭" : "开启"}本机诊断</button>
    <p class="hint">仅在本机显示最近五秒的帧率、长帧及世界更新间隔，不上传数据。请在持续走路时观察；站着不动时服务器可能不发更新，间隔不是网络延迟。</p>
    <h3>操作</h3>
    <p class="hint">触屏：左手拖动摇杆移动并转向，右手点攻击、施法、翻滚或交互；也可轻点场地单独瞄准。菜单内可查看地图、目标并进入各功能。</p>
    <ul>
      <li><b>WASD / 方向键</b> 移动，或按住画面右下方的方向按钮；<b>鼠标位置</b> 决定朝向，脚下小亮点的方向就是瞄准方向。</li>
      <li><b>鼠标左键 / J</b> 普通攻击（消耗武器攻击间隔，可暴击）。</li>
      <li><b>Q / 鼠标右键</b> 施放已装备的法术（消耗法力，有冷却）。</li>
      <li><b>空格</b> 翻滚冲刺，短暂无敌，冷却 1 秒。</li>
      <li><b>E</b> 交互：打开宝箱、在神龛休息、点亮符文石柱、转动图腾。靠近时会有提示。</li>
      <li>右上角<b>小地图</b>显示宝箱、神龛、敌人、Boss 与队友的位置。</li>
      <li><b>回车</b> 聊天；<code>/w 玩家名 内容</code> 私聊；<code>/p 内容</code> 队伍频道。</li>
    </ul>
    <h3>世界规则</h3>
    <ul>
      <li>所有玩家在同一片大世界。晨风村是安全区（不会受伤）。</li>
      <li>神龛按 E 可回满生命/法力并设为存档点、点亮传送目的地；左下“传送”面板可在已点亮的神龛间传送。死亡后约 2 秒在存档点复活，<b>不掉落装备与金币</b>。</li>
      <li>宝箱奖励每位玩家独立一份；Boss 全服共享血量，附近人数越多血量越高。最近 30 秒造成过伤害且仍在线者、最后击杀者，以及他们在线的队友都能拿到 Boss 奖励；不看最后一击独占，也不要求全队都在首领房。普通怪金币与精英掉落沿用同一成员范围；首箱不共享。</li>
      <li>部分野怪是带词缀的精英：<b>狂暴</b>（残血后加速且伤害提高）、<b>壁垒</b>（青色护盾，脱战后恢复）、<b>唤群</b>（周期召唤小狼）。击败精英会掉落高级装备。</li>
      <li>遗迹弓手会远程放箭，注意走位或贴近；Boss 房间内的 <b>遗迹守卫·摩洛克</b> 分三阶段：二阶段起释放环形弹幕与扇形吐息，三阶段还会召唤援军。</li>
      <li>Boss 技能前地面会出现<b>圆形＋叉号（重击），或扇形＋箭头（吐息）</b>，内圈由外向中心收缩，提示即将命中；以技能倒计时结束为准；及时走出范围或用翻滚的无敌帧躲避。</li>
      <li>宝箱与精英掉落的装备带<b>品质与随机词条</b>（精良/稀有/史诗），同一件装备可以有不同词条；装备可在背包消耗金币<b>强化</b>，最高 +5。法术不会重复获得，重复法术转为 50 金币。</li>
      <li>新法术：<b>连锁闪电</b>在多个敌人之间弹射，<b>霜爆</b>范围伤害并减速；<b>寒霜法杖</b>普攻自带减速。<b>风暴长弓</b>与遗迹弓手一样发射箭矢，伤害受距离影响。</li>
      <li><b>悬赏</b>：点击左下“悬赏”查看当前目标，击败指定怪物推进进度（最后击杀者或近 30 秒造成过伤害且在线者才计数；仅在线组队不会推进悬赏），完成后领取金币并刷新下一份悬赏。</li>
    </ul>
    <h3>推荐冒险路线</h3>
    <ol>
      <li>出村往南到迷雾森林西侧开宝箱，拿到 <b>火球术</b>，在背包装备到“法术”槽。</li>
      <li>往东到遗迹入口，对准藤蔓按 Q 或右键施放火球，藤蔓会永久烧毁（全服生效）。</li>
      <li>往东南深入森林，击败 <b>森林巨魔</b> 可获得 <b>裂岩巨剑</b> 等装备；用巨剑攻击古树秘境入口的裂纹巨岩，可打开 <b>古树秘境</b> 宝箱（影纹斗篷、治愈之光）。</li>
      <li>穿过遗迹通道，在竞技场南侧的遗迹大厅击败 <b>遗迹守卫·摩洛克</b>，获得 <b>炎心法杖、骑士板甲、狂战之戒</b>。</li>
      <li><b>腐沼湿地</b>：沿村南林道直行到湿地入口，按 E 转动 <b>腐沼图腾</b> 退去南部荆棘；南半部有 <b>腐沼宝箱</b> 与首领 <b>腐沼领主·格鲁姆</b>（首杀奖励寒霜法杖、秘法长袍、霜爆）。</li>
      <li><b>龙眠洞窟</b>：从古树秘境东侧的石路进入，点亮三座 <b>符文石柱</b> 开启符文门；南半部有龙眠宝箱与首领 <b>地脉守卫·泰坦</b>（首杀奖励连锁闪电、龙鳞甲、饮血者）。</li>
      <li><b>星陨天宫</b>：击败地脉守卫后，龙眠洞窟北侧的 <b>星门</b> 解封。穿过星桥抵达观星台，按 E 点亮三枚 <b>星盘机关</b> 打开核心结界，在天宫核心挑战最终首领 <b>星陨守望·阿斯特拉</b>（陨星落点、星柱冲击与星辉弹幕）。首杀奖励星陨之刃、星织法袍、星界之眼、陨星术，并解锁称号 <b>星陨守望者</b>；观星台深处还藏有星陨宝箱。</li>
      <li>各首领都有 <b>首杀奖励</b>，重复击杀也有金币与随机精良装备；每个新区域入口附近都有可点亮的 <b>神龛</b>与传送。</li>
      <li>装备可随时在背包切换，4 个槽位：武器、护甲、饰品、法术。</li>
    </ul>
    <h3>社交</h3>
    <ul>
      <li><b>组队</b>：社交面板邀请在线玩家，最多 5 人，队伍共享 Boss 奖励（在线队友）；组队击败精英时，每多一名在线队员，所有在线队员额外获得 +20% 金币（最多 +60%）。</li>
      <li><b>交易</b>：需要靠近对方（同屏），双方放入物品与金币并各自确认后成交；修改报价会取消确认。</li>
      <li><b>拍卖行</b>：全服寄售，48 小时有效，成交扣 5% 手续费，可随时下架收回；面板下方可查看最近 20 条成交记录（买家、卖家、价格与卖家到账）。</li>
      <li><b>决斗</b>：村外或竞技场向玩家发起，接受后即可互相造成伤害，死亡不会掉落装备；友好切磋须在竞技场外明确接受，不记积分及胜负场；前往竞技场会中止切磋，进入安全区会中止两种对战。</li>
      <li><b>竞技场积分</b>：计分决斗中击败对手，或在竞技场击败其他玩家，按 Elo 规则（初始 1000 分）结算积分并计入「社交」面板的排行榜。</li>
    </ul>
  </div>`;
  bindComfort($("comfortPanel"));
  $("motionDiagToggle").onclick = () => { motionDiag.set(!motionDiag.enabled); renderHelp(); };
}

function renderEnding() {
  if (currentModal !== "ending") return;
  const body = $("modalBody");
  body.innerHTML = "";
  const card = el("div", "ending");
  card.appendChild(el("div", "ending-crest", "✦"));
  card.appendChild(el("div", "ending-kicker", "主线通关 · 星陨天宫"));
  card.appendChild(el("h2", "ending-title", "星陨守望者"));
  card.appendChild(el("p", "ending-lead", "你点亮三枚星盘，穿过星盘结界，在观星台之巅击败了星陨守望·阿斯特拉。陨星之潮退去，边境的夜空重新亮起。"));
  if (title && title !== "星陨守望者") card.appendChild(el("p", "ending-sub", `获得称号：${title}`));
  const grid = el("div", "ending-stats");
  const stat = (label: string, value: string, accent = "") => {
    const item = el("div", `ending-stat${accent ? " " + accent : ""}`);
    item.appendChild(el("span", "ending-stat-label", label));
    item.appendChild(el("strong", "", value));
    grid.appendChild(item);
  };
  stat("当前称号", title || "星陨守望者", "gold");
  stat("击败首领", `${bossClears.length} / 4`);
  stat("竞技积分", String(arenaRating));
  stat("金币", String(gold));
  card.appendChild(grid);
  card.appendChild(el("p", "ending-note", "冒险仍在继续：星陨宝箱、竞技场排行、拍卖行与随机词条装备都还在等你。"));
  const row = el("div", "ending-actions");
  const btn = el("button", "btn primary", "继续冒险") as HTMLButtonElement;
  btn.id = "endingContinue";
  btn.onclick = () => { closeModal(); refreshEnabled(); };
  row.appendChild(btn);
  card.appendChild(row);
  body.appendChild(card);
}
