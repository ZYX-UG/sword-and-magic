// 共享地图：客户端渲染与服务端碰撞用同一份数据
export const TILE = 32;
export const MAP_W = 48;
export const MAP_H = 36;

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
} as const;

export interface WorldFlags {
  vines: boolean;
  boulder: boolean;
}

export const CHESTS = [
  { id: "forest1", name: "森林宝箱", tx: 8, ty: 25 },
  { id: "grove", name: "古树宝箱", tx: 22, ty: 32 },
  { id: "ruins", name: "遗迹宝箱", tx: 34, ty: 6 },
];

export const SPIRIT_TILE = { tx: 8, ty: 8 }; // 存档点神龛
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

function txCenter(tx: number) {
  return tx * TILE + TILE / 2;
}

export const CHEST_POS = CHESTS.map((c) => ({ ...c, x: txCenter(c.tx), y: txCenter(c.ty) }));
export const SHRINE_POS = { x: txCenter(SPIRIT_TILE.tx), y: txCenter(SPIRIT_TILE.ty) };
export const SPAWN_POS = { x: txCenter(SPAWN_TILE.tx), y: txCenter(SPAWN_TILE.ty) };

export interface EnemySpawn {
  type: "slime" | "skeleton" | "troll" | "boss";
  tx: number;
  ty: number;
}

export const ENEMY_SPAWNS: EnemySpawn[] = [
  { type: "slime", tx: 5, ty: 19 },
  { type: "slime", tx: 10, ty: 24 },
  { type: "slime", tx: 14, ty: 29 },
  { type: "slime", tx: 7, ty: 31 },
  { type: "slime", tx: 15, ty: 31 },
  { type: "slime", tx: 21, ty: 24 },
  { type: "troll", tx: 18, ty: 21 }, // 守着古树秘境的精英，远离村庄主路
  { type: "skeleton", tx: 32, ty: 8 },
  { type: "skeleton", tx: 35, ty: 12 },
  { type: "skeleton", tx: 34, ty: 17 },
  { type: "skeleton", tx: 36, ty: 6 },
  { type: "boss", tx: 42, ty: 12 },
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
  if (t === T.Water || t === T.Tree || t === T.Wall) return true;
  if (t === T.Vine) return !flags.vines;
  if (t === T.Crack) return !flags.boulder;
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
