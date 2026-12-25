// 共享地图：客户端渲染与服务端碰撞用同一份数据
export const TILE = 32;
export const MAP_W = 48;
export const MAP_H = 72;

export const T = {
  Grass: 0,
  Dirt: 1,
  Stone: 2,
  Water: 3,
  Tree: 4,
  Wall: 5,
  Vine: 6,
  Crack: 7,
  Sand: 8,
  Flower: 9,
  Thorn: 10,
  RuneGate: 11,
  Void: 12,
  StarFloor: 13,
  StarGate: 14,
  StarDoor: 15,
  StarSeal: 16,
} as const;

export interface WorldFlags {
  vines: boolean;
  boulder: boolean;
  mireGate: boolean;
  seal1: boolean;
  seal2: boolean;
  seal3: boolean;
  caveGate: boolean;
  starGate: boolean;
  starA: boolean;
  starB: boolean;
  starC: boolean;
  starCore: boolean;
}

export function defaultFlags(): WorldFlags {
  return {
    vines: false, boulder: false, mireGate: false, seal1: false, seal2: false, seal3: false, caveGate: false,
    starGate: false, starA: false, starB: false, starC: false, starCore: false,
  };
}

export const CHESTS = [
  { id: "forest1", name: "森林宝箱", tx: 8, ty: 25 },
  { id: "grove", name: "古树宝箱", tx: 22, ty: 32 },
  { id: "ruins", name: "遗迹宝箱", tx: 34, ty: 6 },
  { id: "mire", name: "腐沼宝箱", tx: 5, ty: 51 },
  { id: "cave", name: "龙眠宝箱", tx: 41, ty: 51 },
  { id: "sky", name: "观星秘藏", tx: 32, ty: 65 },
  { id: "skyhidden", name: "星穹暗格", tx: 42, ty: 63 },
];

export interface ShrineDef { id: string; name: string; tx: number; ty: number }
export const SHRINES: ShrineDef[] = [
  { id: "village", name: "晨风神龛", tx: 8, ty: 8 },
  { id: "mire", name: "腐沼神龛", tx: 4, ty: 45 },
  { id: "cave", name: "龙眠神龛", tx: 34, ty: 42 },
  { id: "sky", name: "观星神龛", tx: 36, ty: 62 },
];

export const SPIRIT_TILE = { tx: 8, ty: 8 }; // 主城存档点神龛
export const SPAWN_TILE = { tx: 10, ty: 11 };
export const VINE_TILES = [
  { tx: 28, ty: 8 },
  { tx: 28, ty: 9 },
  { tx: 28, ty: 10 },
];
export const CRACK_TILE = { tx: 20, ty: 27 };
export const ARENA = { x0: 18, y0: 2, x1: 23, y1: 7 };
export const VILLAGE = { x0: 4, y0: 4, x1: 16, y1: 13 };
export const BOSS_ROOM = { x0: 39, y0: 5, x1: 45, y1: 19 };
export const MIRE = { x0: 2, y0: 39, x1: 21, y1: 54 };
export const CAVE = { x0: 28, y0: 40, x1: 44, y1: 53 };
export const MIRE_SOUTH = { x0: 3, y0: 47, x1: 20, y1: 54 };
export const CAVE_SOUTH = { x0: 28, y0: 46, x1: 44, y1: 53 };
export const MIRE_GATE = { x0: 2, x1: 21, ty: 46 };
export const CAVE_GATE = { x0: 28, x1: 44, ty: 45 };
export const SKY_CORE = { x0: 31, y0: 67, x1: 41, y1: 71 };
export const SKY_OBSERVATORY = { x0: 31, y0: 61, x1: 43, y1: 65 };
export const STAR_GATE_TILE = { tx: 36, ty: 54 };
export const STAR_DOOR_ROW = { x0: 32, x1: 40, ty: 66 };
export const TOTEM_TILE = { tx: 16, ty: 41 };
export const SEALS = [
  { id: "seal1", tx: 30, ty: 41 },
  { id: "seal2", tx: 43, ty: 42 },
  { id: "seal3", tx: 36, ty: 43 },
];
export const STAR_SEALS = [
  { id: "starA", tx: 32, ty: 62 },
  { id: "starB", tx: 40, ty: 62 },
  { id: "starC", tx: 36, ty: 64 },
];

function txCenter(tx: number) {
  return tx * TILE + TILE / 2;
}

