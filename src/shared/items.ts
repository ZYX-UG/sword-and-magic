export type EquipSlot = "weapon" | "armor" | "trinket" | "spell";
export const EQUIP_SLOTS: EquipSlot[] = ["weapon", "armor", "trinket", "spell"];
export const SLOT_NAMES: Record<EquipSlot, string> = {
  weapon: "武器",
  armor: "护甲",
  trinket: "饰品",
  spell: "法术",
};

export type SpellType = "fireball" | "heal" | "blink" | "chain" | "nova" | "meteor";
export type ProjectileKind = "bolt" | "arrow";

export interface SpellDef {
  type: SpellType;
  cost: number;
  cd: number;
  power: number;
  range?: number;
  bounces?: number;
  radius?: number;
  slow?: number;
  slowMs?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  slot: EquipSlot;
  desc: string;
  color: string;
  dmg?: number;
  cd?: number;
  range?: number;
  arc?: number;
  crit?: number;
  knockback?: number;
  projectile?: ProjectileKind;
  slow?: number;
  slowMs?: number;
  maxHp?: number;
  maxMp?: number;
  dr?: number;
  dodge?: number;
  speedPct?: number;
  lifesteal?: number;
  manaRegen?: number;
  lowHpBonus?: number;
  spellPower?: number;
  breaksCrack?: boolean;
  spell?: SpellDef;
  set?: string;
}

