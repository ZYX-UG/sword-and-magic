import Phaser from "phaser";
import { ITEMS } from "../shared/items";

type Ctx = CanvasRenderingContext2D;

function px(ctx: Ctx, x: number, y: number, w: number, h: number, c: string) {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}

function ellipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, c: string) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: Ctx) => void) {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  tex.refresh();
}

// ---------- tiles ----------
function grassTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#3d784a");
  const r = rng(11 + v * 97);
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(r() * 15) * 2, y = Math.floor(r() * 15) * 2;
    const c = r() < 0.5 ? "#356b42" : r() < 0.7 ? "#478857" : "#50915e";
    px(ctx, x, y, 2, 2, c);
  }
  for (let i = 0; i < 5; i++) {
    const x = 2 + Math.floor(r() * 13) * 2, y = 2 + Math.floor(r() * 13) * 2;
    px(ctx, x, y, 2, 4, "#46895a");
    px(ctx, x + 2, y, 2, 2, "#50935f");
  }
}

function dirtTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#775a3c");
  const r = rng(31 + v * 131);
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(r() * 15) * 2, y = Math.floor(r() * 15) * 2;
    px(ctx, x, y, r() < 0.35 ? 4 : 2, 2, r() < 0.5 ? "#6a4f35" : "#866649");
  }
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(r() * 14) * 2 + 1, y = Math.floor(r() * 14) * 2 + 1;
    px(ctx, x, y, 2, 1, "#96785a");
  }
}

function stoneTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#5c6572");
  // 砖缝
  px(ctx, 0, 0, 32, 1, "#4a5360");
  px(ctx, 0, 16, 32, 1, "#48505d");
  px(ctx, 0, 0, 1, 32, "#4a5360");
  px(ctx, 16, 0, 1, 16, "#4a5360");
  px(ctx, 8, 16, 1, 16, "#4a5360");
  px(ctx, 24, 16, 1, 16, "#4a5360");
  // 高光
  px(ctx, 1, 1, 15, 1, "#6b7483");
  px(ctx, 1, 17, 7, 1, "#6b7483");
  px(ctx, 17, 1, 15, 1, "#66707e");
  px(ctx, 9, 17, 15, 1, "#68727f");
  const r = rng(53 + v * 177);
  for (let i = 0; i < 10; i++) {
    px(ctx, Math.floor(r() * 30), Math.floor(r() * 30), 1, 1, r() < 0.5 ? "#525a67" : "#67707c");
  }
  if (v === 2) {
    px(ctx, 20, 21, 5, 1, "#3f4753");
    px(ctx, 22, 22, 3, 1, "#3f4753");
  }
}

function sandTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#c7a862");
  const r = rng(71 + v * 199);
  for (let i = 0; i < 22; i++) {
    const x = Math.floor(r() * 15) * 2, y = Math.floor(r() * 15) * 2;
    px(ctx, x, y, 2, 2, r() < 0.5 ? "#b89754" : "#d4b874");
  }
  for (let i = 0; i < 4; i++) {
    px(ctx, Math.floor(r() * 26), Math.floor(r() * 30), 6, 1, "#b3904f");
  }
}

function waterTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#2b6aa3");
  for (let i = 0; i < 3; i++) {
    px(ctx, 0, 8 + i * 9, 32, 2, i % 2 ? "#255c92" : "#2f73ae");
  }
  const r = rng(91 + v * 223);
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(r() * 12) * 2, y = Math.floor(r() * 15) * 2;
    px(ctx, x, y, 6, 1, "#4a8dc6");
    px(ctx, x + 2, y + 1, 4, 1, "#5a9bd2");
  }
  px(ctx, 2, 2, 3, 1, "#9fd0f0");
  px(ctx, 18, 20, 3, 1, "#9fd0f0");
}

function wallTile(ctx: Ctx, v: number) {
  px(ctx, 0, 0, 32, 32, "#1d222b");
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      const ox = bx * 16 + (by % 2 ? 8 : 0);
      const x = ox % 32;
      px(ctx, x, by * 16, 16, 15, "#353c48");
      px(ctx, x, by * 16, 16, 2, "#4a5362");
      px(ctx, x, by * 16, 2, 15, "#3f4755");
      const r = rng(v * 31 + bx * 7 + by * 13 + 5);
      for (let i = 0; i < 5; i++) px(ctx, (x + Math.floor(r() * 13)) % 32, by * 16 + 3 + Math.floor(r() * 11), 2, 1, r() < 0.5 ? "#2c333e" : "#3d4552");
    }
  }
}

function flowerLayer(ctx: Ctx, v: number) {
  const r = rng(131 + v * 71);
  const colors = ["#ffe27a", "#ff9bd0", "#ffffff", "#ffb05a"];
  for (let i = 0; i < 4; i++) {
    const x = 3 + Math.floor(r() * 12) * 2, y = 4 + Math.floor(r() * 11) * 2;
    const c = colors[Math.floor(r() * colors.length)];
    px(ctx, x, y, 2, 2, c);
    px(ctx, x + 1, y + 2, 2, 2, "#2f6a3c");
  }
}

export function createTileTextures(scene: Phaser.Scene) {
  for (let v = 0; v < 3; v++) {
    make(scene, `t_grass_${v}`, 32, 32, (c) => grassTile(c, v));
    make(scene, `t_dirt_${v}`, 32, 32, (c) => dirtTile(c, v));
    make(scene, `t_stone_${v}`, 32, 32, (c) => stoneTile(c, v));
    make(scene, `t_sand_${v}`, 32, 32, (c) => sandTile(c, v));
    make(scene, `t_water_${v}`, 32, 32, (c) => waterTile(c, v));
    make(scene, `t_wall_${v}`, 32, 32, (c) => wallTile(c, v));
  }
}

// ---------- props ----------
function treeTex(ctx: Ctx) {
  ellipse(ctx, 18, 52, 11, 4, "rgba(0,0,0,0.28)");
  px(ctx, 14, 34, 8, 19, "#4f3420");
  px(ctx, 14, 34, 2, 19, "#6f4b2d");
  px(ctx, 19, 34, 3, 19, "#3f2918");
  // 树冠像素层
  px(ctx, 6, 22, 24, 16, "#173d29");
  px(ctx, 9, 14, 18, 26, "#1b4830");
  px(ctx, 12, 8, 12, 34, "#1e5035");
  px(ctx, 3, 26, 30, 8, "#1b4830");
  px(ctx, 7, 20, 20, 14, "#27613f");
  px(ctx, 10, 13, 15, 20, "#2b6a45");
  px(ctx, 13, 9, 9, 22, "#2f7249");
  px(ctx, 8, 21, 5, 5, "#3b8a59");
  px(ctx, 13, 14, 6, 6, "#43935f");
  px(ctx, 17, 23, 5, 4, "#347c50");
  px(ctx, 11, 16, 2, 2, "#5aa86d");
  px(ctx, 15, 12, 2, 2, "#5aa86d");
  px(ctx, 21, 26, 3, 2, "#3b8a59");
}