export const CHEST_POS = CHESTS.map((c) => ({ ...c, x: txCenter(c.tx), y: txCenter(c.ty) }));
export const SHRINE_POS = { x: txCenter(SPIRIT_TILE.tx), y: txCenter(SPIRIT_TILE.ty) };
export const SHRINE_POS_LIST = SHRINES.map((s) => ({ ...s, x: txCenter(s.tx), y: txCenter(s.ty) }));
export const TOTEM_POS = { x: txCenter(TOTEM_TILE.tx), y: txCenter(TOTEM_TILE.ty) };
export const SEAL_POS = SEALS.map((s) => ({ ...s, x: txCenter(s.tx), y: txCenter(s.ty) }));
export const STAR_SEAL_POS = STAR_SEALS.map((s) => ({ ...s, x: txCenter(s.tx), y: txCenter(s.ty) }));
export const SPAWN_POS = { x: txCenter(SPAWN_TILE.tx), y: txCenter(SPAWN_TILE.ty) };

export type Affix = "berserk" | "shield" | "summoner";
export type EnemyType =
  | "slime"
  | "skeleton"
  | "troll"
  | "boss"
  | "wolf"
  | "archer"
  | "miretoad"
  | "wisp"
  | "mireboss"
  | "bat"
  | "golem"
  | "caveboss"
  | "comet"
  | "stararcher"
  | "voidpriest"
  | "starlord";

export interface EnemySpawn {
  type: EnemyType;
  tx: number;
  ty: number;
  affix?: Affix;
}

export const ENEMY_SPAWNS: EnemySpawn[] = [
  { type: "slime", tx: 5, ty: 19 },
  { type: "slime", tx: 10, ty: 24 },
  { type: "slime", tx: 14, ty: 29 },
  { type: "slime", tx: 7, ty: 31 },
  { type: "slime", tx: 15, ty: 31 },
  { type: "slime", tx: 21, ty: 24 },
  { type: "wolf", tx: 5, ty: 30 },
  { type: "wolf", tx: 13, ty: 23, affix: "summoner" },
  { type: "wolf", tx: 18, ty: 29 },
  { type: "troll", tx: 18, ty: 21, affix: "berserk" }, // 守着古树秘境的精英，远离村庄主路
  { type: "skeleton", tx: 32, ty: 8 },
  { type: "skeleton", tx: 35, ty: 12 },
  { type: "skeleton", tx: 34, ty: 17 },
  { type: "skeleton", tx: 36, ty: 6 },
  { type: "archer", tx: 33, ty: 15 },
  { type: "archer", tx: 36, ty: 10, affix: "shield" },
  { type: "archer", tx: 35, ty: 18 },
  { type: "boss", tx: 42, ty: 12 },
  // 腐沼
  { type: "miretoad", tx: 7, ty: 43, affix: "shield" },
  { type: "miretoad", tx: 12, ty: 44 },
  { type: "miretoad", tx: 17, ty: 44, affix: "summoner" },
  { type: "wisp", tx: 10, ty: 43 },
  { type: "wisp", tx: 8, ty: 48 },
  { type: "miretoad", tx: 16, ty: 50 },
  { type: "wisp", tx: 18, ty: 51, affix: "berserk" },
  { type: "mireboss", tx: 12, ty: 52 },
  // 龙眠洞窟
  { type: "bat", tx: 32, ty: 41 },
  { type: "bat", tx: 39, ty: 43 },
  { type: "bat", tx: 42, ty: 40 },
  { type: "bat", tx: 29, ty: 42, affix: "berserk" },
  { type: "golem", tx: 37, ty: 43 },
  { type: "bat", tx: 32, ty: 48 },
  { type: "golem", tx: 30, ty: 50, affix: "shield" },
  { type: "bat", tx: 38, ty: 49 },
  { type: "golem", tx: 42, ty: 48, affix: "summoner" },
  { type: "caveboss", tx: 36, ty: 51 },
  // 星陨天宫
  { type: "comet", tx: 34, ty: 57 },
  { type: "comet", tx: 38, ty: 58, affix: "berserk" },
  { type: "stararcher", tx: 39, ty: 58 },
  { type: "voidpriest", tx: 33, ty: 64 },
  { type: "comet", tx: 33, ty: 63, affix: "summoner" },
  { type: "stararcher", tx: 40, ty: 64, affix: "shield" },
  { type: "voidpriest", tx: 36, ty: 69 },
  { type: "comet", tx: 38, ty: 70 },
  { type: "starlord", tx: 36, ty: 70 },
];

function fill(g: number[][], x0: number, y0: number, x1: number, y1: number, v: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (y >= 0 && y < MAP_H && x >= 0 && x < MAP_W) g[y][x] = v;
}