export const ITEMS: Record<string, ItemDef> = {
  iron_sword: {
    id: "iron_sword", name: "铁剑", slot: "weapon", color: "#cfd8e3",
    desc: "均衡的近战武器，攻速与伤害适中。",
    dmg: 14, cd: 0.45, range: 58, arc: 1.5, crit: 0.08, knockback: 30,
  },
  great_sword: {
    id: "great_sword", name: "裂岩巨剑", slot: "weapon", color: "#e0a95c", set: "berserker",
    desc: "势大力沉。造成高额伤害与击退，可击碎裂纹巨岩。",
    dmg: 32, cd: 0.85, range: 74, arc: 1.7, crit: 0.05, knockback: 150, breaksCrack: true,
  },
  twin_daggers: {
    id: "twin_daggers", name: "影牙双匕", slot: "weapon", color: "#b58cff",
    desc: "极快的连击，攻击范围短，暴击率 +32%。",
    dmg: 7, cd: 0.2, range: 46, arc: 1.6, crit: 0.4, knockback: 8,
  },
  ember_staff: {
    id: "ember_staff", name: "炎心法杖", slot: "weapon", color: "#ff8a4c",
    desc: "普通攻击发射奥术飞弹。法术伤害提高 50%。",
    dmg: 11, cd: 0.48, range: 320, crit: 0.05, projectile: "bolt", spellPower: 0.5,
  },
  frost_wand: {
    id: "frost_wand", name: "霜语法杖", slot: "weapon", color: "#7fe3ff", set: "frost",
    desc: "发射冰霜法球，命中减速 35% 持续 1.5 秒。法术伤害提高 30%。",
    dmg: 10, cd: 0.5, range: 300, crit: 0.05, projectile: "bolt", spellPower: 0.3, slow: 0.35, slowMs: 1500,
  },
  storm_bow: {
    id: "storm_bow", name: "风暴长弓", slot: "weapon", color: "#ffe37a", set: "hunter",
    desc: "射出高速箭矢，射程远，暴击率 +15%。",
    dmg: 16, cd: 0.55, range: 340, crit: 0.15, knockback: 40, projectile: "arrow",
  },
  blood_reaper: {
    id: "blood_reaper", name: "汲血镰", slot: "weapon", color: "#ff5f7a",
    desc: "沉重的镰刀。造成伤害的 12% 回复自身生命。",
    dmg: 22, cd: 0.62, range: 66, arc: 1.9, crit: 0.08, knockback: 40, lifesteal: 0.12,
  },
  comet_staff: {
    id: "comet_staff", name: "陨星法杖", slot: "weapon", color: "#ffb86b",
    desc: "射出高能星矢。法术伤害提高 45%。",
    dmg: 18, cd: 0.45, range: 360, crit: 0.08, projectile: "bolt", spellPower: 0.45,
  },
  starfall_blade: {
    id: "starfall_blade", name: "星陨之刃", slot: "weapon", color: "#ffd47a", set: "astral",
    desc: "星陨守望的毕业兵刃。高额伤害、暴击与击退，法术伤害提高 15%。",
    dmg: 42, cd: 0.5, range: 72, arc: 1.75, crit: 0.12, knockback: 60, spellPower: 0.15,
  },
  cloth_robe: {
    id: "cloth_robe", name: "学徒布袍", slot: "armor", color: "#8fc7ff",
    desc: "基础护甲，提供 80 点生命上限。",
    maxHp: 80,
  },
  shadow_cloak: {
    id: "shadow_cloak", name: "影纹斗篷", slot: "armor", color: "#7f8cff", set: "hunter",
    desc: "15% 闪避，移动速度 +8%，生命上限 100。",
    maxHp: 100, dodge: 0.15, speedPct: 0.08,
  },
  iron_armor: {
    id: "iron_armor", name: "骑士板甲", slot: "armor", color: "#b8c2cc",
    desc: "生命上限 170，减伤 20%，移动速度 -8%。",
    maxHp: 170, dr: 0.2, speedPct: -0.08,
  },
  mana_robe: {
    id: "mana_robe", name: "星辉长袍", slot: "armor", color: "#b18cff", set: "frost",
    desc: "生命上限 70，法力上限 60，每秒回复 4 点法力，法术强度 +20%。",
    maxHp: 70, maxMp: 60, manaRegen: 4, spellPower: 0.2,
  },
  dragon_scale: {
    id: "dragon_scale", name: "龙鳞胸甲", slot: "armor", color: "#ff9d5c", set: "berserker",
    desc: "生命上限 150，减伤 15%，移动速度 -4%。",
    maxHp: 150, dr: 0.15, speedPct: -0.04,
  },
  void_cloak: {
    id: "void_cloak", name: "星纱斗篷", slot: "armor", color: "#8fa8ff",
    desc: "15% 闪避，移动速度 +10%，生命上限 110，法力上限 40。",
    maxHp: 110, maxMp: 40, dodge: 0.15, speedPct: 0.1,
  },
  starweave_robe: {
    id: "starweave_robe", name: "星织法袍", slot: "armor", color: "#a78bfa", set: "astral",
    desc: "星陨守望的毕业法袍。生命上限 160，法力上限 60，减伤 12%，法术强度 +25%。",
    maxHp: 160, maxMp: 60, dr: 0.12, spellPower: 0.25,
  },
  traveler_charm: {
    id: "traveler_charm", name: "旅者护符", slot: "trinket", color: "#9be36b",
    desc: "移动速度 +10%。",
    speedPct: 0.1,
  },
  blood_amulet: {
    id: "blood_amulet", name: "血饮吊坠", slot: "trinket", color: "#e0525f",
    desc: "对敌人造成伤害的 15% 回复自身生命。",
    lifesteal: 0.15,
  },
  mana_crystal: {
    id: "mana_crystal", name: "回响水晶", slot: "trinket", color: "#5fd6ff",
    desc: "法力上限 +30，每秒额外回复 3 点法力。",
    maxMp: 30, manaRegen: 3,
  },
  berserker_ring: {
    id: "berserker_ring", name: "狂战之戒", slot: "trinket", color: "#ff6b4c",
    desc: "生命低于 40% 时，造成的伤害提高 25%。",
    lowHpBonus: 0.25,
  },
  swift_boots: {
    id: "swift_boots", name: "疾风之靴", slot: "trinket", color: "#9ef0c8",
    desc: "移动速度 +20%。",
    speedPct: 0.2,
  },
  hunter_eye: {
    id: "hunter_eye", name: "猎杀之眼", slot: "trinket", color: "#ffd166", set: "hunter",
    desc: "暴击率 +6%，移动速度 +4%。",
    crit: 0.06, speedPct: 0.04,
  },
  meteor_core: {
    id: "meteor_core", name: "陨核吊坠", slot: "trinket", color: "#ff8f6b",
    desc: "生命上限 +50，暴击率 +5%，吸血 +8%。",
    maxHp: 50, crit: 0.05, lifesteal: 0.08,
  },
  astral_eye: {
    id: "astral_eye", name: "星界之眼", slot: "trinket", color: "#ffd166", set: "astral",
    desc: "星陨守望的毕业饰品。暴击率 +8%，吸血 +8%，法力上限 +40，法术强度 +15%。",
    maxHp: 40, maxMp: 40, crit: 0.08, lifesteal: 0.08, spellPower: 0.15,
  },
  fireball: {
    id: "fireball", name: "火球术", slot: "spell", color: "#ff9b3d",
    desc: "消耗 20 法力，发射火球造成 26 点法术伤害。可烧毁藤蔓障碍。",
    spell: { type: "fireball", cost: 20, cd: 0.8, power: 26 },
  },
  heal: {
    id: "heal", name: "治愈之光", slot: "spell", color: "#7dffb2",
    desc: "消耗 35 法力，恢复 45 点生命。冷却 6 秒。",
    spell: { type: "heal", cost: 35, cd: 6, power: 45 },
  },
  blink: {
    id: "blink", name: "闪现", slot: "spell", color: "#c49bff",
    desc: "消耗 15 法力，朝瞄准方向瞬移一段距离。冷却 4 秒。",
    spell: { type: "blink", cost: 15, cd: 4, power: 130 },
  },
  chain_lightning: {
    id: "chain_lightning", name: "连锁闪电", slot: "spell", color: "#8fd3ff",
    desc: "消耗 30 法力，闪电在最多 3 个敌人间弹跳，每次弹跳伤害衰减 25%。冷却 4 秒。",
    spell: { type: "chain", cost: 30, cd: 4, power: 26, range: 300, bounces: 3 },
  },
  frost_nova: {
    id: "frost_nova", name: "霜爆新星", slot: "spell", color: "#a8f0ff",
    desc: "消耗 32 法力，冻结周围 130 范围内敌人，造成伤害并减速 50% 持续 2.5 秒。冷却 7 秒。",
    spell: { type: "nova", cost: 32, cd: 7, power: 30, radius: 130, slow: 0.5, slowMs: 2500 },
  },
  meteor: {
    id: "meteor", name: "陨星术", slot: "spell", color: "#ffb347",
    desc: "消耗 55 法力，召来陨星轰击瞄准方向 360 距离内的区域，对 110 范围内敌人造成 70 点伤害并减速 35% 持续 1.5 秒。冷却 8 秒。",
    spell: { type: "meteor", cost: 55, cd: 8, power: 70, range: 360, radius: 110, slow: 0.35, slowMs: 1500 },
  },
};

