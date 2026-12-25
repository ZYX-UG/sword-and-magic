import Phaser from "phaser";
import {
  MAP, MAP_W, MAP_H, TILE, T, CHEST_POS, SHRINE_POS, VINE_TILES, CRACK_TILE, ARENA,
} from "../shared/map";
import { ITEMS } from "../shared/items";
import { createTileTextures, createSpriteTextures, paletteIndex } from "./textures";
import { sfx } from "./audio";

export interface GameBridge {
  scene: GameScene | null;
  send: (msg: any) => void;
  localName: string | null;
  enabled: boolean;
  opened: string[];
  flags: { vines: boolean; boulder: boolean };
  snapshot: any | null;
  pointer: { x: number; y: number };
  pad: { up: boolean; down: boolean; left: boolean; right: boolean };
}

export const bridge: GameBridge = {
  scene: null,
  send: () => {},
  localName: null,
  enabled: false,
  opened: [],
  flags: { vines: false, boulder: false },
  snapshot: null,
  pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  pad: { up: false, down: false, left: false, right: false },
};

interface PlayerView {
  name: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  ring?: Phaser.GameObjects.Ellipse;
  tx: number;
  ty: number;
  data: any;
}

interface EnemyView {
  sprite: Phaser.GameObjects.Image;
  tx: number;
  ty: number;
  data: any;
}

interface ProjView {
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
  private local?: PlayerView;
  private held = new Set<string>();
  private actionQueue = new Set<string>();
  private bars!: Phaser.GameObjects.Graphics;
  private hint!: Phaser.GameObjects.Text;
  private aimDot!: Phaser.GameObjects.Ellipse;
  private hurtOverlay!: Phaser.GameObjects.Rectangle;
  private aim = 0;
  private inputAccum = 0;
  private lastKeySig = "";
  private sentDisabled = false;
  private openedSeen = new Set<string>();

  constructor() {
    super("game");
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
    this.held.clear();
    this.actionQueue.clear();
  };