function hash2(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function buildMap(): number[][] {
  const g: number[][] = Array.from({ length: MAP_H }, () => Array(MAP_W).fill(T.Grass));

  // 森林池塘
  fill(g, 1, 22, 5, 26, T.Water);

  // 村庄、广场、道路
  fill(g, VILLAGE.x0, VILLAGE.y0, VILLAGE.x1, VILLAGE.y1, T.Dirt);
  fill(g, 6, 6, 13, 11, T.Stone);
  fill(g, 9, 1, 11, 3, T.Dirt); // 村庄北口
  fill(g, 9, 1, 20, 1, T.Dirt); // 通往竞技场
  fill(g, 20, 1, 20, 2, T.Dirt);
  fill(g, 9, 14, 11, 18, T.Dirt); // 村庄南口进森林
  fill(g, 9, 19, 11, 37, T.Dirt); // 南行林道通往腐沼
  fill(g, 16, 8, 23, 10, T.Dirt); // 村庄东口
  fill(g, 24, 8, 28, 10, T.Dirt); // 遗迹走廊
  fill(g, 24, 7, 28, 7, T.Wall);
  fill(g, 24, 11, 28, 11, T.Wall);

  // 北边决斗竞技场
  fill(g, ARENA.x0, ARENA.y0, ARENA.x1, ARENA.y1, T.Sand);

  // 走廊两侧不可绕行的密林
  fill(g, 24, 0, 28, 6, T.Tree);
  fill(g, 24, 12, 28, 26, T.Tree);
  fill(g, 24, 27, 47, 35, T.Tree);

  // 遗迹大厅
  fill(g, 29, 4, 46, 20, T.Stone);
  fill(g, 29, 4, 29, 20, T.Wall);
  fill(g, 46, 4, 46, 20, T.Wall);
  fill(g, 29, 4, 46, 4, T.Wall);
  fill(g, 29, 20, 46, 20, T.Wall);
  fill(g, 29, 8, 29, 10, T.Stone); // 入口
  // 首领房间隔墙与门洞
  fill(g, 38, 4, 38, 20, T.Wall);
  fill(g, 38, 11, 38, 13, T.Stone);
  // 打开藤蔓后的通道
  fill(g, 28, 8, 28, 10, T.Vine);

  // 古树秘境：树墙围住，入口是裂纹巨岩
  fill(g, 16, 27, 25, 35, T.Tree);
  fill(g, 17, 28, 24, 34, T.Grass);
  fill(g, 19, 27, 21, 27, T.Grass); // 三格宽入口，避免单格窄门卡位
  fill(g, CRACK_TILE.tx, CRACK_TILE.ty, CRACK_TILE.tx, CRACK_TILE.ty, T.Crack);

  // 南部新区域：腐沼（西南）与龙眠洞窟（东南）
  fill(g, 0, 38, 47, 55, T.Tree);
  // 腐沼
  fill(g, MIRE.x0, MIRE.y0, MIRE.x1, MIRE.y1, T.Grass);
  fill(g, 2, 39, 2, 54, T.Tree);
  fill(g, 21, 39, 21, 54, T.Tree);
  fill(g, 9, 36, 11, 40, T.Dirt);
  fill(g, 4, 41, 6, 42, T.Water);
  fill(g, 14, 39, 15, 40, T.Water);
  fill(g, 5, 48, 7, 49, T.Water);
  fill(g, 15, 48, 17, 49, T.Water);
  fill(g, 13, 41, 14, 42, T.Tree);
  fill(g, 18, 44, 19, 45, T.Tree);
  fill(g, 3, 52, 3, 54, T.Tree);
  fill(g, 19, 51, 20, 54, T.Tree);
  fill(g, MIRE_GATE.x0, MIRE_GATE.ty, MIRE_GATE.x1, MIRE_GATE.ty, T.Thorn);
  // 龙眠洞窟：从古树秘境东侧通道进入
  fill(g, 25, 32, 33, 34, T.Stone);
  fill(g, 31, 35, 33, 39, T.Stone);
  fill(g, 27, 39, 45, 54, T.Wall);
  fill(g, 28, 40, 44, 53, T.Stone);
  fill(g, 31, 36, 33, 39, T.Stone);
  fill(g, 34, 47, 34, 48, T.Wall);
  fill(g, 39, 47, 39, 48, T.Wall);
  fill(g, CAVE_GATE.x0, CAVE_GATE.ty, CAVE_GATE.x1, CAVE_GATE.ty, T.RuneGate);

  // 星陨天宫：龙眠洞窟南墙后的星门通往云上天宫
  fill(g, 0, 56, 47, 71, T.Void);
  fill(g, STAR_GATE_TILE.tx - 1, STAR_GATE_TILE.ty, STAR_GATE_TILE.tx + 1, STAR_GATE_TILE.ty, T.StarGate);
  fill(g, 33, 55, 39, 59, T.StarFloor); // 星门栈台
  fill(g, 35, 60, 37, 60, T.StarFloor); // 星桥
  fill(g, 31, 61, 41, 65, T.StarFloor); // 观星台
  fill(g, 42, 63, 43, 63, T.StarFloor); // 暗格小径
  fill(g, STAR_DOOR_ROW.x0, STAR_DOOR_ROW.ty, STAR_DOOR_ROW.x1, STAR_DOOR_ROW.ty, T.StarDoor);
  fill(g, 31, 67, 41, 71, T.StarFloor); // 天宫核心
  for (const s of STAR_SEALS) g[s.ty][s.tx] = T.StarSeal;

  // 森林随机树木，避开路径、出生点与宝箱
  const clear: { tx: number; ty: number; r: number }[] = [
    ...ENEMY_SPAWNS.map((s) => ({ tx: s.tx, ty: s.ty, r: s.type === "troll" ? 3 : 2 })),
    ...CHESTS.map((c) => ({ tx: c.tx, ty: c.ty, r: 2 })),
    { tx: CRACK_TILE.tx, ty: CRACK_TILE.ty, r: 3 },
  ];
  for (let y = 14; y <= 34; y++) {
    for (let x = 1; x <= 23; x++) {
      if (g[y][x] !== T.Grass) continue;
      if (x >= 16 && y >= 27) continue;
      if (clear.some((c) => Math.hypot(c.tx - x, c.ty - y) <= c.r)) continue;
      if (hash2(x, y) < 0.11) g[y][x] = T.Tree;
    }
  }
  // 花朵装饰
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      if (g[y][x] === T.Grass && hash2(x + 99, y + 7) < 0.035) g[y][x] = T.Flower;
    }
  }
  return g;
}