function vineTex(ctx: Ctx) {
  ctx.clearRect(0, 0, 32, 32);
  ctx.lineCap = "round";
  const vines: [string, number][] = [["#1c4a2a", 6], ["#2e7a41", 4], ["#49a35b", 2]];
  for (const [color, width] of vines) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(3, 4);
    ctx.bezierCurveTo(16, -2, 8, 14, 22, 12);
    ctx.bezierCurveTo(34, 12, 20, 24, 28, 30);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(28, 1);
    ctx.bezierCurveTo(8, 6, 24, 16, 6, 19);
    ctx.bezierCurveTo(-2, 22, 12, 28, 4, 32);
    ctx.stroke();
  }
  // 叶片与紫色花苞
  for (const [x, y] of [[7, 8], [21, 6], [14, 17], [24, 20], [9, 27]]) {
    px(ctx, x, y, 4, 3, "#5ac06d");
    px(ctx, x + 1, y - 1, 2, 2, "#8fe39a");
  }
  for (const [x, y] of [[12, 11], [26, 10], [6, 22], [19, 28]]) {
    px(ctx, x, y, 3, 3, "#c78bff");
    px(ctx, x + 1, y + 1, 1, 1, "#fff2ff");
    px(ctx, x, y + 3, 3, 1, "#6f3fa8");
  }
  px(ctx, 2, 0, 2, 32, "#2e7a41");
  px(ctx, 28, 0, 2, 32, "#2e7a41");
}

function boulderTex(ctx: Ctx) {
  ellipse(ctx, 18, 32, 14, 4, "rgba(0,0,0,0.3)");
  px(ctx, 5, 20, 24, 11, "#4a5059");
  px(ctx, 8, 13, 18, 14, "#5c646f");
  px(ctx, 11, 10, 11, 6, "#6c7480");
  px(ctx, 13, 11, 6, 5, "#8b93a0");
  px(ctx, 7, 19, 3, 7, "#737c88");
  px(ctx, 22, 22, 6, 8, "#3b414a");
  px(ctx, 9, 27, 17, 4, "#3e444d");
  // 裂纹
  px(ctx, 16, 14, 2, 5, "#1c2128");
  px(ctx, 14, 19, 4, 2, "#1c2128");
  px(ctx, 18, 21, 2, 4, "#1c2128");
  px(ctx, 17, 15, 4, 1, "#a9b2bd");
  px(ctx, 19, 24, 4, 2, "#1c2128");
  // 青苔
  px(ctx, 11, 10, 5, 2, "#4a8a4a");
  px(ctx, 12, 9, 3, 2, "#63a85e");
  px(ctx, 23, 26, 4, 2, "#3f7a45");
}

function chestTex(ctx: Ctx, open: boolean) {
  ellipse(ctx, 14, 23, 12, 3, "rgba(0,0,0,0.32)");
  if (open) {
    px(ctx, 4, 3, 20, 8, "#8a5a2b");
    px(ctx, 4, 3, 20, 2, "#b57b3f");
    px(ctx, 4, 9, 20, 2, "#e7c15b");
    px(ctx, 6, 11, 16, 5, "#2a1a10");
    px(ctx, 8, 11, 3, 4, "#ffe08a");
    px(ctx, 13, 11, 2, 4, "#ffe08a");
    px(ctx, 17, 11, 3, 4, "#ffd166");
    px(ctx, 4, 15, 20, 8, "#7a4e25");
    px(ctx, 4, 15, 20, 2, "#e7c15b");
    px(ctx, 4, 21, 20, 2, "#c99a45");
    px(ctx, 12, 15, 4, 5, "#e7c15b");
    px(ctx, 13, 16, 2, 3, "#5c3a1b");
    px(ctx, 4, 15, 2, 8, "#5c3a1b");
    px(ctx, 22, 15, 2, 8, "#5c3a1b");
  } else {
    px(ctx, 4, 11, 20, 12, "#8a5a2b");
    px(ctx, 4, 20, 20, 3, "#6b4420");
    px(ctx, 4, 11, 20, 2, "#e7c15b");
    px(ctx, 4, 15, 20, 2, "#e7c15b");
    px(ctx, 12, 13, 4, 6, "#e7c15b");
    px(ctx, 13, 15, 2, 2, "#4a2f17");
    px(ctx, 4, 11, 2, 12, "#5c3a1b");
    px(ctx, 22, 11, 2, 12, "#5c3a1b");
    px(ctx, 5, 5, 18, 8, "#9a6632");
    px(ctx, 5, 5, 18, 2, "#c08a4d");
    px(ctx, 7, 7, 6, 2, "#b57b3f");
    px(ctx, 5, 11, 18, 2, "#6b4420");
    px(ctx, 5, 5, 2, 8, "#5c3a1b");
    px(ctx, 21, 5, 2, 8, "#5c3a1b");
  }
}

function shrineTex(ctx: Ctx) {
  ellipse(ctx, 20, 48, 17, 5, "rgba(0,0,0,0.3)");
  px(ctx, 4, 40, 32, 8, "#3e4756");
  px(ctx, 4, 40, 32, 2, "#5b6577");
  px(ctx, 8, 35, 24, 5, "#4a5464");
  px(ctx, 7, 22, 5, 13, "#5b6577");
  px(ctx, 28, 22, 5, 13, "#5b6577");
  px(ctx, 7, 22, 2, 13, "#7b8799");
  px(ctx, 28, 22, 2, 13, "#7b8799");
  px(ctx, 5, 18, 30, 5, "#6b7688");
  px(ctx, 5, 18, 30, 2, "#8c98ab");
  // 水晶与辉光
  ellipse(ctx, 20, 20, 12, 12, "rgba(90,210,255,0.18)");
  px(ctx, 17, 4, 6, 3, "#bff4ff");
  px(ctx, 15, 7, 10, 4, "#7fe0ff");
  px(ctx, 13, 11, 14, 6, "#55c4f2");
  px(ctx, 15, 17, 10, 4, "#3aa4dc");
  px(ctx, 18, 21, 4, 2, "#2b7db0");
  px(ctx, 18, 8, 2, 8, "#e9fbff");
  px(ctx, 16, 12, 2, 4, "#9feaff");
}

function thornTex(ctx: Ctx) {
  ctx.lineCap = "round";
  for (const [c, w] of [["#1b3a24", 5], ["#2f6b3a", 3], ["#4c9a55", 1.5]] as [string, number][]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(2, 26); ctx.bezierCurveTo(8, 8, 18, 30, 30, 6);
    ctx.moveTo(30, 28); ctx.bezierCurveTo(20, 12, 12, 30, 2, 8);
    ctx.stroke();
  }
  for (const [x, y] of [[9, 9], [22, 8], [14, 22], [24, 22]]) {
    px(ctx, x, y, 4, 3, "#b07cff");
    px(ctx, x + 1, y, 2, 2, "#f0dcff");
  }
}