export interface SetDef {
  id: string;
  name: string;
  pieces: string[];
  need: number;
  desc: string;
  bonus: Partial<ItemDef>;
}

export const SETS: Record<string, SetDef> = {
  frost: {
    id: "frost", name: "霜语法师", pieces: ["frost_wand", "mana_robe"], need: 2,
    desc: "2件：法术强度 +25%，法力上限 +30。", bonus: { spellPower: 0.25, maxMp: 30 },
  },
  berserker: {
    id: "berserker", name: "狂战", pieces: ["great_sword", "dragon_scale"], need: 2,
    desc: "2件：吸血 +6%，生命上限 +30。", bonus: { lifesteal: 0.06, maxHp: 30 },
  },
  hunter: {
    id: "hunter", name: "猎手", pieces: ["storm_bow", "shadow_cloak", "hunter_eye"], need: 2,
    desc: "2件：暴击率 +8%，移动速度 +5%。", bonus: { crit: 0.08, speedPct: 0.05 },
  },
  astral: {
    id: "astral", name: "星陨守望", pieces: ["starfall_blade", "starweave_robe", "astral_eye"], need: 3,
    desc: "3件：法术强度 +25%，暴击率 +8%，吸血 +6%。", bonus: { spellPower: 0.25, crit: 0.08, lifesteal: 0.06 },
  },
};

