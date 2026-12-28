import Phaser from "phaser";
import {
  MAP, MAP_W, MAP_H, TILE, T, CHEST_POS, VINE_TILES, CRACK_TILE, ARENA,
  SHRINE_POS_LIST, SEALS, SEAL_POS, TOTEM_POS, MIRE_GATE, CAVE_GATE,
  STAR_GATE_TILE, STAR_DOOR_ROW, STAR_SEAL_POS,
  WorldFlags, defaultFlags, canStand,
} from "../shared/map";
import { ITEMS } from "../shared/items";
import { terrain, landInlays, flora } from "./jade-world";
import fieldArt from "./art/terrain-field.webp?inline";
import canopyArt from "./art/forest-canopies.webp?inline";
import fieldInfo from "./art/terrain-field.json";
import { paintForestField } from "./forest-field";
import { rangerFrame } from "./ranger-art";
import { CombatVfx } from "./combat-vfx";
import { tumbleCel, tumbleAtlas, TUMBLE_END } from "./tumble-art";
import { createTileTextures, createSpriteTextures, paletteIndex } from "./textures";
import { InputCadence, mask, neutral, type MoveKeys } from "../shared/cadence";
import { sfx } from "./audio";
import { touchLayout } from "./touch";
import { MotionLease } from "./motion-lease";
import { MAX_REWIND_PEERS } from "../shared/target-rewind";
import { WalkPreview } from "./walk-preview";
import { WalkReplay } from "./walk-replay";
import { DashPreview, DASH_COOLDOWN_MS, DASH_MS } from "./dash-preview";
import { combatClock, RemoteTrack, RemotePlayback, ActionLedger, type ActionKind } from "./combat-timeline";
import { shakeFactor } from "./comfort";
import { motionDiag } from "./motion-diagnostics";
import { PvePredictor, aimForMelee, type PredictBatch, type PredictTarget } from "./pve-predict";

export interface GameBridge {
  onSceneReady?: () => void;
  scene: GameScene | null;
  send: (msg: any) => void;
  localName: string | null;
  enabled: boolean;
  walkSpeed: number;
  combatTiming: boolean;
  weaponCd: number;
  spellId: string | null;
  stats: any | null;
  opened: string[];
  flags: WorldFlags;
  snapshot: any | null;
  pointer: { x: number; y: number };
  pad: { up: boolean; down: boolean; left: boolean; right: boolean };
}

export const bridge: GameBridge = {
  scene: null,
  send: () => {},
  localName: null,
  enabled: false,
  walkSpeed: 0, combatTiming: false, weaponCd: 0.5, spellId: null, stats: null,
  opened: [],
  flags: defaultFlags(),
  snapshot: null,
  pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  pad: { up: false, down: false, left: false, right: false },
};

interface PlayerView {
  name: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  ring?: Phaser.GameObjects.Ellipse;
  base: string;
  dir: Dir;
  animT: number;
  moving: boolean;
  px: number;
  py: number;
  actionUntil: number;
  hurtUntil: number;
  tumble?: { start:number; dir:Dir; remote:boolean; nextGhost:number; dust:boolean; received:number };
  lastTumbleAt?:number;
  visualStrike?: { aim: number; end: number }; // Cosmetic, never sent.
  playback?: RemotePlayback;
  lagTag?: Phaser.GameObjects.Text;
  nextGhostAt?: number;
  prevHp: number;
  tx: number;
  ty: number;
  data: any;
}

interface EnemyView {
  sprite: Phaser.GameObjects.Image;
  label?: Phaser.GameObjects.Text;
  base: string;
  dir: Dir;
  animT: number;
  moving: boolean;
  px: number;
  py: number;
  actionUntil: number;
  hurtUntil: number;
  track: RemoteTrack;
  prevHp: number;
  tx: number;
  ty: number;
  data: any;
  tagDx?: number; tagDy?: number; // display displacement only; bars move with their own label
  kickX: number;
  kickY: number;
  kvx: number;
  kvy: number;
  dispHp: number;
  dispShield: number;
}

type Dir = "down" | "left" | "right" | "up";

interface TelegraphView {
  x: number;
  y: number;
  radius: number;
  arc: number;
  aim: number;
  skill: string;
  start: number;
  dur: number;
  burstAt: number;
  hitAt?: number;
  startAt?: number;
}

const WARNING_STROKES = [[4,0x252b35],[2,0xfff1d7]] as const;
const AFFIX_NAMES: Record<string, string> = { berserk: "狂暴", shield: "壁垒", summoner: "唤群" };
export const ENEMY_NAMES: Record<string, string> = {
  slime: "森林史莱姆", skeleton: "遗迹骷髅兵", troll: "森林巨魔", boss: "遗迹守卫·摩洛克",
  wolf: "森林狼", archer: "遗迹弓手", miretoad: "沼泽蟾蜍", wisp: "磷火", mireboss: "腐沼领主·格鲁姆",
  bat: "洞穴蝠", golem: "符文魔像", caveboss: "地脉守卫·泰坦",
  comet: "星陨精魄", stararcher: "星穹弓手", voidpriest: "虚空祭司", starlord: "星陨守望·阿斯特拉",
};
const DEATH_COLORS: Record<string, number> = {
  slime: 0x7dffb2, skeleton: 0xe6e0cf, troll: 0x8aff9b, wolf: 0xaab4c0, archer: 0xc49bff,
  comet: 0x9fe8ff, stararcher: 0xffe08a, voidpriest: 0xc49bff, starlord: 0xffd166,
};

function enemyDisplayName(e: any): string {
  const name = ENEMY_NAMES[e.type] ?? e.name ?? e.type;
  if (e.summonedBy) return `${name}（召唤）`;
  const affix = AFFIX_NAMES[e.affix];
  return affix ? `${affix}·${name}` : name;
}