function runeGateTex(ctx: Ctx) {
  px(ctx, 2, 0, 28, 32, "rgba(40,90,160,0.35)");
  px(ctx, 4, 2, 24, 28, "rgba(80,170,255,0.28)");
  ctx.strokeStyle = "#8fdcff";
  ctx.lineWidth = 2;
  ctx.strokeRect(5, 5, 22, 22);
  ctx.beginPath();
  ctx.arc(16, 16, 7, 0, Math.PI * 2);
  ctx.moveTo(16, 9); ctx.lineTo(16, 23);
  ctx.moveTo(9, 16); ctx.lineTo(23, 16);
  ctx.stroke();
  px(ctx, 15, 15, 2, 2, "#ffffff");
}

function sealTex(ctx: Ctx, on: boolean) {
  ellipse(ctx, 16, 40, 11, 3, "rgba(0,0,0,0.3)");
  px(ctx, 9, 36, 14, 5, "#3f4654");
  px(ctx, 11, 12, 10, 25, "#586273");
  px(ctx, 11, 12, 3, 25, "#7b8799");
  px(ctx, 19, 12, 2, 25, "#3e4756");
  px(ctx, 8, 8, 16, 5, "#6b7688");
  const glow = on ? "#8fe9ff" : "#3c4c5c";
  const core = on ? "#ffffff" : "#566576";
  ellipse(ctx, 16, 23, 7, 7, on ? "rgba(120,225,255,0.35)" : "rgba(0,0,0,0.15)");
  px(ctx, 15, 16, 2, 14, glow);
  px(ctx, 11, 21, 10, 2, glow);
  px(ctx, 13, 19, 6, 6, core);
}

function totemTex(ctx: Ctx) {
  ellipse(ctx, 18, 44, 12, 4, "rgba(0,0,0,0.3)");
  px(ctx, 9, 36, 18, 8, "#4a4f44");
  px(ctx, 11, 12, 14, 26, "#5e6a58");
  px(ctx, 11, 12, 4, 26, "#78876f");
  px(ctx, 21, 12, 4, 26, "#454f43");
  px(ctx, 7, 7, 22, 7, "#7d8a74");
  px(ctx, 13, 16, 4, 3, "#9fe8ff");
  px(ctx, 21, 16, 4, 3, "#9fe8ff");
  px(ctx, 14, 23, 8, 6, "#243128");
  px(ctx, 15, 24, 2, 4, "#7ed6b8");
  px(ctx, 19, 24, 2, 4, "#7ed6b8");
  px(ctx, 12, 31, 12, 2, "#b7c9a8");
  px(ctx, 16, 30, 4, 4, "#b07cff");
}

function dotTex(ctx: Ctx) {
  px(ctx, 0, 0, 4, 4, "#ffffff");
  px(ctx, 0, 0, 4, 4, "rgba(255,255,255,1)");
}

// ---------- characters ----------
const PALETTES = [
  { main: "#3d7fd9", dark: "#27518f", light: "#7fb4ff", hair: "#3a2a1e" },
  { main: "#d94a4a", dark: "#8f2c2c", light: "#ff8f8f", hair: "#2c2020" },
  { main: "#3ea85f", dark: "#246b3a", light: "#7fe39a", hair: "#4a3421" },
  { main: "#d9a441", dark: "#8f6a22", light: "#ffe08a", hair: "#2f2418" },
  { main: "#9a5fd9", dark: "#5f368f", light: "#caa3ff", hair: "#2a1e3a" },
  { main: "#2fb3ad", dark: "#1b6f6c", light: "#7ff0ea", hair: "#1f3333" },
  { main: "#d9609f", dark: "#8f3a68", light: "#ff9fd0", hair: "#3a202e" },
  { main: "#e07a32", dark: "#8f4a1b", light: "#ffb877", hair: "#3a2a16" },
];

export function paletteIndex(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + name.charCodeAt(i)) >>> 0;
  return h % PALETTES.length;
}

function playerTex(ctx: Ctx, p: (typeof PALETTES)[number]) {
  ellipse(ctx, 13, 30, 9, 3, "rgba(0,0,0,0.3)");
  // 靴子与腿
  px(ctx, 8, 26, 5, 4, "#2a2420");
  px(ctx, 14, 26, 5, 4, "#2a2420");
  px(ctx, 9, 23, 4, 4, p.dark);
  px(ctx, 14, 23, 4, 4, p.dark);
  // 手臂
  px(ctx, 5, 16, 3, 7, p.dark);
  px(ctx, 19, 16, 3, 7, p.dark);
  px(ctx, 5, 22, 3, 2, "#f2c99b");
  px(ctx, 19, 22, 3, 2, "#f2c99b");
  // 躯干
  px(ctx, 7, 15, 13, 9, p.main);
  px(ctx, 8, 14, 11, 2, p.main);
  px(ctx, 7, 15, 2, 8, p.dark);
  px(ctx, 18, 15, 2, 8, p.dark);
  px(ctx, 9, 15, 3, 2, p.light);
  // 腰带
  px(ctx, 7, 21, 13, 2, "#3a2a1c");
  px(ctx, 12, 21, 3, 2, "#f0c75e");
  // 头
  px(ctx, 8, 6, 11, 9, "#f2c99b");
  px(ctx, 8, 13, 11, 2, "#d9a67a");
  // 头发
  px(ctx, 7, 4, 13, 4, p.hair);
  px(ctx, 7, 6, 2, 5, p.hair);
  px(ctx, 18, 6, 2, 4, p.hair);
  px(ctx, 10, 4, 5, 1, "#ffffff22");
  // 眼睛
  px(ctx, 10, 10, 2, 2, "#1e1a2a");
  px(ctx, 16, 10, 2, 2, "#1e1a2a");
  px(ctx, 11, 10, 1, 1, "#ffffff");
  px(ctx, 17, 10, 1, 1, "#ffffff");
  // 腮红
  px(ctx, 8, 12, 1, 1, "#e89a8a");
  px(ctx, 18, 12, 1, 1, "#e89a8a");
}

function slimeTex(ctx: Ctx) {
  ellipse(ctx, 14, 19, 11, 3, "rgba(0,0,0,0.3)");
  px(ctx, 4, 13, 20, 6, "#2f9a4f");
  px(ctx, 6, 9, 16, 5, "#3fb35e");
  px(ctx, 8, 6, 12, 4, "#4fc86b");
  px(ctx, 10, 4, 8, 3, "#62d97c");
  px(ctx, 4, 16, 3, 3, "#287f43");
  px(ctx, 21, 16, 3, 3, "#287f43");
  px(ctx, 9, 6, 4, 2, "#a9f5b5");
  px(ctx, 6, 12, 2, 1, "#8fe39a");
  // 眼睛
  px(ctx, 10, 11, 2, 3, "#123320");
  px(ctx, 17, 11, 2, 3, "#123320");
  px(ctx, 10, 11, 1, 1, "#ffffff");
  px(ctx, 17, 11, 1, 1, "#ffffff");
  px(ctx, 13, 15, 3, 1, "#1c6b38");
}