export const CHEST_LOOT: Record<string, { items: string[]; gold: number }> = {
  forest1: { items: ["fireball"], gold: 30 },
  grove: { items: ["shadow_cloak", "heal", "frost_nova"], gold: 80 },
  ruins: { items: ["twin_daggers", "mana_crystal", "chain_lightning"], gold: 60 },
  mire: { items: ["swift_boots", "storm_bow"], gold: 120 },
  cave: { items: ["dragon_scale", "blood_reaper"], gold: 180 },
  sky: { items: ["comet_staff", "void_cloak"], gold: 260 },
  skyhidden: { items: ["meteor", "meteor_core"], gold: 320 },
};

export const ELITE_POOLS: Record<string, string[]> = {
  troll: ["frost_wand", "dragon_scale", "blood_reaper", "mana_robe"],
  wolf: ["storm_bow", "hunter_eye", "swift_boots"],
  archer: ["shadow_cloak", "mana_robe", "frost_wand", "hunter_eye"],
  mireking: ["mana_robe", "frost_wand", "frost_nova", "swift_boots"],
  caveking: ["dragon_scale", "blood_reaper", "chain_lightning", "hunter_eye"],
  comet: ["comet_staff", "void_cloak", "meteor_core"],
  stararcher: ["comet_staff", "void_cloak", "meteor_core"],
  voidpriest: ["comet_staff", "void_cloak", "meteor"],
  starlord: ["starfall_blade", "starweave_robe", "astral_eye", "meteor"],
};

export const BOSS_REPEAT_POOL = ["blood_reaper", "dragon_scale", "mana_robe", "frost_nova", "chain_lightning", "hunter_eye", "comet_staff", "void_cloak", "meteor_core", "meteor"];

export type AffixKey = "atk" | "hp" | "mp" | "crit" | "dr" | "dodge" | "speed" | "lifesteal" | "spell" | "regen";
export interface Affix { k: AffixKey; v: number; }

export interface ItemInstance {
  uid: string;
  itemId: string;
  plus?: number;
  q?: number;
  affixes?: Affix[];
}

export type Equipment = Partial<Record<EquipSlot, string>>;

export const QUALITY_NAMES = ["普通", "精良", "稀有", "史诗"];
export const MAX_PLUS = 5;
export const AFFIX_NAMES: Record<AffixKey, string> = {
  atk: "攻击", hp: "生命", mp: "法力", crit: "暴击率", dr: "减伤", dodge: "闪避",
  speed: "移速", lifesteal: "吸血", spell: "法术强度", regen: "法力回复",
};

const AFFIX_POOL: Record<"weapon" | "armor" | "trinket", { k: AffixKey; min: number; max: number }[]> = {
  weapon: [
    { k: "atk", min: 2, max: 5 }, { k: "crit", min: 0.02, max: 0.05 },
    { k: "lifesteal", min: 0.02, max: 0.04 }, { k: "speed", min: 0.02, max: 0.05 },
  ],
  armor: [
    { k: "hp", min: 12, max: 30 }, { k: "dr", min: 0.02, max: 0.05 },
    { k: "mp", min: 10, max: 25 }, { k: "regen", min: 0.5, max: 1.5 },
  ],
  trinket: [
    { k: "hp", min: 10, max: 20 }, { k: "speed", min: 0.02, max: 0.06 },
    { k: "mp", min: 10, max: 20 }, { k: "crit", min: 0.01, max: 0.04 },
    { k: "spell", min: 0.05, max: 0.12 }, { k: "lifesteal", min: 0.02, max: 0.04 },
  ],
};

