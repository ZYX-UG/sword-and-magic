import { sequenced, type EconomyOp } from "../shared/economy-command";
import { lane, MessageBudget } from "./socket-policy";
import { SnapshotStream } from "./snapshot-stream";
import { PositionHistory, clampLag } from "../shared/lag-comp";
import { parseTargetRewinds } from "../shared/target-rewind";
import { assistMeleeAim, knockbackImpulse, meleeHitTest } from "../shared/combat-assist";
import { DurableObject } from "cloudflare:workers";
import { neutral, mask, TICK_MS, MOVE_LEASE_MS, STILL_MS, SAVE_MS, WATCHDOG_MS } from "../shared/cadence";
import {
  MAP, MAP_W, MAP_H, TILE, T, SPAWN_POS, SHRINE_POS, CHEST_POS, ENEMY_SPAWNS,
  VINE_TILES, CRACK_TILE, canStand, isSolidAt, tileAt, inVillage, inArena, inBossRoom, inBossArea,
  SHRINES, SHRINE_POS_LIST, SEALS, SEAL_POS, STAR_SEALS, STAR_SEAL_POS, STAR_GATE_TILE, STAR_DOOR_ROW,
  TOTEM_POS, MIRE_GATE, CAVE_GATE, WorldFlags,
  type EnemyType, type Affix,
} from "../shared/map";
import {
  ITEMS, ItemInstance, Equipment, EquipSlot, DerivedStats, deriveStats, STARTER_ITEMS, itemName, ItemDef,
  QUALITY_NAMES, MAX_PLUS, affixText, rollQuality, rollAffixes, enhanceCost,
  CHEST_LOOT, ELITE_POOLS, BOSS_REPEAT_POOL,
} from "../shared/items";

interface BountyState {
  index: number;
  type: string;
  need: number;
  have: number;
  gold: number;
}

const BOUNTY_CYCLE: { type: string; need: number; gold: number }[] = [
  { type: "slime", need: 4, gold: 35 },
  { type: "wolf", need: 3, gold: 50 },
  { type: "skeleton", need: 3, gold: 60 },
  { type: "archer", need: 2, gold: 70 },
  { type: "troll", need: 1, gold: 100 },
  { type: "boss", need: 1, gold: 180 },
];

function makeBounty(index: number): BountyState {
  const def = BOUNTY_CYCLE[((index % BOUNTY_CYCLE.length) + BOUNTY_CYCLE.length) % BOUNTY_CYCLE.length];
  return { index: index % BOUNTY_CYCLE.length, type: def.type, need: def.need, have: 0, gold: def.gold };
}

interface CombatSave {
  riskAt?: number;
  hp: number; mp: number; dead: boolean; respawnAt: number;
  nextAttack: number; nextSpell: number; nextDash: number; invulnUntil: number; nextPartyMark: number;
}
interface HeldSeat { name: string; hash: string; until: number }
interface PartySave { id: string; leader: string; seats: HeldSeat[] }
const REJOIN_MS = 30_000;
interface PlayerData {
  combat?: CombatSave;
  x: number;
  y: number;
  inventory: ItemInstance[];
  equipped: Equipment;
  gold: number;
  opened: string[];
  checkpoint: { x: number; y: number };
  bossKills: number;
  bossClears: string[];
  waygates: string[];
  bounty?: BountyState;
  firstFireball?: boolean; // private, personal onboarding milestone
  economyMark?: EconomyOp;
  arenaRating: number;
  arenaWins: number;
  arenaLosses: number;
  title?: string;
  cleared?: boolean;
}

interface P extends PlayerData {
  lastRisk?: number;
  name: string;
  hp: number;
  mp: number;
  stats: DerivedStats;
  dead: boolean;
  respawnAt: number;
  invulnUntil: number;
  nextAttack: number;
  nextSpell: number;
  nextDash: number;
  dashUntil: number;
  dashX: number;
  dashY: number;
  aim: number;
  keys: { up: boolean; down: boolean; left: boolean; right: boolean };
  inputUntil: number;
  moveQ?: number;
  moveAt?: number;
  nextPartyMark?: number;
  duelWith: string | null;
  practiceWith?: string; // ephemeral, mutual, never stored
  tradeId: string | null;
  partyId: string | null;
}

interface EnemyDef {
  name: string;
  maxHp: number;
  speed: number;
  dmg: number;
  range: number;
  cd: number;
  aggro: number;
  leash: number;
  respawn: number;
  gold: [number, number];
  radius: number;
  ranged?: boolean;
  projectile?: Projectile["kind"];
  isBoss?: boolean;
  kit?: "moloch" | "mire" | "cave" | "star";
  summonType?: EnemyType;
}

const ENEMY_DEFS: Record<string, EnemyDef> = {
  slime: { name: "森林史莱姆", maxHp: 34, speed: 70, dmg: 8, range: 28, cd: 1.4, aggro: 170, leash: 260, respawn: 12, gold: [3, 7], radius: 11 },
  wolf: { name: "森林狼", maxHp: 46, speed: 118, dmg: 10, range: 30, cd: 1.05, aggro: 230, leash: 320, respawn: 14, gold: [5, 9], radius: 12, summonType: "wolf" },
  skeleton: { name: "遗迹骷髅兵", maxHp: 58, speed: 88, dmg: 12, range: 36, cd: 1.2, aggro: 210, leash: 300, respawn: 16, gold: [6, 11], radius: 12 },
  archer: { name: "遗迹弓手", maxHp: 50, speed: 72, dmg: 13, range: 215, cd: 1.75, aggro: 290, leash: 340, respawn: 16, gold: [7, 12], radius: 12, ranged: true },
  troll: { name: "森林巨魔", maxHp: 260, speed: 64, dmg: 22, range: 46, cd: 1.9, aggro: 230, leash: 360, respawn: 45, gold: [35, 50], radius: 17 },
  boss: { name: "遗迹守卫·摩洛克", maxHp: 900, speed: 78, dmg: 26, range: 60, cd: 1.7, aggro: 420, leash: 420, respawn: 180, gold: [50, 80], radius: 22, isBoss: true, kit: "moloch" },
  miretoad: { name: "沼泽蟾蜍", maxHp: 92, speed: 68, dmg: 13, range: 225, cd: 1.9, aggro: 260, leash: 340, respawn: 20, gold: [9, 13], radius: 14, ranged: true, projectile: "orb", summonType: "miretoad" },
  wisp: { name: "磷火", maxHp: 64, speed: 96, dmg: 12, range: 260, cd: 1.7, aggro: 290, leash: 340, respawn: 17, gold: [8, 12], radius: 12, ranged: true, projectile: "bolt", summonType: "wisp" },
  mireboss: { name: "腐沼领主·格鲁姆", maxHp: 1150, speed: 74, dmg: 22, range: 64, cd: 1.6, aggro: 420, leash: 430, respawn: 240, gold: [60, 90], radius: 26, isBoss: true, kit: "mire", summonType: "wisp" },
  bat: { name: "洞穴蝠", maxHp: 62, speed: 168, dmg: 11, range: 30, cd: 1.0, aggro: 240, leash: 320, respawn: 15, gold: [6, 10], radius: 11, summonType: "bat" },
  golem: { name: "符文魔像", maxHp: 150, speed: 62, dmg: 19, range: 40, cd: 1.8, aggro: 230, leash: 300, respawn: 28, gold: [14, 20], radius: 16, summonType: "golem" },
  caveboss: { name: "地脉守卫·泰坦", maxHp: 1450, speed: 82, dmg: 24, range: 66, cd: 1.65, aggro: 440, leash: 450, respawn: 300, gold: [80, 110], radius: 28, isBoss: true, kit: "cave", summonType: "golem" },
  comet: { name: "星陨兽", maxHp: 120, speed: 104, dmg: 16, range: 54, cd: 1.3, aggro: 270, leash: 300, respawn: 24, gold: [13, 20], radius: 14, summonType: "comet" },
  stararcher: { name: "星辉弓灵", maxHp: 96, speed: 70, dmg: 15, range: 250, cd: 1.65, aggro: 300, leash: 340, respawn: 24, gold: [13, 20], radius: 13, ranged: true, projectile: "arrow", summonType: "stararcher" },
  voidpriest: { name: "虚空祭司", maxHp: 132, speed: 64, dmg: 14, range: 260, cd: 1.8, aggro: 300, leash: 340, respawn: 26, gold: [14, 22], radius: 14, ranged: true, projectile: "bolt", summonType: "voidpriest" },
  starlord: { name: "星陨守望·阿斯特拉", maxHp: 2200, speed: 88, dmg: 28, range: 72, cd: 1.5, aggro: 520, leash: 500, respawn: 420, gold: [140, 180], radius: 30, isBoss: true, kit: "star", summonType: "comet" },
};

const AFFIX_NAMES: Record<Affix, string> = { berserk: "狂暴", shield: "壁垒", summoner: "唤群" };

const BOSS_KITS: Record<string, { phases: [string, string]; adds: [EnemyType, EnemyType] }> = {
  moloch: { phases: ["熔火核心", "终焉姿态"], adds: ["skeleton", "skeleton"] },
  mire: { phases: ["毒沼沸腾", "万蟾朝宗"], adds: ["miretoad", "wisp"] },
  cave: { phases: ["大地震颤", "地脉崩裂"], adds: ["bat", "golem"] },
  star: { phases: ["星轨轮转", "陨星天倾"], adds: ["comet", "stararcher"] },
};

function defaultFlags(): WorldFlags {
  return {
    vines: false, boulder: false, mireGate: false, seal1: false, seal2: false, seal3: false, caveGate: false,
    starGate: false, starA: false, starB: false, starC: false, starCore: false,
  };
}

function enemyLabel(e: { type: string; affix: Affix | null; summonedBy?: string | null }) {
  const def = ENEMY_DEFS[e.type];
  if (e.summonedBy) return `${def?.name ?? e.type}（召唤）`;
  return e.affix ? `${AFFIX_NAMES[e.affix]}·${def?.name ?? e.type}` : def?.name ?? e.type;
}

interface Enemy {
  id: string;
  type: string;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  maxHp: number;
  hp: number;
  speed: number;
  dmg: number;
  range: number;
  cd: number;
  aggro: number;
  leash: number;
  respawn: number;
  gold: [number, number];
  radius: number;
  dead: boolean;
  respawnAt: number;
  nextAttack: number;
  windupUntil: number;
  windupKind: "melee" | "ranged" | "bossMelee" | null;
  windupAng: number;
  kx: number;
  ky: number;
  bossScaled: boolean;
  nextSpecialAt: number;
  damagers: Map<string, number>;
  affix: Affix | null;
  elite: boolean;
  summonedBy: string | null;
  expiresAt: number;
  shield: number;
  maxShield: number;
  shieldAt: number;
  stunUntil: number;
  aim: number;
  nextSummonAt: number;
  engaged: boolean;
  phase: number;
  slowUntil: number;
  slowFactor: number;
  castUntil: number;
  nextSlamAt: number;
  nextBreathAt: number;
  nextOrbsAt: number;
  nextAddsAt: number;
}

interface Projectile {
  id: number;
  owner: string;
  enemy: boolean;
  kind: "bolt" | "fireball" | "orb" | "arrow" | "lightning" | "shard";
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
  dmg: number;
  critChance: number;
  radius: number;
  slow: number;
  slowMs: number;
}

interface Telegraph {
  id: number;
  enemyId: string;
  skill: "slam" | "breath" | "meteor" | "pillar";
  x: number;
  y: number;
  radius: number;
  arc: number;
  aim: number;
  startAt: number;
  hitAt: number;
  dmg: number;
}

interface Party {
  id: string;
  leader: string;
  members: string[];
}

interface Trade {
  revision: number;
  id: string;
  a: string;
  b: string;
  itemsA: string[];
  itemsB: string[];
  goldA: number;
  goldB: number;
  confirmA: boolean;
  confirmB: boolean;
}

interface SocketInfo { snap?: 1; username: string; tokenHash: string; expiresAt: number; stream: string; aim?: number }
interface KillCredit {
  name: string; gold: number; items: ItemInstance[]; firstBoss?: string; bountyIndex?: number;
}
interface KillPlan {
  enemy: string; credits: KillCredit[]; notices: RewardNotice[]; worldNotices: string[];
}
type PendingKill = { plan: KillPlan; journaled: boolean; retryAt: number };
type RewardNotice = [name: string, message: string];
interface Drafts { edit(p: P): P; account(name: string): PlayerData }
const SESSION_MS = 7 * 24 * 3600 * 1000;
const MAX_PARTY = 5;
const PARTY_MARK_TTL_MS = 12_000;
const PARTY_MARK_COOLDOWN_MS = 3_000;
const MAX_CHAT = 120;
const WORLD_ID = "world";