function dirFromVector(dx: number, dy: number, fallback: Dir): Dir {
  if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

interface ProjView {
  bornAt:number; retireAt?:number;
  track: RemoteTrack;
  sprite: Phaser.GameObjects.Image;
  tx: number;
  ty: number;
  kind: string;
}

const FONT = "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', sans-serif";

// 用物理键位（e.code）而不是 keyCode：中文输入法/键盘布局下字母键的 key 可能是 Process。
const MOVE_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const ACTION_CODES = new Set(["KeyJ", "KeyQ", "KeyE", "Space"]);

export class GameScene extends Phaser.Scene {
  private players = new Map<string, PlayerView>();
  private enemies = new Map<string, EnemyView>();
  private projectiles = new Map<number, ProjView>();
  private chestSprites = new Map<string, Phaser.GameObjects.Image>();
  private vineSprites: Phaser.GameObjects.Image[] = [];
  private boulderSprite?: Phaser.GameObjects.Image;
  private gateSprites: Phaser.GameObjects.Image[] = [];
  private sealSprites: Phaser.GameObjects.Image[] = [];
  private starSealSprites: Phaser.GameObjects.Image[] = [];
  private starDoorSprites: Phaser.GameObjects.Image[] = [];
  private starGateSprites: Phaser.GameObjects.Image[] = [];
  private totemSprite?: Phaser.GameObjects.Image;
  private local?: PlayerView;
  private telegraphs = new Map<number, TelegraphView>();
  private telegraphGfx!: Phaser.GameObjects.Graphics;
  private held = new Set<string>();
  private actionQueue = new Set<string>();
  private bars!: Phaser.GameObjects.Graphics;
  private hint!: Phaser.GameObjects.Text;
  private aimDot!: Phaser.GameObjects.Ellipse;
  private hurtOverlay!: Phaser.GameObjects.Rectangle;
  private aim = 0;
  private stickX = 0;
  private stickY = 0;
  private motionLease = new MotionLease();
  private walkPreview = new WalkPreview();
  private replay = new WalkReplay();
  private dash = new DashPreview();
  private nextDashAt = 0;

  private actions = new ActionLedger();
  private suspendWalk(now: number, ms = 0) {
    this.walkPreview.suspend(now, ms);
    this.replay.suspend(now, ms);
  }
  private stand = (x: number, y: number) => canStand(x, y, 9, bridge.flags);
  private facingByTouch = touchLayout.matches;
  useMouseAim() { this.facingByTouch = false; }

  private cancelDash(keepAppearance=false) {
    if (!keepAppearance && this.local) this.local.tumble=undefined;
    this.dash.cancel();
    this.local?.sprite.setScale(1, 1);
  }

  private dashGhost(v: PlayerView, life = 160, alpha = 0.34, squash = true) {
    try {
      const g = this.add.image(v.sprite.x, v.sprite.y, v.sprite.texture.key, v.sprite.frame.name)
        .setOrigin(0.5, 0.82).setDepth(v.sprite.depth - 1).setAlpha(alpha).setTint(0x9fe8ff)
        .setScale(squash ? v.sprite.scaleX : 1, squash ? v.sprite.scaleY : 1);
      this.tweens.add({ targets: g, alpha: 0, duration: life, ease: "Quad.easeOut", onComplete: () => g.destroy() });
    } catch { /* trail is cosmetic only */ }
  }

  private landingDust(v: PlayerView, dir:Dir) {
    const view=this.cameras.main.worldView;
    if(!view.contains(v.sprite.x,v.sprite.y))return;
    const g=this.add.graphics({x:v.sprite.x,y:v.sprite.y+1}).setDepth(v.sprite.depth-.5);
    const light=shakeFactor()<.5, dx=dir==="left"?1:dir==="right"?-1:0, dy=dir==="up"?1:dir==="down"?-1:0;
    for(let i=0;i<(light?2:4);i++){const side=i%2?-1:1;
      const x=dx*(4+i*2)+(dy?side*(4+i):side*2),y=dy*(2+i)+(dx?side:0);
      g.fillStyle(i%2?0xb5a079:0x917d60,.6).fillRect(x,y,light?2:3,2);
      if(!light)g.fillStyle(0xdfce9b,.58).fillRect(x+1,y-1,2,1);
    }
    this.tweens.add({targets:g,x:g.x+dx*5,y:g.y-3+dy*2,alpha:0,duration:light?95:150,onComplete:()=>g.destroy()});
  }
  private startLocalDash(v: PlayerView, keys: MoveKeys, aim: number, now: number) {
    const walk = mask(keys);
    let dx = (walk & 8 ? 1 : 0) - (walk & 4 ? 1 : 0);
    let dy = (walk & 2 ? 1 : 0) - (walk & 1 ? 1 : 0);
    if (!dx && !dy) { dx = Math.cos(aim); dy = Math.sin(aim); }
    this.dash.begin(v.sprite, dx, dy, now);
    this.nextDashAt = now + DASH_COOLDOWN_MS;
    v.tumble = {start:now,dir:dirFromVector(dx,dy,v.dir),remote:false,nextGhost:now+42,dust:false,received:now};
    this.suspendWalk(now, DASH_MS);
    // Compact tuck begins on the input frame; never wait for the dash echo.
    sfx.play("dash");
    bridge.send({ t: "dash", aim });
  }

  moveThumb(x: number, y: number, angle: number) {
    this.stickX = x; this.stickY = y;
    this.facingByTouch = true; this.aim = angle;
  }
  stopThumb() {
    this.stickX = this.stickY = 0;
    // requestAnimationFrame may already be suspended on blur/lock.
    if (bridge.enabled && this.local) this.sendInput(this.readKeys(), this.aim);
  }
  private readKeys() {
    const h = this.held, pad = bridge.pad;
    return {
      up: h.has("KeyW") || h.has("ArrowUp") || pad.up || this.stickY < 0,
      down: h.has("KeyS") || h.has("ArrowDown") || pad.down || this.stickY > 0,
      left: h.has("KeyA") || h.has("ArrowLeft") || pad.left || this.stickX < 0,
      right: h.has("KeyD") || h.has("ArrowRight") || pad.right || this.stickX > 0,
    };
  }
  queueThumbAction(kind: "attack" | "cast" | "dash" | "interact") {
    if (bridge.enabled && this.local && !this.local.data.dead)
      this.actionQueue.add(({ attack: "KeyJ", cast: "KeyQ", dash: "Space", interact: "KeyE" })[kind]);
  }
  // Cosmetics stay local. PvE damage/shield/knockback may be predicted for
  // melee and instant-damage spells; healing, blink, projectiles, PvP, mana,
  // cooldowns, death, drops and rewards remain authoritative. Keep sending the
  // original intent when local UI knowledge is stale; the server decides.
  private pve = new PvePredictor();
  private predictTargets(): PredictTarget[] {
    const out: PredictTarget[] = [];
    for (const e of this.enemies.values()) {
      if (e.data.dead) continue;
      out.push({
        id: e.data.id, x: e.data.x, y: e.data.y, hp: e.data.hp, maxHp: e.data.maxHp,
        shield: e.data.shield ?? 0, radius: e.data.radius ?? 14, boss: !!e.data.isBoss,
      });
    }
    return out;
  }
  private showPrediction(batch: PredictBatch) {
    for (const h of batch.active) {
      const e = this.enemies.get(h.targetId);
      if (!e) continue;
      const jitter = Math.random() * 14 - 7;
      if (h.absorbed > 0) this.floatText(e.sprite.x + jitter, e.sprite.y - 48, `护盾 -${h.absorbed}`, "#7fe7ff", 12);
      if (h.hpDmg > 0 || !h.absorbed) this.floatText(e.sprite.x + jitter, e.sprite.y - 34, `${h.hpDmg}`, "#ffffff", 14);
      // Visual stagger only: the authoritative knockback slide arrives in snapshots.
      e.kvx += h.kvx * 0.45; e.kvy += h.kvy * 0.45;
      e.hurtUntil = this.time.now + 140;
      // Damage estimates remain instant; only an authoritative hit creates the impact.
    }

  }
  private onPredictionAck(res: { rolledBack: string[] }) {
    for (const id of res.rolledBack) {
      const e = this.enemies.get(id);
      if (!e) continue;
      this.floatText(e.sprite.x, e.sprite.y - 40, "落空", "#b8c4d9", 13);
      e.kvx = 0; e.kvy = 0;
    }
  }
  private requestAction(kind: ActionKind, aim: number) {
    const v = this.local;
    const sp = bridge.spellId ? ITEMS[bridge.spellId]?.spell : undefined;
    const legal = v && !v.data.dead && (kind === "attack" || sp && v.data.mp >= sp.cost &&
      !(sp.type === "heal" && v.data.hp >= v.data.maxHp - 0.5));
    const aid = legal ?
      this.actions.begin(kind, performance.now(), 1000 * (kind === "attack" ? bridge.weaponCd : sp!.cd)) : undefined;
    let usedAim = aim;
    if (aid && v) {
      const stats = bridge.stats;
      const def: any = ITEMS[v.data.w ?? "fist"];
      v.actionUntil = this.time.now + (kind === "attack" ? 170 : 220);
      const origin = { x: v.sprite.x, y: v.sprite.y, hp: v.data.hp, maxHp: v.data.maxHp };
      if (kind === "attack") {
        if (stats && !def?.projectile) {
          const targets = this.predictTargets();
          usedAim = aimForMelee(usedAim, origin, stats, targets);
          const batch = this.pve.predictAttack(aid, performance.now(), origin, stats, usedAim, targets);
          if (batch) this.showPrediction(batch);
        }
        v.visualStrike = {aim, end: this.time.now + 170};
        this.swingFx(v.sprite.x, v.sprite.y, aim, v.data.w ?? "fist", def?.range ?? 40);
      } else {
        this.castFx(v.sprite.x, v.sprite.y, usedAim, sp?.type ?? "");
        if (stats && sp && ["chain", "nova", "meteor"].includes(sp.type)) {
          const batch = this.pve.predictCast(aid, performance.now(), origin, stats, sp, usedAim, this.predictTargets());
          if (batch) this.showPrediction(batch);
        }
      }
    }
    const lag = combatClock.rewindMs();
    if(kind === "attack" && v) {
      const baseline = combatClock.rewindMs(150);
      const nearby = [...this.players.values()].filter(o=>o!==v && !o.data.dead && o.playback)
        .sort((a,b)=>Math.hypot(a.sprite.x-v.sprite.x,a.sprite.y-v.sprite.y)-Math.hypot(b.sprite.x-v.sprite.x,b.sprite.y-v.sprite.y))
        .slice(0,MAX_REWIND_PEERS);
      const lagTargets = nearby.map(o=>[o.name,combatClock.rewindMs(o.playback!.bufferMs)] as const)
        .filter(([,ms])=>ms!==baseline);
      // Manual aim is the sole PvP direction; ask the server to derive PvE assist separately.
      bridge.send({ t:kind, aim, lag, lagP:baseline, ...(lagTargets.length?{lagTargets}:{}), ...(usedAim!==aim?{pveAssist:1}:{}), ...(aid?{aid}:{}) });
    } else bridge.send({t:kind,aim,lag,...(aid?{aid}:{})});
  }
  private vfx?: CombatVfx;
  private warmTumble(base:string, ranger:boolean) {
    for (const d of ["right","left","down","up"] as const) {
      const source=ranger?rangerFrame(this,d,"idle"):base+"_"+d+"_idle";
      tumbleAtlas(this,source,d);
    }
  }
  private rangerOn = true;
  private syncLook = () => { try { this.rangerOn = localStorage.getItem("sword.localLook") !== "legacy"; } catch { this.rangerOn = true; } };
  private cadence = new InputCadence();
  resetInputSession() {
    this.vfx?.reset();
    this.motionLease.reset(!!this.local);
    this.actions.reset(); this.telegraphs.clear(); this.pve.reset();
    for (const v of this.players.values()) { v.playback?.reset(); v.tumble=undefined; v.lastTumbleAt=undefined; }
    for (const v of this.enemies.values()) { v.track.reset(); v.kickX = v.kickY = v.kvx = v.kvy = 0; }
    for (const v of this.projectiles.values()) v.track.reset();
    this.cancelDash(); this.cadence.reset(); this.replay.reset(); this.suspendWalk(performance.now(), 100); }
  private sendInput(keys: MoveKeys, aim: number) {
    const now = performance.now();
    if (this.cadence.take(keys, aim, now)) {
      const q = this.replay.sent(mask(keys), now);
      bridge.send({ t: "input", keys, aim, q });
    }
  }
  private onHidden = () => { if (document.hidden) this.clearKeys(); };
  private sentDisabled = false;
  private openedSeen = new Set<string>();

  constructor() {
    super("game");
  }

  preload() {
    // Embedded in the post-login game chunk. No external image dependency or extra RTT.
    this.load.image("field-bake", fieldArt);
    this.load.image("forest-canopy-source", canopyArt);
    // NinjaAdventure（CC0）角色表
    for (const k of ["ninja_blue", "samurai_blue", "samurai_green"]) this.load.image(k, `assets/ninja/${k}.png`);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!bridge.enabled) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (MOVE_CODES.has(e.code)) this.held.add(e.code);
    else if (ACTION_CODES.has(e.code)) {
      if (!e.repeat) this.actionQueue.add(e.code);
    } else return;
    e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private clearKeys = () => {
    this.suspendWalk(performance.now());
    this.held.clear();
    this.actionQueue.clear();
    this.stickX = this.stickY = 0;
    Object.assign(bridge.pad, neutral());
    if (bridge.enabled && this.local) this.sendInput(neutral(), this.aim);
  };

  create() {
    bridge.scene = this;
    this.syncLook(); window.addEventListener("sword-local-look", this.syncLook);
    this.events.once("shutdown", () => window.removeEventListener("sword-local-look", this.syncLook));
    this.vfx = new CombatVfx(this);
    this.events.once("shutdown", () => { this.vfx = undefined; });
    this.players.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.chestSprites.clear();
    this.vineSprites = [];
    this.gateSprites = [];
    this.sealSprites = [];
    this.starSealSprites = [];
    this.starDoorSprites = [];
    this.starGateSprites = [];
    this.totemSprite = undefined;
    this.telegraphs.clear();
    this.openedSeen = new Set();
    this.local = undefined;
    this.dash.cancel(); this.nextDashAt = 0;

    createTileTextures(this);
    createSpriteTextures(this);
    this.warmTumble("",true); // Upload four compact atlases before accepting player input.
    this.buildGround();
    this.buildProps();
    // Even the southern palace is > 2000 world pixels; warnings stay above actors but below names.
    this.telegraphGfx = this.add.graphics().setDepth(5200);

    this.bars = this.add.graphics().setDepth(5400);
    this.hurtOverlay = this.add.rectangle(0, 0, this.scale.width, this.scale.height, 0xff2a2a, 0.2)
      .setOrigin(0).setScrollFactor(0).setDepth(99000).setAlpha(0);
    this.aimDot = this.add.ellipse(0, 0, 6, 6, 0xfff3b0, 0.9).setDepth(4700).setVisible(false);
    this.hint = this.add.text(0, 0, "", {
      fontFamily: FONT, fontSize: "13px", color: "#ffe9a6", fontStyle: "bold",
      stroke: "#000000", strokeThickness: 3, align: "center",
    }).setOrigin(0.5, 1).setDepth(5600).setVisible(false);

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.clearKeys);
    document.addEventListener("visibilitychange", this.onHidden);
    window.addEventListener("pagehide", this.clearKeys);
    this.events.once("shutdown", () => {
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.clearKeys);
      document.removeEventListener("visibilitychange", this.onHidden);
      window.removeEventListener("pagehide", this.clearKeys);
      this.clearKeys();
    });
    this.input.mouse?.disableContextMenu();
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (!bridge.enabled || !this.local || this.local.data.dead) return;
      if (pointer.wasTouch && touchLayout.matches) {
        // Tap the field to face a target without swinging. HUD pointers never aim.
        const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        this.aim = Math.atan2(wp.y - this.local.sprite.y, wp.x - this.local.sprite.x);
        this.facingByTouch = true;
        return;
      }
      this.requestAction(pointer.button === 2 ? "cast" : "attack", this.aim);
    });

    const cam = this.cameras.main;
    cam.setBounds(0, 0, MAP_W * TILE, MAP_H * TILE);
    cam.setZoom(1.25);
    cam.setBackgroundColor("#0c1118");
    // Orientation and keyboard resize events can reach Phaser before the
    // viewport lays out. Observe the final game host, not the old window size.
    const host = this.game.canvas.parentElement!;
    const fitTouchViewport = new ResizeObserver(() => {
      if (!touchLayout.matches) return;
      const { width, height } = host.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      if (this.scale.width !== width || this.scale.height !== height)
        this.scale.setParentSize(width, height);
      cam.setSize(width, height);
      this.hurtOverlay.setSize(width, height);
    });
    fitTouchViewport.observe(host);
    this.events.once("shutdown", () => fitTouchViewport.disconnect());

    // 应用进入场景前缓存的服务器状态
    this.setOpened(bridge.opened);
    this.applyFlags(bridge.flags);
    if (bridge.localName) this.setLocalName(bridge.localName);
    if (bridge.snapshot) this.applySnapshot(bridge.snapshot);
    if (this.local) cam.centerOn(this.local.sprite.x, this.local.sprite.y);
    else cam.centerOn(10.5 * TILE, 11.5 * TILE);
    bridge.onSceneReady?.();
  }

  // ---------- world rendering ----------
  private buildGround() {
    const tex = this.textures.createCanvas("ground", MAP_W * TILE, MAP_H * TILE);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    // Only use a bake made from this exact authoritative map. A changed map or failed
    // image decode falls back to live tile painting, never to stale terrain.
    let fingerprint = 2166136261;
    for (const row of MAP) for (const tile of row) fingerprint = Math.imul(fingerprint ^ tile, 16777619);
    const plate = this.textures.exists("field-bake")
      ? this.textures.get("field-bake").getSourceImage() as HTMLImageElement : undefined;
    const baked = plate && (fingerprint >>> 0) === fieldInfo.fingerprint &&
      MAP_W === fieldInfo.width && MAP_H === fieldInfo.height &&
      paintForestField(ctx, plate, fieldInfo, TILE);
    if (plate) this.textures.remove("field-bake"); // never retain a second ground GPU texture
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = MAP[ty][tx];
        if (!baked || t >= T.Void) terrain(ctx, tx, ty, t); // retain original star reliefs
        if (!baked || t === T.Flower || t >= T.Void) flora(ctx, tx, ty, t);
        if (t === T.StarFloor || t === T.StarSeal) {
          const r = (tx * 37 + ty * 53) % 11;
          if (r < 4) {
            const gx = tx * TILE + 6 + ((tx * 7 + ty * 3) % 18), gy = ty * TILE + 6 + ((tx * 5 + ty * 11) % 18);
            ctx.fillStyle = r < 2 ? "rgba(255,238,170,0.75)" : "rgba(160,225,255,0.7)";
            ctx.fillRect(gx, gy, 2, 2);
            ctx.fillStyle = "rgba(255,255,255,0.5)";
            ctx.fillRect(gx, gy - 3, 1, 7);
            ctx.fillRect(gx - 3, gy, 7, 1);
          }
        }
        if (t === T.StarGate) {
          const cx = tx * TILE + 16, cy = ty * TILE + 16;
          const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
          grad.addColorStop(0, "rgba(255,247,210,0.95)");
          grad.addColorStop(0.35, "rgba(170,170,255,0.85)");
          grad.addColorStop(0.7, "rgba(95,90,220,0.6)");
          grad.addColorStop(1, "rgba(30,25,90,0.15)");
          ctx.fillStyle = grad;
          ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE);
          ctx.fillStyle = "rgba(255,255,255,0.8)";
          ctx.fillRect(cx - 1 + ((tx + ty) % 3) * 4, cy - 4 + ((tx * 3 + ty) % 3) * 3, 2, 2);
        }
        if (t === T.StarSeal) {
          ctx.strokeStyle = "rgba(255,227,150,0.55)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(tx * TILE + 16, ty * TILE + 16, 13, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = "rgba(143,220,255,0.4)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(tx * TILE + 16, ty * TILE + 16, 9, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    landInlays(ctx);
    // 竞技场地面纹章
    ctx.save();
    const ax = ARENA.x0 * TILE, ay = ARENA.y0 * TILE;
    const aw = (ARENA.x1 - ARENA.x0 + 1) * TILE, ah = (ARENA.y1 - ARENA.y0 + 1) * TILE;
    ctx.strokeStyle = "rgba(243,229,190,0.45)";
    ctx.lineWidth = 3;
    ctx.strokeRect(ax + 9, ay + 9, aw - 18, ah - 18);
    ctx.strokeStyle = "rgba(170,215,255,0.35)";
    ctx.beginPath();
    ctx.ellipse(ax + aw / 2, ay + ah / 2, aw * 0.31, ah * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax + aw / 2 - 14, ay + ah / 2);
    ctx.lineTo(ax + aw / 2 + 14, ay + ah / 2);
    ctx.moveTo(ax + aw / 2, ay + ah / 2 - 14);
    ctx.lineTo(ax + aw / 2, ay + ah / 2 + 14);
    ctx.stroke();
    ctx.restore();
    tex.refresh();
    this.add.image(0, 0, "ground").setOrigin(0, 0).setDepth(0);
  }

  private buildProps() {
    // 树
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        if (MAP[ty][tx] !== T.Tree) continue;
        const x = tx * TILE + 16, y = ty * TILE + 32;
        // These two southern facades replace tree art, never the blocking tiles.
        const look = tx === 13 && ty === 15 ? "house_jade" : tx === 6 && ty === 16 ? "house_clay" :
          `canopy_${ty >= 38 && tx < 25 ? 3 : (tx + 3 * ty) % 3}`;
        this.add.image(x, y, look).setOrigin(0.5, 1).setDepth(y);
      }
    }
    // Decorative overhead festival bunting at the northern approach.
    this.add.image(10.5 * TILE, 4.0 * TILE, "mended_flags").setOrigin(.5,0).setDepth(4.9 * TILE);
    // 藤蔓
    this.vineSprites = VINE_TILES.map((v) => {
      const x = v.tx * TILE + 16, y = v.ty * TILE + 16;
      return this.add.image(x, y, "vine").setDepth(v.ty * TILE + 24);
    });
    // 裂纹巨岩
    const bx = CRACK_TILE.tx * TILE + 16, by = CRACK_TILE.ty * TILE + 22;
    this.boulderSprite = this.add.image(bx, by, "boulder").setOrigin(0.5, 0.8).setDepth(by);
    // 神龛
    for (const s of SHRINE_POS_LIST) {
      this.add.image(s.x, s.y + 8, `pavilion_${s.id}`).setOrigin(0.5, 0.88).setDepth(s.y + 8);
      this.add.ellipse(s.x, s.y + 12, 52, 20, 0x8fd3ff, 0.12).setDepth(s.y - 1);
    }
    // 区域门：腐沼荆棘与洞窟符文门
    for (let tx = MIRE_GATE.x0; tx <= MIRE_GATE.x1; tx++) {
      const x = tx * TILE + 16, y = MIRE_GATE.ty * TILE + 16;
      this.gateSprites.push(this.add.image(x, y, "thorn").setDepth(MIRE_GATE.ty * TILE + 24));
    }
    for (let tx = CAVE_GATE.x0; tx <= CAVE_GATE.x1; tx++) {
      const x = tx * TILE + 16, y = CAVE_GATE.ty * TILE + 16;
      this.gateSprites.push(this.add.image(x, y, "rune_gate").setDepth(CAVE_GATE.ty * TILE + 24));
    }
    // 符文石柱与腐沼图腾
    for (const s of SEAL_POS) {
      this.sealSprites.push(this.add.image(s.x, s.y + 6, "seal_off").setOrigin(0.5, 0.82).setDepth(s.y + 6));
    }
    this.totemSprite = this.add.image(TOTEM_POS.x, TOTEM_POS.y + 6, "totem").setOrigin(0.5, 0.82).setDepth(TOTEM_POS.y + 6);
    // 宝箱
    for (const c of CHEST_POS) {
      const img = this.add.image(c.x, c.y + 6, `cache_${c.id}`).setOrigin(0.5, 0.85).setDepth(c.y + 6);
      this.chestSprites.set(c.id, img);
    }
    // 星陨天宫：星门、核心结界与观星台星盘
    for (let tx = STAR_GATE_TILE.tx - 1; tx <= STAR_GATE_TILE.tx + 1; tx++) {
      const x = tx * TILE + 16, y = STAR_GATE_TILE.ty * TILE + 16;
      this.starGateSprites.push(this.add.image(x, y, "star_gate").setDepth(STAR_GATE_TILE.ty * TILE + 26));
    }
    for (let tx = STAR_DOOR_ROW.x0; tx <= STAR_DOOR_ROW.x1; tx++) {
      const x = tx * TILE + 16, y = STAR_DOOR_ROW.ty * TILE + 16;
      this.starDoorSprites.push(this.add.image(x, y, "star_door").setDepth(STAR_DOOR_ROW.ty * TILE + 26));
    }
    for (const s of STAR_SEAL_POS) {
      this.starSealSprites.push(this.add.image(s.x, s.y + 4, "star_seal_off").setOrigin(0.5, 0.82).setDepth(s.y + 4));
      this.add.ellipse(s.x, s.y + 4, 44, 16, 0xffe08a, 0.1).setDepth(s.y - 1);
    }
    // 区域名
    const label = (text: string, x: number, y: number, size = 22) =>
      this.add.text(x, y, text, {
        fontFamily: FONT, fontSize: `${Math.round(size * 1.1)}px`, fontStyle: "bold", color: "#f4ecd8",
        stroke: "#0a1210", strokeThickness: 5,
      }).setOrigin(0.5).setAlpha(0.42).setDepth(2);
    label("晨风村 · 安全区", 10.5 * TILE, 5.2 * TILE, 20);
    label("迷雾森林", 8 * TILE, 17 * TILE, 22);
    label("古树秘境", 21 * TILE, 29.4 * TILE, 20);
    label("遗迹入口", 32.5 * TILE, 9.5 * TILE, 22);
    label("决斗竞技场", 21 * TILE, 1.15 * TILE, 20);
    label("腐沼湿地", 11.5 * TILE, 40.3 * TILE, 20);
    label("龙眠洞窟", 36 * TILE, 41.4 * TILE, 20);
    label("地脉祭坛", 36 * TILE, 44.6 * TILE, 15);
    label("星轨回廊", 36 * TILE, 56.1 * TILE, 18);
    label("观星台", 36 * TILE, 62.1 * TILE, 20);
    label("星陨天宫", 36 * TILE, 68.3 * TILE, 22);
  }

  // ---------- state from network ----------
  setLocalName(name: string | null) {
    bridge.localName = name;
    if (!name) return;
    const v = this.players.get(name);
    if (v) this.upgradeLocal(v);
  }

  private upgradeLocal(v: PlayerView) {
    v.playback = undefined;
    v.lagTag?.destroy(); v.lagTag = undefined;
    if (!v.ring) {
      v.ring = this.add.ellipse(v.sprite.x, v.sprite.y + 2, 28, 11).setStrokeStyle(2, 0x7fe7ff, 0.9).setDepth(v.sprite.depth + 1);
    }
    v.label.setColor("#ffe08a").setFontStyle("bold").setDepth(5600);
    this.local = v;
    const cam = this.cameras.main;
    cam.startFollow(v.sprite, true, 0.18, 0.18);
    cam.centerOn(v.sprite.x, v.sprite.y);
  }

  setOpened(opened: string[]) {
    bridge.opened = [...opened];
    this.openedSeen = new Set(opened);
    for (const [id, img] of this.chestSprites) img.setTexture(`cache_${id}${opened.includes(id) ? "_open" : ""}`);
  }

  applyFlags(flags: Partial<WorldFlags>) {
    bridge.flags = { ...defaultFlags(), ...(flags || {}) };
    for (const v of this.vineSprites) v.setVisible(!bridge.flags.vines);
    this.boulderSprite?.setVisible(!bridge.flags.boulder);
    let gi = 0;
    for (let tx = MIRE_GATE.x0; tx <= MIRE_GATE.x1; tx++) {
      const sp = this.gateSprites[gi++];
      if (sp) sp.setVisible(!bridge.flags.mireGate);
    }
    for (let tx = CAVE_GATE.x0; tx <= CAVE_GATE.x1; tx++) {
      const sp = this.gateSprites[gi++];
      if (sp) sp.setVisible(!bridge.flags.caveGate);
    }
    SEALS.forEach((s, i) => {
      const sp = this.sealSprites[i];
      if (sp) sp.setTexture(bridge.flags[s.id] ? "seal_on" : "seal_off");
    });
    if (this.totemSprite) {
      if (bridge.flags.mireGate) this.totemSprite.setTint(0x9fe8ff);
      else this.totemSprite.clearTint();
    }
    for (const sp of this.starGateSprites) sp.setVisible(!bridge.flags.starGate);
    for (const sp of this.starDoorSprites) sp.setVisible(!bridge.flags.starCore);
    STAR_SEAL_POS.forEach((s, i) => {
      const sp = this.starSealSprites[i];
      if (sp) sp.setTexture(bridge.flags[s.id] ? "star_seal_on" : "star_seal_off");
    });
  }

  applySnapshot(s: any) {
    bridge.snapshot = s;
    if (!s) return;
    if (Array.isArray(s.warnings) || bridge.combatTiming) this.syncWarnings(s.warnings ?? []);
    const cam = this.cameras.main;
    const recvAt = performance.now();
    for (const ps of s.players || []) {
      const isLocal = ps.name === bridge.localName;
      let v = this.players.get(ps.name);
      if (!v) {
        const idx = paletteIndex(ps.name);
        const base = `player_${idx}`;
        this.warmTumble(base,false); // Once per visible skin, not once per actor or roll.
        const sprite = this.add.image(ps.x, ps.y, `${base}_down_idle`).setOrigin(0.5, 0.82);
        const label = this.add.text(ps.x, ps.y - 36, ps.name, {
          fontFamily: FONT, fontSize: "13px", color: isLocal ? "#ffe08a" : "#eef4ff",
          stroke: "#000000", strokeThickness: 3, fontStyle: isLocal ? "bold" : "normal",
        }).setOrigin(0.5, 1).setDepth(5600);
        const playback = isLocal ? undefined : new RemotePlayback();
        const lagTag = isLocal ? undefined : this.add.text(ps.x, ps.y - 52, "", {
          fontFamily: FONT, fontSize: "11px", color: "#ffd08a", backgroundColor: "#1c140b",
          padding: { x: 5, y: 2 }, stroke: "#000000", strokeThickness: 2,
        }).setOrigin(0.5, 1).setDepth(5601).setVisible(false);
        v = {
          name: ps.name, sprite, label, base, dir: "down", animT: Math.random() * 2, moving: false,
          px: ps.x, py: ps.y, actionUntil: 0, hurtUntil: 0, playback, lagTag, prevHp: ps.hp, tx: ps.x, ty: ps.y, data: ps,
        };
        this.players.set(ps.name, v);
        if (isLocal) this.upgradeLocal(v);
      }
      const wasDead = !!v.data.dead;
      if(!!ps.dead||wasDead!==!!ps.dead)v.tumble=undefined;
      if (isLocal) {
        const t = performance.now();
        if (!this.motionLease.canAdvance(t)) {
          if(this.dash.isActive) this.cancelDash();
          this.suspendWalk(t); // never replay stale render deltas on handoff
        }
        this.motionLease.observe(t,!mask(this.readKeys()) && !this.dash.isActive,
          this.replay.confirmsMotion(ps.q) || Math.hypot(ps.x-v.tx,ps.y-v.ty)>.2);
        if (this.dash.isActive && !ps.dead) {
          // Mid-roll snapshots are behind the local prediction; they keep the
          // stream marked alive but cannot move or sample the sprite.
          this.dash.observeSnapshot(s.now, t);
        } else {
          if (this.dash.isActive) this.cancelDash();
          this.replay.sample(ps.q, ps.mt, s.now, t);
          // Explicit blink/travel/respawn FX still move immediately. Ordinary
          // authoritative drift is reconciled smoothly, never snapped back.
          if (wasDead !== !!ps.dead) {
            this.suspendWalk(t, 220);
            v.sprite.setPosition(ps.x, ps.y);
          }
        }
        const nd = Number(ps.nd);
        if (Number.isFinite(nd) && nd >= 0) this.nextDashAt = Math.max(this.nextDashAt, t + nd);
      }
      if (!isLocal) v.playback?.add(s.now, ps.x, ps.y, wasDead !== !!ps.dead, recvAt);
      if (ps.hp < v.prevHp && !ps.dead) v.hurtUntil = this.time.now + 160;
      v.prevHp = ps.hp;
      v.data = ps;
      v.tx = ps.x;
      v.ty = ps.y;
      if (isLocal && this.local !== v) this.upgradeLocal(v);
      if (isLocal && wasDead && !ps.dead) {
        v.sprite.setPosition(ps.x, ps.y);
        cam.centerOn(ps.x, ps.y);
      }
    }
    for (const [name, v] of [...this.players]) {
      if ((s.players || []).some((p: any) => p.name === name)) continue;
      v.sprite.destroy(); v.label.destroy(); v.ring?.destroy(); v.lagTag?.destroy();
      this.players.delete(name);
      if (this.local === v) this.local = undefined;
    }
    const aliveEnemies = new Set<string>();
    for (const es of s.enemies || []) {
      aliveEnemies.add(es.id);
      let e = this.enemies.get(es.id);
      if (!e) {
        const base = es.type;
        const hasFrames = this.textures.exists(`${base}_down_idle`);
        const sprite = this.add.image(es.x, es.y, hasFrames ? `${base}_down_idle` : base).setOrigin(0.5, 0.82);
        let label: Phaser.GameObjects.Text | undefined;
        if (es.elite || es.affix || es.summonedBy) {
          label = this.add.text(es.x, es.y - 40, enemyDisplayName(es), {
            fontFamily: FONT, fontSize: "11px", color: "#ffd166", fontStyle: "bold",
            stroke: "#000000", strokeThickness: 3,
          }).setOrigin(0.5, 1).setDepth(5600);
        }
        e = {
          sprite, label, base, dir: "down", animT: Math.random() * 2, moving: false, px: es.x, py: es.y,
          actionUntil: 0, hurtUntil: 0, track: new RemoteTrack(), prevHp: es.hp, tx: es.x, ty: es.y, data: es,
          kickX: 0, kickY: 0, kvx: 0, kvy: 0, dispHp: es.hp, dispShield: es.shield ?? 0,
        };
        this.enemies.set(es.id, e);
      }
      if (e.data.dead && !es.dead) {
        e.sprite.setPosition(es.x, es.y);
      }
      e.track.add(s.now,es.x,es.y,!!e.data.dead !== !!es.dead);
      if (es.hp < e.prevHp && !es.dead) e.hurtUntil = this.time.now + 140;
      e.prevHp = es.hp;
      e.data = es;
      e.tx = es.x;
      e.ty = es.y;
    }
    for (const [id, e] of [...this.enemies]) {
      if (aliveEnemies.has(id)) continue;
      e.sprite.destroy();
      e.label?.destroy();
      this.enemies.delete(id);
    }
    const snapTargets = new Map<string, { hp: number; shield?: number; dead?: boolean }>();
    for (const es of s.enemies || []) snapTargets.set(es.id, { hp: es.hp, shield: es.shield ?? 0, dead: !!es.dead });
    this.pve.reconcile(snapTargets);
    const aliveProj = new Set<number>();
    for (const pr of s.projectiles || []) {
      aliveProj.add(pr.id);
      let p = this.projectiles.get(pr.id);
      if (!p) {
        const texKey = this.textures.exists(pr.kind) ? pr.kind : "bolt";
        const sprite = this.add.image(pr.x, pr.y, texKey).setDepth(4500);
        if (pr.kind !== "arrow") sprite.setBlendMode(Phaser.BlendModes.ADD);
        p = { sprite, bornAt:s.now, track: new RemoteTrack(), tx: pr.x, ty: pr.y, kind: pr.kind };
        this.projectiles.set(pr.id, p);
      }
      p.retireAt=undefined; p.track.add(s.now,pr.x,pr.y);
      p.kind = pr.kind;
      p.tx = pr.x;
      p.ty = pr.y;
    }
    for (const [id, p] of [...this.projectiles]) {
      if (aliveProj.has(id)) continue;
      p.retireAt ??= s.now;
    }
  }

  respawn(x: number, y: number) {
    this.cancelDash();
    this.suspendWalk(performance.now(), 220);
    const v = this.local;
    if (!v) return;
    v.sprite.setPosition(x, y);
    v.tx = x;
    v.ty = y;
    v.data = { ...v.data, dead: false, hp: v.data.maxHp, x, y };
    this.cameras.main.centerOn(x, y);
  }

  // ---------- fx ----------
  private burst(x: number, y: number, color: number, count = 10, speed = 120) {
    try {
      const em: any = this.add.particles(x, y, "dot", {
        speed: { min: 30, max: speed },
        lifespan: { min: 180, max: 420 },
        scale: { start: 1.3, end: 0 },
        alpha: { start: 1, end: 0 },
        tint: color,
        blendMode: "ADD",
        emitting: false,
      });
      em.setDepth(4800);
      em.explode(count, x, y);
      this.time.delayedCall(600, () => em.destroy());
    } catch { /* 粒子失败不影响游戏 */ }
  }

  private floatText(x: number, y: number, text: string, color: string, size = 14) {
    const t = this.add.text(x, y, text, {
      fontFamily: FONT, fontSize: `${size}px`, fontStyle: "bold", color,
      stroke: "#000000", strokeThickness: 4,
    }).setOrigin(0.5).setDepth(5800);
    this.tweens.add({
      targets: t, y: y - 28, alpha: 0, duration: 720, ease: "Cubic.easeOut",
      onComplete: () => t.destroy(),
    });
  }

  private screenShake(ms:number,power:number) {
    const factor=shakeFactor();
    if (factor > 0) this.cameras.main.shake(ms, power * factor);
  }

  private hurtFlash() {
    this.hurtOverlay.setAlpha(1);
    this.tweens.add({ targets: this.hurtOverlay, alpha: 0, duration: 260, ease: "Quad.easeOut" });
    this.screenShake(110, 0.006);
  }

  private swingFx(x: number, y: number, aim: number, weapon: string, range?: number) {
    this.vfx?.swing(x, y, aim, weapon, range);
    sfx.play("swing");
  }
  private castFx(x:number,y:number,aim:number,spell:string) {
    this.vfx?.windup(x,y,aim,spell);
    sfx.play("cast");
  }
  // Local cooldown display follows the same press-time ledger as the wind-up.
  remainingCooldowns() {
    const now = performance.now();
    return { dash: Math.max(0, this.nextDashAt - now), spell: this.actions.remaining("cast", now) };
  }

  private putWarning(m: any) {
    const absolute = Number.isFinite(m.startAt) && Number.isFinite(m.hitAt) && m.hitAt > m.startAt;
    if (!Number.isSafeInteger(m.id)) return;
    if (absolute && combatClock.serverNow(performance.now()) >= m.hitAt) {
      this.telegraphs.delete(m.id); return;
    }
    const existing = this.telegraphs.get(m.id);
    if (existing && existing.hitAt === m.hitAt) return;
    this.telegraphs.set(m.id, {
      x:m.x, y:m.y, radius:m.radius, arc:m.arc ?? 0, aim:m.aim ?? 0, skill:m.skill,
      start:this.time.now, dur:absolute ? m.hitAt - m.startAt : m.dur, burstAt:0,
      ...(absolute ? {startAt:m.startAt, hitAt:m.hitAt} : {}),
    });
  }
  private syncWarnings(list: any[]) {
    const live = new Set<number>();
    for (const w of list) { live.add(w.id); this.putWarning(w); }
    for (const [id,t] of this.telegraphs) if (!live.has(id) && !t.burstAt) this.telegraphs.delete(id);
  }
  playFx(m: any) {
    const localName = bridge.localName;
    const kind = m.kind === "swing" ? "attack" : ["cast","heal","blink","chain","novaSpell","meteor"].includes(m.kind) ? "cast" : null;
    const started = kind && m.user === localName ? this.actions.confirm(m.aid,kind) : undefined;
    const predicted = started !== undefined;
    if (predicted && Number.isFinite(m.at)) {
      const clock = performance.now(); combatClock.roundTrip(clock - started!); combatClock.observe(m.at,clock);
    }
    if (m.user === localName && m.aid && (kind || ["chain", "novaSpell", "meteor"].includes(m.kind))) {
      const res = this.pve.ack(m.aid, kind === "attack" ? "attack" : "cast", Array.isArray(m.hits) ? m.hits : []);
      if (res) this.onPredictionAck(res);
    }
    if (["travel","respawn","blink"].includes(m.kind)) { const actor=this.players.get(m.user); if(actor)actor.tumble=undefined; }
    if ((m.kind === "travel" || m.kind === "blink") && m.user !== localName) {
      const v = this.players.get(m.user);
      if (v && Number.isFinite(m.x2) && Number.isFinite(m.y2)) {
        v.playback?.reset(); v.sprite.setPosition(m.x2,m.y2); v.tx=m.x2; v.ty=m.y2;
      }
    }
    if (m.user === localName && (m.kind === "travel" || m.kind === "blink" || m.kind === "respawn")) this.cancelDash();
    try {
      switch (m.kind) {
        case "swing": {
          if (predicted) break; // local wind-up already drew the swing
          const swinger = this.players.get(m.user);
          if (swinger) { swinger.actionUntil = this.time.now + 170; swinger.visualStrike = { aim: m.aim, end: swinger.actionUntil }; }
          this.swingFx(m.x, m.y, m.aim, m.weapon, m.range);
          break;
        }
        case "hit": {
          const isLocal = m.target === localName;
          const hitPlayer = this.players.get(m.target);
          if (hitPlayer) hitPlayer.hurtUntil = this.time.now + 160;
          const hitEnemy = this.enemies.get(m.target);
          if (hitEnemy) hitEnemy.hurtUntil = this.time.now + 140;
          const crit = !!m.crit;
          // HUD/HP remain server-driven. Suppress duplicate local contact packets,
          // not separate targets or unaffiliated legacy/projectile hits without aid.
          if (m.by === localName && this.vfx && !this.vfx.confirmContact(m.aid,m.target)) break;
          const fire = m.projectileKind === "fireball";
          if (fire) this.vfx?.spell({ kind:"fireball", x:m.x, y:m.y+6 });
          this.vfx?.impact(m.x,m.y+6,{crit,shield:m.absorbed>0,hurt:isLocal,accentOnly:fire});
          const predictedHit = !isLocal && hitEnemy && m.by === localName ? this.pve.pendingHit(m.aid, m.target) : undefined;
          if (predictedHit) {
            const actual = (Number(m.dmg) || 0) + (Number(m.absorbed) || 0);
            if (actual !== predictedHit.total) {
              const diff = actual - predictedHit.total;
              const label = crit ? `暴击 ${actual}!` : `修正 ${diff > 0 ? "+" : ""}${diff}`;
              this.floatText(m.x + Math.random() * 14 - 7, m.y, label, "#ffd166", crit ? 20 : 14);
            }
            sfx.play(crit ? "crit" : fire ? "fireball" : "hit");
            break;
          }
          const color = isLocal ? "#ff8686" : crit ? "#ffd166" : "#ffffff";
          const jitter = Math.random() * 14 - 7;
          if (m.absorbed > 0) {
            this.floatText(m.x + jitter, m.y - 14, `护盾 -${m.absorbed}`, "#7fe7ff", 12);
          }
          if (!m.absorbed || m.dmg > 0) {
            this.floatText(m.x + jitter, m.y, crit ? `${m.dmg}!` : `${m.dmg}`, color, crit ? 20 : 14);
          }

          if (isLocal) { this.hurtFlash(); sfx.play("hurt"); }
          else sfx.play(crit ? "crit" : fire ? "fireball" : "hit");
          break;
        }
        case "miss": {
          this.floatText(m.x, m.y - 10, "闪避", "#bfe9ff", 14);
          sfx.play("swing");
          break;
        }
        case "death": {
          const fallen=this.players.get(m.who); if(fallen)fallen.tumble=undefined;
          if (m.who === localName) this.suspendWalk(performance.now(), 220);
          if (m.enemy) {
            if (m.boss) {
              this.burst(m.x, m.y, 0xff6a3d, 40, 260);
              this.burst(m.x, m.y, 0xffd166, 24, 160);
              this.screenShake(320, 0.012);
              sfx.play("bossDeath");
            } else {
              const heavy = m.etype === "troll" || m.etype === "wolf";
              this.burst(m.x, m.y, DEATH_COLORS[m.etype] ?? 0xffffff, heavy ? 26 : 14, heavy ? 190 : 130);
              sfx.play("death");
            }
          } else {
            this.burst(m.x, m.y, 0xff8a8a, 16, 130);
            if (m.who === localName) this.hurtFlash();
            sfx.play("death");
          }
          break;
        }
        case "enemySwing": {
          const attacker = this.enemies.get(m.id);
          if (attacker) attacker.actionUntil = this.time.now + 240;
          const g = this.add.graphics({ x: m.x, y: m.y }).setDepth(4400);
          g.lineStyle(4, 0xff9d6b, 0.75);
          g.beginPath();
          g.arc(0, 0, 28, m.aim - 0.55, m.aim + 0.55);
          g.strokePath();
          this.tweens.add({ targets: g, alpha: 0, duration: 150, onComplete: () => g.destroy() });
          sfx.play("enemySwing");
          break;
        }
        case "enemyCast": {
          const caster = this.enemies.get(m.id);
          const windup = Number.isFinite(m.windup) ? m.windup : 320;
          if (caster) caster.actionUntil = this.time.now + windup;
          this.burst(m.x + Math.cos(m.aim) * 16, m.y - 8 + Math.sin(m.aim) * 16, 0xffd9a0, 6, 60);
          this.floatText(m.x, m.y - 40, "!", "#ffb86b", 16);
          sfx.play("enemySwing");
          break;
        }
        case "summon": {
          this.burst(m.x, m.y - 10, 0xb07cff, 18, 130);
          this.floatText(m.x, m.y - 44, "召唤！", "#c9a6ff", 15);
          sfx.play("cast");
          break;
        }
        case "bossPhase": {
          this.burst(m.x, m.y - 16, 0xff6a3d, 36, 240);
          this.burst(m.x, m.y - 16, 0xffd166, 18, 150);
          this.screenShake(300, 0.011);
          sfx.play("nova");
          break;
        }
        case "telegraph": {
          this.putWarning(m);
          break;
        }
        case "telegraphCancel": {
          this.telegraphs.delete(m.id);
          break;
        }
        case "telegraphBurst": {
          const tg = this.telegraphs.get(m.id);
          if (tg && (!Number.isFinite(m.at) || combatClock.serverNow(performance.now()) - m.at < 220)) {
            tg.burstAt = this.time.now; tg.dur = 0;
          } else this.telegraphs.delete(m.id);
          break;
        }
        case "cast": {
          if (predicted) break; // local wind-up already played the cast cue
          const caster = this.players.get(m.user);
          if (caster) caster.actionUntil = this.time.now + 220;
          this.castFx(m.x, m.y, m.aim, m.spell ?? "");
          break;
        }
        case "fireball": {
          this.vfx?.spell(m);
          const d = Math.hypot((this.local?.sprite.x ?? -9999) - m.x, (this.local?.sprite.y ?? -9999) - m.y);
          if (d < 260) this.screenShake(140, 0.007);
          sfx.play("fireball");
          break;
        }
        case "heal": {
          const healer = this.players.get(m.user);
          if (healer && !predicted) healer.actionUntil = this.time.now + 200;
          this.floatText(m.x, m.y - 28, `+${m.amount}`, "#7dffb2", 17);
          this.vfx?.spell(m);
          sfx.play("heal");
          break;
        }
        case "blink": {
          if (m.user === localName && this.local) {
            this.suspendWalk(performance.now(), 220);
            this.local.sprite.setPosition(m.x2, m.y2); this.local.tx = m.x2; this.local.ty = m.y2;
          }
          this.vfx?.spell(m);
          sfx.play("dash");
          break;
        }
        case "dash": {
          if (m.user === localName) {
            this.dash.ack(Number(m.at));
          } else {
            const actor=this.players.get(m.user), t=performance.now();
            if(actor && !actor.data.dead && Number.isFinite(m.aim) &&
               (!Number.isFinite(m.at) || !Number.isFinite(actor.lastTumbleAt) || m.at>actor.lastTumbleAt!)){
              const server=Number.isFinite(m.at);
              if(server)actor.lastTumbleAt=m.at;
              const age=server?actor.playback!.presentationTime-m.at:0;
              if(!Number.isFinite(age)||age<TUMBLE_END){
                actor.tumble={start:server?m.at:t,dir:dirFromVector(Math.cos(m.aim),Math.sin(m.aim),actor.dir),remote:server,nextGhost:t,dust:false,received:t};
                sfx.play("dash");
              }
            }
          }
          break;
        }
        case "nova": {
          const g = this.add.graphics({ x: m.x, y: m.y - 10 }).setDepth(4450);
          g.lineStyle(4, 0xb07cff, 0.9);
          g.strokeCircle(0, 0, 14);
          g.lineStyle(2, 0xffffff, 0.8);
          g.strokeCircle(0, 0, 8);
          this.tweens.add({ targets: g, scale: 7.2, alpha: 0, duration: 380, ease: "Cubic.easeOut", onComplete: () => g.destroy() });
          const d = Math.hypot((this.local?.sprite.x ?? -9999) - m.x, (this.local?.sprite.y ?? -9999) - m.y);
          if (d < 320) this.screenShake(180, 0.008);
          sfx.play("nova");
          break;
        }
        case "gate": {
          const col = m.gate === "vines" ? 0xff9b3d : m.gate === "mireGate" ? 0x8fe36b
            : m.gate === "starGate" || m.gate === "starCore" ? 0xffe08a : 0x8fdcff;
          this.burst(m.x, m.y, col, 34, 220);
          this.burst(m.x, m.y, 0xffe08a, 14, 120);
          this.screenShake(260, 0.01);
          sfx.play("gate");
          break;
        }
        case "seal": {
          this.burst(m.x, m.y - 16, 0x8fe9ff, 26, 150);
          this.burst(m.x, m.y - 16, 0xffffff, 10, 80);
          this.floatText(m.x, m.y - 52, `符文石柱 ${m.count ?? 1}/3`, "#8fe9ff", 15);
          sfx.play("cast");
          break;
        }
        case "travel": {
          if (m.user === localName && this.local) {
            this.suspendWalk(performance.now(), 220);
            this.local.sprite.setPosition(m.x2, m.y2);
            this.local.tx = m.x2; this.local.ty = m.y2;
            this.cameras.main.centerOn(m.x2, m.y2);
          }
          this.burst(m.x, m.y - 10, 0x8fe9ff, 22, 170);
          const g = this.add.graphics().setDepth(4450);
          g.lineStyle(3, 0x8fe9ff, 0.8);
          g.lineBetween(m.x, m.y - 10, m.x2, m.y2 - 10);
          this.tweens.add({ targets: g, alpha: 0, duration: 320, onComplete: () => g.destroy() });
          this.burst(m.x2, m.y2 - 10, 0xffffff, 22, 150);
          sfx.play("dash");
          break;
        }
        case "chest": {
          this.burst(m.x, m.y, 0xffd166, 22, 170);
          this.floatText(m.x, m.y - 20, "宝箱开启", "#ffe08a", 14);
          sfx.play("chest");
          break;
        }
        case "shrine": {
          this.burst(m.x, m.y - 12, 0x8fd3ff, 22, 80);
          sfx.play("heal");
          break;
        }
        case "equip": {
          this.burst(m.x, m.y - 12, 0xffffff, 6, 45);
          sfx.play("equip");
          break;
        }
        case "enhance": {
          this.burst(m.x, m.y - 12, 0xffd166, 14, 90);
          this.floatText(m.x, m.y - 44, "强化 +", "#ffe08a", 14);
          sfx.play("trade");
          break;
        }
        case "chain": {
          this.vfx?.spell(m);
          sfx.play("nova");
          break;
        }
        case "novaSpell": {
          this.vfx?.spell(m);
          sfx.play("nova");
          break;
        }
        case "meteor": {
          this.vfx?.spell(m);
          const d = Math.hypot((this.local?.sprite.x ?? -9999) - m.x, (this.local?.sprite.y ?? -9999) - m.y);
          if (d < 360) this.screenShake(240, 0.01);
          sfx.play("fireball");
          break;
        }
        case "starSeal": {
          this.burst(m.x, m.y - 12, 0xffe08a, 28, 150);
          this.burst(m.x, m.y - 12, 0xa9c6ff, 16, 100);
          this.floatText(m.x, m.y - 52, `星盘 ${m.count ?? 1}/3`, "#ffe9a6", 15);
          sfx.play("cast");
          break;
        }
        case "tradeDone": {
          this.burst(m.x, m.y - 10, 0xffd166, 20, 150);
          sfx.play("trade");
          break;
        }
        case "duelStart": {
          this.burst(m.x, m.y - 10, 0xff6b6b, 14, 140);
          sfx.play("nova");
          break;
        }
        default: break;
      }
    } catch (e) {
      console.warn("fx error", m?.kind, e);
    }
  }

  // ---------- per-frame ----------
  update(_time: number, delta: number) {
    if (motionDiag.enabled) motionDiag.frame(performance.now());
    const dt = Math.min(delta / 1000, 0.08);
    const cam = this.cameras.main;
    const local = this.local;
    const rect = this.game.canvas.getBoundingClientRect();
    let aim = this.aim;
    if (!this.facingByTouch && local && rect.width > 0 && rect.height > 0) {
      const sx = (bridge.pointer.x - rect.left) * (this.scale.width / rect.width);
      const sy = (bridge.pointer.y - rect.top) * (this.scale.height / rect.height);
      const wp = cam.getWorldPoint(sx, sy);
      aim = Math.atan2(wp.y - local.sprite.y, wp.x - local.sprite.x);
      this.aim = aim;
    }

    // 发送输入
    const keys = this.readKeys();
    if(local && bridge.enabled && (mask(keys)||this.actionQueue.has("Space"))) this.motionLease.input(performance.now());
    if (local) {
      if (bridge.enabled) {
        this.sendInput(keys, aim);
        this.sentDisabled = false;
        if (!local.data.dead) {
          if (this.actionQueue.has("KeyJ")) this.requestAction("attack", aim);
          if (this.actionQueue.has("KeyQ")) this.requestAction("cast", aim);
          if (this.actionQueue.has("Space")) {
            const perf = performance.now();
            if (this.motionLease.canAdvance(perf) && !this.dash.isActive && perf >= this.nextDashAt) this.startLocalDash(local, keys, aim, perf);
          }
          if (this.actionQueue.has("KeyE")) bridge.send({ t: "interact" });
        }
      } else if (!this.sentDisabled) {
        this.clearKeys();
        this.sendInput(neutral(), aim);
        this.sentDisabled = true;
        this.cadence.reset();
      }
    }
    this.actionQueue.clear();
    const now = this.time.now;
    const perfNow = performance.now();
    const missed = this.pve.prune(perfNow);
    if (missed.length) this.onPredictionAck({ rolledBack: missed });
    const renderAt = combatClock.renderTime(perfNow);
    // 平滑玩家
    for (const v of this.players.values()) {
      const isLocal = v === this.local;
      const perf = performance.now();
      let dashing = false;
      // A long unconfirmed outage must not keep synthesizing travel indefinitely.
      // Freeze only the local presentation; cadence continues sending real inputs.
      const held = isLocal && !this.motionLease.canAdvance(perf);
      if (held && this.dash.isActive) this.cancelDash();
      const recovering = isLocal && !v.data.dead && this.motionLease.correct(v.sprite,v.tx,v.ty,bridge.walkSpeed,dt,this.stand);
      if (isLocal && !held && !recovering && this.dash.isActive) {
        this.dash.step(v.sprite, mask(keys), bridge.walkSpeed, perf, this.stand);
        if (this.dash.readyToHandoff(perf)) {
          const snap = bridge.snapshot;
          const ps = (snap?.players || []).find((p: any) => p.name === bridge.localName);
          this.cancelDash(true); // normal ownership handoff; pose may finish rising
          this.suspendWalk(perf, 0);
          if (ps && Number.isFinite(snap?.now)) this.replay.sample(ps.q, ps.mt, snap.now, perf);
        } else dashing = true;
      }
      const f = 1 - Math.exp(-dt * (isLocal ? 20 : 12));
      let preview = held || recovering;
      if (isLocal && !preview && !dashing && bridge.enabled && !v.data.dead) {
        const frameAt = performance.now();
        const replayed = this.replay.step(v.sprite, v.tx, v.ty, bridge.walkSpeed, dt, frameAt, this.stand);
        // Keyboard, on-screen D-pad and joystick share the same predicted
        // direction mask; movement is still decided by the server.
        const walk = mask(keys);
        const dx = (walk & 8 ? 1 : 0) - (walk & 4 ? 1 : 0);
        const dy = (walk & 2 ? 1 : 0) - (walk & 1 ? 1 : 0);
        preview = this.walkPreview.step(v.sprite, v.tx, v.ty, dx, dy,
          bridge.walkSpeed, dt, frameAt, this.stand, replayed);
      }
      if (!preview && !dashing) {
        if (isLocal || !v.playback?.draw(v.sprite, perf, combatClock)) {
          v.sprite.x += (v.tx - v.sprite.x) * f;
          v.sprite.y += (v.ty - v.sprite.y) * f;
        }
      }
      const mdx = v.sprite.x - v.px;
      const mdy = v.sprite.y - v.py;
      v.px = v.sprite.x;
      v.py = v.sprite.y;
      v.moving = Math.hypot(mdx, mdy) > 0.12;
      if (isLocal) {
        // Reconciliation can slide a stationary sprite a pixel backwards after
        // release. It must not turn the avatar or keep its walking pose alive.
        const walking = bridge.enabled && !v.data.dead ? mask(keys) : 0;
        const intentX = Number(!!(walking & 8)) - Number(!!(walking & 4));
        const intentY = Number(!!(walking & 2)) - Number(!!(walking & 1));
        if (held) v.moving=false;
        if (intentX || intentY) v.dir = dirFromVector(intentX,intentY,v.dir);
        else v.moving = false;
      } else if (v.moving) v.dir = dirFromVector(mdx, mdy, v.dir);
      v.animT += dt;
      v.sprite.setDepth(v.sprite.y);
      if (v.data.dead) {
        v.sprite.setAlpha(0.32);
        v.sprite.setTint(0x9aa0a8);
        v.label.setAlpha(0.5);
      } else {
        v.sprite.setAlpha(1);
        v.sprite.clearTint();
        v.label.setAlpha(1);
        const frame = now < v.hurtUntil ? "hurt"
          : now < v.actionUntil ? "attack"
          : v.moving ? (Math.floor(v.animT * 8) % 2 ? "walk1" : "walk2") : "idle";
        let key = `${v.base}_${v.dir}_${frame}`;
        if (isLocal && this.rangerOn) {
          let direction = v.dir;
          let pose: typeof frame | "wind" | "follow" = frame;
          const strike = v.visualStrike;
          if (frame === "attack" && strike && strike.end > now && Number.isFinite(strike.aim)) {
            direction = dirFromVector(Math.cos(strike.aim), Math.sin(strike.aim), direction);
            const remaining = strike.end - now;
            pose = remaining > 115 ? "wind" : remaining < 55 ? "follow" : "attack";
          }
          key = rangerFrame(this, direction, pose, v.data.w);
        }
        let celName:string|undefined;
        const roll=v.tumble;
        if(roll){
          const chrono=roll.remote ? (v.playback?.presentationTime ?? -Infinity) : perf;
          const age=chrono-roll.start;
          if(age>=TUMBLE_END || perf-roll.received>800 || (age>=DASH_MS && (now<v.actionUntil || now<v.hurtUntil))) v.tumble=undefined;
          else if(age>=0){
            const cel=tumbleCel(age), source=isLocal&&this.rangerOn?rangerFrame(this,roll.dir,"idle"):v.base+"_"+roll.dir+"_idle";
            key=tumbleAtlas(this,source,roll.dir);if(key!==source)celName=String(cel);
            if(cel>=7&&!roll.dust){roll.dust=true;this.landingDust(v,roll.dir);}
          }
        }
        if (this.textures.exists(key) && (v.sprite.texture.key !== key || (celName!==undefined && v.sprite.frame.name!==celName))) v.sprite.setTexture(key,celName);
        if(roll && roll===v.tumble && shakeFactor()>=.5 && v.sprite.texture.key.startsWith("tumble_") &&
           perf>=roll.nextGhost && (roll.remote?(v.playback?.presentationTime??-Infinity):perf)-roll.start<160){
          roll.nextGhost=perf+58;this.dashGhost(v,82,.24,false);
        }
      }
      const top = v.sprite.y - v.sprite.height * 0.82;
      v.label.setPosition(v.sprite.x, top - 8);
      if (v.ring) {
        v.ring.setPosition(v.sprite.x, v.sprite.y + 2);
        v.ring.setDepth(v.sprite.depth + 1);
        v.ring.setVisible(!v.data.dead);
      }
      if (!isLocal && v.playback && v.lagTag) {
        const st = v.playback.state;
        const lagging = st.lagging && !v.data.dead;
        v.lagTag.setVisible(lagging);
        if (lagging) v.lagTag.setText(`延迟 ${st.lagMs}ms`).setPosition(v.sprite.x, top - 24);
        if (st.extrapolating && !v.data.dead && !v.tumble && perf >= (v.nextGhostAt ?? 0)) {
          v.nextGhostAt = perf + 70;
          this.dashGhost(v, 210, 0.22, false);
        }
      }
    }

    // 平滑敌人
    for (const e of this.enemies.values()) {
      if (e.data.dead) {
        e.sprite.setVisible(false);
        e.label?.setVisible(false);
        continue;
      }
      e.sprite.setVisible(true);
      e.label?.setVisible(true);
      const f = 1 - Math.exp(-dt * (e.data.isBoss ? 11 : 12));
      e.sprite.x -= e.kickX; e.sprite.y -= e.kickY;
      if (!e.track.draw(e.sprite,renderAt)) {
        e.sprite.x += (e.tx - e.sprite.x) * f;
        e.sprite.y += (e.ty - e.sprite.y) * f;
      }
      if (Math.abs(e.kvx) > 1 || Math.abs(e.kvy) > 1) {
        e.kickX += e.kvx * dt; e.kickY += e.kvy * dt;
        const damp = Math.max(0, 1 - 9 * dt);
        e.kvx *= damp; e.kvy *= damp;
      } else {
        e.kvx = 0; e.kvy = 0;
        const back = 1 - Math.exp(-dt * 16);
        e.kickX -= e.kickX * back; e.kickY -= e.kickY * back;
        if (Math.abs(e.kickX) < 0.15) e.kickX = 0;
        if (Math.abs(e.kickY) < 0.15) e.kickY = 0;
      }
      const ov = this.pve.overlayFor(e.data.id);
      e.dispHp = Math.max(0, e.data.hp - ov.hpDmg);
      e.dispShield = Math.max(0, (e.data.shield ?? 0) - ov.absorbed);
      const mdx = e.sprite.x - e.px;
      const mdy = e.sprite.y - e.py;
      e.px = e.sprite.x;
      e.py = e.sprite.y;
      e.moving = Math.hypot(mdx, mdy) > 0.08;
      if ((e.data.ranged || e.data.isBoss) && e.data.engaged && Number.isFinite(e.data.aim)) {
        const c = Math.cos(e.data.aim);
        const s = Math.sin(e.data.aim);
        e.dir = Math.abs(c) >= Math.abs(s) ? (c >= 0 ? "right" : "left") : (s >= 0 ? "down" : "up");
      } else if (e.moving) {
        e.dir = dirFromVector(mdx, mdy, e.dir);
      }
      e.animT += dt;
      const frame = now < e.hurtUntil ? "hurt"
        : now < e.actionUntil ? "attack"
        : e.moving ? (Math.floor(e.animT * 7) % 2 ? "walk1" : "walk2") : "idle";
      const key = `${e.base}_${e.dir}_${frame}`;
      if (this.textures.exists(key) && e.sprite.texture.key !== key) e.sprite.setTexture(key);
      e.sprite.x += e.kickX; e.sprite.y += e.kickY;
      e.sprite.setDepth(e.sprite.y);
      if (e.label) {
        const top = e.sprite.y - e.sprite.height * 0.82;
        e.label.setPosition(e.sprite.x, top - (e.dispHp < e.data.maxHp || e.dispShield > 0 ? 18 : 6));
      }
    }

    // 平滑投射物
    for (const [id,p] of this.projectiles) {
      if (p.retireAt !== undefined && renderAt >= p.retireAt) {
        this.vfx?.forgetTrail(id); p.sprite.destroy(); this.projectiles.delete(id); continue;
      }
      p.sprite.setVisible(!Number.isFinite(renderAt) || renderAt >= p.bornAt);
      const f = 1 - Math.exp(-dt * 30);
      const prevX=p.sprite.x, prevY=p.sprite.y;
      if (!p.track.draw(p.sprite,renderAt)) {
        p.sprite.x += (p.tx - p.sprite.x) * f;
        p.sprite.y += (p.ty - p.sprite.y) * f;
      }
      if (p.sprite.visible) this.vfx?.trail(id,p.kind,p.sprite.x,p.sprite.y,prevX,prevY);
      if (p.kind === "arrow" && Math.hypot(p.sprite.x-prevX, p.sprite.y-prevY) > 0.5) {
        p.sprite.setRotation(Math.atan2(p.sprite.y-prevY, p.sprite.x-prevX));
      }
    }

    this.vfx?.draw();

    // Boss 技能预警
    const tg = this.telegraphGfx;
    tg.clear();
    for (const [id, t] of [...this.telegraphs]) {
      if (t.burstAt > 0) {
        const age = now - t.burstAt;
        if (age > 220) { this.telegraphs.delete(id); continue; }
        const a = 0.5 * (1 - age / 220);
        tg.fillStyle(t.skill === "breath" ? 0xff6b8a : t.skill === "pillar" ? 0x9fe8ff : t.skill === "meteor" ? 0xffb347 : 0xffa24d, a);
        if (t.skill === "breath") {
          tg.beginPath();
          tg.moveTo(t.x, t.y);
          tg.arc(t.x, t.y, t.radius, t.aim - t.arc / 2, t.aim + t.arc / 2);
          tg.closePath();
          tg.fillPath();
        } else {
          tg.fillCircle(t.x, t.y, t.radius);
        }
        continue;
      }
      const elapsed = t.hitAt !== undefined ? combatClock.serverNow(performance.now()) - t.startAt! : now - t.start;
      // Never restart or leave a stale full-duration danger marker on screen.
      if (elapsed >= t.dur) { if (elapsed > t.dur+300) this.telegraphs.delete(id); continue; }
      const progress = Math.min(1, Math.max(0, elapsed / Math.max(1,t.dur)));
      const remaining = 1 - progress;
      const color = t.skill === "breath" ? 0xff5a7a : t.skill === "pillar" ? 0x7fe8ff : t.skill === "meteor" ? 0xffb347 : 0xff7a3d;
      if (t.skill === "breath") {
        const a0 = t.aim - t.arc / 2, a1 = t.aim + t.arc / 2;
        tg.fillStyle(color, 0.12 + 0.1 * progress);
        tg.beginPath(); tg.moveTo(t.x, t.y); tg.arc(t.x, t.y, t.radius, a0, a1); tg.closePath(); tg.fillPath();
        tg.fillStyle(0xffe6d6, 0.14);
        tg.beginPath(); tg.moveTo(t.x, t.y); tg.arc(t.x, t.y, Math.max(6, t.radius * remaining), a0, a1); tg.closePath(); tg.fillPath();
        tg.lineStyle(2, color, 0.9);
        tg.beginPath(); tg.arc(t.x, t.y, t.radius, a0, a1); tg.strokePath();
        tg.lineStyle(2, 0xffe6d6, 0.7);
        tg.beginPath(); tg.arc(t.x, t.y, Math.max(6, t.radius * remaining), a0, a1); tg.strokePath();
        // An outlined, directional chevron identifies breath even in grayscale.
        const x=t.x+Math.cos(t.aim)*t.radius*.48, y=t.y+Math.sin(t.aim)*t.radius*.48;
        const vx=Math.cos(t.aim), vy=Math.sin(t.aim);
        for (const [width,ink] of WARNING_STROKES) {
          tg.lineStyle(width,ink,1);
          tg.lineBetween(x-vx*6-vy*6,y-vy*6+vx*6,x+vx*4,y+vy*4);
          tg.lineBetween(x+vx*4,y+vy*4,x-vx*6+vy*6,y-vy*6-vx*6);
        }
      } else {
        tg.fillStyle(color, 0.12 + 0.1 * progress);
        tg.fillCircle(t.x, t.y, t.radius);
        tg.fillStyle(0xffe6d6, 0.1);
        tg.fillCircle(t.x, t.y, Math.max(4, t.radius * remaining));
        tg.lineStyle(2, color, 0.9);
        tg.strokeCircle(t.x, t.y, t.radius);
        tg.lineStyle(2, 0xffe6d6, 0.7);
        tg.strokeCircle(t.x, t.y, Math.max(4, t.radius * remaining));
        // Center cross = radial slam. Never replace the true radius/timing.
        for (const [width,ink] of WARNING_STROKES) {
          tg.lineStyle(width,ink,1); tg.lineBetween(t.x-5,t.y-5,t.x+5,t.y+5); tg.lineBetween(t.x+5,t.y-5,t.x-5,t.y+5);
        }
      }
    }

    // 交互提示与瞄准点
    let hint = "";
    if (local && bridge.enabled && !local.data.dead) {
      let best = 999;
      for (const c of CHEST_POS) {
        if (bridge.opened.includes(c.id)) continue;
        const d = Math.hypot(c.x - local.sprite.x, c.y - local.sprite.y);
        if (d < 58 && d < best) { best = d; hint = `按 E 打开${c.name}`; }
      }
      if (best === 999) {
        const shrine = SHRINE_POS_LIST.find((s) => Math.hypot(s.x - local.sprite.x, s.y - local.sprite.y) < 60);
        if (shrine) hint = `按 E 在${shrine.name}休息（回满、存档并解锁传送）`;
      }
      if (best === 999) {
        const sealIdx = SEAL_POS.findIndex((s, i) => !bridge.flags[SEALS[i].id] && Math.hypot(s.x - local.sprite.x, s.y - local.sprite.y) < 58);
        if (sealIdx >= 0) hint = "按 E 点亮符文石柱";
      }
      if (best === 999) {
        const starIdx = STAR_SEAL_POS.findIndex((s) => !bridge.flags[s.id] && Math.hypot(s.x - local.sprite.x, s.y - local.sprite.y) < 58);
        if (starIdx >= 0) hint = "按 E 点亮星盘机关";
      }
      if (best === 999 && !bridge.flags.mireGate && Math.hypot(TOTEM_POS.x - local.sprite.x, TOTEM_POS.y - local.sprite.y) < 60) {
        hint = "按 E 转动腐沼图腾，退去南部荆棘";
      }
    }
    if (hint && local) {
      let msg = touchLayout.matches ? hint.replace("按 E","点「交互」") : hint;
      if (cam.worldView.width < 390) msg = msg.replace("（","\n（").replace("，退去","\n退去");
      if (this.hint.text !== msg) this.hint.setText(msg);
      const hw = this.hint.displayWidth/2, view = cam.worldView;
      this.hint.setPosition(Phaser.Math.Clamp(local.sprite.x,view.left+hw+3,view.right-hw-3),
        Math.max(view.top+this.hint.displayHeight+3, local.label.y-local.label.displayHeight-5)).setVisible(true);
    } else {
      this.hint.setVisible(false);
    }

    // Lay out only visible text. Keep readable name + bar together; when an
    // overhead label already fits it remains at the original world position.
    type Box = [number, number, number, number];
    const occupied: Box[] = [];
    const view = cam.worldView;
    const titleBox = (label: Phaser.GameObjects.Text):Box =>
      [label.x-label.displayWidth/2-2,label.y-label.displayHeight-2,label.x+label.displayWidth/2+2,label.y+2];
    if (local && !local.data.dead) {
      occupied.push([local.sprite.x-17,local.sprite.y-local.sprite.height*.82-1,local.sprite.x+17,local.sprite.y+6], titleBox(local.label));
      if (this.hint.visible) occupied.push(titleBox(this.hint));
    }
    for (const e of this.enemies.values()) {
      e.tagDx = e.tagDy = 0;
      const t = e.label;
      if (!t || !t.visible || e.data.dead || e.sprite.x<view.left-12 || e.sprite.x>view.right+12 ||
          e.sprite.y<view.top-12 || e.sprite.y>view.bottom+25) continue;
      const x0=t.x,y0=t.y,hw=t.displayWidth/2,hh=t.displayHeight;
      const barBelow = !e.data.isBoss && e.dispHp<e.data.maxHp ? 8 : 2;
      let placed: Box|undefined;
      for (let n=0;n<30&&!placed;n++) {
        const row=n%10,column=Math.floor(n/10);
        const x=Phaser.Math.Clamp(x0+(column===1?-1:column===2?1:0)*(hw+24),view.left+hw+3,view.right-hw-3);
        const y=Phaser.Math.Clamp(y0-row*(hh+barBelow+2),view.top+hh+4,view.bottom-barBelow-3);
        const bounds:Box=[x-hw-2,y-hh-2,x+hw+2,y+barBelow];
        if (occupied.some(b=>bounds[0]<b[2]&&bounds[2]>b[0]&&bounds[1]<b[3]&&bounds[3]>b[1])) continue;
        e.tagDx=x-x0;e.tagDy=y-y0;t.setPosition(x,y);placed=bounds;
      }
      if (placed) occupied.push(placed);
    }
    // 血条
    const g = this.bars;
    g.clear();
    for (const e of this.enemies.values()) {
      if (e.data.dead) continue;
      if (e.data.maxShield > 0 && e.dispShield > 0) {
        const cx = e.sprite.x;
        const cy = e.sprite.y - e.sprite.height * 0.38;
        const r = Math.max(15, e.sprite.height * 0.46);
        g.lineStyle(3, 0x0b1d2c, 0.55);
        g.strokeCircle(cx, cy, r);
        g.lineStyle(2, 0x7fe7ff, 0.85);
        g.beginPath();
        g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, e.dispShield / e.data.maxShield));
        g.strokePath();
      }
      if (e.data.isBoss) continue;
      if (e.dispHp >= e.data.maxHp) continue;
      const heavy = e.data.type === "troll" || e.data.type === "wolf" || e.data.elite;
      const w = heavy ? 40 : 28;
      const bx = e.sprite.x - w / 2 + (e.tagDx || 0);
      const by = e.sprite.y - e.sprite.height * 0.82 - (e.label ? 16 : 8) + (e.tagDy || 0);
      g.fillStyle(0x000000, 0.65); g.fillRect(bx - 1, by - 1, w + 2, 6);
      g.fillStyle(e.data.elite ? 0xf0a43a : 0xe14b4b, 1); g.fillRect(bx, by, Math.max(0, w * e.dispHp / e.data.maxHp), 4);
    }
    for (const v of this.players.values()) {
      if (v === this.local || v.data.dead || v.data.hp >= v.data.maxHp) continue;
      const bx = v.sprite.x - 14;
      const by = v.sprite.y - v.sprite.height * 0.82 - 6;
      g.fillStyle(0x000000, 0.65); g.fillRect(bx - 1, by - 1, 30, 5);
      g.fillStyle(0x61d68a, 1); g.fillRect(bx, by, 28 * Math.max(0, v.data.hp / v.data.maxHp), 3);
    }

    if (local && bridge.enabled && !local.data.dead) {
      this.aimDot.setPosition(local.sprite.x + Math.cos(aim) * 36, local.sprite.y - 8 + Math.sin(aim) * 36).setVisible(true);
    } else {
      this.aimDot.setVisible(false);
    }
  }
}