export function affixText(a: Affix): string {
  const pct = (v: number) => Math.round(v * 100);
  switch (a.k) {
    case "atk": return `+${Math.round(a.v)} 攻击`;
    case "hp": return `+${Math.round(a.v)} 生命`;
    case "mp": return `+${Math.round(a.v)} 法力`;
    case "crit": return `+${pct(a.v)}% 暴击率`;
    case "dr": return `+${pct(a.v)}% 减伤`;
    case "dodge": return `+${pct(a.v)}% 闪避`;
    case "speed": return `+${pct(a.v)}% 移速`;
    case "lifesteal": return `+${pct(a.v)}% 吸血`;
    case "spell": return `+${pct(a.v)}% 法术强度`;
    case "regen": return `+${a.v.toFixed(1)}/秒 法力回复`;
  }
}

export function rollQuality(kind: "chest" | "elite" | "boss", rnd: () => number = Math.random): number {
  if (kind === "boss") return 2 + (rnd() < 0.4 ? 1 : 0);
  if (kind === "elite") return Math.min(3, 1 + (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.15 ? 1 : 0));
  return Math.min(3, (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.25 ? 1 : 0));
}

export function rollAffixes(itemId: string, q: number, rnd: () => number = Math.random): Affix[] {
  const def = ITEMS[itemId];
  if (!def || def.slot === "spell" || q <= 0) return [];
  const pool = [...AFFIX_POOL[def.slot]];
  const out: Affix[] = [];
  const count = Math.min(q, pool.length);
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rnd() * pool.length);
    const pick = pool.splice(idx, 1)[0];
    const raw = pick.min + rnd() * (pick.max - pick.min);
    const v = pick.k === "atk" || pick.k === "hp" || pick.k === "mp" ? Math.round(raw) : Math.round(raw * 100) / 100;
    out.push({ k: pick.k, v });
  }
  return out;
}

export function enhanceCost(inst: ItemInstance): number {
  return 20 + (inst.plus ?? 0) * 15;
}

export interface DerivedStats {
  maxHp: number;
  maxMp: number;
  speed: number;
  manaRegen: number;
  dr: number;
  dodge: number;
  lifesteal: number;
  lowHpBonus: number;
  crit: number;
  dmg: number;
  cd: number;
  range: number;
  arc: number;
  knockback: number;
  projectile: ProjectileKind | null;
  slow: number;
  slowMs: number;
  spellPower: number;
  breaksCrack: boolean;
}

export const STARTER_ITEMS: { itemId: string; slot: EquipSlot }[] = [
  { itemId: "iron_sword", slot: "weapon" },
  { itemId: "cloth_robe", slot: "armor" },
  { itemId: "traveler_charm", slot: "trinket" },
];