function errMsg(e: unknown) {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

export class World extends DurableObject {
  private players = new Map<string, P>();
  private enemies: Enemy[] = [];
  private pendingKills = new Map<string, PendingKill>();
  private projectiles: Projectile[] = [];
  private flags: WorldFlags = defaultFlags();
  private timer: ReturnType<typeof setInterval> | null = null;
  private quietSince = 0;
  private lastStep = 0;
  private history = new PositionHistory();
  private lastSnapshot = "";
  private snapshots = new SnapshotStream();
  private sockets = new WeakMap<WebSocket, SocketInfo>();
  private live = new Map<string, SocketInfo>();
  private holds = new Map<string, HeldSeat>();
  private rosterJSON = "";
  private lastRosterSave = 0;
  // Only x/y/vitals, never stale inventory or gold, if the disconnect save
  // itself fails. The next login still loads the latest economic row from SQL.
  private unsavedBody = new Map<string, { x: number; y: number; combat?: CombatSave }>();
  private baseline = new WeakMap<P, { hpFull: boolean; mpFull: boolean; open: boolean }>();
  private budgets = new WeakMap<P, MessageBudget>();
  private saved = new WeakMap<P, string>();
  private lastSaveSweep = 0;
  private lastMarketSweep = 0;
  private lastCleanup = 0;
  private telegraphs: Telegraph[] = [];
  private tgSeq = 1;
  private parties = new Map<string, Party>();
  private partyInvites = new Map<string, { from: string; partyId: string; at: number }>();
  private tradeReqs = new Map<string, { from: string; at: number }>();
  private trades = new Map<string, Trade>();
  private duelInvites = new Map<string, { from: string; at: number; practice: boolean; ref: number; fromStream?:string; toStream?:string }>();
  private seq = 1;
  private projSeq = 1;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, expires_at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS players (username TEXT PRIMARY KEY, data TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS market (id INTEGER PRIMARY KEY AUTOINCREMENT, seller TEXT NOT NULL, uid TEXT NOT NULL, item_id TEXT NOT NULL, price INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, inst TEXT NOT NULL DEFAULT '{}')`);
    sql.exec(`CREATE INDEX IF NOT EXISTS market_expiry ON market(expires_at)`);
    sql.exec(`CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at)`);
    try { sql.exec(`ALTER TABLE market ADD COLUMN inst TEXT NOT NULL DEFAULT '{}'`); } catch { /* column already exists */ }
    sql.exec(`CREATE TABLE IF NOT EXISTS market_sales (id INTEGER PRIMARY KEY AUTOINCREMENT, seller TEXT NOT NULL, buyer TEXT NOT NULL, item_id TEXT NOT NULL, price INTEGER NOT NULL, income INTEGER NOT NULL, q INTEGER NOT NULL DEFAULT 0, plus INTEGER NOT NULL DEFAULT 0, affixes TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    try {
      const rows = sql.exec(`SELECT value FROM meta WHERE key='flags'`).toArray() as any[];
      if (rows[0]?.value) {
        const f = JSON.parse(rows[0].value);
        this.flags = {
          vines: !!f.vines, boulder: !!f.boulder, mireGate: !!f.mireGate,
          seal1: !!f.seal1, seal2: !!f.seal2, seal3: !!f.seal3, caveGate: !!f.caveGate,
          starGate: !!f.starGate, starA: !!f.starA, starB: !!f.starB, starC: !!f.starC, starCore: !!f.starCore,
        };
      }
    } catch (e) {
      console.error("load flags failed", errMsg(e));
    }
    this.initEnemies();
    // Prefix uses the existing meta PK. Healthy worlds have no journal rows.
    for (const row of sql.exec<{ value: string }>("SELECT value FROM meta WHERE key GLOB 'pendingKill:*'")) {
      const plan = JSON.parse(row.value) as KillPlan;
      this.pendingKills.set(plan.enemy, { plan, journaled: true, retryAt: 0 });
      const e = this.enemies.find(e => e.id === plan.enemy);
      if (e) e.hp = 1;
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
    // A hibernated socket is not a new login. Restore every peer, not just the sender.
    for (const ws of ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = this.authorized(ws);
      if (!a) continue;
      this.live.set(a.username, a);
      const p = this.getPlayer(a.username);
      if (p && Number.isFinite(a.aim)) p.aim = this.normAngle(a.aim!);
    }
    this.restoreRoster(Date.now());
    if (this.pendingKills.size) {
      const now = Date.now();
      this.retryKillCredits(now);
      if (this.pendingKills.size) ctx.waitUntil(this.armKillRetry(now).catch(e => console.error("reward retry alarm failed", errMsg(e))));
    }
  }

  // ---------- auth RPC (called by Worker) ----------
  async createUser(username: string, salt: string, hash: string): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const exists = sql.exec(`SELECT username FROM users WHERE username=?`, username).toArray();
    if (exists.length) return false;
    this.ctx.storage.transactionSync(() => {
      sql.exec(`INSERT INTO users (username, salt, hash, created_at) VALUES (?,?,?,?)`, username, salt, hash, Date.now());
      sql.exec(`INSERT INTO players (username, data) VALUES (?,?)`, username, JSON.stringify(this.starterData()));
    });
    return true;
  }

  async getAuth(username: string): Promise<{ salt: string; hash: string } | null> {
    const rows = this.ctx.storage.sql.exec(`SELECT salt, hash FROM users WHERE username=?`, username).toArray() as any[];
    if (!rows.length) return null;
    return { salt: rows[0].salt, hash: rows[0].hash };
  }

  async resetPassword(username: string, salt: string, hash: string): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const rows = sql.exec(`SELECT username FROM users WHERE username=?`, username).toArray();
    if (!rows.length) return false;
    this.ctx.storage.transactionSync(() => {
      sql.exec(`UPDATE users SET salt=?, hash=? WHERE username=?`, salt, hash, username);
      sql.exec(`DELETE FROM sessions WHERE username=?`, username);
    });
    this.closeWhere(a => a.username === username);
    this.releaseHeld(h => h.name === username);
    return true;
  }

  async createSession(tokenHash: string, username: string, ttlMs = SESSION_MS, verifiedHash?: string): Promise<boolean> {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    if (!verifiedHash || !sql.exec("SELECT 1 FROM users WHERE username=? AND hash=?", username, verifiedHash).toArray().length) return false;
    sql.exec(`DELETE FROM sessions WHERE expires_at < ?`, now);
    sql.exec(`INSERT OR REPLACE INTO sessions (token_hash, username, expires_at) VALUES (?,?,?)`, tokenHash, username, now + ttlMs);
    return true;
  }

  async getSession(tokenHash: string): Promise<{ username: string } | null> {
    const sql = this.ctx.storage.sql;
    const rows = sql.exec(`SELECT username, expires_at FROM sessions WHERE token_hash=?`, tokenHash).toArray() as any[];
    if (!rows.length) return null;
    if (Number(rows[0].expires_at) <= Date.now()) {
      sql.exec(`DELETE FROM sessions WHERE token_hash=?`, tokenHash);
      return null;
    }
    return { username: rows[0].username };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE token_hash=?`, tokenHash);
    this.closeWhere(a => a.tokenHash === tokenHash);
    this.releaseHeld(h => h.hash === tokenHash);
  }

  private authorized(ws: WebSocket, now = Date.now()): SocketInfo | undefined {
    if (ws.readyState !== WebSocket.OPEN) return;
    const a = this.sockets.get(ws) ?? ws.deserializeAttachment() as SocketInfo | null;
    if (!a?.tokenHash || !a.stream || !Number.isFinite(a.expiresAt)) {
      // Legacy attachment: ordinary reconnect reuses the existing cookie.
      try { ws.close(4000, "reconnect to refresh session"); } catch {}
      return;
    }
    if (a.expiresAt <= now) { try { ws.close(4003, "session expired"); } catch {} return; }
    this.sockets.set(ws, a);
    return a;
  }

  private closeWhere(matches: (a: SocketInfo) => boolean) {
    for (const ws of this.ctx.getWebSockets()) {
      const a = this.authorized(ws);
      if (a && matches(a)) { try { ws.close(4003, "session ended"); } catch {} this.onDisconnect(ws, true, true); }
    }
  }

  private starterData(): PlayerData {
    const inventory: ItemInstance[] = STARTER_ITEMS.map((s) => ({ uid: crypto.randomUUID(), itemId: s.itemId }));
    const equipped: Equipment = {};
    STARTER_ITEMS.forEach((s, i) => { equipped[s.slot] = inventory[i].uid; });
    return {
      x: SPAWN_POS.x, y: SPAWN_POS.y, inventory, equipped, gold: 30, opened: [], firstFireball: false,
      checkpoint: { x: SHRINE_POS.x, y: SHRINE_POS.y }, bossKills: 0,
      bossClears: [], waygates: ["village"], bounty: makeBounty(0), arenaRating: 1000, arenaWins: 0, arenaLosses: 0,
    };
  }

  // ---------- WebSocket entry ----------
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/ws") return new Response("not found", { status: 404 });
    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") return new Response("expected websocket", { status: 426 });
    const tokenHash = request.headers.get("x-session-hash") || "";
    const [row] = this.ctx.storage.sql.exec<{ username: string; expires_at: number }>(
      "SELECT username, expires_at FROM sessions WHERE token_hash=?", tokenHash).toArray();
    if (!row || row.expires_at <= Date.now()) return new Response("unauthorized", { status: 401 });
    const name = row.username;
    const now = Date.now(); this.expireSeats(now);
    const delta = url.searchParams.get("snap") === "1";
    const info: SocketInfo = { ...(delta ? { snap:1 } : {}), username: name, expiresAt: row.expires_at, tokenHash, stream: crypto.randomUUID() };

    // Persist the new lease before replacing *either* live connection or its
    // consent. An unavailable roster cannot grant party chat to the new stream.
    const group = this.findParty(name);
    if (group) {
      const leader = this.players.has(group.leader) ? group.leader :
        group.members.find(n => n === name || this.players.has(n)) ?? name;
      const next = { ...group, leader };
      if (!this.writeRoster(now, next, info)) return new Response("队伍状态未能保存，请稍后重连", {status:503});
      group.leader = leader;
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    // 新连接踢掉同一账号的旧连接
    for (const old of this.ctx.getWebSockets()) {
      const att = old.deserializeAttachment?.() as { username?: string } | null;
      if (att?.username === name) {
        try { old.close(4001, "在其他页面登录"); } catch { /* ignore */ }
      }
    }
    const prior = this.players.get(name);
    if (prior) this.cancelConsent(prior, "切换连接");
    this.live.set(name, info);
    this.ctx.acceptWebSocket(server, url.searchParams.get("practice") === "1" ? ["practice-v1"] : []);
    server.serializeAttachment(info); this.sockets.set(server, info);

    let p: P | null = null;
    try {
      p = this.getPlayer(name);
    } catch (e) {
      console.error("getPlayer failed", errMsg(e));
    }
    if (!p) {
      try { server.close(1011, "no player"); } catch { /* ignore */ }
      return new Response(null, { status: 101, webSocket: client });
    }
    this.stopIntent(p);
    this.holds.delete(name);
    p.partyId = group?.id ?? null;
    if (p.dead && p.respawnAt <= now) this.respawnPlayer(p, now); // legitimate timed respawn at checkpoint
    if (group) this.broadcastParty(group);
    const flags = this.flags;
    this.sendRaw(server, {
      t: "welcome", practiceDuels: true, combatTiming: 1, heartbeat: true, economyStream: info.stream, you: name, now: Date.now(), flags, opened: p.opened,
      inventory: p.inventory, equipped: p.equipped, gold: Math.floor(p.gold),
      stats: p.stats, checkpoint: p.checkpoint, bossKills: p.bossKills,
      bossClears: p.bossClears, waygates: p.waygates,
    });
    this.sendRaw(server, this.syncPayload(p));
    if (prior || group) this.sendRaw(server, { t: "trade", trade: null });
    this.sendRaw(server, { t: "marketList", listings: this.marketList(), sales: this.marketSales() });
    this.sendRaw(server, { t: "arenaList", board: this.arenaLeaderboard() });
    this.snapshots.initial(server, this.snapshotPayload(Date.now()), delta);
    this.broadcastOnline();
    await this.wakeClock(Date.now());
    return new Response(null, { status: 101, webSocket: client });
  }

  // Timers are best-effort, instance-local, never the durable source of truth.
  // A real alarm independently checks/re-arms the active world every 30 s.
  private startTimer(now: number) {
    if (this.timer !== null) clearInterval(this.timer);
    this.lastStep = now;
    this.timer = setInterval(() => {
      try {
        const at = Date.now();
        this.step(at);
        if (at - this.quietSince >= STILL_MS && this.canPark(at)) this.park(at);
      } catch (e) { console.error("world tick", errMsg(e)); }
    }, TICK_MS);
  }

  private async wakeClock(now: number) {
    this.quietSince = now;
    if (this.timer !== null) return;
    this.startTimer(now);
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > now + WATCHDOG_MS) await this.ctx.storage.setAlarm(now + WATCHDOG_MS);
  }

  // Only park a fully reconstructible, settled village. A stationary player in
  // PvE/PvP is still a live target. Party seats are durable; active trades/combat are not.
  private canPark(now: number) {
    if (this.pendingKills.size || this.projectiles.length || this.telegraphs.length || this.trades.size ||
        this.partyInvites.size || this.tradeReqs.size || this.duelInvites.size) return false;
    for (const p of this.players.values()) {
      if (!inVillage(p.x, p.y) || mask(p.keys) || p.dead || p.duelWith || p.tradeId ||
          p.hp !== p.stats.maxHp || p.mp !== p.stats.maxMp ||
          Math.max(p.invulnUntil, p.nextSpell, p.nextAttack, p.nextDash, p.dashUntil) > now) return false;
    }
    return this.enemies.every(e => !e.dead && !e.summonedBy && !e.engaged && !e.bossScaled &&
      !e.windupKind &&
      e.hp === e.maxHp && e.shield === e.maxShield && Math.hypot(e.x - e.homeX, e.y - e.homeY) <= 6 &&
      Math.abs(e.kx) <= 1 && Math.abs(e.ky) <= 1 && ![...e.damagers.values()].some(t => now - t < 30_000) &&
      Math.max(e.stunUntil, e.slowUntil, e.nextAttack, e.castUntil, e.nextSummonAt) <= now);
  }

  private park(now: number) {
    this.writeRoster(now);
    for (const p of this.players.values()) if (!this.savePlayer(p)) return;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = this.authorized(ws, now);
      const p = a && this.players.get(a.username);
      if (a && p && p.aim !== (a.aim ?? 0)) { a.aim = p.aim; ws.serializeAttachment(a); }
    }
    // Their normal return-home threshold is 6px. All loot credit/cooldowns have
    // expired and every player is in the village. Publish the final resting pose.
    this.initEnemies();
    this.broadcastSnapshot(now);
    this.stopTimer();
  }

  private stopTimer() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.lastStep = 0;
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    this.expireSeats(now);
    if (!this.players.size) {
      if (this.pendingKills.size) this.retryKillCredits(now);
      let next = this.firstSeatDue();
      for (const job of this.pendingKills.values()) next = Math.min(next, job.retryAt);
      if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
      return; // no permanent alarm in an empty healthy world
    }
    this.maintenance(now, true);
    if (this.timer !== null || !this.canPark(now)) {
      // Also replaces a stale callback after a delayed/interrupted runtime event.
      this.startTimer(now);
      await this.ctx.storage.setAlarm(Math.min(now + WATCHDOG_MS, this.firstSeatDue()));
    } else {
      // Hibernation keeps sockets connected. Only durable work still due is a
      // market expiry; session validity is always checked on use, never by timer.
      const [{ due }] = this.ctx.storage.sql.exec<{ due: number | null }>(
        "SELECT MIN(expires_at) AS due FROM market").toArray();
      const next = Math.min(this.firstSeatDue(), due === null ? Infinity : due <= now ? now + WATCHDOG_MS : due);
      if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      if (ws.readyState !== WebSocket.OPEN || typeof message !== "string" || message.length > 16384) return;
      const att = this.authorized(ws);
      const name = att?.username;
      if (!name || this.live.get(name)?.stream !== att?.stream) return;
      const p = this.getPlayer(name);
      if (!p) return;
      let msg: any;
      try { msg = JSON.parse(message); } catch { return; }
      if (!msg || typeof msg.t !== "string") return;
      const now = Date.now();
      if (typeof msg.aim === "number" && Number.isFinite(msg.aim)) msg.aim = this.normAngle(msg.aim);
      // Old tabs may repeat a neutral input 10x/s; do not wake a settled world for it.
      if (msg.t === "input" && !mask(p.keys) && !msg.keys?.up && !msg.keys?.down &&
          !msg.keys?.left && !msg.keys?.right && (!Number.isFinite(msg.aim) || msg.aim === p.aim)) return;
      // Authenticated read-only repair, once per socket; independent of the
      // game's action lanes and does not wake simulation/DB maintenance.
      if (msg.t === "snapshotFull") {
        if (att?.snap === 1) {
          // Change only this connection's existing attachment. No SQL write;
          // if the DO hibernates, a downgraded connection stays downgraded.
          delete att.snap;
          ws.serializeAttachment(att);
          this.snapshots.recover(ws, () => this.snapshotPayload(now));
        }
        return;
      }
      const category = lane(msg.t, msg.action);
      if (!category || !att) return;
      // Always accept the first real stop, even after an excessive movement burst.
      if (!(category === "input" && mask(p.keys) && !msg.keys?.up && !msg.keys?.down && !msg.keys?.left && !msg.keys?.right)) {
        let budget = this.budgets.get(p);
        if (!budget) { budget = new MessageBudget(); this.budgets.set(p, budget); }
        const decision = budget.take(category, now);
        if (decision !== "ok") {
          if (decision === "warn") this.toast(name, "操作较频繁，请稍后再试");
          return;
        }
      }
      if (sequenced(msg.t, msg.action) && msg.op !== undefined) {
        const op = msg.op;
        if (!op || op.stream !== att.stream || !Number.isSafeInteger(op.seq) || op.seq < 1 ||
            (p.economyMark?.stream === op.stream && p.economyMark!.seq >= op.seq)) {
          this.sendSync(p); return; // no replay across a reconnect, even with a lost acknowledgment
        }
        msg.op = { stream: att.stream, seq: op.seq };
      }
      this.handleMessage(p, msg, now);
      await this.wakeClock(now);
    } catch (e) {
      console.error("ws message error", errMsg(e));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    try { ws.close(code === 1005 ? 1000 : code, reason); } catch { /* already closed */ }
    try { this.onDisconnect(ws, code === 4003 || code === 4004); } catch (e) { console.error("ws close error", errMsg(e)); }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    try { ws.close(1011, "websocket error"); } catch { /* ignore */ }
    try { this.onDisconnect(ws); } catch (e) { console.error("ws error handler", errMsg(e)); }
  }

  private stopIntent(p: P) {
    p.keys = neutral(); p.inputUntil = 0; p.moveQ = p.moveAt = undefined; p.dashUntil = 0;
  }

  private cancelConsent(p: P, reason: string) {
    if (p.tradeId) { const t = this.trades.get(p.tradeId); if (t) this.cancelTrade(t, `${p.name} ${reason}，交易取消`); }
    if (p.duelWith) this.cancelDuel(p, reason);
    for (const [target, inv] of this.duelInvites) if (target === p.name || inv.from === p.name) {
      this.duelInvites.delete(target);
      if (inv.practice) {
        this.sendTo(target, {t:"practiceCancel",ref:inv.ref});
        this.toast(target === p.name ? inv.from : target, `对方${reason}，友好切磋邀请已取消`);
      }
    }
    for (const invites of [this.partyInvites, this.tradeReqs])
      for (const [target, inv] of invites) if (target === p.name || inv.from === p.name) invites.delete(target);
    this.projectiles = this.projectiles.filter(pr => pr.enemy || pr.owner !== p.name);
  }

  private onDisconnect(ws: WebSocket, release = false, revoked = false) {
    const a = ws.deserializeAttachment() as SocketInfo | null;
    if (!a || this.live.get(a.username)?.stream !== a.stream) return; // late close of replaced socket
    const now = Date.now(), name = a.username, p = this.players.get(name);
    this.live.delete(name);
    if (!p) return;
    this.stopIntent(p); this.cancelConsent(p, "离线");
    p.lastRisk = 0; // an observed close persists exact deadlines, not conservative crash guards
    const party = p.partyId ? this.parties.get(p.partyId) : undefined;
    if (!this.savePlayer(p)) this.unsavedBody.set(name, { x: p.x, y: p.y, combat: this.combatSave(p, now) });
    this.players.delete(name); // not targetable, not online, never counted for a new reward/bonus
    if (!this.players.size) { this.stopTimer(); this.lastSnapshot = ""; } // even if the seat write fails
    if (party) {
      const lease = {name, hash:a.tokenHash, until:Math.min(now + REJOIN_MS, a.expiresAt)};
      if (!release && lease.until > now) this.holds.set(name, lease);
      const next = this.afterDeparture(party, name, this.holds.has(name));
      if (this.writeRoster(now, next) || revoked || a.expiresAt <= now) {
        this.publishGroup(next);
      } else {
        // The transport is gone; never promise an uncommitted extension (or
        // removal). Fall back to the last committed lease until logout or expiry.
        const last = this.rosterJSON && (JSON.parse(this.rosterJSON) as PartySave[])
          .find(g => g.id === party.id)?.seats.find(h => h.name === name && h.hash === a.tokenHash);
        if (last && last.until > now) this.holds.set(name, {...last, until: Math.min(last.until,lease.until)});
        else this.holds.delete(name);
        this.publishGroup(this.afterDeparture(party, name, this.holds.has(name)));
      }
      this.armSeats();
    }
    if (this.players.size) this.broadcastSnapshot(now);
    this.broadcastOnline();
  }

  private findParty(name: string) { return [...this.parties.values()].find(g => g.members.includes(name)); }
  private chooseLeader(g: Party) {
    if (!g.members.includes(g.leader) || !this.players.has(g.leader)) g.leader = g.members.find(n => this.players.has(n)) ?? (g.members.includes(g.leader) ? g.leader : g.members[0]);
  }
  // Stage a new immutable roster. No audience, player reference or client is
  // changed until the authoritative SQL write succeeds.
  private afterDeparture(group: Party, name: string, hold = false): Party {
    const next = {...group, members: hold ? [...group.members] : group.members.filter(n => n !== name)};
    if (next.members.length) this.chooseLeader(next);
    return next;
  }
  private publishGroup(next: Party) {
    if (!next.members.length) { this.parties.delete(next.id); return; }
    this.parties.set(next.id, next); this.broadcastParty(next);
  }
  private releaseHeld(matches: (h: HeldSeat) => boolean) {
    // Actual expiry and session revocation are independently durable evidence.
    // remove even when meta cleanup fails; restoreRoster validates both.
    for (const [name, h] of this.holds) if (matches(h)) {
      this.holds.delete(name);
      const g = this.findParty(name);
      if (g) {
        const next = this.afterDeparture(g, name);
        this.writeRoster(Date.now(), next); this.publishGroup(next);
      }
    }
  }
  private expireSeats(now: number) { if (this.holds.size) this.releaseHeld(h => now >= h.until); }
  private firstSeatDue() { let t = Infinity; for (const h of this.holds.values()) t = Math.min(t, h.until); return t; }
  private armSeats() {
    const t = this.firstSeatDue();
    if (Number.isFinite(t)) this.ctx.waitUntil(this.scheduleSeat(t).catch(e => console.error("rejoin deadline", errMsg(e))));
  }
  private async scheduleSeat(t: number) {
    const prior = await this.ctx.storage.getAlarm();
    if (prior === null || prior > t) await this.ctx.storage.setAlarm(t);
  }

  private lastRosterWarn = 0;
  private writeRoster(now: number, next?: Party, joining?: SocketInfo): boolean {
    try { this.storeRoster(now, next, joining); return true; }
    catch {
      this.lastRosterSave = now; // background retry only at an ordinary watchdog, not at 20 Hz
      if (now - this.lastRosterWarn > WATCHDOG_MS) { this.lastRosterWarn = now; console.warn("party roster write unavailable"); }
      return false;
    }
  }
  private storeRoster(now: number, next?: Party, joining?: SocketInfo) {
    const groups: PartySave[] = [];
    const parties = next ? new Map(this.parties).set(next.id, next) : this.parties;
    for (const g of parties.values()) {
      const seats = g.members.flatMap(name => {
        const replacement = joining?.username === name ? joining : undefined;
        const h = this.holds.get(name); if (h && !replacement) return [h];
        const a = replacement ?? this.live.get(name);
        return a ? [{ name, hash: a.tokenHash, until: Math.min(a.expiresAt, now + REJOIN_MS) }] : [];
      });
      if (seats.length) groups.push({ id: g.id, leader: g.leader, seats });
    }
    const encoded = groups.length ? JSON.stringify(groups) : "";
    if (encoded !== this.rosterJSON) {
      if (encoded) this.ctx.storage.sql.exec("INSERT INTO meta(key,value) VALUES ('partyRejoin',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", encoded);
      else this.ctx.storage.sql.exec("DELETE FROM meta WHERE key='partyRejoin'");
      this.rosterJSON = encoded;
    }
    this.lastRosterSave = now;
  }

  private restoreRoster(now: number) {
    const [r] = this.ctx.storage.sql.exec<{value:string}>("SELECT value FROM meta WHERE key='partyRejoin'").toArray();
    if (!r) return;
    this.rosterJSON = r.value;
    for (const g of JSON.parse(r.value) as PartySave[]) {
      const party: Party = { id: g.id, leader: g.leader, members: [] };
      for (const h of g.seats) {
        const p = this.players.get(h.name), current = this.live.get(h.name);
        if ((!p && h.until <= now) || (current && current.tokenHash !== h.hash)) continue;
        // Cold reconstruction only: revoked/expired cookies may never transfer
        // the stale roster to a fresh login, even if meta cleanup failed.
        if (!this.ctx.storage.sql.exec("SELECT 1 FROM sessions WHERE token_hash=? AND username=? AND expires_at>?",h.hash,h.name,now).toArray().length) continue;
        if (p) p.partyId = g.id; // surviving, authorized hibernating transport
        else this.holds.set(h.name, h);
        party.members.push(h.name);
      }
      if (party.members.length) { this.chooseLeader(party); this.parties.set(party.id, party); }
    }
    this.writeRoster(now); this.armSeats();
  }

  // ---------- low-level messaging ----------
  private sendRaw(ws: WebSocket, obj: unknown) {
    try { ws.send(JSON.stringify(obj)); } catch { /* socket closed */ }
  }

  private broadcast(obj: unknown) {
    const text = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = this.authorized(ws);
        if (att?.username) ws.send(text);
      } catch { /* ignore */ }
    }
  }

  private sendTo(name: string, obj: unknown) {
    const text = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = this.authorized(ws);
        if (att?.username === name) ws.send(text);
      } catch { /* ignore */ }
    }
  }

  private toast(name: string, msg: string) {
    this.sendTo(name, { t: "toast", msg });
  }

  private broadcastToast(msg: string) {
    this.broadcast({ t: "toast", msg });
  }

  private broadcastOnline() {
    const names: string[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.authorized(ws);
      if (att?.username && !names.includes(att.username)) names.push(att.username);
    }
    this.broadcast({ t: "online", players: names });
  }

  // ---------- players & persistence ----------
  private loadPlayer(name: string): P | null {
    const rows = this.ctx.storage.sql.exec(`SELECT data FROM players WHERE username=?`, name).toArray() as any[];
    if (!rows.length) return null;
    let data: PlayerData;
    try {
      data = JSON.parse(rows[0].data);
    } catch {
      return null;
    }
    this.normalizeData(data);
    const fallback = this.unsavedBody.get(name); if (fallback) Object.assign(data, fallback);
    const stats = deriveStats(data.inventory, data.equipped);
    if (!Number.isFinite(data.x) || !Number.isFinite(data.y) || !canStand(data.x, data.y, 9, this.flags)) {
      data.x = SPAWN_POS.x;
      data.y = SPAWN_POS.y;
    }
    const p: P = {
      ...data, name, hp: stats.maxHp, mp: stats.maxMp, stats,
      dead: false, respawnAt: 0, invulnUntil: 0, nextAttack: 0, nextSpell: 0, nextDash: 0,
      dashUntil: 0, dashX: 0, dashY: 0, aim: 0,
      keys: { up: false, down: false, left: false, right: false },
      inputUntil: 0, duelWith: null, tradeId: null, partyId: null,
    };
    const c = data.combat;
    if (c) {
      const bound = (v: number, max: number) => Number.isFinite(v) ? Math.max(0, Math.min(v, max)) : max;
      p.dead = !!c.dead; p.hp = p.dead ? 0 : Math.max(0.01, bound(c.hp, stats.maxHp)); p.mp = bound(c.mp, stats.maxMp);
      const deadline = (v: number) => Number.isFinite(v) && v > 0 ? v : 0;
      p.respawnAt = deadline(c.respawnAt); p.nextAttack = deadline(c.nextAttack); p.nextSpell = deadline(c.nextSpell);
      p.nextDash = deadline(c.nextDash); p.invulnUntil = deadline(c.invulnUntil); p.nextPartyMark = deadline(c.nextPartyMark);
      const now = Date.now();
      if (!p.dead && c.riskAt && now - c.riskAt <= SAVE_MS * 2) {
        // An unobserved process loss (no orderly close) can interrupt a sweep.
        // Resist a free recast: at most one normal cooldown, never new invulnerability.
        const spell = this.equippedDef(p, "spell")?.spell;
        p.nextAttack = Math.max(p.nextAttack, now + p.stats.cd * 1000);
        p.nextSpell = Math.max(p.nextSpell, spell ? now + spell.cd * 1000 : 0);
        p.nextDash = Math.max(p.nextDash, now + 1000);
      }
    }
    this.saved.set(p, String(rows[0].data)); this.noteBaseline(p);
    if (fallback && this.savePlayer(p)) this.unsavedBody.delete(name);
    return p;
  }

  private normalizeData(data: PlayerData) {
    data.inventory ||= [];
    data.equipped ||= {};
    data.opened ||= [];
    data.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
    data.checkpoint ||= { x: SHRINE_POS.x, y: SHRINE_POS.y };
    data.bossKills ||= 0;
    data.bossClears ||= [];
    if (!data.bossClears.length && data.bossKills > 0) data.bossClears.push("boss");
    // Existing veterans should not be sent back to their first spell; a new character
    // in an already-cleared world must still learn independently of shared flags.
    data.firstFireball ??= data.bossClears.length > 0;
    data.waygates ||= ["village"];
    if (!data.waygates.length) data.waygates.push("village");
    const rating = Number(data.arenaRating);
    data.arenaRating = Number.isFinite(rating) ? Math.max(0, Math.floor(rating)) : 1000;
    data.arenaWins = Math.max(0, Math.floor(Number(data.arenaWins) || 0));
    data.arenaLosses = Math.max(0, Math.floor(Number(data.arenaLosses) || 0));
    data.title = typeof data.title === "string" ? data.title : "";
    data.cleared = !!data.cleared;
    const b = data.bounty as any;
    if (!b || typeof b.type !== "string" || !Number.isFinite(Number(b.need)) || !Number.isFinite(Number(b.gold))) {
      data.bounty = makeBounty(Number(b?.index) || 0);
    } else {
      data.bounty = {
        index: Number(b.index) || 0, type: b.type, need: Math.max(1, Math.floor(Number(b.need))),
        have: Math.max(0, Math.min(Math.floor(Number(b.have) || 0), Math.floor(Number(b.need)))),
        gold: Math.max(1, Math.floor(Number(b.gold))),
      };
    }
  }

  private getPlayer(name: string): P | null {
    let p = this.players.get(name);
    if (p) return p;
    p = this.loadPlayer(name);
    if (!p) return null;
    this.players.set(name, p);
    return p;
  }

  private combatSave(p: P, now: number): CombatSave | undefined {
    const due = (v?: number) => v && v > now ? v : 0;
    const riskAt = p.lastRisk && now - p.lastRisk <= SAVE_MS ? p.lastRisk : undefined;
    if (!riskAt && !p.dead && p.hp >= p.stats.maxHp && p.mp >= p.stats.maxMp &&
        ![p.nextAttack, p.nextSpell, p.nextDash, p.invulnUntil, p.nextPartyMark].some(v => due(v))) return;
    return { riskAt, hp: p.hp, mp: p.mp, dead: p.dead, respawnAt: p.dead ? p.respawnAt : 0,
      invulnUntil: due(p.invulnUntil), nextAttack: due(p.nextAttack), nextSpell: due(p.nextSpell),
      nextDash: due(p.nextDash), nextPartyMark: due(p.nextPartyMark) };
  }
  private noteBaseline(p: P) { this.baseline.set(p, { hpFull: p.hp >= p.stats.maxHp, mpFull: p.mp >= p.stats.maxMp, open: !!p.lastRisk && Date.now() - p.lastRisk <= SAVE_MS }); }
  private combatEdge(p: P, now: number) {
    p.lastRisk = now;
    const b = this.baseline.get(p);
    if (!b?.open || b.hpFull && p.hp < p.stats.maxHp || b.mpFull && p.mp < p.stats.maxMp) this.savePlayer(p);
  }

  private playerJSON(p: P) {
    return JSON.stringify({
        x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
        inventory: p.inventory, equipped: p.equipped, gold: Math.floor(p.gold),
        opened: p.opened, checkpoint: p.checkpoint, bossKills: p.bossKills,
        bossClears: p.bossClears, waygates: p.waygates, bounty: p.bounty,
        firstFireball: !!p.firstFireball, economyMark: p.economyMark, combat: this.combatSave(p, Date.now()),
        arenaRating: p.arenaRating, arenaWins: p.arenaWins, arenaLosses: p.arenaLosses,
        title: p.title ?? "", cleared: !!p.cleared,
    } satisfies PlayerData);
  }

  private writePlayer(name: string, data: string) {
    if (this.ctx.storage.sql.exec("UPDATE players SET data=? WHERE username=?", data, name).rowsWritten !== 1)
      throw new Error("player row missing");
  }

  private savePlayer(p: P) {
    try {
      const data = this.playerJSON(p);
      if (data !== this.saved.get(p)) {
        this.writePlayer(p.name, data);
        this.saved.set(p, data);
      }
      this.noteBaseline(p); this.unsavedBody.delete(p.name);
      return true;
    } catch (e) {
      console.error("savePlayer failed", errMsg(e));
      return false;
    }
  }

  // All edits and SQLite side effects are synchronous. Never mutate the live
  // roster, saved fingerprint, or publish a success before the transaction returns.
  private settle(notify: string[], change: (d: Drafts) => void, receipt?: { p: P; op?: EconomyOp }): boolean {
    const online = new Map<P, P>(), offline = new Map<string, PlayerData>(), encoded = new Map<P, string>();
    const edit = (p: P) => {
      let copy = online.get(p);
      if (!copy) { copy = structuredClone(p); online.set(p, copy); }
      return copy;
    };
    const account = (name: string) => {
      const p = this.players.get(name);
      if (p) return edit(p);
      let data = offline.get(name);
      if (!data) {
        const [r] = this.ctx.storage.sql.exec<{ data: string }>("SELECT data FROM players WHERE username=?", name).toArray();
        if (!r) throw new Error("player row missing");
        data = JSON.parse(r.data) as PlayerData;
        this.normalizeData(data); offline.set(name, data);
      }
      return data;
    };
    try {
      this.ctx.storage.transactionSync(() => {
        change({ edit, account });
        if (receipt?.op) edit(receipt.p).economyMark = receipt.op;
        for (const [p, copy] of online) {
          const data = this.playerJSON(copy);
          if (data !== this.saved.get(p)) this.writePlayer(p.name, data);
          encoded.set(p, data);
        }
        for (const [name, data] of offline) this.writePlayer(name, JSON.stringify(data));
      });
    } catch (e) {
      console.error("economy save failed", errMsg(e));
      for (const name of notify) this.toast(name, "存档未完成，本次操作未生效，请稍后再试");
      return false;
    }
    for (const [p, copy] of online) {
      Object.assign(p, copy); this.saved.set(p, encoded.get(p)!); this.noteBaseline(p); this.unsavedBody.delete(p.name);
    }
    return true;
  }

  private syncPayload(p: P) {
    return {
      t: "sync", inventory: p.inventory, equipped: p.equipped, gold: Math.floor(p.gold),
      opened: p.opened, stats: p.stats, hp: Math.round(p.hp), mp: Math.round(p.mp),
      firstFireball: !!p.firstFireball, checkpoint: p.checkpoint, bossKills: p.bossKills, bounty: p.bounty, party: this.partyViewForPlayer(p),
      bossClears: p.bossClears, waygates: p.waygates,
      arenaRating: p.arenaRating, arenaWins: p.arenaWins, arenaLosses: p.arenaLosses,
      title: p.title ?? "", cleared: !!p.cleared,
    };
  }

  private sendSync(p: P) {
    this.sendTo(p.name, this.syncPayload(p));
  }

  private equippedDef(p: P, slot: EquipSlot): ItemDef | null {
    const uid = p.equipped[slot];
    if (!uid) return null;
    const inst = p.inventory.find((i) => i.uid === uid);
    return inst ? ITEMS[inst.itemId] ?? null : null;
  }

  // ---------- world tick ----------
  private initEnemies() {
    this.enemies = ENEMY_SPAWNS.map((s, i) => {
      const def = ENEMY_DEFS[s.type];
      const x = s.tx * TILE + TILE / 2;
      const y = s.ty * TILE + TILE / 2;
      const elite = !!s.affix;
      const maxHp = Math.round(def.maxHp * (elite ? 1.25 : 1));
      const maxShield = s.affix === "shield" ? Math.round(maxHp * 0.45) : 0;
      return {
        id: `${s.type}_${i}`, type: s.type, homeX: x, homeY: y, x, y,
        maxHp, hp: maxHp, speed: def.speed, dmg: Math.round(def.dmg * (elite ? 1.12 : 1)), range: def.range,
        cd: def.cd, aggro: def.aggro, leash: def.leash, respawn: def.respawn, gold: def.gold,
        radius: def.radius, dead: false, respawnAt: 0, nextAttack: 0, kx: 0, ky: 0,
        windupUntil: 0, windupKind: null, windupAng: 0,
        bossScaled: false, nextSpecialAt: 0, damagers: new Map(),
        affix: s.affix ?? null, elite, summonedBy: null, expiresAt: 0,
        shield: maxShield, maxShield, shieldAt: 0, stunUntil: 0, aim: 0, nextSummonAt: 0,
        engaged: false, phase: 1, slowUntil: 0, slowFactor: 0, castUntil: 0, nextSlamAt: 0, nextBreathAt: 0, nextOrbsAt: 0, nextAddsAt: 0,
      };
    });
  }

  private step(now: number) {
    if (!this.lastStep) { this.lastStep = now; return; }
    const dtMs = Math.min(now - this.lastStep, 250);
    if (dtMs < 40) return;
    this.lastStep = now;
    const dt = dtMs / 1000;
    this.updatePlayers(now, dt);
    this.updateEnemies(now, dt);
    this.updateTelegraphs(now);
    this.updateProjectiles(now, dt);
    this.updateTrades(now);
    this.recordHistory(now);
    // 邀请过期
    for (const [target, inv] of [...this.partyInvites]) if (now - inv.at > 30000) this.partyInvites.delete(target);
    for (const [target, inv] of [...this.tradeReqs]) if (now - inv.at > 30000) this.tradeReqs.delete(target);
    for (const [target, inv] of this.duelInvites) if (now - inv.at > 30000) {
      this.duelInvites.delete(target);
      if (inv.practice) this.sendTo(target, {t:"practiceCancel",ref:inv.ref});
    }
    this.maintenance(now);
    this.broadcastSnapshot(now);
  }

  // Sampled at the authoritative tick rate; read only by instant-hit checks.
  private recordHistory(now: number) {
    for (const p of this.players.values()) if (!p.dead) this.history.record(`p:${p.name}`, now, p.x, p.y);
    for (const e of this.enemies) if (!e.dead) this.history.record(`e:${e.id}`, now, e.x, e.y);
    this.history.prune(now);
  }

  private maintenance(now: number, alarmDue = false) {
    this.expireSeats(now);
    if (alarmDue && this.parties.size && now - this.lastRosterSave >= WATCHDOG_MS - 1000) this.writeRoster(now);
    if (this.pendingKills.size) this.retryKillCredits(now);
    if (now - this.lastSaveSweep >= SAVE_MS) {
      this.lastSaveSweep = now;
      for (const p of this.players.values()) this.savePlayer(p);
    }
    if (alarmDue || now - this.lastMarketSweep >= 30000) {
      this.lastMarketSweep = now;
      if (this.expireMarket(now) > 0) this.broadcastMarket();
    }
    if (now - this.lastCleanup > 60000) {
      this.lastCleanup = now;
      try { this.ctx.storage.sql.exec(`DELETE FROM sessions WHERE expires_at < ?`, now); } catch { /* ignore */ }
    }
  }

  private broadcastSnapshot(now: number) {
    const snap = this.snapshotPayload(now);
    // Ignore the clock field when comparing. Always send a full initial state on join.
    const key = JSON.stringify({ ...snap, now: 0 });
    if (this.lastSnapshot === key) return;
    this.lastSnapshot = key;
    const peers = this.ctx.getWebSockets().flatMap(ws => {
      const att = this.authorized(ws);
      return att ? [{ ws, delta:att.snap === 1 }] : [];
    });
    this.snapshots.changed(snap, peers, key.length);
  }

  private snapshotPayload(now: number) {
    return {
      t: "s", now,
      players: [...this.players.values()].map((p) => {
        const w = this.equippedDef(p, "weapon");
        return {
          q: p.moveQ, mt: p.moveAt,
          name: p.name, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
          hp: Math.round(p.hp), maxHp: p.stats.maxHp, mp: Math.round(p.mp), maxMp: p.stats.maxMp,
          aim: Math.round(p.aim * 100) / 100, dead: p.dead, w: w?.id ?? null,
          nd: Math.max(0, Math.round(p.nextDash - now)),
        };
      }),
      enemies: this.enemies.map((e) => ({
        id: e.id, type: e.type, x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10,
        hp: Math.round(e.hp), maxHp: Math.round(e.maxHp), dead: e.dead,
        name: enemyLabel(e), affix: e.affix, elite: e.elite, summoner: !!e.summonedBy,
        shield: Math.round(e.shield), maxShield: Math.round(e.maxShield),
        isBoss: !!ENEMY_DEFS[e.type]?.isBoss, phase: e.phase, engaged: e.engaged,
        aim: Math.round(e.aim * 100) / 100, slow: now < e.slowUntil ? e.slowFactor : 0,
      })),
      projectiles: this.projectiles.map((pr) => ({
        id: pr.id, kind: pr.kind, x: Math.round(pr.x), y: Math.round(pr.y), enemy: pr.enemy,
      })),
      // A late join/reconnect receives persistent warnings, not stale bursts or damage.
      ...(this.telegraphs.length ? { warnings: this.telegraphs.map(({id, enemyId, skill,x,y,radius,arc,aim,startAt,hitAt}) =>
        ({id, enemy:enemyId, skill,x,y,radius,arc,aim,startAt,hitAt})) } : {}),
      flags: { ...this.flags }, // immutable previous wire baseline
    };
  }

  private updatePlayers(now: number, dt: number) {
    for (const p of [...this.players.values()]) {
      if (p.dead) {
        if (now >= p.respawnAt) this.respawnPlayer(p, now);
        continue;
      }
      // 决斗中进入安全区则中止
      if (p.duelWith && inVillage(p.x, p.y)) this.cancelDuel(p, "进入了安全区");
      // A suspended browser must not leave movement held indefinitely.
      if (p.inputUntil && now >= p.inputUntil) { p.keys = neutral(); p.inputUntil = 0; p.moveQ = p.moveAt = undefined; }
      // 移动
      if (now < p.dashUntil) {
        this.tryMovePlayer(p, p.dashX * 520 * dt, p.dashY * 520 * dt, 9);
      } else {
        let dx = (p.keys.right ? 1 : 0) - (p.keys.left ? 1 : 0);
        let dy = (p.keys.down ? 1 : 0) - (p.keys.up ? 1 : 0);
        if (dx || dy) {
          const len = Math.hypot(dx, dy);
          dx /= len; dy /= len;
          this.tryMovePlayer(p, dx * p.stats.speed * dt, dy * p.stats.speed * dt, 9);
        }
      }
      if (p.practiceWith && inArena(p.x, p.y)) this.cancelDuel(p, "进入了计分竞技场");
      // 法力与村庄恢复
      p.mp = Math.min(p.stats.maxMp, p.mp + p.stats.manaRegen * dt);
      if (inVillage(p.x, p.y)) {
        p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.maxHp * 0.04 * dt);
        p.mp = Math.min(p.stats.maxMp, p.mp + 8 * dt);
      }
    }
  }

  private tryMovePlayer(p: P, dx: number, dy: number, r: number) {
    if (dx) {
      const nx = p.x + dx;
      if (canStand(nx, p.y, r, this.flags)) p.x = nx;
    }
    if (dy) {
      const ny = p.y + dy;
      if (canStand(p.x, ny, r, this.flags)) p.y = ny;
    }
  }

  private respawnPlayer(p: P, now: number) {
    let cx = p.checkpoint.x, cy = p.checkpoint.y;
    if (!canStand(cx, cy, 9, this.flags)) { cx = SPAWN_POS.x; cy = SPAWN_POS.y; }
    p.dead = false;
    p.x = cx; p.y = cy;
    p.hp = p.stats.maxHp;
    p.mp = p.stats.maxMp;
    p.invulnUntil = now + 2200;
    p.keys = { up: false, down: false, left: false, right: false };
    this.sendTo(p.name, { t: "respawn", x: cx, y: cy, now: Date.now() });
    this.savePlayer(p);
  }

  private killPlayer(p: P, killerName: string | undefined, pvp: boolean) {
    const now = Date.now();
    if (p.dead) return;
    p.hp = 0; p.dead = true; p.respawnAt = now + 2200; p.dashUntil = 0;
    p.keys = { up: false, down: false, left: false, right: false };
    if (p.tradeId) {
      const tr = this.trades.get(p.tradeId);
      if (tr) this.cancelTrade(tr, "有人倒下，交易取消");
    }
    const killer = killerName ? this.players.get(killerName) : undefined;
    if (p.duelWith) {
      const other = this.players.get(p.duelWith);
      const practice = p.practiceWith === p.duelWith;
      if (other) { other.duelWith = null; other.practiceWith = undefined; }
      p.duelWith = null; p.practiceWith = undefined;
      if (practice) {
        this.broadcastToast(pvp && other && killer === other ? `${other.name} 在友好切磋中取胜（不计分）` : `${p.name} 倒下，切磋结束（不计分）`);
      } else {
        this.broadcastToast(`${p.name} 倒下了！${killer?.name ?? other?.name ?? "对手"} 赢得决斗。`);
        if (killer && killer !== p) this.applyArenaResult(killer, p);
      }
    } else if (pvp && killer) {
      this.broadcastToast(`${killer.name} 在战斗中击败了 ${p.name}。`);
      if (inArena(killer.x, killer.y) && inArena(p.x, p.y)) this.applyArenaResult(killer, p);
    } else {
      this.broadcastToast(`${p.name} 倒下了，正在返回存档点。`);
    }
    this.broadcast({ t: "fx", kind: "death", x: p.x, y: p.y, who: p.name });
    this.savePlayer(p);
  }

  private updateEnemies(now: number, dt: number) {
    for (const e of this.enemies) {
      if (this.pendingKills.has(e.id) || (e.summonedBy && this.pendingKills.has(e.summonedBy))) continue;
      if (e.dead) {
        if (e.summonedBy) continue;
        if (now >= e.respawnAt) {
          const def = ENEMY_DEFS[e.type];
          e.dead = false; e.x = e.homeX; e.y = e.homeY;
          const maxHp = Math.round(def.maxHp * (e.elite ? 1.25 : 1));
          e.maxHp = maxHp; e.hp = maxHp;
          e.dmg = Math.round(def.dmg * (e.elite ? 1.12 : 1));
          e.shield = e.maxShield; e.shieldAt = 0; e.stunUntil = 0; e.aim = 0; e.nextSummonAt = 0;
          e.engaged = false; e.phase = 1; e.castUntil = 0;
          e.slowUntil = 0; e.slowFactor = 0;
          e.nextSlamAt = 0; e.nextBreathAt = 0; e.nextOrbsAt = 0; e.nextAddsAt = 0;
          e.nextAttack = 0;
          e.windupUntil = 0; e.windupKind = null; e.windupAng = 0;
          e.bossScaled = false; e.nextSpecialAt = 0; e.kx = 0; e.ky = 0;
          e.damagers.clear();
        }
        continue;
      }
      const def = ENEMY_DEFS[e.type];
      if (e.summonedBy) {
        const owner = this.enemies.find((x) => x.id === e.summonedBy);
        if (!owner || owner.dead || now >= e.expiresAt) {
          e.dead = true; e.hp = 0; e.respawnAt = Number.MAX_SAFE_INTEGER;
          this.broadcast({ t: "fx", kind: "death", enemy: e.id, etype: e.type, x: e.x, y: e.y, boss: false });
          continue;
        }
      }
      const homeDist = Math.hypot(e.x - e.homeX, e.y - e.homeY);
      // 选目标：离自己最近、不在安全区、没有离家太远的活人
      let target: P | null = null;
      let best = Infinity;
      for (const p of this.players.values()) {
        if (p.dead || inVillage(p.x, p.y)) continue;
        if (def.isBoss && !inBossArea(e.type, p.x, p.y)) continue; // 首领只迎战进入各自区域的玩家
        if (Math.hypot(p.x - e.homeX, p.y - e.homeY) > e.leash + 40) continue;
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (d <= e.aggro && d < best) { best = d; target = p; }
      }
      // 被攻击的怪物即使超出仇恨也会短暂追击
      if (!target) {
        let last: { name: string; t: number } | null = null;
        for (const [name, t] of e.damagers) if (now - t < 4000 && (!last || t > last.t)) last = { name, t };
        if (last) {
          const p = this.players.get(last.name);
          if (p && !p.dead && !inVillage(p.x, p.y) && Math.hypot(p.x - e.homeX, p.y - e.homeY) <= e.leash + 40) {
            target = p;
            best = Math.hypot(p.x - e.x, p.y - e.y);
          }
        }
      }

      // 击退
      if (Math.abs(e.kx) > 1 || Math.abs(e.ky) > 1) {
        this.tryMoveEnemy(e, e.kx * dt, e.ky * dt);
        const decay = Math.max(0, 1 - 9 * dt);
        e.kx *= decay; e.ky *= decay;
      }

      // 壁垒词缀护盾脱战后缓慢恢复
      if (e.maxShield > 0 && e.shield < e.maxShield && now - e.shieldAt > 3500) {
        e.shield = Math.min(e.maxShield, e.shield + e.maxShield * 0.14 * dt);
      }

      // 普攻/远程先进入前摇；眩晕会打断，蓄力结束后再结算，给走位与翻滚留出反应时间。
      if (e.windupKind) {
        if (now < e.stunUntil) { e.windupUntil = 0; e.windupKind = null; }
        else if (now < e.windupUntil) continue;
        else { this.resolveWindup(e, def, target); continue; }
      }

      if (target && homeDist <= e.leash) {
        const ang = Math.atan2(target.y - e.y, target.x - e.x);
        if (def.isBoss) {
          this.updateBoss(e, def, target, ang, now, dt);
        } else if (now >= e.stunUntil) {
          const enraged = e.affix === "berserk" && e.hp <= e.maxHp * 0.5;
          const moveMult = enraged ? 1.4 : 1;
          const slowMult = this.slowMult(e, now);
          if (e.affix === "summoner") {
            if (!e.nextSummonAt) e.nextSummonAt = now + 4000;
            if (now >= e.nextSummonAt) {
              e.nextSummonAt = now + 11000;
              this.summonAdds(e, def.summonType ?? "wolf", 1, now, 30000, 0.6);
              this.broadcast({ t: "fx", kind: "summon", id: e.id, x: e.x, y: e.y });
            }
          }
          e.aim = ang;
          if (def.ranged) {
            if (best <= e.range && now >= e.nextAttack && this.hasLos(e.x, e.y, target.x, target.y)) {
              const ms = 420;
              e.nextAttack = now + e.cd * 1000 + ms;
              e.windupUntil = now + ms; e.windupKind = "ranged"; e.windupAng = ang;
              this.broadcast({ t: "fx", kind: "enemyCast", id: e.id, x: e.x, y: e.y, aim: ang, etype: e.type, windup: ms });
            } else if (best > 165) {
              this.tryMoveEnemy(e, Math.cos(ang) * e.speed * moveMult * slowMult * dt, Math.sin(ang) * e.speed * moveMult * slowMult * dt);
            } else if (best < 85) {
              this.tryMoveEnemy(e, -Math.cos(ang) * e.speed * 0.7 * moveMult * slowMult * dt, -Math.sin(ang) * e.speed * 0.7 * moveMult * slowMult * dt);
            }
          } else if (best <= e.range + e.radius && now >= e.nextAttack) {
            const ms = 320;
            e.nextAttack = now + e.cd * 1000 + ms;
            e.windupUntil = now + ms; e.windupKind = "melee"; e.windupAng = ang;
            this.broadcast({ t: "fx", kind: "enemyCast", id: e.id, x: e.x, y: e.y, aim: ang, etype: e.type, windup: ms });
          } else if (best > e.range + e.radius - 8) {
            const sp = e.speed * moveMult * slowMult * dt;
            this.tryMoveEnemy(e, Math.cos(ang) * sp, Math.sin(ang) * sp);
          }
        }
      } else {
        if (def.isBoss && e.engaged) this.bossReset(e);
        if (homeDist > 6) {
          const ang = Math.atan2(e.homeY - e.y, e.homeX - e.x);
          const sp = e.speed * 0.8 * dt;
          this.tryMoveEnemy(e, Math.cos(ang) * sp, Math.sin(ang) * sp);
        } else if (homeDist <= e.leash && !e.summonedBy) {
          // 脱战回血
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.08 * dt);
          if (def.isBoss && e.bossScaled && e.hp >= e.maxHp) {
            // 满血后恢复基础面板，等待下一次交战重新缩放
            e.maxHp = def.maxHp; e.hp = def.maxHp; e.bossScaled = false;
            e.shield = e.maxShield;
          }
        }
      }
    }
    // Summons never respawn. Remove their finished entities instead of retaining
    // one more corpse in every subsequent full snapshot on a long-lived world.
    if (this.enemies.some(e => e.summonedBy && e.dead)) this.enemies = this.enemies.filter(e => !e.summonedBy || !e.dead);
    // 简单分离，避免怪物完全重叠
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (b.dead) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = a.radius + b.radius;
        if (d > 0.01 && d < min) {
          const push = ((min - d) / 2) * 0.6;
          const nx = dx / d, ny = dy / d;
          this.tryMoveEnemy(a, -nx * push, -ny * push);
          this.tryMoveEnemy(b, nx * push, ny * push);
        }
      }
    }
  }

  private hasLos(x1: number, y1: number, x2: number, y2: number): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 14));
    for (let i = 1; i < steps; i++) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      if (isSolidAt(x, y, this.flags)) return false;
    }
    return true;
  }

  private slowMult(e: Enemy, now: number): number {
    return now < e.slowUntil ? Math.max(0.15, 1 - e.slowFactor) : 1;
  }

  private summonAdds(owner: Enemy, type: EnemyType, count: number, now: number, ttlMs: number, hpMult: number) {
    const def = ENEMY_DEFS[type];
    if (!def) return;
    for (let i = 0; i < count; i++) {
      let px = owner.x, py = owner.y;
      for (let tries = 0; tries < 14; tries++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = owner.radius + 22 + Math.random() * 42;
        const x = owner.x + Math.cos(ang) * dist, y = owner.y + Math.sin(ang) * dist;
        if (canStand(x, y, Math.min(def.radius, 15), this.flags) && Math.hypot(x - owner.homeX, y - owner.homeY) <= owner.leash) {
          px = x; py = y; break;
        }
      }
      const hp = Math.max(1, Math.round(def.maxHp * hpMult));
      this.enemies.push({
        id: `sum_${this.seq++}`, type, homeX: px, homeY: py, x: px, y: py,
        maxHp: hp, hp, speed: def.speed, dmg: Math.max(1, Math.round(def.dmg * (hpMult < 1 ? 0.75 : 0.85))),
        range: def.range, cd: def.cd, aggro: def.aggro, leash: owner.leash, respawn: 1, gold: [0, 0],
        radius: def.radius, dead: false, respawnAt: 0, nextAttack: now + 700, kx: 0, ky: 0,
        windupUntil: 0, windupKind: null, windupAng: 0,
        bossScaled: false, nextSpecialAt: 0, damagers: new Map(),
        affix: null, elite: false, summonedBy: owner.id, expiresAt: now + ttlMs,
        shield: 0, maxShield: 0, shieldAt: 0, stunUntil: 0, aim: 0, nextSummonAt: 0,
        engaged: false, phase: 1, slowUntil: 0, slowFactor: 0, castUntil: 0, nextSlamAt: 0, nextBreathAt: 0, nextOrbsAt: 0, nextAddsAt: 0,
      });
    }
  }

  private startTelegraph(e: Enemy, skill: Telegraph["skill"], x: number, y: number, radius: number, arc: number, aim: number, dmg: number, now: number, castMs: number) {
    const id = this.tgSeq++;
    this.telegraphs.push({ id, enemyId: e.id, skill, x, y, radius, arc, aim, startAt: now, hitAt: now + castMs, dmg });
    this.broadcast({ t: "fx", kind: "telegraph", id, enemy: e.id, skill, x, y, radius, arc, aim, dur: castMs, startAt: now, hitAt: now + castMs });
  }

  private cancelTelegraphs(enemyId: string) {
    const removed = this.telegraphs.filter((t) => t.enemyId === enemyId);
    if (!removed.length) return;
    this.telegraphs = this.telegraphs.filter((t) => t.enemyId !== enemyId);
    for (const t of removed) this.broadcast({ t: "fx", kind: "telegraphCancel", id: t.id });
  }

  private updateTelegraphs(now: number) {
    if (!this.telegraphs.length) return;
    const keep: Telegraph[] = [];
    for (const tg of this.telegraphs) {
      if (now < tg.hitAt) { keep.push(tg); continue; }
      this.broadcast({ t: "fx", kind: "telegraphBurst", at: now, id: tg.id, skill: tg.skill, x: tg.x, y: tg.y, radius: tg.radius, arc: tg.arc, aim: tg.aim });
      const owner = this.enemies.find((e) => e.id === tg.enemyId);
      if (!owner || owner.dead) continue;
      for (const p of [...this.players.values()]) {
        if (p.dead || inVillage(p.x, p.y)) continue;
        const dx = p.x - tg.x, dy = p.y - tg.y;
        const d = Math.hypot(dx, dy);
        const inside = tg.skill === "breath"
          ? d <= tg.radius + 8 && (d < 14 || Math.abs(this.normAngle(Math.atan2(dy, dx) - tg.aim)) <= tg.arc / 2)
          : d <= tg.radius + 6;
        if (inside) this.hurtPlayer(p, tg.dmg, undefined, { pvp: false });
      }
    }
    this.telegraphs = keep;
  }

  private bossReset(e: Enemy) {
    this.cancelTelegraphs(e.id);
    e.engaged = false; e.phase = 1; e.castUntil = 0;
    e.nextSlamAt = 0; e.nextBreathAt = 0; e.nextOrbsAt = 0; e.nextAddsAt = 0; e.nextAttack = 0;
    e.windupUntil = 0; e.windupKind = null; e.windupAng = 0;
  }

  private resolveWindup(e: Enemy, def: EnemyDef, target: P | null) {
    const kind = e.windupKind;
    e.windupKind = null; e.windupUntil = 0;
    if (!kind) return;
    const hasTarget = !!target && !target.dead;
    const ang = hasTarget ? Math.atan2(target!.y - e.y, target!.x - e.x) : e.windupAng;
    e.aim = ang;
    if (kind === "ranged") {
      if (!hasTarget) return;
      if (!this.hasLos(e.x, e.y, target!.x, target!.y)) return;
      const enraged = e.affix === "berserk" && e.hp <= e.maxHp * 0.5;
      const proj = def.projectile ?? "arrow";
      this.spawnProjectile("", proj, e.x + Math.cos(ang) * 16, e.y + Math.sin(ang) * 16, ang, proj === "arrow" ? 265 : 230, e.dmg * (enraged ? 1.3 : 1), 0, true, 2.2, 6);
      return;
    }
    this.broadcast({ t: "fx", kind: "enemySwing", id: e.id, x: e.x, y: e.y, aim: ang });
    if (!hasTarget) return;
    const d = Math.hypot(target!.x - e.x, target!.y - e.y);
    if (d > e.range + e.radius + 14) return; // 前摇期间走开即可落空
    if (kind === "bossMelee") this.hurtPlayer(target, e.dmg, undefined, { pvp: false });
    else {
      const enraged = e.affix === "berserk" && e.hp <= e.maxHp * 0.5;
      this.hurtPlayer(target, e.dmg * (enraged ? 1.3 : 1), undefined, { pvp: false });
    }
  }

  // 区域首领：三阶段，预警砸地 / 扇形吐息 / 弹幕 / 召唤
  private updateBoss(e: Enemy, def: EnemyDef, target: P, ang: number, now: number, dt: number) {
    const kit = BOSS_KITS[def.kit ?? "moloch"];
    if (!kit) return;
    if (!e.engaged) {
      e.engaged = true;
      const ratio0 = e.hp / e.maxHp;
      e.phase = ratio0 > 0.66 ? 1 : ratio0 > 0.33 ? 2 : 3;
      e.castUntil = 0;
      e.nextOrbsAt = now + 900;
      e.nextSlamAt = now + 1700;
      e.nextBreathAt = now + 2400;
      e.nextAddsAt = now + 3000;
      e.nextAttack = now + 500;
    }
    const ratio = e.hp / e.maxHp;
    const np = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
    if (np !== e.phase) {
      const up = np > e.phase;
      e.phase = np;
      if (up) {
        this.broadcast({ t: "fx", kind: "bossPhase", id: e.id, x: e.x, y: e.y, phase: np });
        this.broadcastToast(`${enemyLabel(e)}进入${np === 2 ? "第二阶段" : "第三阶段"}：${kit.phases[np - 2]}！`);
        e.castUntil = 0;
        e.nextSlamAt = now + 900;
        e.nextBreathAt = now + 1100;
        e.nextOrbsAt = now + 500;
        e.nextAddsAt = now + 2200;
      }
    }
    e.aim = ang;
    const d = Math.hypot(target.x - e.x, target.y - e.y);
    // 二阶段起：无预警快速弹幕（走位/翻滚躲避）
    if (e.phase >= 2 && now >= e.nextOrbsAt && now >= e.castUntil) {
      e.nextOrbsAt = now + (e.phase === 3 ? 3000 : 3600);
      const n = e.phase === 3 ? 14 : 12;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n + now * 0.001;
        this.spawnProjectile("", "orb", e.x, e.y, a, e.phase === 3 ? 200 : 185, 16, 0, true, 3.4, 8);
      }
      this.broadcast({ t: "fx", kind: "nova", x: e.x, y: e.y });
    }
    if (now < e.castUntil) return;
    let acted = false;
    if (e.phase >= 3 && now >= e.nextAddsAt) {
      e.nextAddsAt = now + 12000;
      const adds = this.enemies.filter((x) => !x.dead && x.summonedBy === e.id).length;
      if (adds < 4) {
        const count = Math.min(2, 4 - adds);
        if (kit.adds[0] === kit.adds[1]) this.summonAdds(e, kit.adds[0], count, now, 45000, 1);
        else {
          this.summonAdds(e, kit.adds[0], 1, now, 45000, 1);
          if (count > 1) this.summonAdds(e, kit.adds[1], count - 1, now, 45000, 1);
        }
        this.broadcast({ t: "fx", kind: "summon", id: e.id, x: e.x, y: e.y });
        e.castUntil = now + 550;
        acted = true;
      }
    }
    if (!acted && now >= e.nextSlamAt) {
      if (d <= 300) {
        if (def.kit === "star") {
          // 陨石雨：落点中心 + 环形爆点依次坠落
          const count = e.phase === 3 ? 5 : 3;
          for (let i = 0; i < count; i++) {
            const a = (Math.PI * 2 * i) / Math.max(1, count - 1) + now * 0.0007;
            const ox = i === 0 ? 0 : Math.cos(a) * (count === 3 ? 92 : 86);
            const oy = i === 0 ? 0 : Math.sin(a) * (count === 3 ? 92 : 86);
            this.startTelegraph(e, "meteor", target.x + ox, target.y + oy, count === 5 ? 76 : 68, 0, 0, Math.round(e.dmg * 0.85), now + i * 150, 1000 + i * 150);
          }
        } else {
          this.startTelegraph(e, "slam", target.x, target.y, e.phase === 3 ? 98 : 86, 0, 0, e.dmg, now, 1000);
        }
        e.nextSlamAt = now + (e.phase === 3 ? 4700 : 5400);
        e.castUntil = now + (def.kit === "star" ? (e.phase === 3 ? 1750 : 1400) : 1050);
        acted = true;
      } else e.nextSlamAt = now + 700;
    }
    if (!acted && e.phase >= 2 && now >= e.nextBreathAt) {
      if (d <= 230) {
        if (def.kit === "star") {
          // 星光柱：先锁定目标脚下，三阶段再追加一发侧向光柱
          this.startTelegraph(e, "pillar", target.x, target.y, e.phase === 3 ? 62 : 54, 0, 0, Math.round(e.dmg * 0.95), now, 1060);
          if (e.phase === 3) {
            const bx = target.x + Math.cos(ang + 1.2) * 74, by = target.y + Math.sin(ang + 1.2) * 74;
            this.startTelegraph(e, "pillar", bx, by, 62, 0, 0, Math.round(e.dmg * 0.95), now + 160, 1220);
          }
          e.nextBreathAt = now + (e.phase === 3 ? 4600 : 5800);
          e.castUntil = now + (e.phase === 3 ? 1280 : 1120);
        } else {
          this.startTelegraph(e, "breath", e.x, e.y, 175, 1.15, ang, Math.round(e.dmg * 0.8), now, 1150);
          e.nextBreathAt = now + (e.phase === 3 ? 5000 : 6200);
          e.castUntil = now + 1200;
        }
        acted = true;
      } else e.nextBreathAt = now + 700;
    }
    if (acted) return;
    if (d <= e.range + e.radius && now >= e.nextAttack) {
      const ms = 420;
      e.nextAttack = now + e.cd * 1000 + ms;
      e.windupUntil = now + ms; e.windupKind = "bossMelee"; e.windupAng = ang;
      this.broadcast({ t: "fx", kind: "enemyCast", id: e.id, x: e.x, y: e.y, aim: ang, etype: e.type, windup: ms });
    } else if (d > e.range + e.radius - 8) {
      const sp = e.speed * (e.phase === 3 ? 1.15 : 1) * this.slowMult(e, now) * dt;
      this.tryMoveEnemy(e, Math.cos(ang) * sp, Math.sin(ang) * sp);
    }
  }

  private tryMoveEnemy(e: Enemy, dx: number, dy: number) {
    const r = Math.min(e.radius, 15);
    if (dx) {
      const nx = e.x + dx;
      if (canStand(nx, e.y, r, this.flags)) e.x = nx;
    }
    if (dy) {
      const ny = e.y + dy;
      if (canStand(e.x, ny, r, this.flags)) e.y = ny;
    }
  }

  private updateProjectiles(now: number, dt: number) {
    const alive: Projectile[] = [];
    for (const pr of this.projectiles) {
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.ttl -= dt;
      if (pr.ttl <= 0) continue;
      const tile = tileAt(pr.x, pr.y);
      if (tile === T.Vine && !this.flags.vines) {
        if (pr.kind === "fireball") { this.openVines(pr.owner); continue; }
        if (isSolidAt(pr.x, pr.y, this.flags)) continue;
      } else if (isSolidAt(pr.x, pr.y, this.flags)) {
        continue;
      }
      let hit = false;
      if (pr.enemy) {
        for (const p of this.players.values()) {
          if (p.dead) continue;
          if (Math.hypot(p.x - pr.x, p.y - pr.y) <= 10 + pr.radius) {
            this.hurtPlayer(p, pr.dmg, undefined, { pvp: false });
            hit = true;
            break;
          }
        }
      } else {
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (Math.hypot(e.x - pr.x, e.y - pr.y) <= e.radius + pr.radius + 2) {
            const crit = Math.random() < pr.critChance;
            const owner = this.players.get(pr.owner);
            this.hurtEnemy(e, pr.dmg * (crit ? 1.75 : 1), owner, crit, "enemy", undefined, pr.kind === "fireball" ? "fireball" : undefined);
            if (!e.dead && pr.slow > 0 && pr.slowMs > 0) this.applySlow(e, pr.slow, pr.slowMs, now);
            hit = true;
            break;
          }
        }
        if (!hit) {
          const owner = this.players.get(pr.owner);
          if (owner) {
            for (const other of this.players.values()) {
              if (other === owner || other.dead) continue;
              if (!this.canPvp(owner, other)) continue;
              if (Math.hypot(other.x - pr.x, other.y - pr.y) <= 10 + pr.radius) {
                const crit = Math.random() < pr.critChance;
                this.hurtPlayer(other, pr.dmg * (crit ? 1.75 : 1), owner, { pvp: true, crit, projectileKind: pr.kind === "fireball" ? "fireball" : undefined });
                hit = true;
                break;
              }
            }
          }
        }
      }
      if (!hit) alive.push(pr);
    }
    this.projectiles = alive;
  }

  // ---------- combat ----------
  private canPvp(a: P, b: P): boolean {
    if (a.dead || b.dead || a === b) return false;
    if (inVillage(a.x, a.y) || inVillage(b.x, b.y)) return false;
    if (a.duelWith === b.name && b.duelWith === a.name) return true;
    return inArena(a.x, a.y) && inArena(b.x, b.y);
  }

  private hurtPlayer(target: P, rawDmg: number, attacker: P | undefined, opts: { pvp: boolean; crit?: boolean; projectileKind?: "fireball" }) {
    const now = Date.now();
    if (target.dead || now < target.invulnUntil) return 0;
    if (!opts.pvp && Math.random() < target.stats.dodge) {
      this.broadcast({ t: "fx", kind: "miss", target: target.name, x: target.x, y: target.y });
      return 0;
    }
    const final = Math.max(1, Math.round(rawDmg * (1 - target.stats.dr)));
    target.hp = Math.max(0, target.hp - final);
    this.broadcast({
      t: "fx", kind: "hit", target: target.name, x: target.x, y: target.y - 14,
      dmg: final, crit: !!opts.crit, pvp: opts.pvp, by: attacker?.name ?? null,
      ...(opts.projectileKind ? { projectileKind: opts.projectileKind } : {}),
    });
    if (target.hp > 0) this.combatEdge(target, now);
    if (target.hp <= 0) this.killPlayer(target, attacker?.name, opts.pvp);
    else if (opts.pvp && attacker && target.duelWith !== attacker.name) {
      // 竞技场切磋结束战斗后，脱战回血较慢，这里不做额外处理
    }
    return final;
  }

  private hurtEnemy(e: Enemy, rawDmg: number, attacker: P | undefined, crit: boolean, fxTarget: string, aid?: number, projectileKind?: "fireball") {
    if (e.dead || this.pendingKills.has(e.id)) return;
    const now = Date.now();
    const def = ENEMY_DEFS[e.type];
    if (def.isBoss && !e.bossScaled) {
      const near = [...this.players.values()].filter((p) => !p.dead && (inBossArea(e.type, p.x, p.y) || Math.hypot(p.x - e.x, p.y - e.y) < 160)).length;
      const count = Math.max(1, near);
      const base = Math.round(def.maxHp * (e.elite ? 1.25 : 1));
      e.maxHp = base + Math.round(base * 0.5) * (count - 1);
      e.hp = e.maxHp;
      e.bossScaled = true;
      if (count > 1) this.broadcastToast(`${def.name}被 ${count} 名冒险者惊动，生命提高到了 ${e.maxHp}！`);
    }
    let dmg = rawDmg;
    if (attacker && attacker.stats.lowHpBonus > 0 && attacker.hp < attacker.stats.maxHp * 0.4) {
      dmg *= 1 + attacker.stats.lowHpBonus;
    }
    const final = Math.max(1, Math.round(dmg));
    let hpDmg = final;
    let absorbed = 0;
    if (e.shield > 0) {
      absorbed = Math.min(e.shield, hpDmg);
      e.shield -= absorbed;
      hpDmg -= absorbed;
      e.shieldAt = now;
    }
    if (hpDmg > 0) {
      e.hp = Math.max(0, e.hp - hpDmg);
      if (!def.isBoss) e.stunUntil = Math.max(e.stunUntil, now + (e.affix ? 45 : 75));
    }
    if (attacker) {
      e.damagers.set(attacker.name, now);
      if (attacker.stats.lifesteal > 0 && !attacker.dead && hpDmg > 0) {
        attacker.hp = Math.min(attacker.stats.maxHp, attacker.hp + hpDmg * attacker.stats.lifesteal);
      }
    }
    this.broadcast({
      t: "fx", kind: "hit", target: e.id, x: e.x, y: e.y - e.radius - 8,
      dmg: hpDmg, absorbed, crit, by: attacker?.name ?? null, ...(aid ? { aid } : {}),
      ...(projectileKind ? { projectileKind } : {}),
    });
    if (e.hp <= 0) this.killEnemy(e, attacker, now);
  }

  private finishEnemyDeath(e: Enemy, now: number) {
    const def = ENEMY_DEFS[e.type];
    e.dead = true;
    e.hp = 0;
    e.respawnAt = e.summonedBy ? Number.MAX_SAFE_INTEGER : now + e.respawn * 1000;
    e.kx = 0; e.ky = 0;
    this.cancelTelegraphs(e.id);
    this.broadcast({ t: "fx", kind: "death", enemy: e.id, etype: e.type, x: e.x, y: e.y, boss: !!def.isBoss });
    // 召唤者倒下时，其召唤物一并消散
    if (e.affix === "summoner" || def.isBoss) {
      for (const s of this.enemies) {
        if (!s.dead && s.summonedBy === e.id) {
          s.dead = true; s.hp = 0; s.respawnAt = Number.MAX_SAFE_INTEGER;
          this.broadcast({ t: "fx", kind: "death", enemy: s.id, etype: s.type, x: s.x, y: s.y, boss: false });
        }
      }
    }
    e.damagers.clear();
  }

  private killEnemy(e: Enemy, killer: P | undefined, now: number) {
    if (e.summonedBy) { this.finishEnemyDeath(e, now); return; }
    const def = ENEMY_DEFS[e.type];
    // 参与者 + 他们的在线队友
    const participants = new Set<string>();
    for (const [name, t] of e.damagers) if (now - t < 30000 && this.players.has(name)) participants.add(name);
    if (killer) participants.add(killer.name);
    const recipients = new Set<string>(participants);
    for (const name of participants) {
      const p = this.players.get(name);
      if (!p?.partyId) continue;
      const party = this.parties.get(p.partyId);
      if (party) for (const m of party.members) if (this.players.has(m)) recipients.add(m);
    }
    const notices: RewardNotice[] = [], worldNotices: string[] = [];
    if (!recipients.size) { this.finishEnemyDeath(e, now); return; }
    // Freeze exactly which accounts, drops (including UID/rolls), original
    // bounty and party bonus earned this defeat. Never save stale whole-player
    // snapshots for delayed payouts: players may keep trading or log out.
    const drafts = new Map([...recipients].map(name => [name, structuredClone(this.players.get(name)!)]));
    if (def.isBoss) {
      for (const name of recipients) {
        const p = drafts.get(name);
        if (p) this.grantBossRewards(notices, p, e.type);
      }
      worldNotices.push(`${def.name}被击败了！${e.respawn} 秒后重生。`);
    } else if (e.elite) {
      const partyBonus = this.partyEliteBonus(participants);
      for (const name of recipients) {
        const p = drafts.get(name);
        if (!p) continue;
        let baseGold: number;
        if (e.type === "troll") { this.grantEliteRewards(notices, p); baseGold = 40; }
        else {
          const gold = Math.round(((e.gold[0] + e.gold[1]) / 2) * 1.8);
          baseGold = gold;
          this.giveGold(notices, p, gold, `击败${enemyLabel(e)} +${gold} 金币`);
          const pool = ELITE_POOLS[e.type] ?? ELITE_POOLS.archer;
          this.grantItem(notices, p, pool[Math.floor(Math.random() * pool.length)], "elite");
        }
        const pct = partyBonus.get(name);
        if (pct) {
          const bonus = Math.max(1, Math.round(baseGold * pct));
          this.giveGold(notices, p, bonus, `组队精英奖励 +${bonus} 金币（+${Math.round(pct * 100)}%）`);
        }
      }
      worldNotices.push(`${enemyLabel(e)}被击败了！`);
    } else {
      for (const name of recipients) {
        const p = drafts.get(name);
        if (!p) continue;
        const gold = e.gold[0] + Math.floor(Math.random() * (e.gold[1] - e.gold[0] + 1));
        this.giveGold(notices, p, gold, `击败${ENEMY_DEFS[e.type].name} +${gold} 金币`);
      }
    }
    for (const name of participants) {
      const p = drafts.get(name);
      if (p) this.advanceBounty(notices, p, e.type);
    }
    const credits = [...drafts].map(([name, after]): KillCredit => {
      const before = this.players.get(name)!;
      return { name, gold: after.gold - before.gold, items: after.inventory.slice(before.inventory.length),
        firstBoss: after.bossClears.find(t => !before.bossClears.includes(t)),
        bountyIndex: after.bounty && before.bounty && after.bounty.have > before.bounty.have ? before.bounty.index : undefined };
    });
    const plan: KillPlan = { enemy: e.id, credits, notices, worldNotices };
    if (this.payKill(plan, false)) { this.announceKill(plan, now, false); return; }
    // No death or respawn clock before payout; repeated hits cannot reroll it.
    e.hp = 1; e.kx = e.ky = 0;
    this.cancelTelegraphs(e.id);
    for (const add of this.enemies) if (add.summonedBy === e.id) this.cancelTelegraphs(add.id);
    const job = { plan, journaled: false, retryAt: now + 5000 };
    this.pendingKills.set(e.id, job);
    this.journalKill(job);
    for (const c of credits) this.toast(c.name, "奖励正在结算，系统会自动重试，无需再次击打");
    this.ctx.waitUntil(this.armKillRetry(now).catch(e => console.error("reward retry alarm failed", errMsg(e))));
  }

  private payKill(plan: KillPlan, journaled: boolean) {
    return this.settle([], d => {
      for (const c of plan.credits) {
        const p = d.account(c.name);
        p.gold = Math.floor(p.gold) + c.gold;
        for (const item of c.items) {
          if (ITEMS[item.itemId]?.slot === "spell" && p.inventory.some(i => i.itemId === item.itemId)) p.gold += 50;
          else p.inventory.push(item);
        }
        if (c.firstBoss && !p.bossClears.includes(c.firstBoss)) {
          p.bossClears.push(c.firstBoss); p.bossKills++;
          if (c.firstBoss === "starlord") { p.title = "星陨守望者"; p.cleared = true; }
        }
        if (c.bountyIndex !== undefined && p.bounty?.index === c.bountyIndex && p.bounty.have < p.bounty.need) p.bounty.have++;
      }
      // Atomic with ALL online/offline player changes. If the journal was
      // already consumed, throw so no credits can be applied a second time.
      if (journaled && this.ctx.storage.sql.exec("DELETE FROM meta WHERE key=?", "pendingKill:" + plan.enemy).rowsWritten !== 1)
        throw new Error("missing reward journal");
    });
  }

  private announceKill(plan: KillPlan, now: number, deferred: boolean) {
    const e = this.enemies.find(e => e.id === plan.enemy);
    const killedType = e?.type;
    if (e) this.finishEnemyDeath(e, now);
    if (killedType === "caveboss") this.openStarGate();
    for (const { name } of plan.credits) {
      const p = this.players.get(name);
      if (p) { this.sendSync(p); if (deferred) this.toast(name, "击杀奖励已补发，请查看背包和金币"); }
    }
    if (!deferred) for (const [who, text] of plan.notices) this.toast(who, text);
    for (const text of plan.worldNotices) this.broadcastToast(text);
  }

  private journalKill(job: PendingKill) {
    if (job.journaled) return;
    try {
      this.ctx.storage.sql.exec("INSERT INTO meta (key,value) VALUES (?,?)", "pendingKill:" + job.plan.enemy, JSON.stringify(job.plan));
      job.journaled = true;
    } catch (e) { console.error("reward journal unavailable; defeat not confirmed", errMsg(e)); }
  }

  private async armKillRetry(now: number) {
    const due = await this.ctx.storage.getAlarm();
    if (due === null || due > now + WATCHDOG_MS) await this.ctx.storage.setAlarm(now + WATCHDOG_MS);
  }

  private retryKillCredits(now: number) {
    for (const [id, job] of this.pendingKills) {
      if (job.retryAt > now) continue;
      job.retryAt = now + WATCHDOG_MS;
      if (!this.payKill(job.plan, job.journaled)) { this.journalKill(job); continue; }
      this.pendingKills.delete(id); this.announceKill(job.plan, now, true);
    }
  }

  // 组队击杀精英：队伍里每多一名在线成员，所有在线队员额外 +20% 金币（最多 +60%）
  private partyEliteBonus(participants: Set<string>): Map<string, number> {
    const bonus = new Map<string, number>();
    for (const name of participants) {
      const p = this.players.get(name);
      if (!p?.partyId) continue;
      const party = this.parties.get(p.partyId);
      if (!party) continue;
      const online = party.members.filter((m) => this.players.has(m));
      if (online.length < 2) continue;
      const pct = Math.min(0.6, 0.2 * (online.length - 1));
      for (const m of online) bonus.set(m, Math.max(bonus.get(m) ?? 0, pct));
    }
    return bonus;
  }

  private advanceBounty(notices: RewardNotice[], p: P, type: string) {
    const b = p.bounty;
    if (!b || b.type !== type || b.have >= b.need) return;
    b.have++;
    if (b.have >= b.need) notices.push([p.name, `悬赏完成：${ENEMY_DEFS[type]?.name ?? type} ${b.need}/${b.need}，可领取 ${b.gold} 金币`]);
  }

  private handleBounty(p: P, msg: any) {
    if (String(msg.action || "") !== "claim") return;
    const b = p.bounty;
    if (!b) return;
    if (b.have < b.need) { this.toast(p.name, "悬赏尚未完成"); return; }
    const reward = b.gold;
    const label = ENEMY_DEFS[b.type]?.name ?? b.type;
    if (!this.settle([p.name], d => {
      const draft = d.edit(p); draft.bounty = makeBounty(b.index + 1);
      draft.gold = Math.floor(draft.gold) + reward;
    }, { p, op: msg.op })) return;
    this.toast(p.name, `领取悬赏 ${label} +${reward} 金币`);
    this.sendSync(p);
  }

  private giveGold(notices: RewardNotice[], p: P, amount: number, msg?: string) {
    if (amount <= 0) return;
    p.gold = Math.floor(p.gold) + Math.floor(amount);
    if (msg) notices.push([p.name, msg]);
  }

  private grantItem(notices: RewardNotice[], p: P, itemId: string, kind: "plain" | "chest" | "elite" | "boss" = "plain"): boolean {
    const def = ITEMS[itemId];
    if (!def) return false;
    if (def.slot === "spell" && p.inventory.some((i) => i.itemId === itemId)) {
      p.gold = Math.floor(p.gold) + 50;
      notices.push([p.name, `已拥有「${def.name}」，转化为 50 金币`]);
      return false;
    }
    const inst: ItemInstance = { uid: crypto.randomUUID(), itemId };
    const q = def.slot === "spell" || kind === "plain" ? 0 : rollQuality(kind);
    if (q > 0) {
      inst.q = q;
      inst.affixes = rollAffixes(itemId, q);
    }
    p.inventory.push(inst);
    notices.push([p.name, `获得装备：${def.name}${q > 0 ? `（${QUALITY_NAMES[q]}）` : ""}`]);
    if (inst.affixes?.length) notices.push([p.name, `词条：${inst.affixes.map(affixText).join("、")}`]);
    return true;
  }

  private grantEliteRewards(notices: RewardNotice[], p: P) {
    this.grantItem(notices, p, "great_sword", "elite");
    this.grantItem(notices, p, "blood_amulet", "elite");
    this.giveGold(notices, p, 40, "击败森林巨魔 +40 金币");
  }

  private grantBossRewards(notices: RewardNotice[], p: P, bossType = "boss") {
    const first = !p.bossClears.includes(bossType);
    if (first) {
      p.bossClears.push(bossType);
      p.bossKills = Math.max(0, p.bossKills || 0) + 1;
      const rewards: Record<string, { name: string; items: string[]; gold: number }> = {
        boss: { name: "遗迹守卫", items: ["ember_staff", "iron_armor", "berserker_ring"], gold: 200 },
        mireboss: { name: "腐沼领主", items: ["frost_wand", "mana_robe", "frost_nova"], gold: 240 },
        caveboss: { name: "地脉守卫", items: ["chain_lightning", "dragon_scale", "blood_reaper"], gold: 320 },
        starlord: { name: "星陨守望", items: ["starfall_blade", "starweave_robe", "astral_eye", "meteor"], gold: 500 },
      };
      const r = rewards[bossType] ?? rewards.boss;
      notices.push([p.name, `首杀奖励：${r.name}的宝藏！`]);
      for (const id of r.items) this.grantItem(notices, p, id, "boss");
      this.giveGold(notices, p, r.gold, `首杀${r.name} +${r.gold} 金币`);
    } else {
      const repeat: Record<string, { name: string; gold: number }> = {
        boss: { name: "遗迹守卫", gold: 80 },
        mireboss: { name: "腐沼领主", gold: 100 },
        caveboss: { name: "地脉守卫", gold: 120 },
        starlord: { name: "星陨守望", gold: 200 },
      };
      const rr = repeat[bossType] ?? repeat.boss;
      this.giveGold(notices, p, rr.gold, `再次击败${rr.name} +${rr.gold} 金币`);
      this.grantItem(notices, p, BOSS_REPEAT_POOL[Math.floor(Math.random() * BOSS_REPEAT_POOL.length)], "elite");
    }
  }

  private openVines(by: string) {
    if (this.flags.vines) return;
    if (!this.persistFlags({ ...this.flags, vines: true }, by)) return;
    const cx = (VINE_TILES[1].tx + 0.5) * TILE;
    const cy = (VINE_TILES[1].ty + 0.5) * TILE;
    this.broadcast({ t: "fx", kind: "gate", gate: "vines", x: cx, y: cy });
    this.broadcastToast(`${this.players.get(by)?.name ?? "冒险者"} 用火球烧毁了遗迹入口的藤蔓！`);
    this.pushFlags();
  }

  private breakBoulder(by: P) {
    if (this.flags.boulder) return;
    if (!this.persistFlags({ ...this.flags, boulder: true }, by.name)) return;
    const cx = (CRACK_TILE.tx + 0.5) * TILE;
    const cy = (CRACK_TILE.ty + 0.5) * TILE;
    this.broadcast({ t: "fx", kind: "gate", gate: "boulder", x: cx, y: cy });
    this.broadcastToast(`${by.name} 用裂岩巨剑击碎了裂纹巨岩，古树秘境显现！`);
    this.pushFlags();
  }

  private persistFlags(next: WorldFlags, by: string) {
    try {
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO meta (key, value) VALUES ('flags', ?)`, JSON.stringify(next));
      this.flags = next; return true;
    } catch (e) {
      console.error("persistFlags failed", errMsg(e));
      this.toast(by, "世界进度未能保存，请稍后再试"); return false;
    }
  }

  private openStarGate() {
    if (this.flags.starGate) return;
    if (!this.persistFlags({ ...this.flags, starGate: true }, "")) return;
    const x = (STAR_GATE_TILE.tx + 0.5) * TILE, y = (STAR_GATE_TILE.ty + 0.5) * TILE;
    this.pushFlags();
    this.broadcast({ t: "fx", kind: "gate", gate: "starGate", x, y });
    this.broadcastToast("地脉守卫倒下，龙眠洞窟尽头的星门缓缓开启！");
  }

  private pushFlags() {
    this.broadcast({ t: "flags", flags: this.flags });
  }

  private applySlow(e: Enemy, slow: number, ms: number, now: number) {
    const s = Math.max(0, Math.min(0.9, slow));
    if (s <= 0 || ms <= 0) return;
    if (now >= e.slowUntil || s >= e.slowFactor) e.slowFactor = s;
    e.slowUntil = Math.max(e.slowUntil, now + ms);
  }

  private spawnProjectile(owner: string, kind: Projectile["kind"], x: number, y: number, aim: number, speed: number, dmg: number, critChance: number, enemy: boolean, ttl: number, radius: number, slow = 0, slowMs = 0) {
    const id = this.projSeq++;
    this.projectiles.push({
      id, owner, enemy, kind, x, y, vx: Math.cos(aim) * speed, vy: Math.sin(aim) * speed,
      ttl, dmg, critChance, radius, slow, slowMs,
    });
  }

  private normAngle(a: number) {
    const turn = 2 * Math.PI;
    const bounded = a % turn;
    return bounded > Math.PI ? bounded - turn : bounded < -Math.PI ? bounded + turn : bounded;
  }

  // ---------- client messages ----------
  private handleMessage(p: P, msg: any, now: number) {
    switch (msg.t) {
      case "input": {
        // Echo opaque state-edge IDs only. Time, speed and coordinates still
        // come solely from this world; no separate ack messages or storage.
        if (Number.isSafeInteger(msg.q) && msg.q > 0 && msg.q <= 0x7fffffff) {
          if (msg.q !== p.moveQ) {
            p.moveQ = msg.q;
            p.moveAt = this.timer === null ? now : Math.max(now - 250, this.lastStep || now);
          }
        } else { p.moveQ = p.moveAt = undefined; }
        const k = msg.keys || {};
        p.keys = { up: !!k.up, down: !!k.down, left: !!k.left, right: !!k.right };
        p.inputUntil = mask(p.keys) ? now + MOVE_LEASE_MS : 0;
        if (typeof msg.aim === "number" && Number.isFinite(msg.aim)) p.aim = msg.aim;
        break;
      }
      case "attack":
        if (typeof msg.aim === "number" && Number.isFinite(msg.aim)) p.aim = msg.aim;
        this.tryAttack(p, now, Number.isSafeInteger(msg.aid) && msg.aid > 0 && msg.aid <= 0x7fffffff ? msg.aid : undefined, msg.lag, msg.lagP, msg.lagTargets, msg.pveAssist === 1); break;
      case "cast":
        if (typeof msg.aim === "number" && Number.isFinite(msg.aim)) p.aim = msg.aim;
        this.tryCast(p, now, Number.isSafeInteger(msg.aid) && msg.aid > 0 && msg.aid <= 0x7fffffff ? msg.aid : undefined, msg.lag); break;
      case "dash":
        if (typeof msg.aim === "number" && Number.isFinite(msg.aim)) p.aim = msg.aim;
        this.tryDash(p, now); break;
      case "interact": this.tryInteract(p, now); break;
      case "travel": this.tryTravel(p, msg, now); break;
      case "equip": this.tryEquip(p, msg, now); break;
      case "enhance": this.tryEnhance(p, msg, now); break;
      case "bounty": this.handleBounty(p, msg); break;
      case "chat": this.handleChat(p, msg); break;
      case "social": this.handleSocial(p, msg, now); break;
      case "party": this.handleParty(p, msg, now); break;
      case "trade": this.handleTrade(p, msg, now); break;
      case "market": this.handleMarket(p, msg, now); break;
      case "duel": this.handleDuel(p, msg, now); break;
      default: break;
    }
  }

  private tryAttack(p: P, now: number, aid?: number, lagRaw?: unknown, lagPlayerRaw?: unknown, rawTargets?:unknown, pveAssist=false) {
    if (p.dead || now < p.nextAttack) return;
    const lag = clampLag(lagRaw), when = now - lag;
    const lagP = clampLag(lagPlayerRaw ?? lagRaw);
    const view = (id: string, x: number, y: number) => lag > 0 ? this.history.at(id, when) ?? { x, y } : { x, y };

    const w = this.equippedDef(p, "weapon");
    const st = p.stats;
    const range = st.range, arc = st.arc, dmg = st.dmg;
    p.nextAttack = now + st.cd * 1000;
    this.combatEdge(p, now);
    // 巨剑击碎巨岩
    if (st.breaksCrack && !this.flags.boulder) {
      const cx = (CRACK_TILE.tx + 0.5) * TILE, cy = (CRACK_TILE.ty + 0.5) * TILE;
      const d = Math.hypot(cx - p.x, cy - p.y);
      if (d <= range + 44 && Math.abs(this.normAngle(Math.atan2(cy - p.y, cx - p.x) - p.aim)) <= 0.95) this.breakBoulder(p);
    }
    if (w?.projectile) {
      this.broadcast({ t: "fx", kind: "swing", ...(aid ? { aid, at: now } : {}), user: p.name, x: p.x, y: p.y, aim: p.aim, weapon: w?.id ?? "fist", range });
      const arrow = w.projectile === "arrow";
      this.spawnProjectile(p.name, arrow ? "arrow" : "bolt", p.x + Math.cos(p.aim) * 18, p.y + Math.sin(p.aim) * 18, p.aim, arrow ? 520 : 430, dmg, st.crit, false, arrow ? 1.5 : 1.1, 5, st.slow, st.slowMs);
      return;
    }
    // 近战敌人
    const hits: string[] = [];
    // Never accept a second client-chosen PvP direction. Only existing living
    // authoritative monsters may affect the independently derived PvE aim.
    const mobAim = pveAssist ? assistMeleeAim(p.x,p.y,p.aim,
      this.enemies.filter(e=>!e.dead && !this.pendingKills.has(e.id)).map(e=>({...view(`e:${e.id}`,e.x,e.y),radius:e.radius})), range,arc) : p.aim;
    const rewinds = parseTargetRewinds(rawTargets);
    const bossTarget = (e: Enemy) => !!ENEMY_DEFS[e.type]?.isBoss;
    for (const e of this.enemies) {
      if (e.dead || this.pendingKills.has(e.id)) continue;
      const ep = view(`e:${e.id}`, e.x, e.y);
      const dx = ep.x - p.x, dy = ep.y - p.y;
      const d = Math.hypot(dx, dy);
      if (!meleeHitTest(p.x, p.y, mobAim, range, arc, ep.x, ep.y, e.radius, true)) continue;
      hits.push(e.id);
      const crit = Math.random() < st.crit;
      this.hurtEnemy(e, dmg * (crit ? 1.75 : 1), p, crit, "enemy", aid);
      const impulse = knockbackImpulse(st.knockback, e.radius, bossTarget(e));
      if (!e.dead && impulse > 0 && d > 1) {
        e.kx += (dx / d) * impulse;
        e.ky += (dy / d) * impulse;
      }
    }
    this.broadcast({ t: "fx", kind: "swing", ...(aid ? { aid, at: now, hits } : {}), user: p.name, x: p.x, y: p.y, aim: p.aim, weapon: w?.id ?? "fist", range });
    // 近战 PvP
    for (const other of this.players.values()) {
      if (other === p || !this.canPvp(p, other)) continue;
      const ms = rewinds?.get(other.name) ?? lagP;
      const op = ms>0 ? this.history.at(`p:${other.name}`,now-ms) ?? other : other;
      const dx = op.x - p.x, dy = op.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > range + 10) continue;
      if (d > 20 && Math.abs(this.normAngle(Math.atan2(dy, dx) - p.aim)) > arc / 2) continue;
      const crit = Math.random() < st.crit;
      this.hurtPlayer(other, dmg * (crit ? 1.75 : 1), p, { pvp: true, crit });
    }
  }

  private tryCast(p: P, now: number, aid?: number, lagRaw?: unknown) {
    if (p.dead) return;
    const lag = clampLag(lagRaw), when = now - lag;
    const view = (e: Enemy) => lag > 0 ? this.history.at(`e:${e.id}`, when) ?? e : e;
    const def = this.equippedDef(p, "spell");
    if (!def?.spell) { this.toast(p.name, "尚未装备法术。打开背包装备一个法术。"); return; }
    const sp = def.spell;
    if (now < p.nextSpell) return;
    if (Math.abs(p.aim) > 1000) p.aim = 0;
    if (sp.type === "heal" && p.hp >= p.stats.maxHp - 0.5) { this.toast(p.name, "生命值已满"); return; }
    if (p.mp < sp.cost) { this.toast(p.name, "法力不足"); return; }
    p.mp -= sp.cost;
    p.nextSpell = now + sp.cd * 1000;
    const power = sp.power * p.stats.spellPower;
    if (sp.type === "fireball") {
      this.spawnProjectile(p.name, "fireball", p.x + Math.cos(p.aim) * 18, p.y + Math.sin(p.aim) * 18, p.aim, 370, power, p.stats.crit, false, 1.9, 8);
      // Only a successful authoritative cast completes the guide, not a tap, equip, or world gate.
      if (!p.firstFireball && p.opened.includes("forest1")) {
        p.firstFireball = true;
        this.savePlayer(p);
      }
      this.broadcast({ t: "fx", kind: "cast", ...(aid ? { aid, at: now } : {}), user: p.name, spell: "fireball", x: p.x, y: p.y, aim: p.aim });
    } else if (sp.type === "heal") {
      const healed = Math.min(p.stats.maxHp - p.hp, power);
      p.hp += healed;
      this.broadcast({ t: "fx", kind: "heal", ...(aid ? { aid, at: now } : {}), user: p.name, x: p.x, y: p.y, amount: Math.round(healed) });
    } else if (sp.type === "blink") {
      const dist = power;
      let moved = false;
      for (const frac of [1, 0.75, 0.5, 0.28]) {
        const nx = p.x + Math.cos(p.aim) * dist * frac;
        const ny = p.y + Math.sin(p.aim) * dist * frac;
        if (canStand(nx, ny, 9, this.flags)) {
          const fx = p.x, fy = p.y;
          p.x = nx; p.y = ny; p.invulnUntil = Math.max(p.invulnUntil, now + 180);
          this.broadcast({ t: "fx", kind: "blink", ...(aid ? { aid, at: now } : {}), user: p.name, x: fx, y: fy, x2: nx, y2: ny });
          moved = true;
          break;
        }
      }
      if (!moved) { p.mp = Math.min(p.stats.maxMp, p.mp + sp.cost); p.nextSpell = 0; this.toast(p.name, "前方无法闪现"); }
    } else if (sp.type === "chain") {
      const hit = new Set<Enemy>();
      const hits: string[] = [];
      const points = [{ x: p.x, y: p.y }];
      let cx = p.x, cy = p.y, hitDmg = power;
      const bounces = Math.max(1, Math.min(6, Math.floor(sp.bounces ?? 3)));
      for (let b = 0; b < bounces; b++) {
        let bestE: Enemy | null = null;
        let bestD = b === 0 ? sp.range ?? 300 : 180;
        for (const e of this.enemies) {
          if (e.dead || hit.has(e)) continue;
          const ep = view(e);
          const d = Math.hypot(ep.x - cx, ep.y - cy);
          if (d <= bestD + e.radius * 0.5) { bestD = d; bestE = e; }
        }
        if (!bestE) break;
        hit.add(bestE);
        hits.push(bestE.id);
        const bp = view(bestE);
        points.push({ x: bp.x, y: bp.y });
        const crit = Math.random() < p.stats.crit;
        this.hurtEnemy(bestE, hitDmg * (crit ? 1.75 : 1), p, crit, "enemy", aid);
        cx = bestE.x; cy = bestE.y; hitDmg *= 0.75;
      }
      if (points.length === 1) {
        p.mp = Math.min(p.stats.maxMp, p.mp + sp.cost); p.nextSpell = 0;
        this.toast(p.name, "范围内没有可弹射的敌人");
        return;
      }
      this.broadcast({ t: "fx", kind: "chain", ...(aid ? { aid, at: now, hits } : {}), user: p.name, points });
    } else if (sp.type === "nova") {
      const radius = sp.radius ?? 130;
      const hits: string[] = [];
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        const ep = view(e);
        if (Math.hypot(ep.x - p.x, ep.y - p.y) > radius + e.radius * 0.5) continue;
        hits.push(e.id);
        const crit = Math.random() < p.stats.crit;
        this.hurtEnemy(e, power * (crit ? 1.75 : 1), p, crit, "enemy", aid);
        if (!e.dead) this.applySlow(e, sp.slow ?? 0, sp.slowMs ?? 0, now);
      }
      this.broadcast({ t: "fx", kind: "novaSpell", ...(aid ? { aid, at: now, hits } : {}), user: p.name, x: p.x, y: p.y, radius });
    } else if (sp.type === "meteor") {
      const dist = Math.min(sp.range ?? 360, 380);
      const tx = p.x + Math.cos(p.aim) * dist, ty = p.y + Math.sin(p.aim) * dist;
      const radius = sp.radius ?? 110;
      const hits: string[] = [];
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        const ep = view(e);
        if (Math.hypot(ep.x - tx, ep.y - ty) > radius + e.radius * 0.5) continue;
        hits.push(e.id);
        const crit = Math.random() < p.stats.crit;
        this.hurtEnemy(e, power * (crit ? 1.75 : 1), p, crit, "enemy", aid);
        if (!e.dead) this.applySlow(e, sp.slow ?? 0, sp.slowMs ?? 0, now);
      }
      this.broadcast({ t: "fx", kind: "meteor", ...(aid ? { aid, at: now, hits } : {}), user: p.name, x: tx, y: ty, radius });
    }
    if (p.nextSpell > now) this.combatEdge(p, now);
  }

  private tryDash(p: P, now: number) {
    if (p.dead || now < p.nextDash) return;
    let dx = (p.keys.right ? 1 : 0) - (p.keys.left ? 1 : 0);
    let dy = (p.keys.down ? 1 : 0) - (p.keys.up ? 1 : 0);
    if (!dx && !dy) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
    const len = Math.hypot(dx, dy) || 1;
    p.dashX = dx / len; p.dashY = dy / len;
    p.dashUntil = now + 170;
    p.invulnUntil = Math.max(p.invulnUntil, now + 240);
    p.nextDash = now + 1000;
    this.combatEdge(p, now);
    this.broadcast({ t: "fx", kind: "dash", user: p.name, x: p.x, y: p.y, aim: Math.atan2(p.dashY, p.dashX), at: now });
  }

  private tryInteract(p: P, now: number) {
    if (p.dead) return;
    // 宝箱
    for (const c of CHEST_POS) {
      if (Math.hypot(c.x - p.x, c.y - p.y) > 58) continue;
      if (p.opened.includes(c.id)) continue;
      const l = CHEST_LOOT[c.id];
      if (!l) continue;
      const notices: RewardNotice[] = [];
      if (!this.settle([p.name], d => {
        const draft = d.edit(p); draft.opened.push(c.id);
        for (const id of l.items) this.grantItem(notices, draft, id, "chest");
        this.giveGold(notices, draft, l.gold, `宝箱金币 +${l.gold}`);
      })) return;
      this.broadcast({ t: "fx", kind: "chest", chest: c.id, x: c.x, y: c.y });
      this.toast(p.name, `打开了${c.name}！`);
      for (const [who, text] of notices) this.toast(who, text);
      this.sendSync(p);
      return;
    }
    // 神龛：回满、设置存档点并解锁传送目的地
    const shrine = SHRINE_POS_LIST.find((s) => Math.hypot(s.x - p.x, s.y - p.y) <= 60);
    if (shrine) {
      const isNew = !p.waygates.includes(shrine.id);
      if (!this.settle([p.name], d => {
        const draft = d.edit(p);
        if (isNew) draft.waygates.push(shrine.id);
        draft.checkpoint = { x: shrine.x, y: shrine.y };
        draft.hp = draft.stats.maxHp;
        draft.mp = draft.stats.maxMp;
        draft.invulnUntil = Math.max(draft.invulnUntil, now + 500);
      })) return;
      this.broadcast({ t: "fx", kind: "shrine", user: p.name, x: shrine.x, y: shrine.y });
      this.toast(p.name, isNew
        ? `点亮${shrine.name}：生命与法力已回满，存档点已更新，传送目的地已解锁。`
        : `在${shrine.name}休息：生命与法力已回满，存档点已更新。`);
      this.sendSync(p);
      return;
    }
    // 洞窟符文石柱：三座全部点亮后开启地脉之门
    for (const s of SEAL_POS) {
      if (this.flags[s.id as keyof WorldFlags] === true) continue;
      if (Math.hypot(s.x - p.x, s.y - p.y) > 58) continue;
      const next = { ...this.flags };
      if (s.id === "seal1") next.seal1 = true;
      else if (s.id === "seal2") next.seal2 = true;
      else if (s.id === "seal3") next.seal3 = true;
      next.caveGate = next.seal1 && next.seal2 && next.seal3;
      if (!this.persistFlags(next, p.name)) return;
      const count = Number(next.seal1) + Number(next.seal2) + Number(next.seal3);
      this.broadcast({ t: "fx", kind: "seal", user: p.name, x: s.x, y: s.y, count });
      this.pushFlags();
      if (next.caveGate) {
        const gx = ((CAVE_GATE.x0 + CAVE_GATE.x1 + 1) / 2) * TILE;
        const gy = (CAVE_GATE.ty + 0.5) * TILE;
        this.broadcast({ t: "fx", kind: "gate", gate: "caveGate", x: gx, y: gy });
        this.broadcastToast("三座符文石柱同时亮起，地脉之门缓缓开启！");
      } else {
        this.toast(p.name, `符文石柱亮起（${count}/3）`);
      }
      return;
    }
    // 观星台星盘机关：三枚全部点亮后开启天宫核心结界
    for (const s of STAR_SEAL_POS) {
      if (this.flags[s.id as keyof WorldFlags] === true) continue;
      if (Math.hypot(s.x - p.x, s.y - p.y) > 58) continue;
      const next = { ...this.flags };
      if (s.id === "starA") next.starA = true;
      else if (s.id === "starB") next.starB = true;
      else if (s.id === "starC") next.starC = true;
      next.starCore = next.starA && next.starB && next.starC;
      if (!this.persistFlags(next, p.name)) return;
      const count = Number(next.starA) + Number(next.starB) + Number(next.starC);
      this.broadcast({ t: "fx", kind: "starSeal", user: p.name, x: s.x, y: s.y, count });
      this.pushFlags();
      if (next.starCore) {
        const gx = ((STAR_DOOR_ROW.x0 + STAR_DOOR_ROW.x1 + 1) / 2) * TILE;
        const gy = (STAR_DOOR_ROW.ty + 0.5) * TILE;
        this.broadcast({ t: "fx", kind: "gate", gate: "starCore", x: gx, y: gy });
        this.broadcastToast("三枚星盘同时共鸣，天宫核心的结界消散了！");
      } else {
        this.toast(p.name, `星盘机关亮起（${count}/3）`);
      }
      return;
    }
    // 腐沼图腾：转动后开启南部荆棘门
    if (!this.flags.mireGate && Math.hypot(TOTEM_POS.x - p.x, TOTEM_POS.y - p.y) <= 60) {
      if (!this.persistFlags({ ...this.flags, mireGate: true }, p.name)) return;
      const gx = ((MIRE_GATE.x0 + MIRE_GATE.x1 + 1) / 2) * TILE;
      const gy = (MIRE_GATE.ty + 0.5) * TILE;
      this.broadcast({ t: "fx", kind: "gate", gate: "mireGate", x: gx, y: gy });
      this.broadcastToast(`${p.name} 转动了沼泽图腾，腐沼深处的荆棘退去！`);
      this.pushFlags();
    }
  }

  private tryTravel(p: P, msg: any, now: number) {
    if (p.dead) return;
    const id = String(msg.id || "");
    const shrine = SHRINE_POS_LIST.find((s) => s.id === id);
    if (!shrine) return;
    if (!p.waygates.includes(id)) { this.toast(p.name, "尚未点亮该神龛，无法传送"); return; }
    if (p.duelWith) { this.toast(p.name, "决斗中无法传送"); return; }
    const fromX = p.x, fromY = p.y;
    if (!this.settle([p.name], d => {
      const draft = d.edit(p);
      draft.x = shrine.x; draft.y = shrine.y;
      draft.keys = { up: false, down: false, left: false, right: false };
      draft.invulnUntil = Math.max(draft.invulnUntil, now + 1500);
    })) return;
    this.broadcast({ t: "fx", kind: "travel", user: p.name, x: fromX, y: fromY, x2: shrine.x, y2: shrine.y });
    this.toast(p.name, `传送至${shrine.name}`);
    this.sendTo(p.name, { t: "respawn", x: shrine.x, y: shrine.y, now: Date.now() });
  }

  private tryEquip(p: P, msg: any, now: number) {
    if (p.dead) return;
    const slot = msg.slot as EquipSlot;
    if (!["weapon", "armor", "trinket", "spell"].includes(slot)) return;
    const uid = msg.uid === null || msg.uid === undefined || msg.uid === "" ? null : String(msg.uid);
    let itemId: string | null = null;
    if (uid) {
      const inst = p.inventory.find((i) => i.uid === uid);
      if (!inst) { this.toast(p.name, "背包里没有这件装备"); return; }
      const def = ITEMS[inst.itemId];
      if (!def || def.slot !== slot) { this.toast(p.name, "装备槽位不匹配"); return; }
      if (this.isTradeLocked(p, uid)) { this.toast(p.name, "该物品正在交易中，无法更换"); return; }
      itemId = inst.itemId;
    }
    if (!this.settle([p.name], d => {
      const draft = d.edit(p);
      const oldMaxHp = draft.stats.maxHp, oldMaxMp = draft.stats.maxMp;
      const newEquipped: Equipment = { ...draft.equipped };
      if (uid) newEquipped[slot] = uid; else delete newEquipped[slot];
      const newStats = deriveStats(draft.inventory, newEquipped);
      draft.equipped = newEquipped;
      draft.stats = newStats;
      draft.hp = Math.min(newStats.maxHp, draft.hp + Math.max(0, newStats.maxHp - oldMaxHp));
      draft.mp = Math.min(newStats.maxMp, draft.mp + Math.max(0, newStats.maxMp - oldMaxMp));
    }, { p, op: msg.op })) return;
    this.sendSync(p);
    this.toast(p.name, `已装备：${itemId ? itemName(itemId) : "（空）"}`);
    this.broadcast({ t: "fx", kind: "equip", user: p.name, x: p.x, y: p.y });
  }

  private tryEnhance(p: P, msg: any, now: number) {
    if (p.dead) return;
    const uid = String(msg.uid || "");
    const inst = p.inventory.find((i) => i.uid === uid);
    if (!inst) { this.toast(p.name, "背包里没有这件装备"); return; }
    const def = ITEMS[inst.itemId];
    if (!def || def.slot === "spell") { this.toast(p.name, "只有武器、护甲和饰品可以强化"); return; }
    if (this.isTradeLocked(p, uid)) { this.toast(p.name, "交易中的装备无法强化"); return; }
    const plus = Math.max(0, Math.floor(Number(inst.plus) || 0));
    if (plus >= MAX_PLUS) { this.toast(p.name, `已达最大强化等级 +${MAX_PLUS}`); return; }
    const cost = enhanceCost(inst);
    if (Math.floor(p.gold) < cost) { this.toast(p.name, `金币不足，强化需要 ${cost} 金币`); return; }
    if (!this.settle([p.name], d => {
      const draft = d.edit(p);
      draft.gold = Math.floor(draft.gold) - cost;
      draft.inventory.find(i => i.uid === uid)!.plus = plus + 1;
      const oldStats = draft.stats;
      draft.stats = deriveStats(draft.inventory, draft.equipped);
      draft.hp = Math.min(draft.stats.maxHp, draft.hp + Math.max(0, draft.stats.maxHp - oldStats.maxHp));
      draft.mp = Math.min(draft.stats.maxMp, draft.mp + Math.max(0, draft.stats.maxMp - oldStats.maxMp));
    }, { p, op: msg.op })) return;
    this.sendSync(p);
    this.toast(p.name, `强化成功：${def.name} +${plus + 1}（花费 ${cost} 金币）`);
    this.broadcast({ t: "fx", kind: "enhance", user: p.name, x: p.x, y: p.y, aim: now });
  }

  private handleChat(p: P, msg: any) {
    let text = String(msg.text ?? "").trim();
    if (!text) return;
    if (text.length > MAX_CHAT) text = text.slice(0, MAX_CHAT);
    if (text.startsWith("/w ")) {
      const rest = text.slice(3).trim();
      const sp = rest.indexOf(" ");
      if (sp <= 0) { this.toast(p.name, "格式：/w 玩家名 内容"); return; }
      const target = rest.slice(0, sp), body = rest.slice(sp + 1).trim();
      if (!body) return;
      if (!this.players.has(target) || target === p.name) { this.toast(p.name, "目标不在线"); return; }
      this.sendTo(target, { t: "chat", from: p.name, to: target, text: body, private: true });
      this.sendTo(p.name, { t: "chat", system: true, text: `你对 ${target} 说：${body}` });
      return;
    }
    if (text.startsWith("/p ")) {
      const body = text.slice(3).trim();
      if (!body) return;
      const party = p.partyId ? this.parties.get(p.partyId) : null;
      if (!party) { this.toast(p.name, "你不在队伍中"); return; }
      if (msg.partyId !== undefined && msg.partyId !== party.id) { this.toast(p.name, "队伍已变化，消息未发送"); return; }
      for (const m of party.members) if (this.players.has(m)) this.sendTo(m, { t: "chat", from: p.name, text: body, channel: "party" });
      return;
    }
    this.broadcast({ t: "chat", from: p.name, text });
  }

  // 社交：仅返回在线玩家列表（好友不落库；组队/交易/决斗按钮按在线列表操作）
  private handleSocial(p: P, msg: any, _now: number) {
    if (String(msg.action || "") === "list") {
      this.sendTo(p.name, { t: "online", players: [...this.players.keys()] });
    }
  }

  // ---------- party ----------
  private partyViewForPlayer(p: P) {
    if (!p.partyId) return null;
    const party = this.parties.get(p.partyId);
    return party ? this.partyView(party) : null;
  }

  private partyView(party: Party) {
    return {
      id: party.id, leader: party.leader, maxMembers: MAX_PARTY, markers: true,
      members: party.members.map((name) => {
        const p = this.players.get(name);
        return { name, hp: p ? Math.round(p.hp) : 0, maxHp: p ? p.stats.maxHp : 0, online: !!p, dead: p?.dead ?? false, rejoinUntil: this.holds.get(name)?.until };
      }),
    };
  }

  private broadcastParty(party: Party | null, extraMember?: string) {
    if (!party) return;
    const view = this.partyView(party);
    const names = new Set([...party.members, ...(extraMember ? [extraMember] : [])]);
    for (const name of names) this.sendTo(name, { t: "party", party: name === extraMember && !party.members.includes(name) ? null : view });
  }

  private removeFromParty(p: P) {
    const party = p.partyId ? this.parties.get(p.partyId) : null;
    if (party) {
      const next = this.afterDeparture(party, p.name);
      if (!this.writeRoster(Date.now(), next)) { this.toast(p.name, "未能保存退队，仍在原队，请稍后重试"); return; }
      p.partyId = null; this.publishGroup(next);
    }
    this.sendTo(p.name, { t: "party", party: null });
  }

  private handleParty(p: P, msg: any, now: number) {
    const action = String(msg.action || "");
    this.expireSeats(now);
    if (action === "mark") {
      const group = p.partyId ? this.parties.get(p.partyId) : null;
      if (!group || msg.partyId !== group.id || !group.members.includes(p.name) ||
          (msg.kind !== "gather" && msg.kind !== "danger") || now < (p.nextPartyMark || 0)) return;
      // No client-supplied sender, audience, world coordinates, expiration or broadcast rate.
      // Optional map clicks are discrete map tiles. Omit both to mark your own current tile.
      const self = msg.tx === undefined && msg.ty === undefined;
      const tx = self ? Math.floor(p.x / TILE) : msg.tx, ty = self ? Math.floor(p.y / TILE) : msg.ty;
      if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return;
      p.nextPartyMark = now + PARTY_MARK_COOLDOWN_MS;
      const mark = { t: "partyMark", partyId: group.id, from: p.name, kind: msg.kind, tx, ty, expiresAt: now + PARTY_MARK_TTL_MS };
      for (const member of group.members) this.sendTo(member, mark);
      return;
    }
    if (action === "invite") {
      const target = this.players.get(String(msg.target || ""));
      if (!target || target === p) { this.toast(p.name, "目标不在线"); return; }
      if (target.partyId) { this.toast(p.name, "对方已有队伍"); return; }
      if (p.partyId) {
        const party = this.parties.get(p.partyId);
        if (!party) { this.toast(p.name, "队伍状态异常"); return; }
        if (party.leader !== p.name) { this.toast(p.name, "只有队长可以邀请"); return; }
        if (party.members.length >= MAX_PARTY) { this.toast(p.name, `队伍已满（最多 ${MAX_PARTY} 人）`); return; }
      }
      this.partyInvites.set(target.name, { from: p.name, partyId: p.partyId || "", at: now });
      this.sendTo(target.name, { t: "partyInvite", from: p.name });
      this.toast(p.name, `已向 ${target.name} 发出组队邀请`);
      return;
    }
    if (action === "accept") {
      const inv = this.partyInvites.get(p.name);
      if (!inv || now - inv.at > 30000) { this.partyInvites.delete(p.name); this.toast(p.name, "邀请已过期"); return; }
      this.partyInvites.delete(p.name);
      if (p.partyId) { this.toast(p.name, "你已有队伍"); return; }
      const inviter = this.players.get(inv.from);
      if (!inviter) { this.toast(p.name, "邀请者已离线"); return; }
      let party = inviter.partyId ? this.parties.get(inviter.partyId) : null;
      if ((inv.partyId && party?.id !== inv.partyId) || (party && party.leader !== inviter.name)) {
        this.toast(p.name, "邀请者的队伍已变化，请重新邀请"); return;
      }
      if (party && party.members.length >= MAX_PARTY) { this.toast(p.name, "队伍已满"); this.toast(inviter.name, `${p.name} 未能加入，队伍已满`); return; }
      const next = party ? {...party,members:[...party.members,p.name]} :
        {id:crypto.randomUUID(),leader:inviter.name,members:[inviter.name,p.name]};
      if (!this.writeRoster(now,next)) {
        this.partyInvites.set(p.name,inv);
        this.toast(p.name, "未能保存入队，尚未加入，请稍后重试"); return;
      }
      inviter.partyId = p.partyId = next.id; this.publishGroup(next);
      for (const m of next.members) this.toast(m, `${p.name} 加入了队伍`);
      return;
    }
    if (action === "decline") {
      const inv = this.partyInvites.get(p.name);
      if (inv) {
        this.partyInvites.delete(p.name);
        this.toast(inv.from, `${p.name} 拒绝了组队邀请`);
      }
      return;
    }
    if (action === "leave") { this.removeFromParty(p); return; }
  }

  // ---------- trade ----------
  private viewTrade(t: Trade, me: string) {
    const iAmA = me === t.a;
    const otherPlayer = this.players.get(iAmA ? t.b : t.a);
    const theirUids = iAmA ? t.itemsB : t.itemsA;
    const theirGoods = theirUids.map((uid) => {
      const inst = otherPlayer?.inventory.find((i) => i.uid === uid);
      return { itemId: inst?.itemId ?? "", name: inst ? itemName(inst.itemId) : "未知物品" };
    });
    return {
      id: t.id, revision: t.revision, other: iAmA ? t.b : t.a,
      myItems: iAmA ? t.itemsA : t.itemsB, theirItems: iAmA ? t.itemsB : t.itemsA,
      theirGoods,
      myGold: iAmA ? t.goldA : t.goldB, theirGold: iAmA ? t.goldB : t.goldA,
      myConfirm: iAmA ? t.confirmA : t.confirmB, theirConfirm: iAmA ? t.confirmB : t.confirmA,
    };
  }

  private sendTrade(t: Trade) {
    this.sendTo(t.a, { t: "trade", trade: this.viewTrade(t, t.a) });
    this.sendTo(t.b, { t: "trade", trade: this.viewTrade(t, t.b) });
  }

  private isTradeLocked(p: P, uid: string): boolean {
    if (!p.tradeId) return false;
    const tr = this.trades.get(p.tradeId);
    if (!tr) return false;
    return tr.itemsA.includes(uid) || tr.itemsB.includes(uid);
  }

  private cancelTrade(t: Trade, reason: string) {
    this.trades.delete(t.id);
    const a = this.players.get(t.a), b = this.players.get(t.b);
    if (a && a.tradeId === t.id) { a.tradeId = null; this.toast(a.name, reason); this.sendTo(a.name, { t: "trade", trade: null, reason }); }
    if (b && b.tradeId === t.id) { b.tradeId = null; this.toast(b.name, reason); this.sendTo(b.name, { t: "trade", trade: null, reason }); }
  }

  private updateTrades(now: number) {
    for (const t of [...this.trades.values()]) {
      const a = this.players.get(t.a), b = this.players.get(t.b);
      if (!a || !b) { this.cancelTrade(t, "交易对方已离线，交易取消"); continue; }
      if (a.dead || b.dead) { this.cancelTrade(t, "交易取消"); continue; }
      if (Math.hypot(a.x - b.x, a.y - b.y) > 190) { this.cancelTrade(t, "距离太远，交易取消"); continue; }
      const lost = [...t.itemsA].some((uid) => !a.inventory.some((i) => i.uid === uid)) || [...t.itemsB].some((uid) => !b.inventory.some((i) => i.uid === uid));
      if (lost) this.cancelTrade(t, "交易物品发生变化，交易取消");
    }
  }

  private handleTrade(p: P, msg: any, now: number) {
    const action = String(msg.action || "");
    if (action === "request") {
      const target = this.players.get(String(msg.target || ""));
      if (!target || target === p) { this.toast(p.name, "目标不在线"); return; }
      if (p.tradeId || target.tradeId) { this.toast(p.name, "对方正在交易中"); return; }
      if (Math.hypot(p.x - target.x, p.y - target.y) > 120) { this.toast(p.name, "需要靠近对方（同一屏幕）才能交易"); return; }
      if (p.dead || target.dead) { this.toast(p.name, "目标状态无法交易"); return; }
      this.tradeReqs.set(target.name, { from: p.name, at: now });
      this.sendTo(target.name, { t: "tradeRequest", from: p.name });
      this.toast(p.name, `已向 ${target.name} 发出交易请求`);
      return;
    }
    if (action === "accept") {
      const req = this.tradeReqs.get(p.name);
      if (!req) { this.toast(p.name, "交易请求已过期"); return; }
      this.tradeReqs.delete(p.name);
      const from = this.players.get(req.from);
      if (!from) { this.toast(p.name, "对方已离线"); return; }
      if (p.tradeId || from.tradeId) { this.toast(p.name, "有人正在交易中"); return; }
      if (Math.hypot(p.x - from.x, p.y - from.y) > 150 || p.dead || from.dead) { this.toast(p.name, "距离太远，无法交易"); return; }
      const t: Trade = { revision: 0, id: crypto.randomUUID(), a: from.name, b: p.name, itemsA: [], itemsB: [], goldA: 0, goldB: 0, confirmA: false, confirmB: false };
      this.trades.set(t.id, t);
      from.tradeId = t.id; p.tradeId = t.id;
      this.sendTrade(t);
      return;
    }
    if (action === "decline") {
      const req = this.tradeReqs.get(p.name);
      if (req) {
        this.tradeReqs.delete(p.name);
        this.toast(req.from, `${p.name} 拒绝了交易请求`);
      }
      return;
    }
    const t = p.tradeId ? this.trades.get(p.tradeId) : null;
    if (!t) return;
    if ((msg.tradeId !== undefined && msg.tradeId !== t.id) ||
        (msg.revision !== undefined && msg.revision !== t.revision)) {
      this.sendTrade(t); this.toast(p.name, "报价已更新，请重新核对"); return;
    }
    const side = p.name === t.a ? "A" : "B";
    if (action === "offer") {
      const rawItems = Array.isArray(msg.items) ? (msg.items as unknown[]).map((x) => String(x)) : [];
      const items = [...new Set(rawItems)];
      if (items.length > 10) { this.toast(p.name, "一次最多放入 10 件物品"); return; }
      const gold = Math.floor(Number(msg.gold));
      if (!Number.isFinite(gold) || gold < 0) { this.toast(p.name, "金币数量无效"); return; }
      if (gold > Math.floor(p.gold)) { this.toast(p.name, "金币不足"); return; }
      for (const uid of items) {
        const inst = p.inventory.find((i) => i.uid === uid);
        if (!inst) { this.toast(p.name, "物品不在背包中"); return; }
        if (Object.values(p.equipped).includes(uid)) { this.toast(p.name, "请先卸下已装备的物品"); return; }
      }
      if (side === "A") { t.itemsA = items; t.goldA = gold; } else { t.itemsB = items; t.goldB = gold; }
      t.revision++; t.confirmA = false; t.confirmB = false;
      this.sendTrade(t);
      return;
    }
    if (action === "confirm") {
      if (side === "A") t.confirmA = true; else t.confirmB = true;
      if (t.confirmA && t.confirmB) this.executeTrade(t);
      else this.sendTrade(t);
      return;
    }
    if (action === "cancel") { this.cancelTrade(t, `${p.name} 取消了交易`); return; }
  }

  private executeTrade(t: Trade) {
    const a = this.players.get(t.a), b = this.players.get(t.b);
    if (!a || !b) { this.cancelTrade(t, "交易失败：对方已离线"); return; }
    if (a.dead || b.dead || Math.hypot(a.x - b.x, a.y - b.y) > 190) { this.cancelTrade(t, "交易失败：状态已变化"); return; }
    if (t.goldA > Math.floor(a.gold) || t.goldB > Math.floor(b.gold)) { this.cancelTrade(t, "交易失败：金币不足"); return; }
    for (const uid of t.itemsA) {
      const inst = a.inventory.find((i) => i.uid === uid);
      if (!inst || Object.values(a.equipped).includes(uid) || b.inventory.some((i) => i.uid === uid)) { this.cancelTrade(t, "交易失败：物品状态已变化"); return; }
    }
    for (const uid of t.itemsB) {
      const inst = b.inventory.find((i) => i.uid === uid);
      if (!inst || Object.values(b.equipped).includes(uid) || a.inventory.some((i) => i.uid === uid)) { this.cancelTrade(t, "交易失败：物品状态已变化"); return; }
    }
    if (!this.settle([a.name, b.name], d => {
      const left = d.edit(a), right = d.edit(b);
      const invA = left.inventory, invB = right.inventory;
      left.inventory = invA.filter(i => !t.itemsA.includes(i.uid)).concat(invB.filter(i => t.itemsB.includes(i.uid)));
      right.inventory = invB.filter(i => !t.itemsB.includes(i.uid)).concat(invA.filter(i => t.itemsA.includes(i.uid)));
      left.gold = Math.floor(left.gold) - t.goldA + t.goldB;
      right.gold = Math.floor(right.gold) - t.goldB + t.goldA;
    })) {
      // Never silently complete later after a failed consent/settlement attempt.
      t.confirmA = t.confirmB = false; t.revision++; this.sendTrade(t); return;
    }
    a.tradeId = null; b.tradeId = null;
    this.trades.delete(t.id);
    this.sendSync(a); this.sendSync(b);
    for (const p of [a, b]) {
      this.sendTo(p.name, { t: "trade", trade: null, reason: "交易完成" });
      this.toast(p.name, "交易完成！");
      this.broadcast({ t: "fx", kind: "tradeDone", x: p.x, y: p.y });
    }
  }

  // ---------- auction ----------
  private rowInst(r: any): ItemInstance {
    let raw: any = {};
    try { raw = JSON.parse(String(r.inst || "{}")); } catch { raw = {}; }
    const inst: ItemInstance = { uid: String(r.uid), itemId: String(r.item_id) };
    if (Number.isFinite(Number(raw?.plus))) inst.plus = Math.max(0, Math.floor(Number(raw.plus)));
    if (Number.isFinite(Number(raw?.q))) inst.q = Math.max(0, Math.min(3, Math.floor(Number(raw.q))));
    if (Array.isArray(raw?.affixes)) inst.affixes = raw.affixes;
    return inst;
  }

  private expireMarket(now: number): number {
    const sql = this.ctx.storage.sql;
    const rows = sql.exec(`SELECT id, seller, uid, item_id, inst FROM market WHERE expires_at <= ? ORDER BY expires_at LIMIT 50`, now).toArray() as any[];
    let changed = 0;
    for (const r of rows) {
      if (!this.settle([String(r.seller)], d => {
        const data = d.account(String(r.seller));
        if (!data.inventory.some(i => i.uid === r.uid)) data.inventory.push(this.rowInst(r));
        sql.exec(`DELETE FROM market WHERE id=?`, r.id);
      })) continue;
      changed++;
      const p = this.players.get(String(r.seller));
      if (p) this.sendSync(p);
      if (p) this.toast(p.name, `拍卖物品「${itemName(r.item_id)}」已过期，已退回背包`);
    }
    return changed;
  }

  private marketList() {
    const now = Date.now();
    const rows = this.ctx.storage.sql.exec(`SELECT id, seller, uid, item_id, price, expires_at, inst FROM market WHERE expires_at > ? ORDER BY id DESC LIMIT 100`, now).toArray() as any[];
    return rows.map((r) => {
      const inst = this.rowInst(r);
      return {
        id: Number(r.id), seller: String(r.seller), itemId: String(r.item_id), price: Number(r.price), expiresAt: Number(r.expires_at),
        q: inst.q ?? 0, plus: inst.plus ?? 0, affixes: inst.affixes ?? [],
      };
    });
  }

  private sendMarket(name: string) { this.sendTo(name, { t: "marketList", listings: this.marketList(), sales: this.marketSales() }); }

  private broadcastMarket() {
    this.broadcast({ t: "marketList", listings: this.marketList(), sales: this.marketSales() });
  }

  private marketSales() {
    const rows = this.ctx.storage.sql.exec(
      `SELECT id, seller, buyer, item_id, price, income, q, plus, affixes, at FROM market_sales ORDER BY id DESC LIMIT 20`,
    ).toArray() as any[];
    return rows.map((r) => {
      let affixes: any[] = [];
      try { const parsed = JSON.parse(String(r.affixes || "[]")); if (Array.isArray(parsed)) affixes = parsed; } catch { /* ignore */ }
      return {
        id: Number(r.id), seller: String(r.seller), buyer: String(r.buyer), itemId: String(r.item_id),
        price: Number(r.price), income: Number(r.income), q: Number(r.q) || 0, plus: Number(r.plus) || 0,
        affixes, at: Number(r.at),
      };
    });
  }

  private handleMarket(p: P, msg: any, now: number) {
    const action = String(msg.action || "");
    const sql = this.ctx.storage.sql;
    if (action === "list") { this.sendMarket(p.name); return; }
    if (action === "sell") {
      const price = Math.floor(Number(msg.price));
      if (!Number.isFinite(price) || price < 1 || price > 999999) { this.toast(p.name, "价格需在 1 到 999999 金币之间"); return; }
      const uid = String(msg.uid || "");
      const inst = p.inventory.find((i) => i.uid === uid);
      if (!inst) { this.toast(p.name, "物品不在背包中"); return; }
      if (Object.values(p.equipped).includes(uid)) { this.toast(p.name, "请先卸下要出售的装备"); return; }
      if (this.isTradeLocked(p, uid)) { this.toast(p.name, "交易中的物品无法上架"); return; }
      if (!this.settle([p.name], d => {
        const draft = d.edit(p); draft.inventory = draft.inventory.filter(i => i.uid !== uid);
        sql.exec(`INSERT INTO market (seller, uid, item_id, price, expires_at, created_at, inst) VALUES (?,?,?,?,?,?,?)`, p.name, uid, inst.itemId, price, now + 48 * 3600 * 1000, now, JSON.stringify(inst));
      }, { p, op: msg.op })) return;
      this.sendSync(p);
      this.broadcastMarket();
      this.toast(p.name, `已上架「${itemName(inst.itemId)}」，售价 ${price} 金币（成交后扣 5% 手续费，48 小时未售出自动退回）`);
      return;
    }
    if (action === "cancel") {
      const id = Number(msg.id);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const rows = sql.exec(`SELECT id, seller, uid, item_id, inst FROM market WHERE id=? AND expires_at > ?`, id, now).toArray() as any[];
      const r = rows[0];
      if (!r || r.seller !== p.name) { this.toast(p.name, "找不到你的这件拍卖品"); this.sendMarket(p.name); return; }
      if (!this.settle([p.name], d => {
        const draft = d.edit(p);
        if (!draft.inventory.some(i => i.uid === r.uid)) draft.inventory.push(this.rowInst(r));
        sql.exec(`DELETE FROM market WHERE id=?`, id);
      }, { p, op: msg.op })) return;
      this.sendSync(p);
      this.broadcastMarket();
      this.toast(p.name, `已下架并收回「${itemName(r.item_id)}」`);
      return;
    }
    if (action === "buy") {
      const id = Number(msg.id);
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const rows = sql.exec(`SELECT id, seller, uid, item_id, price, inst FROM market WHERE id=? AND expires_at > ?`, id, now).toArray() as any[];
      const r = rows[0];
      if (!r) { this.toast(p.name, "拍卖品已被买走或下架"); this.sendMarket(p.name); return; }
      if (r.seller === p.name) { this.toast(p.name, "不能购买自己上架的物品"); return; }
      if (p.gold < Number(r.price)) { this.toast(p.name, "金币不足"); return; }
      const sold = this.rowInst(r);
      const income = Math.floor(Number(r.price) * 0.95);
      if (!this.settle([p.name], d => {
        const buyer = d.edit(p), seller = d.account(String(r.seller));
        if (buyer.inventory.some(i => i.uid === sold.uid) || seller.inventory.some(i => i.uid === sold.uid)) throw new Error("item ownership conflict");
        sql.exec(`DELETE FROM market WHERE id=?`, id);
        buyer.gold = Math.floor(buyer.gold) - Number(r.price); buyer.inventory.push(sold);
        seller.gold = Math.floor(seller.gold) + income;
        sql.exec(
          `INSERT INTO market_sales (seller, buyer, item_id, price, income, q, plus, affixes, at) VALUES (?,?,?,?,?,?,?,?,?)`,
          String(r.seller), p.name, String(r.item_id), Number(r.price), income, sold.q ?? 0, sold.plus ?? 0,
          JSON.stringify(sold.affixes ?? []), now,
        );
        sql.exec(`DELETE FROM market_sales WHERE id <= (SELECT COALESCE(MAX(id), 0) - 200 FROM market_sales)`);
      }, { p, op: msg.op })) return;
      this.sendSync(p);
      const seller = this.players.get(String(r.seller));
      if (seller) this.sendSync(seller);
      this.toast(p.name, `以 ${r.price} 金币购得「${itemName(r.item_id)}」`);
      if (seller) this.toast(seller.name, `你的「${itemName(r.item_id)}」以 ${r.price} 金币售出，到账 ${income} 金币`);
      this.broadcastMarket();
      return;
    }
  }

  // ---------- duel / arena ----------
  private arenaLeaderboard() {
    const rows = this.ctx.storage.sql.exec(`SELECT username, data FROM players`).toArray() as any[];
    const board: { name: string; rating: number; wins: number; losses: number }[] = [];
    for (const r of rows) {
      let d: any = {};
      try { d = JSON.parse(String(r.data)); } catch { /* ignore */ }
      const rating = Number(d.arenaRating);
      board.push({
        name: String(r.username),
        rating: Number.isFinite(rating) ? Math.max(0, Math.floor(rating)) : 1000,
        wins: Math.max(0, Math.floor(Number(d.arenaWins) || 0)),
        losses: Math.max(0, Math.floor(Number(d.arenaLosses) || 0)),
      });
    }
    board.sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.name.localeCompare(b.name));
    return board.slice(0, 20);
  }

  private broadcastArena() {
    this.broadcast({ t: "arenaList", board: this.arenaLeaderboard() });
  }

  // 竞技场 / 决斗积分（Elo, K=32）；每次玩家对玩家击杀结算一次
  private applyArenaResult(winner: P, loser: P) {
    if (winner === loser || winner.dead) return;
    const wr = winner.arenaRating, lr = loser.arenaRating;
    const expectedW = 1 / (1 + Math.pow(10, (lr - wr) / 400));
    const expectedL = 1 / (1 + Math.pow(10, (wr - lr) / 400));
    const wDelta = Math.max(1, Math.round(32 * (1 - expectedW)));
    const lDelta = Math.max(1, Math.round(32 * (1 - expectedL)));
    if (!this.settle([winner.name, loser.name], d => {
      const w = d.edit(winner), l = d.edit(loser);
      w.arenaRating = Math.max(0, wr + wDelta); l.arenaRating = Math.max(0, lr - lDelta);
      w.arenaWins++; l.arenaLosses++;
    })) return;
    this.sendSync(winner);
    this.sendSync(loser);
    this.toast(winner.name, `竞技场积分 +${wDelta}（当前 ${winner.arenaRating}）`);
    this.toast(loser.name, `竞技场积分 -${lDelta}（当前 ${loser.arenaRating}）`);
    this.broadcastArena();
  }

  private cancelDuel(p: P, reason: string) {
    const other = p.duelWith ? this.players.get(p.duelWith) : null;
    const label = p.practiceWith ? "友好切磋（不计分）" : "决斗";
    if (other) { other.duelWith = null; other.practiceWith = undefined; }
    p.duelWith = null; p.practiceWith = undefined;
    this.broadcastToast(`${label}中止：${p.name} ${reason}`);
  }

  private practiceStream(name:string):string|undefined {
    for (const ws of this.ctx.getWebSockets("practice-v1")) {
      const info=this.authorized(ws);
      if(info?.username===name)return info.stream;
    }
  }

  private handleDuel(p: P, msg: any, now: number) {
    const action = String(msg.action || "");
    if (action === "request" || action === "requestPractice") {
      const practice = action === "requestPractice";
      const target = this.players.get(String(msg.target || ""));
      if (!target || target === p) { this.toast(p.name, "目标不在线"); return; }
      if (p.dead || target.dead) { this.toast(p.name, "目标状态无法决斗"); return; }
      if (p.duelWith || target.duelWith) { this.toast(p.name, "对方正在决斗中"); return; }
      if (inVillage(p.x, p.y) || inVillage(target.x, target.y)) { this.toast(p.name, "安全区内不能发起决斗，请到村外"); return; }
      if (practice && (inArena(p.x, p.y) || inArena(target.x, target.y))) { this.toast(p.name, "请在竞技场外进行不计分切磋"); return; }
      const fromStream = practice ? this.practiceStream(p.name) : undefined;
      const toStream = practice ? this.practiceStream(target.name) : undefined;
      if (practice && (!fromStream || !toStream)) {
        this.toast(p.name, "对方客户端暂不支持友好切磋，请对方刷新（未发起计分决斗）"); return;
      }
      const ref = this.seq++;
      this.duelInvites.set(target.name, { from: p.name, at: now, practice, ref, fromStream, toStream });
      // Different event/action names ensure that a legacy client cannot silently turn practice into a ranked fight.
      this.sendTo(target.name, { t: practice ? "practiceInvite" : "duelInvite", from: p.name, ref });
      this.toast(p.name, `已向 ${target.name} 发起${practice ? "友好切磋（不计分）" : "计分决斗"}邀请`);
      return;
    }
    if (action === "accept" || action === "acceptPractice") {
      const inv = this.duelInvites.get(p.name);
      if (!inv || now-inv.at > 30000) { this.duelInvites.delete(p.name); this.toast(p.name, "决斗邀请已过期"); return; }
      if ((action === "acceptPractice") !== inv.practice || (inv.practice && msg.ref !== inv.ref) ||
          (msg.ref !== undefined && msg.ref !== inv.ref)) { this.toast(p.name, "邀请已变化，未开始对战"); return; }
      this.duelInvites.delete(p.name);
      const from = this.players.get(inv.from);
      if (!from) { this.toast(p.name, "对方已离线"); return; }
      if (p.duelWith || from.duelWith) { this.toast(p.name, "有人正在决斗中"); return; }
      if (p.dead || from.dead || inVillage(p.x, p.y) || inVillage(from.x, from.y)) { this.toast(p.name, "现在无法开始决斗"); return; }
      if (inv.practice && (!inv.fromStream || !inv.toStream ||
          this.practiceStream(p.name) !== inv.toStream || this.practiceStream(from.name) !== inv.fromStream)) {
        this.toast(p.name, "对方连接已变化，请重新发起友好切磋"); return;
      }
      if (inv.practice && (inArena(from.x, from.y) || inArena(p.x, p.y))) { this.toast(p.name, "请在竞技场外进行不计分切磋"); return; }
      p.duelWith = from.name; from.duelWith = p.name;
      p.practiceWith = inv.practice ? from.name : undefined; from.practiceWith = inv.practice ? p.name : undefined;
      this.broadcastToast(`${from.name} 与 ${p.name} 开始${inv.practice ? "友好切磋（不计分）" : "计分决斗"}！死亡不会掉落装备。`);
      this.broadcast({ t: "fx", kind: "duelStart", x: p.x, y: p.y });
      return;
    }
    if (action === "decline") {
      const inv = this.duelInvites.get(p.name);
      if (inv && (msg.ref === undefined || msg.ref === inv.ref)) {
        this.duelInvites.delete(p.name);
        this.toast(inv.from, `${p.name} 拒绝了决斗邀请`);
      }
      return;
    }
  }
}

// 便于调试的导出
export { ENEMY_DEFS };