function skeletonTex(ctx: Ctx) {
  ellipse(ctx, 14, 32, 10, 3, "rgba(0,0,0,0.3)");
  // 剑
  px(ctx, 23, 8, 2, 16, "#b8c4d0");
  px(ctx, 23, 8, 1, 15, "#eef3f7");
  px(ctx, 21, 23, 6, 2, "#8a6a3a");
  // 腿
  px(ctx, 9, 25, 3, 7, "#dfe6ea");
  px(ctx, 16, 25, 3, 7, "#dfe6ea");
  px(ctx, 9, 30, 4, 2, "#b8c2ca");
  px(ctx, 16, 30, 4, 2, "#b8c2ca");
  // 骨盆与肋骨
  px(ctx, 8, 22, 12, 3, "#cfd8dd");
  px(ctx, 7, 14, 14, 9, "#e8eef1");
  px(ctx, 9, 17, 10, 1, "#57616c");
  px(ctx, 9, 19, 10, 1, "#57616c");
  px(ctx, 11, 16, 1, 6, "#c4cdd3");
  px(ctx, 15, 16, 1, 6, "#c4cdd3");
  // 手臂
  px(ctx, 4, 15, 3, 9, "#dfe6ea");
  px(ctx, 21, 15, 3, 9, "#dfe6ea");
  // 头骨
  px(ctx, 8, 4, 12, 10, "#eef3f5");
  px(ctx, 10, 13, 8, 2, "#cfd8dd");
  px(ctx, 9, 5, 10, 1, "#ffffff");
  px(ctx, 10, 8, 3, 3, "#1a2029");
  px(ctx, 16, 8, 3, 3, "#1a2029");
  px(ctx, 10, 9, 1, 1, "#7fe0ff");
  px(ctx, 17, 9, 1, 1, "#7fe0ff");
  px(ctx, 13, 11, 2, 2, "#1a2029");
  px(ctx, 11, 13, 1, 1, "#1a2029");
  px(ctx, 14, 13, 1, 1, "#1a2029");
  px(ctx, 17, 13, 1, 1, "#1a2029");
}

function trollTex(ctx: Ctx) {
  ellipse(ctx, 20, 44, 15, 4, "rgba(0,0,0,0.32)");
  // 木棒
  px(ctx, 33, 6, 5, 22, "#5d4026");
  px(ctx, 31, 4, 9, 6, "#7d5932");
  px(ctx, 31, 4, 9, 2, "#9c7646");
  // 腿
  px(ctx, 10, 36, 8, 8, "#3c6137");
  px(ctx, 22, 36, 8, 8, "#3c6137");
  px(ctx, 9, 42, 10, 3, "#2a3f27");
  px(ctx, 21, 42, 10, 3, "#2a3f27");
  // 手臂
  px(ctx, 3, 20, 7, 18, "#416b3c");
  px(ctx, 30, 20, 7, 16, "#416b3c");
  px(ctx, 2, 36, 9, 7, "#5a8a4d");
  px(ctx, 30, 34, 8, 7, "#5a8a4d");
  // 身体
  px(ctx, 9, 18, 22, 20, "#4a7a44");
  px(ctx, 13, 23, 14, 13, "#6a9a56");
  px(ctx, 9, 18, 3, 18, "#385f34");
  px(ctx, 28, 18, 3, 18, "#385f34");
  px(ctx, 13, 28, 2, 2, "#3d6a39");
  px(ctx, 24, 32, 3, 2, "#3d6a39");
  // 头
  px(ctx, 13, 5, 14, 14, "#5b8f4f");
  px(ctx, 9, 8, 4, 5, "#5b8f4f");
  px(ctx, 27, 8, 4, 5, "#5b8f4f");
  px(ctx, 13, 6, 14, 2, "#74a862");
  px(ctx, 16, 10, 3, 2, "#ff4b3a");
  px(ctx, 22, 10, 3, 2, "#ff4b3a");
  px(ctx, 16, 10, 1, 1, "#ffd166");
  px(ctx, 22, 10, 1, 1, "#ffd166");
  px(ctx, 18, 13, 5, 2, "#29451f");
  px(ctx, 15, 15, 3, 4, "#f0e6c8");
  px(ctx, 23, 15, 3, 4, "#f0e6c8");
}

function bossTex(ctx: Ctx) {
  ellipse(ctx, 30, 60, 22, 6, "rgba(0,0,0,0.35)");
  // 腿
  px(ctx, 18, 50, 9, 12, "#262b36");
  px(ctx, 33, 50, 9, 12, "#262b36");
  px(ctx, 16, 57, 12, 4, "#1a1e26");
  px(ctx, 32, 57, 12, 4, "#1a1e26");
  px(ctx, 20, 52, 2, 7, "#3d4555");
  px(ctx, 35, 52, 2, 7, "#3d4555");
  // 手臂
  px(ctx, 5, 34, 10, 18, "#2b303c");
  px(ctx, 45, 34, 10, 18, "#2b303c");
  px(ctx, 3, 48, 13, 9, "#3a4150");
  px(ctx, 44, 48, 13, 9, "#3a4150");
  // 肩甲
  px(ctx, 6, 23, 13, 13, "#4a5364");
  px(ctx, 41, 23, 13, 13, "#4a5364");
  px(ctx, 6, 23, 13, 3, "#74819a");
  px(ctx, 41, 23, 13, 3, "#74819a");
  px(ctx, 9, 29, 3, 3, "#7fd8ff");
  px(ctx, 48, 29, 3, 3, "#7fd8ff");
  // 躯干
  px(ctx, 15, 24, 30, 28, "#3a4150");
  px(ctx, 15, 24, 4, 26, "#262b36");
  px(ctx, 41, 24, 4, 26, "#262b36");
  px(ctx, 19, 26, 22, 5, "#55617a");
  px(ctx, 22, 42, 16, 6, "#2c323e");
  px(ctx, 22, 44, 4, 2, "#7fd8ff");
  px(ctx, 30, 44, 4, 2, "#7fd8ff");
  px(ctx, 37, 44, 1, 2, "#7fd8ff");
  // 核心
  px(ctx, 25, 32, 10, 10, "#5a1717");
  px(ctx, 27, 33, 6, 8, "#ff3b30");
  px(ctx, 29, 35, 2, 4, "#ffd0b8");
  // 头
  px(ctx, 22, 9, 16, 16, "#4a5364");
  px(ctx, 22, 9, 16, 3, "#6a7891");
  px(ctx, 24, 13, 12, 5, "#222630");
  px(ctx, 25, 14, 4, 3, "#ff3b30");
  px(ctx, 31, 14, 4, 3, "#ff3b30");
  px(ctx, 26, 14, 1, 1, "#ffe6d5");
  px(ctx, 32, 14, 1, 1, "#ffe6d5");
  px(ctx, 26, 20, 8, 2, "#1a1d25");
  // 角
  px(ctx, 15, 4, 6, 12, "#c9c2b2");
  px(ctx, 39, 4, 6, 12, "#c9c2b2");
  px(ctx, 13, 2, 4, 5, "#e6e0d0");
  px(ctx, 43, 2, 4, 5, "#e6e0d0");
  px(ctx, 19, 6, 3, 7, "#9c9586");
  px(ctx, 41, 6, 3, 7, "#9c9586");
}