export const MAP = buildMap();

export function tileAt(px: number, py: number): number {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return T.Wall;
  return MAP[ty][tx];
}

export function isBlockingTile(t: number, flags: WorldFlags): boolean {
  if (t === T.Water || t === T.Tree || t === T.Wall || t === T.Void) return true;
  if (t === T.Vine) return !flags.vines;
  if (t === T.Crack) return !flags.boulder;
  if (t === T.Thorn) return !flags.mireGate;
  if (t === T.RuneGate) return !flags.caveGate;
  if (t === T.StarGate) return !flags.starGate;
  if (t === T.StarDoor) return !flags.starCore;
  return false;
}

export function isSolidAt(px: number, py: number, flags: WorldFlags): boolean {
  return isBlockingTile(tileAt(px, py), flags);
}

// 以圆形半径检查四个角点，足够应对 32px 瓦片
export function canStand(px: number, py: number, r: number, flags: WorldFlags): boolean {
  if (px < r || py < r || px > MAP_W * TILE - r || py > MAP_H * TILE - r) return false;
  return (
    !isSolidAt(px - r, py - r, flags) &&
    !isSolidAt(px + r, py - r, flags) &&
    !isSolidAt(px - r, py + r, flags) &&
    !isSolidAt(px + r, py + r, flags)
  );
}

export function inRect(px: number, py: number, r: { x0: number; y0: number; x1: number; y1: number }) {
  const tx = Math.floor(px / TILE);
  const ty = Math.floor(py / TILE);
  return tx >= r.x0 && tx <= r.x1 && ty >= r.y0 && ty <= r.y1;
}
export const inVillage = (px: number, py: number) => inRect(px, py, VILLAGE);
export const inArena = (px: number, py: number) => inRect(px, py, ARENA);
export const inBossRoom = (px: number, py: number) => inRect(px, py, BOSS_ROOM);
export const inMireSouth = (px: number, py: number) => inRect(px, py, MIRE_SOUTH);
export const inCaveSouth = (px: number, py: number) => inRect(px, py, CAVE_SOUTH);
export function inBossArea(type: string, px: number, py: number): boolean {
  if (type === "boss") return inBossRoom(px, py);
  if (type === "mireboss") return inMireSouth(px, py);
  if (type === "caveboss") return inCaveSouth(px, py);
  if (type === "starlord") return inRect(px, py, SKY_CORE);
  return false;
}