  create() {
    bridge.scene = this;
    this.players.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.chestSprites.clear();
    this.vineSprites = [];
    this.openedSeen = new Set();
    this.local = undefined;

    createTileTextures(this);
    createSpriteTextures(this);
    this.buildGround();
    this.buildProps();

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
    this.events.once("shutdown", () => {
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.clearKeys);
      this.clearKeys();
    });
    this.input.mouse?.disableContextMenu();
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (!bridge.enabled || !this.local || this.local.data.dead) return;
      if (pointer.button === 2) bridge.send({ t: "cast", aim: this.aim });
      else bridge.send({ t: "attack", aim: this.aim });
    });

    const cam = this.cameras.main;
    cam.setBounds(0, 0, MAP_W * TILE, MAP_H * TILE);
    cam.setZoom(1.25);
    cam.setBackgroundColor("#0c1118");

    // 应用进入场景前缓存的服务器状态
    this.setOpened(bridge.opened);
    this.applyFlags(bridge.flags);
    if (bridge.localName) this.setLocalName(bridge.localName);
    if (bridge.snapshot) this.applySnapshot(bridge.snapshot);
    if (this.local) cam.centerOn(this.local.sprite.x, this.local.sprite.y);
    else cam.centerOn(10.5 * TILE, 11.5 * TILE);
  }

  // ---------- world rendering ----------
  private buildGround() {
    const tex = this.textures.createCanvas("ground", MAP_W * TILE, MAP_H * TILE);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    const img = (key: string) => this.textures.get(key).getSourceImage() as CanvasImageSource;
    const flowerColors = ["#ffe066", "#ff8fa3", "#c7b3ff", "#ffffff"];
    for (let ty = 0; ty < MAP_H; ty++) {
      for (let tx = 0; tx < MAP_W; tx++) {
        const t = MAP[ty][tx];
        const v = (tx * 7 + ty * 13) % 3;
        let key = `t_grass_${v}`;
        if (t === T.Dirt || t === T.Vine) key = `t_dirt_${v}`;
        else if (t === T.Stone || t === T.Crack) key = `t_stone_${v}`;
        else if (t === T.Sand) key = `t_sand_${v}`;
        else if (t === T.Water) key = `t_water_${v}`;
        else if (t === T.Wall) key = `t_wall_${v}`;
        ctx.drawImage(img(key), tx * TILE, ty * TILE);
        if (t === T.Flower) {
          for (let i = 0; i < 5; i++) {
            const fx = tx * TILE + 4 + ((tx * 13 + ty * 7 + i * 17) % 22);
            const fy = ty * TILE + 4 + ((tx * 5 + ty * 11 + i * 23) % 22);
            ctx.fillStyle = "#2c5f3b";
            ctx.fillRect(fx + 1, fy + 2, 1, 3);
            ctx.fillStyle = flowerColors[(tx + ty + i) % flowerColors.length];
            ctx.fillRect(fx, fy, 3, 2);
            ctx.fillRect(fx + 1, fy - 1, 1, 4);
            ctx.fillStyle = "#fff4c2";
            ctx.fillRect(fx + 1, fy, 1, 1);
          }
        }
      }
    }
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
        this.add.image(x, y, "tree").setOrigin(0.5, 1).setDepth(y);
      }
    }
    // 藤蔓
    this.vineSprites = VINE_TILES.map((v) => {
      const x = v.tx * TILE + 16, y = v.ty * TILE + 16;
      return this.add.image(x, y, "vine").setDepth(v.ty * TILE + 24);
    });
    // 裂纹巨岩
    const bx = CRACK_TILE.tx * TILE + 16, by = CRACK_TILE.ty * TILE + 22;
    this.boulderSprite = this.add.image(bx, by, "boulder").setOrigin(0.5, 0.8).setDepth(by);
    // 神龛
    this.add.image(SHRINE_POS.x, SHRINE_POS.y + 8, "shrine").setOrigin(0.5, 0.8).setDepth(SHRINE_POS.y + 8);
    this.add.ellipse(SHRINE_POS.x, SHRINE_POS.y + 12, 52, 20, 0x8fd3ff, 0.12).setDepth(SHRINE_POS.y - 1);
    // 宝箱
    for (const c of CHEST_POS) {
      const img = this.add.image(c.x, c.y + 6, "chest").setOrigin(0.5, 0.85).setDepth(c.y + 6);
      this.chestSprites.set(c.id, img);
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
  }

  // ---------- state from network ----------
  setLocalName(name: string | null) {
    bridge.localName = name;
    if (!name) return;
    const v = this.players.get(name);
    if (v) this.upgradeLocal(v);
  }

  private upgradeLocal(v: PlayerView) {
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
    for (const [id, img] of this.chestSprites) img.setTexture(opened.includes(id) ? "chest_open" : "chest");
  }

  applyFlags(flags: { vines: boolean; boulder: boolean }) {
    bridge.flags = { vines: !!flags?.vines, boulder: !!flags?.boulder };
    for (const v of this.vineSprites) v.setVisible(!bridge.flags.vines);
    this.boulderSprite?.setVisible(!bridge.flags.boulder);
  }

  applySnapshot(s: any) {
    bridge.snapshot = s;
    if (!s) return;
    const cam = this.cameras.main;
    for (const ps of s.players || []) {
      const isLocal = ps.name === bridge.localName;
      let v = this.players.get(ps.name);
      if (!v) {
        const idx = paletteIndex(ps.name);
        const sprite = this.add.image(ps.x, ps.y, `player_${idx}`).setOrigin(0.5, 0.82);
        const label = this.add.text(ps.x, ps.y - 36, ps.name, {
          fontFamily: FONT, fontSize: "13px", color: isLocal ? "#ffe08a" : "#eef4ff",
          stroke: "#000000", strokeThickness: 3, fontStyle: isLocal ? "bold" : "normal",
        }).setOrigin(0.5, 1).setDepth(5600);
        v = { name: ps.name, sprite, label, tx: ps.x, ty: ps.y, data: ps };
        this.players.set(ps.name, v);
        if (isLocal) this.upgradeLocal(v);
      }
      const wasDead = !!v.data.dead;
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
      v.sprite.destroy(); v.label.destroy(); v.ring?.destroy();
      this.players.delete(name);
      if (this.local === v) this.local = undefined;
    }
    const aliveEnemies = new Set<string>();
    for (const es of s.enemies || []) {
      aliveEnemies.add(es.id);
      let e = this.enemies.get(es.id);
      if (!e) {
        const sprite = this.add.image(es.x, es.y, es.type).setOrigin(0.5, 0.82);
        e = { sprite, tx: es.x, ty: es.y, data: es };
        this.enemies.set(es.id, e);
      }
      if (e.data.dead && !es.dead) {
        e.sprite.setPosition(es.x, es.y);
      }
      e.data = es;
      e.tx = es.x;
      e.ty = es.y;
    }
    for (const [id, e] of [...this.enemies]) {
      if (aliveEnemies.has(id)) continue;
      e.sprite.destroy();
      this.enemies.delete(id);
    }
    const aliveProj = new Set<number>();
    for (const pr of s.projectiles || []) {
      aliveProj.add(pr.id);
      let p = this.projectiles.get(pr.id);
      if (!p) {
        const sprite = this.add.image(pr.x, pr.y, pr.kind).setDepth(4500).setBlendMode(Phaser.BlendModes.ADD);
        p = { sprite, tx: pr.x, ty: pr.y, kind: pr.kind };
        this.projectiles.set(pr.id, p);
      }
      p.kind = pr.kind;
      p.tx = pr.x;
      p.ty = pr.y;
    }
    for (const [id, p] of [...this.projectiles]) {
      if (aliveProj.has(id)) continue;
      p.sprite.destroy();
      this.projectiles.delete(id);
    }
  }

  respawn(x: number, y: number) {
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

  private hurtFlash() {
    this.hurtOverlay.setAlpha(1);
    this.tweens.add({ targets: this.hurtOverlay, alpha: 0, duration: 260, ease: "Quad.easeOut" });
    this.cameras.main.shake(110, 0.006);
  }

  playFx(m: any) {
    const localName = bridge.localName;
    try {
      switch (m.kind) {
        case "swing": {
          const def: any = ITEMS[m.weapon];
          const color = def?.color ? parseInt(def.color.slice(1), 16) : 0xffffff;
          const projectileWeapon = def?.projectile === "bolt";
          const radius = projectileWeapon ? 40 : Math.min(95, (m.range ?? 52) * 0.72);
          const arc = def?.arc ?? 1.3;
          const g = this.add.graphics({ x: m.x, y: m.y }).setDepth(4400);
          g.lineStyle(6, Number.isFinite(color) ? color : 0xffffff, 0.85);
          g.beginPath();
          g.arc(0, 0, radius, m.aim - arc / 2, m.aim + arc / 2);
          g.strokePath();
          g.lineStyle(2, 0xffffff, 0.7);
          g.beginPath();
          g.arc(0, 0, radius * 0.72, m.aim - arc / 2, m.aim + arc / 2);
          g.strokePath();
          this.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
          sfx.play("swing");
          break;
        }
        case "hit": {
          const isLocal = m.target === localName;
          const crit = !!m.crit;
          const color = isLocal ? "#ff8686" : crit ? "#ffd166" : "#ffffff";
          this.floatText(m.x + (Math.random() * 14 - 7), m.y, crit ? `${m.dmg}!` : `${m.dmg}`, color, crit ? 20 : 14);
          this.burst(m.x, m.y + 6, isLocal ? 0xff7b6b : 0xffe2a0, crit ? 10 : 5, crit ? 160 : 110);
          if (isLocal) { this.hurtFlash(); sfx.play("hurt"); }
          else sfx.play(crit ? "crit" : "hit");
          break;
        }
        case "miss": {
          this.floatText(m.x, m.y - 10, "闪避", "#bfe9ff", 14);
          sfx.play("swing");
          break;
        }
        case "death": {
          if (m.enemy) {
            if (m.boss) {
              this.burst(m.x, m.y, 0xff6a3d, 40, 260);
              this.burst(m.x, m.y, 0xffd166, 24, 160);
              this.cameras.main.shake(320, 0.012);
              sfx.play("bossDeath");
            } else {
              const colors: Record<string, number> = { slime: 0x7dffb2, skeleton: 0xe6e0cf, troll: 0x8aff9b };
              this.burst(m.x, m.y, colors[m.etype] ?? 0xffffff, m.etype === "troll" ? 26 : 14, m.etype === "troll" ? 190 : 130);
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
          const g = this.add.graphics({ x: m.x, y: m.y }).setDepth(4400);
          g.lineStyle(4, 0xff9d6b, 0.75);
          g.beginPath();
          g.arc(0, 0, 28, m.aim - 0.55, m.aim + 0.55);
          g.strokePath();
          this.tweens.add({ targets: g, alpha: 0, duration: 150, onComplete: () => g.destroy() });
          sfx.play("enemySwing");
          break;
        }
        case "cast": {
          this.burst(m.x + Math.cos(m.aim) * 18, m.y - 8 + Math.sin(m.aim) * 18, 0xff9a3d, 10, 90);
          sfx.play("cast");
          break;
        }
        case "fireball": {
          this.burst(m.x, m.y, 0xff7b2d, 26, 190);
          this.burst(m.x, m.y, 0xffe08a, 12, 110);
          const d = Math.hypot((this.local?.sprite.x ?? -9999) - m.x, (this.local?.sprite.y ?? -9999) - m.y);
          if (d < 260) this.cameras.main.shake(140, 0.007);
          sfx.play("fireball");
          break;
        }
        case "heal": {
          this.floatText(m.x, m.y - 28, `+${m.amount}`, "#7dffb2", 17);
          this.burst(m.x, m.y - 8, 0x7dffb2, 16, 70);
          sfx.play("heal");
          break;
        }
        case "blink": {
          const g = this.add.graphics().setDepth(4400);
          g.lineStyle(4, 0xc49bff, 0.8);
          g.lineBetween(m.x, m.y - 8, m.x2, m.y2 - 8);
          g.lineStyle(1, 0xffffff, 0.9);
          g.lineBetween(m.x, m.y - 8, m.x2, m.y2 - 8);
          this.tweens.add({ targets: g, alpha: 0, duration: 240, onComplete: () => g.destroy() });
          this.burst(m.x, m.y - 8, 0xc49bff, 12, 110);
          this.burst(m.x2, m.y2 - 8, 0xc49bff, 12, 110);
          sfx.play("dash");
          break;
        }
        case "dash": {
          this.burst(m.x, m.y - 6, 0x9fe8ff, 8, 70);
          sfx.play("dash");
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
          if (d < 320) this.cameras.main.shake(180, 0.008);
          sfx.play("nova");
          break;
        }
        case "gate": {
          this.burst(m.x, m.y, m.gate === "vines" ? 0xff9b3d : 0xcfd6df, 30, 200);
          this.burst(m.x, m.y, 0xffe08a, 14, 120);
          this.cameras.main.shake(260, 0.01);
          sfx.play("gate");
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
    const dt = Math.min(delta / 1000, 0.08);
    const cam = this.cameras.main;
    const local = this.local;
    const rect = this.game.canvas.getBoundingClientRect();
    let aim = this.aim;
    if (local && rect.width > 0 && rect.height > 0) {
      const sx = (bridge.pointer.x - rect.left) * (this.scale.width / rect.width);
      const sy = (bridge.pointer.y - rect.top) * (this.scale.height / rect.height);
      const wp = cam.getWorldPoint(sx, sy);
      aim = Math.atan2(wp.y - local.sprite.y, wp.x - local.sprite.x);
      this.aim = aim;
    }

    // 发送输入
    const h = this.held;
    const pad = bridge.pad;
    const keys = {
      up: h.has("KeyW") || h.has("ArrowUp") || pad.up,
      down: h.has("KeyS") || h.has("ArrowDown") || pad.down,
      left: h.has("KeyA") || h.has("ArrowLeft") || pad.left,
      right: h.has("KeyD") || h.has("ArrowRight") || pad.right,
    };
    if (local) {
      if (bridge.enabled) {
        this.inputAccum += delta;
        // 键盘按下时立刻发送，避免等 100ms 才起步
        const sig = `${+keys.up}${+keys.down}${+keys.left}${+keys.right}|${aim.toFixed(2)}`;
        if (this.inputAccum >= 100 || sig !== this.lastKeySig) {
          bridge.send({ t: "input", keys, aim });
          this.inputAccum = 0;
          this.lastKeySig = sig;
          this.sentDisabled = false;
        }
        if (!local.data.dead) {
          if (this.actionQueue.has("KeyJ")) bridge.send({ t: "attack", aim });
          if (this.actionQueue.has("KeyQ")) bridge.send({ t: "cast", aim });
          if (this.actionQueue.has("Space")) bridge.send({ t: "dash", aim });
          if (this.actionQueue.has("KeyE")) bridge.send({ t: "interact" });
        }
      } else if (!this.sentDisabled) {
        bridge.send({ t: "input", keys: { up: false, down: false, left: false, right: false }, aim });
        this.sentDisabled = true;
        this.inputAccum = 0;
        this.lastKeySig = "";
      }
    }
    this.actionQueue.clear();
    // 平滑玩家
    for (const v of this.players.values()) {
      const isLocal = v === this.local;
      if (isLocal && Math.hypot(v.tx - v.sprite.x, v.ty - v.sprite.y) > 240) {
        v.sprite.setPosition(v.tx, v.ty);
      }
      const f = 1 - Math.exp(-dt * (isLocal ? 20 : 12));
      v.sprite.x += (v.tx - v.sprite.x) * f;
      v.sprite.y += (v.ty - v.sprite.y) * f;
      v.sprite.setDepth(v.sprite.y);
      if (v.data.dead) {
        v.sprite.setAlpha(0.32);
        v.sprite.setTint(0x9aa0a8);
        v.label.setAlpha(0.5);
      } else {
        v.sprite.setAlpha(1);
        v.sprite.clearTint();
        v.label.setAlpha(1);
      }
      const top = v.sprite.y - v.sprite.height * 0.82;
      v.label.setPosition(v.sprite.x, top - 8);
      if (v.ring) {
        v.ring.setPosition(v.sprite.x, v.sprite.y + 2);
        v.ring.setDepth(v.sprite.depth + 1);
        v.ring.setVisible(!v.data.dead);
      }
    }

    // 平滑敌人
    for (const e of this.enemies.values()) {
      if (e.data.dead) {
        e.sprite.setVisible(false);
        continue;
      }
      e.sprite.setVisible(true);
      const f = 1 - Math.exp(-dt * (e.data.type === "boss" ? 11 : 12));
      e.sprite.x += (e.tx - e.sprite.x) * f;
      e.sprite.y += (e.ty - e.sprite.y) * f;
      e.sprite.setDepth(e.sprite.y);
    }

    // 平滑投射物
    for (const p of this.projectiles.values()) {
      const f = 1 - Math.exp(-dt * 30);
      p.sprite.x += (p.tx - p.sprite.x) * f;
      p.sprite.y += (p.ty - p.sprite.y) * f;
    }

    // 血条
    const g = this.bars;
    g.clear();
    for (const e of this.enemies.values()) {
      if (e.data.dead || e.data.type === "boss") continue;
      if (e.data.hp >= e.data.maxHp) continue;
      const w = e.data.type === "troll" ? 44 : 28;
      const bx = e.sprite.x - w / 2;
      const by = e.sprite.y - e.sprite.height * 0.82 - 8;
      g.fillStyle(0x000000, 0.65); g.fillRect(bx - 1, by - 1, w + 2, 6);
      g.fillStyle(0xe14b4b, 1); g.fillRect(bx, by, Math.max(0, w * e.data.hp / e.data.maxHp), 4);
    }
    for (const v of this.players.values()) {
      if (v === this.local || v.data.dead || v.data.hp >= v.data.maxHp) continue;
      const bx = v.sprite.x - 14;
      const by = v.sprite.y - v.sprite.height * 0.82 - 6;
      g.fillStyle(0x000000, 0.65); g.fillRect(bx - 1, by - 1, 30, 5);
      g.fillStyle(0x61d68a, 1); g.fillRect(bx, by, 28 * Math.max(0, v.data.hp / v.data.maxHp), 3);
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
      if (best === 999 && Math.hypot(SHRINE_POS.x - local.sprite.x, SHRINE_POS.y - local.sprite.y) < 60) {
        hint = "按 E 在神龛休息（回满状态并保存进度）";
      }
    }
    if (hint && local) {
      this.hint.setText(hint).setPosition(local.sprite.x, local.sprite.y - 44).setVisible(true);
    } else {
      this.hint.setVisible(false);
    }
    if (local && bridge.enabled && !local.data.dead) {
      this.aimDot.setPosition(local.sprite.x + Math.cos(aim) * 36, local.sprite.y - 8 + Math.sin(aim) * 36).setVisible(true);
    } else {
      this.aimDot.setVisible(false);
    }
  }
}