function wolfTex(ctx: Ctx) {
  ellipse(ctx, 17, 25, 13, 3, "rgba(0,0,0,0.3)");
  px(ctx, 2, 10, 7, 4, "#5b6472");
  px(ctx, 0, 8, 4, 4, "#6c7686");
  px(ctx, 8, 11, 18, 9, "#6c7686");
  px(ctx, 11, 18, 14, 3, "#aab4c0");
  px(ctx, 10, 11, 16, 2, "#8791a0");
  px(ctx, 10, 19, 4, 6, "#5a6370");
  px(ctx, 21, 19, 4, 6, "#5a6370");
  px(ctx, 9, 24, 6, 2, "#3f4754");
  px(ctx, 20, 24, 6, 2, "#3f4754");
  px(ctx, 22, 7, 9, 8, "#7b8796");
  px(ctx, 28, 11, 5, 4, "#aab4c0");
  px(ctx, 23, 3, 3, 5, "#6c7686");
  px(ctx, 27, 4, 3, 4, "#6c7686");
  px(ctx, 32, 12, 2, 2, "#1b1f27");
  px(ctx, 26, 10, 2, 2, "#ffd166");
  px(ctx, 29, 15, 2, 1, "#ffffff");
  px(ctx, 18, 8, 4, 4, "#7b8796");
}

function archerTex(ctx: Ctx) {
  ellipse(ctx, 14, 33, 9, 3, "rgba(0,0,0,0.3)");
  px(ctx, 10, 24, 4, 8, "#3b3442");
  px(ctx, 15, 24, 4, 8, "#3b3442");
  px(ctx, 9, 31, 6, 2, "#26212c");
  px(ctx, 15, 31, 6, 2, "#26212c");
  px(ctx, 8, 13, 12, 12, "#5a4a6a");
  px(ctx, 8, 13, 2, 12, "#3f334d");
  px(ctx, 9, 15, 4, 2, "#8a74a0");
  px(ctx, 8, 22, 12, 2, "#2c2436");
  px(ctx, 13, 22, 2, 2, "#e7c15b");
  px(ctx, 9, 4, 11, 9, "#4a3d5c");
  px(ctx, 11, 8, 7, 5, "#e6c9a8");
  px(ctx, 16, 10, 1, 1, "#ffd166");
  px(ctx, 17, 15, 5, 3, "#5a4a6a");
  ctx.strokeStyle = "#d9b26a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(21, 17, 10, -1.25, 1.25);
  ctx.stroke();
  px(ctx, 25, 8, 1, 18, "#e8e0c8");
}

function miretoadTex(ctx: Ctx) {
  ellipse(ctx, 17, 24, 13, 3, "rgba(0,0,0,0.3)");
  ellipse(ctx, 17, 17, 13, 9, "#3f7a4f");
  ellipse(ctx, 17, 19, 10, 6, "#8fd16a");
  px(ctx, 7, 8, 7, 7, "#4f9a5c");
  px(ctx, 20, 8, 7, 7, "#4f9a5c");
  px(ctx, 9, 10, 3, 3, "#ffe066");
  px(ctx, 22, 10, 3, 3, "#ffe066");
  px(ctx, 10, 11, 1, 2, "#1a1f27");
  px(ctx, 23, 11, 1, 2, "#1a1f27");
  px(ctx, 12, 18, 10, 2, "#2d4a35");
  px(ctx, 5, 22, 5, 3, "#3f7a4f");
  px(ctx, 24, 22, 5, 3, "#3f7a4f");
  px(ctx, 10, 13, 3, 2, "#b3e88a");
}

function wispTex(ctx: Ctx) {
  ellipse(ctx, 12, 12, 10, 10, "rgba(90,220,255,0.22)");
  ellipse(ctx, 12, 12, 6, 6, "#4fc8f0");
  ellipse(ctx, 12, 12, 4, 4, "#b8f4ff");
  ellipse(ctx, 12, 12, 2, 2, "#ffffff");
  px(ctx, 3, 6, 2, 2, "#8fe9ff");
  px(ctx, 18, 16, 2, 2, "#8fe9ff");
  px(ctx, 12, 21, 2, 2, "#4fc8f0");
}

function mirebossTex(ctx: Ctx) {
  ellipse(ctx, 28, 55, 23, 5, "rgba(0,0,0,0.33)");
  ellipse(ctx, 28, 38, 23, 15, "#2f5c3d");
  ellipse(ctx, 28, 43, 17, 10, "#6fb356");
  px(ctx, 9, 14, 12, 12, "#3f7a4f");
  px(ctx, 35, 14, 12, 12, "#3f7a4f");
  px(ctx, 12, 18, 5, 5, "#ffe066");
  px(ctx, 39, 18, 5, 5, "#ffe066");
  px(ctx, 14, 20, 2, 3, "#161a1f");
  px(ctx, 41, 20, 2, 3, "#161a1f");
  px(ctx, 17, 40, 22, 4, "#1c3323");
  for (let i = 0; i < 4; i++) px(ctx, 19 + i * 6, 18 - (i % 2) * 2, 3, 8, "#c78bff");
  px(ctx, 13, 28, 6, 3, "#a7df7f");
  px(ctx, 37, 28, 6, 3, "#a7df7f");
  px(ctx, 5, 46, 9, 6, "#2f5c3d");
  px(ctx, 42, 46, 9, 6, "#2f5c3d");
  px(ctx, 23, 28, 10, 3, "#b07cff");
}

function batTex(ctx: Ctx) {
  ellipse(ctx, 14, 19, 8, 2, "rgba(0,0,0,0.28)");
  px(ctx, 10, 10, 8, 7, "#3d2f52");
  px(ctx, 1, 7, 10, 4, "#5a4a70");
  px(ctx, 17, 7, 10, 4, "#5a4a70");
  px(ctx, 0, 11, 6, 3, "#47395c");
  px(ctx, 22, 11, 6, 3, "#47395c");
  px(ctx, 11, 11, 2, 2, "#ff6b6b");
  px(ctx, 15, 11, 2, 2, "#ff6b6b");
  px(ctx, 10, 5, 2, 5, "#5a4a70");
  px(ctx, 16, 5, 2, 5, "#5a4a70");
}

function golemTex(ctx: Ctx) {
  ellipse(ctx, 18, 37, 14, 3, "rgba(0,0,0,0.3)");
  px(ctx, 6, 32, 9, 6, "#4e5561");
  px(ctx, 21, 32, 9, 6, "#4e5561");
  px(ctx, 8, 13, 20, 21, "#6b7280");
  px(ctx, 8, 13, 5, 21, "#8b93a0");
  px(ctx, 23, 13, 5, 21, "#4b525e");
  px(ctx, 11, 6, 14, 9, "#78808e");
  px(ctx, 4, 17, 5, 13, "#5c646f");
  px(ctx, 27, 17, 5, 13, "#5c646f");
  px(ctx, 14, 9, 3, 3, "#8fe9ff");
  px(ctx, 20, 9, 3, 3, "#8fe9ff");
  px(ctx, 17, 18, 3, 11, "#59d6ff");
  px(ctx, 13, 22, 11, 3, "#8fe9ff");
  px(ctx, 9, 14, 4, 2, "#a7df7f");
}