export function deriveStats(inventory: ItemInstance[], equipped: Equipment): DerivedStats {
  const instOf = (slot: EquipSlot) => {
    const uid = equipped[slot];
    if (!uid) return null;
    const inv = inventory.find((i) => i.uid === uid);
    return inv ? { inst: inv, def: ITEMS[inv.itemId] ?? null } : null;
  };
  const w = instOf("weapon")?.def ?? null;
  const a = instOf("armor")?.def ?? null;
  const t = instOf("trinket")?.def ?? null;
  const bonus = { hp: 0, mp: 0, crit: 0, dr: 0, dodge: 0, speed: 0, lifesteal: 0, lowHp: 0, sp: 0, regen: 0, atk: 0 };
  const addMods = (m: Partial<ItemDef>) => {
    bonus.hp += m.maxHp ?? 0; bonus.mp += m.maxMp ?? 0; bonus.crit += m.crit ?? 0;
    bonus.dr += m.dr ?? 0; bonus.dodge += m.dodge ?? 0; bonus.speed += m.speedPct ?? 0;
    bonus.lifesteal += m.lifesteal ?? 0; bonus.lowHp += m.lowHpBonus ?? 0;
    bonus.sp += m.spellPower ?? 0; bonus.regen += m.manaRegen ?? 0; bonus.atk += m.dmg ?? 0;
  };
  for (const slot of ["weapon", "armor", "trinket"] as const) {
    const entry = instOf(slot);
    if (!entry?.def) continue;
    const inst = entry.inst;
    const plus = Math.max(0, Math.min(MAX_PLUS, Math.floor(Number(inst.plus) || 0)));
    if (plus > 0) {
      if (slot === "weapon") bonus.atk += 2 * plus;
      else if (slot === "armor") bonus.hp += 8 * plus;
      else { bonus.hp += 4 * plus; bonus.mp += 3 * plus; }
    }
    for (const af of inst.affixes ?? []) {
      const v = Number(af.v) || 0;
      if (af.k === "atk") bonus.atk += v;
      else if (af.k === "hp") bonus.hp += v;
      else if (af.k === "mp") bonus.mp += v;
      else if (af.k === "crit") bonus.crit += v;
      else if (af.k === "dr") bonus.dr += v;
      else if (af.k === "dodge") bonus.dodge += v;
      else if (af.k === "speed") bonus.speed += v;
      else if (af.k === "lifesteal") bonus.lifesteal += v;
      else if (af.k === "spell") bonus.sp += v;
      else if (af.k === "regen") bonus.regen += v;
    }
  }
  const setCounts: Record<string, number> = {};
  for (const def of [w, a, t]) if (def?.set) setCounts[def.set] = (setCounts[def.set] ?? 0) + 1;
  for (const [id, n] of Object.entries(setCounts)) {
    const set = SETS[id];
    if (set && n >= set.need) addMods(set.bonus);
  }
  const speedMod = 1 + (a?.speedPct ?? 0) + (t?.speedPct ?? 0) + (w?.speedPct ?? 0) + bonus.speed;
  return {
    maxHp: (a?.maxHp ?? 80) + bonus.hp,
    maxMp: 100 + (a?.maxMp ?? 0) + (t?.maxMp ?? 0) + bonus.mp,
    speed: 150 * Math.max(0.5, speedMod),
    manaRegen: 3 + (t?.manaRegen ?? 0) + (a?.manaRegen ?? 0) + (w?.manaRegen ?? 0) + bonus.regen,
    dr: (a?.dr ?? 0) + (t?.dr ?? 0) + (w?.dr ?? 0) + bonus.dr,
    dodge: (a?.dodge ?? 0) + (t?.dodge ?? 0) + bonus.dodge,
    lifesteal: (t?.lifesteal ?? 0) + (w?.lifesteal ?? 0) + (a?.lifesteal ?? 0) + bonus.lifesteal,
    lowHpBonus: (t?.lowHpBonus ?? 0) + (w?.lowHpBonus ?? 0) + (a?.lowHpBonus ?? 0) + bonus.lowHp,
    crit: (w?.crit ?? 0.05) + (a?.crit ?? 0) + (t?.crit ?? 0) + bonus.crit,
    dmg: (w?.dmg ?? 5) + bonus.atk,
    cd: w?.cd ?? 0.5,
    range: w?.range ?? 40,
    arc: w?.arc ?? 1.4,
    knockback: w?.knockback ?? 10,
    projectile: w?.projectile ?? null,
    slow: w?.slow ?? 0,
    slowMs: w?.slowMs ?? 0,
    spellPower: 1 + (w?.spellPower ?? 0) + (a?.spellPower ?? 0) + (t?.spellPower ?? 0) + bonus.sp,
    breaksCrack: !!w?.breaksCrack,
  };
}

export function itemName(itemId: string) {
  return ITEMS[itemId]?.name ?? itemId;
}