function cavebossTex(ctx: Ctx) {
  ellipse(ctx, 30, 61, 24, 5, "rgba(0,0,0,0.33)");
  px(ctx, 8, 50, 14, 10, "#4b4438");
  px(ctx, 38, 50, 14, 10, "#4b4438");
  px(ctx, 13, 22, 34, 31, "#7a6a4a");
  px(ctx, 13, 22, 7, 31, "#a3926c");
  px(ctx, 40, 22, 7, 31, "#594d36");
  px(ctx, 19, 8, 22, 16, "#8c7b58");
  px(ctx, 6, 26, 9, 22, "#6a5c42");
  px(ctx, 45, 26, 9, 22, "#6a5c42");
  px(ctx, 22, 12, 5, 4, "#8fe9ff");
  px(ctx, 33, 12, 5, 4, "#8fe9ff");
  px(ctx, 24, 13, 2, 2, "#ffffff");
  px(ctx, 35, 13, 2, 2, "#ffffff");
  px(ctx, 27, 30, 8, 14, "#26303a");
  px(ctx, 29, 32, 4, 10, "#59d6ff");
  px(ctx, 19, 27, 22, 3, "#c78bff");
  px(ctx, 15, 39, 5, 3, "#b7c9a8");
  px(ctx, 39, 39, 5, 3, "#b7c9a8");
  px(ctx, 21, 4, 4, 6, "#c7b184");
  px(ctx, 35, 4, 4, 6, "#c7b184");
  px(ctx, 26, 45, 8, 3, "#3d3527");
}

function arrowTex(ctx: Ctx) {
  px(ctx, 1, 2, 12, 2, "#c8a06a");
  px(ctx, 12, 1, 4, 4, "#e8f0f8");
  px(ctx, 0, 1, 3, 1, "#7fd8ff");
  px(ctx, 0, 4, 3, 1, "#7fd8ff");
}

const DIRECTIONS = ["down", "left", "right", "up"] as const;
const FRAMES = ["idle", "walk1", "walk2", "attack", "hurt"] as const;

// 从一张基础像素画派生各方向/动作帧：走路由转身+起伏，攻击前冲，受击泛红
function createCharFrames(scene: Phaser.Scene, key: string, w: number, h: number) {
  const src = scene.textures.get(key)?.getSourceImage() as HTMLCanvasElement | undefined;
  if (!src) return;
  for (const dir of DIRECTIONS) {
    for (const frame of FRAMES) {
      make(scene, `${key}_${dir}_${frame}`, w, h, (ctx) => {
        const side = dir === "left" || dir === "right";
        let ox = 0, oy = 0, rot = 0, sy = 1;
        if (frame === "walk1") { oy = -1; rot = side ? 0.05 : 0.03; sy = 0.98; }
        else if (frame === "walk2") { oy = 0; rot = side ? -0.05 : -0.03; sy = 0.98; }
        else if (frame === "attack") {
          if (dir === "left") ox = -3; else if (dir === "right") ox = 3;
          else if (dir === "down") oy = 2; else oy = -2;
          rot = side ? 0.07 : 0.04;
        }
        ctx.save();
        ctx.translate(w / 2 + ox, h / 2 + oy);
        if (frame === "hurt" && dir === "down") ctx.rotate(-0.06);
        else ctx.rotate(rot);
        if (dir === "left") ctx.scale(-1, 1);
        ctx.scale(1, sy);
        ctx.drawImage(src, -w / 2, -h / 2);
        ctx.restore();
        if (frame === "hurt") {
          ctx.globalCompositeOperation = "source-atop";
          ctx.fillStyle = "rgba(255,70,70,0.45)";
          ctx.fillRect(0, 0, w, h);
          ctx.globalCompositeOperation = "source-over";
        } else if (dir === "up") {
          ctx.globalCompositeOperation = "source-atop";
          ctx.fillStyle = "rgba(8,10,24,0.18)";
          ctx.fillRect(0, 0, w, h);
          ctx.globalCompositeOperation = "source-over";
        }
      });
    }
  }
}

function boltTex(ctx: Ctx) {
  px(ctx, 5, 1, 2, 10, "#8fdcff");
  px(ctx, 1, 5, 10, 2, "#8fdcff");
  px(ctx, 4, 4, 4, 4, "#e8fbff");
  px(ctx, 3, 3, 6, 1, "#4fb6ff");
  px(ctx, 3, 9, 6, 1, "#4fb6ff");
}

function fireballTex(ctx: Ctx) {
  ellipse(ctx, 9, 9, 9, 9, "rgba(255,120,30,0.35)");
  ellipse(ctx, 9, 9, 6.5, 6.5, "#ff7a1f");
  ellipse(ctx, 9, 9, 4.5, 4.5, "#ffb347");
  ellipse(ctx, 9, 9, 2.6, 2.6, "#fff3b0");
  px(ctx, 3, 2, 2, 2, "#ffd166");
  px(ctx, 14, 13, 2, 2, "#ff5a1f");
}

function orbTex(ctx: Ctx) {
  ellipse(ctx, 8, 8, 8, 8, "rgba(160,80,255,0.3)");
  ellipse(ctx, 8, 8, 6, 6, "#6b2fb5");
  ellipse(ctx, 8, 8, 4, 4, "#c07cff");
  ellipse(ctx, 8, 8, 2, 2, "#ffe6ff");
}

export function createSpriteTextures(scene: Phaser.Scene) {
  make(scene, "tree", 36, 56, treeTex);
  make(scene, "vine", 32, 32, vineTex);
  make(scene, "boulder", 36, 36, boulderTex);
  make(scene, "chest", 28, 26, (c) => chestTex(c, false));
  make(scene, "chest_open", 28, 26, (c) => chestTex(c, true));
  make(scene, "shrine", 40, 52, shrineTex);
  make(scene, "thorn", 32, 32, thornTex);
  make(scene, "rune_gate", 32, 32, runeGateTex);
  make(scene, "seal_off", 32, 44, (c) => sealTex(c, false));
  make(scene, "seal_on", 32, 44, (c) => sealTex(c, true));
  make(scene, "totem", 36, 48, totemTex);
  make(scene, "dot", 4, 4, dotTex);
  PALETTES.forEach((p, i) => make(scene, `player_${i}`, 26, 32, (c) => playerTex(c, p)));
  make(scene, "slime", 28, 24, slimeTex);
  make(scene, "wolf", 34, 28, wolfTex);
  make(scene, "skeleton", 28, 36, skeletonTex);
  make(scene, "archer", 28, 36, archerTex);
  make(scene, "troll", 40, 48, trollTex);
  make(scene, "boss", 60, 68, bossTex);
  make(scene, "miretoad", 34, 26, miretoadTex);
  make(scene, "wisp", 24, 24, wispTex);
  make(scene, "mireboss", 56, 60, mirebossTex);
  make(scene, "bat", 28, 22, batTex);
  make(scene, "golem", 36, 40, golemTex);
  make(scene, "caveboss", 60, 66, cavebossTex);
  make(scene, "bolt", 12, 12, boltTex);
  make(scene, "fireball", 18, 18, fireballTex);
  make(scene, "orb", 16, 16, orbTex);
  make(scene, "arrow", 16, 6, arrowTex);
  PALETTES.forEach((_, i) => createCharFrames(scene, `player_${i}`, 26, 32));
  createCharFrames(scene, "slime", 28, 24);
  createCharFrames(scene, "wolf", 34, 28);
  createCharFrames(scene, "skeleton", 28, 36);
  createCharFrames(scene, "archer", 28, 36);
  createCharFrames(scene, "troll", 40, 48);
  createCharFrames(scene, "boss", 60, 68);
  createCharFrames(scene, "miretoad", 34, 26);
  createCharFrames(scene, "wisp", 24, 24);
  createCharFrames(scene, "mireboss", 56, 60);
  createCharFrames(scene, "bat", 28, 22);
  createCharFrames(scene, "golem", 36, 40);
  createCharFrames(scene, "caveboss", 60, 66);
}

// ---------- item icons (DOM data URLs) ----------
const iconCache = new Map<string, string>();

export function itemIcon(itemId: string): string {
  const cached = iconCache.get(itemId);
  if (cached) return cached;
  const cv = document.createElement("canvas");
  cv.width = 36;
  cv.height = 36;
  const c = cv.getContext("2d")!;
  c.imageSmoothingEnabled = false;
  const def = ITEMS[itemId];
  const accent = def?.color ?? "#ffffff";
  const S = 2;
  const p = (x: number, y: number, w: number, h: number, col: string) => px(c, x, y, w, h, col);
  // 低分辨率像素画布 18x18 放大 2 倍
  const r = (x: number, y: number, w: number, h: number, col: string) => p(x * S, y * S, w * S, h * S, col);
  switch (itemId) {
    case "iron_sword":
    case "great_sword": {
      const thick = itemId === "great_sword";
      for (let i = 0; i < 10; i++) r(6 + i, 10 - i, thick ? 4 : 2, thick ? 4 : 2, i % 3 === 0 ? "#f2f6fa" : "#c8d2de");
      for (let i = 0; i < 10; i++) r(6 + i, 10 - i, 1, thick ? 3 : 1, "#8a97a8");
      r(3, 11, 5, 2, "#e7c15b");
      r(2, 10, 2, 4, "#a8792f");
      r(5, 13, 2, 4, "#6b4a2a");
      if (thick) { r(8, 2, 3, 2, "#ffd166"); r(12, 3, 2, 2, "#ffb347"); }
      break;
    }
    case "twin_daggers": {
      for (let i = 0; i < 7; i++) { r(4 + i, 8 - i, 2, 2, "#d8c8ff"); r(11 + i, 8 - i, 2, 2, "#b58cff"); }
      r(2, 9, 4, 2, "#5c3a1b"); r(9, 9, 4, 2, "#5c3a1b");
      r(2, 11, 2, 2, "#8a5a2b"); r(9, 11, 2, 2, "#8a5a2b");
      break;
    }
    case "ember_staff": {
      for (let i = 0; i < 11; i++) r(4 + i, 16 - i, 2, 2, "#7a5a34");
      for (let i = 0; i < 8; i++) r(4 + i, 16 - i, 1, 1, "#a8834e");
      ellipse(c, 14 * S, 4 * S, 7, 7, "rgba(255,120,40,0.35)");
      r(12, 1, 4, 4, "#ff7a1f"); r(13, 2, 2, 3, "#fff0a8"); r(14, 0, 2, 2, "#ffd166"); r(11, 5, 2, 3, "#ffb347");
      break;
    }
    case "cloth_robe": {
      r(6, 3, 6, 3, "#7fb4ff"); r(5, 6, 8, 5, "#5aa0f0"); r(4, 11, 10, 5, "#3d7fd9"); r(6, 8, 1, 8, "#b9d8ff"); r(11, 8, 1, 8, "#2a5aa8");
      break;
    }
    case "shadow_cloak": {
      r(7, 2, 4, 3, "#3a3f6f"); r(5, 5, 8, 6, "#2a2f5a"); r(4, 11, 10, 5, "#1e2248"); r(8, 4, 2, 5, "#0f1230"); r(6, 6, 1, 8, "#7f8cff");
      break;
    }
    case "iron_armor": {
      r(5, 3, 8, 3, "#b8c2cc"); r(4, 6, 10, 8, "#8f9baa"); r(3, 6, 2, 4, "#cfd8e3"); r(13, 6, 2, 4, "#cfd8e3"); r(8, 6, 2, 8, "#5f6b7a"); r(6, 8, 2, 2, "#e6eef5"); r(6, 12, 1, 4, "#6b7787"); r(11, 12, 1, 4, "#6b7787");
      break;
    }
    case "traveler_charm": {
      r(7, 3, 4, 1, "#d9c27a"); r(6, 4, 2, 2, "#d9c27a"); r(10, 4, 2, 2, "#d9c27a"); r(7, 6, 4, 4, "#9be36b"); r(8, 7, 2, 2, "#e8ffb0"); r(8, 10, 2, 4, "#5da33a");
      break;
    }
    case "blood_amulet": {
      r(5, 3, 8, 1, "#b08a4a"); r(6, 4, 6, 2, "#7a5a2a"); r(8, 6, 2, 2, "#7a5a2a"); r(8, 8, 2, 1, "#ff5a5a"); r(7, 9, 4, 3, "#e0525f"); r(8, 12, 2, 2, "#b03040"); r(8, 9, 1, 2, "#ffc0c0");
      break;
    }
    case "mana_crystal": {
      ellipse(c, 9 * S, 9 * S, 12, 12, "rgba(95,214,255,0.22)");
      r(8, 2, 2, 4, "#c9f4ff"); r(6, 6, 6, 5, "#7fe0ff"); r(7, 11, 4, 3, "#3aa4dc"); r(8, 14, 2, 2, "#2b7db0"); r(8, 5, 1, 6, "#ffffff");
      break;
    }
    case "berserker_ring": {
      ellipse(c, 9 * S, 10 * S, 11, 11, "#c9412a"); ellipse(c, 9 * S, 10 * S, 6, 6, "#00000000");
      c.globalCompositeOperation = "destination-out"; ellipse(c, 9 * S, 10 * S, 5, 5, "#000"); c.globalCompositeOperation = "source-over";
      ellipse(c, 9 * S, 10 * S, 8, 8, "#00000000");
      // 重新画环（因为上面挖洞）
      c.strokeStyle = "#ff6b4c"; c.lineWidth = 4; c.beginPath(); c.arc(9 * S, 10 * S, 6 * S, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = "#ffd166"; c.lineWidth = 1.5; c.beginPath(); c.arc(9 * S, 10 * S, 6 * S, Math.PI * 1.1, Math.PI * 1.6); c.stroke();
      r(11, 2, 4, 4, "#ff6b4c"); r(12, 3, 2, 2, "#ffe0a8");
      break;
    }
    case "fireball": {
      ellipse(c, 9 * S, 9 * S, 13, 13, "rgba(255,120,30,0.3)");
      ellipse(c, 9 * S, 10 * S, 10, 10, "#ff7a1f"); ellipse(c, 9 * S, 10 * S, 6, 6, "#ffb347"); ellipse(c, 9 * S, 10 * S, 3, 3, "#fff3b0");
      r(8, 1, 2, 2, "#ffd166"); r(13, 4, 2, 2, "#ff9b3d"); r(3, 5, 2, 2, "#ffb347"); r(14, 14, 2, 2, "#ff5a1f");
      break;
    }
    case "heal": {
      ellipse(c, 9 * S, 9 * S, 13, 13, "rgba(125,255,178,0.2)");
      r(7, 2, 4, 14, "#7dffb2"); r(2, 7, 14, 4, "#7dffb2"); r(8, 4, 2, 10, "#e8fff2"); r(4, 8, 10, 2, "#e8fff2"); r(5, 5, 2, 2, "#b9ffd6"); r(12, 12, 2, 2, "#4fd68f");
      break;
    }
    case "blink": {
      ellipse(c, 9 * S, 9 * S, 14, 14, "rgba(196,155,255,0.2)");
      c.strokeStyle = "#c49bff"; c.lineWidth = 3; c.beginPath(); c.arc(9 * S, 9 * S, 6 * S, 0.3, Math.PI * 1.7); c.stroke();
      c.strokeStyle = "#f0dcff"; c.lineWidth = 2; c.beginPath(); c.arc(9 * S, 9 * S, 3 * S, 2, Math.PI * 2.2); c.stroke();
      r(13, 4, 2, 2, "#ffffff"); r(4, 13, 2, 2, "#e0c0ff");
      break;
    }
    case "frost_wand": {
      for (let i = 0; i < 9; i++) r(3 + i, 15 - i, 1, 1, i % 2 ? "#8a6a3a" : "#b4905a");
      ellipse(c, 13 * S, 5 * S, 9, 9, "rgba(120,220,255,0.3)");
      r(12, 1, 2, 2, "#e8fbff"); r(11, 3, 4, 3, "#9fe8ff"); r(12, 6, 2, 2, "#5fc8f0"); r(13, 4, 1, 2, "#ffffff");
      break;
    }
    case "storm_bow": {
      c.strokeStyle = "#d9a441"; c.lineWidth = 4; c.beginPath(); c.arc(4 * S, 9 * S, 7 * S, -1.25, 1.25); c.stroke();
      c.strokeStyle = "#e8ffb0"; c.lineWidth = 1; c.beginPath(); c.moveTo(7 * S, 2.6 * S); c.lineTo(7 * S, 15.4 * S); c.stroke();
      r(8, 8, 4, 1, "#c8d2de"); r(11, 8, 3, 1, "#ffe066"); r(13, 7, 2, 3, "#9fe8ff"); r(10, 5, 2, 2, "#fff3b0");
      break;
    }
    case "blood_reaper": {
      for (let i = 0; i < 11; i++) r(4 + i, 16 - i, 1, 1, "#8a6a4a");
      c.strokeStyle = "#e0525f"; c.lineWidth = 5; c.beginPath(); c.arc(8 * S, 6 * S, 6 * S, -0.9, 0.5); c.stroke();
      c.strokeStyle = "#ffb3b3"; c.lineWidth = 1.5; c.beginPath(); c.arc(8 * S, 6 * S, 7.5 * S, -0.8, 0.3); c.stroke();
      r(12, 15, 2, 2, "#7a1f2a");
      break;
    }
    case "mana_robe": {
      r(7, 2, 4, 2, "#b58cff"); r(5, 4, 8, 4, "#7b4fd0"); r(4, 8, 10, 8, "#5632a8"); r(8, 5, 2, 11, "#cab0ff"); r(3, 14, 12, 2, "#3a207d"); r(6, 9, 1, 4, "#8f66e8");
      break;
    }
    case "dragon_scale": {
      r(6, 2, 6, 2, "#d9a441"); r(4, 4, 10, 5, "#b23a3a"); r(3, 9, 12, 7, "#8f2626"); r(5, 5, 1, 9, "#e8b55a"); r(12, 5, 1, 9, "#e8b55a");
      for (let i = 0; i < 4; i++) { r(5 + i * 2, 6, 2, 2, "#e06a4a"); r(4 + i * 2, 10, 2, 2, "#d14a3a"); }
      r(8, 7, 2, 2, "#ffd166");
      break;
    }
    case "swift_boots": {
      r(3, 6, 4, 7, "#4f9a8a"); r(3, 12, 9, 3, "#3a7a6d"); r(2, 14, 11, 2, "#d9a441"); r(5, 8, 1, 2, "#aee8d8");
      r(11, 4, 2, 2, "#e8fff2"); r(13, 6, 2, 2, "#9fe8ff"); r(12, 8, 2, 2, "#e8fff2");
      break;
    }
    case "hunter_eye": {
      r(4, 6, 10, 1, "#b08a4a"); r(6, 5, 6, 1, "#d9c27a"); ellipse(c, 9 * S, 10 * S, 12, 8, "#e8b55a");
      r(6, 9, 6, 3, "#fff3c4"); ellipse(c, 9 * S, 10.5 * S, 5, 5, "#4fa860"); r(8, 9, 2, 2, "#111");
      break;
    }
    case "chain_lightning": {
      ellipse(c, 9 * S, 9 * S, 14, 14, "rgba(120,220,255,0.2)");
      c.beginPath(); c.moveTo(11 * S, 1 * S); c.lineTo(5 * S, 9 * S); c.lineTo(9 * S, 9 * S); c.lineTo(6 * S, 17 * S); c.lineTo(14 * S, 7 * S); c.lineTo(10 * S, 7 * S); c.closePath(); c.fillStyle = "#9fe8ff"; c.fill();
      c.strokeStyle = "#ffffff"; c.lineWidth = 2; c.beginPath(); c.moveTo(10 * S, 3 * S); c.lineTo(7 * S, 8 * S); c.lineTo(10 * S, 8 * S); c.lineTo(8 * S, 14 * S); c.stroke();
      break;
    }
    case "frost_nova": {
      ellipse(c, 9 * S, 9 * S, 15, 15, "rgba(120,220,255,0.22)");
      c.strokeStyle = "#9fe8ff"; c.lineWidth = 3;
      for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; c.beginPath(); c.moveTo(9 * S - Math.cos(a) * 7 * S, 9 * S - Math.sin(a) * 7 * S); c.lineTo(9 * S + Math.cos(a) * 7 * S, 9 * S + Math.sin(a) * 7 * S); c.stroke(); }
      ellipse(c, 9 * S, 9 * S, 8, 8, "#e8fbff");
      break;
    }
    default: {
      r(5, 5, 8, 8, accent);
    }
  }
  const url = cv.toDataURL();
  iconCache.set(itemId, url);
  return url;
}
