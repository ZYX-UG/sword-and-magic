export type EquipSlot = "weapon" | "armor" | "trinket" | "spell";
export const EQUIP_SLOTS: EquipSlot[] = ["weapon", "armor", "trinket", "spell"];
export const SLOT_NAMES: Record<EquipSlot, string> = {
  weapon: "武器",
  armor: "护甲",
  trinket: "饰品",
  spell: "法术",
};

export interface SpellDef {
  type: "fireball" | "heal" | "blink";
  cost: number;
  cd: number;
  power: number;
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
  projectile?: "bolt";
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
}

export const ITEMS: Record<string, ItemDef> = {
  iron_sword: {
    id: "iron_sword", name: "铁剑", slot: "weapon", color: "#cfd8e3",
    desc: "均衡的近战武器，攻速与伤害适中。",
    dmg: 14, cd: 0.45, range: 58, arc: 1.5, crit: 0.08, knockback: 30,
  },
  great_sword: {
    id: "great_sword", name: "裂岩巨剑", slot: "weapon", color: "#e0a95c",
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
  cloth_robe: {
    id: "cloth_robe", name: "学徒布袍", slot: "armor", color: "#8fc7ff",
    desc: "基础护甲，提供 80 点生命上限。",
    maxHp: 80,
  },
  shadow_cloak: {
    id: "shadow_cloak", name: "影纹斗篷", slot: "armor", color: "#7f8cff",
    desc: "15% 闪避，移动速度 +8%，生命上限 100。",
    maxHp: 100, dodge: 0.15, speedPct: 0.08,
  },
  iron_armor: {
    id: "iron_armor", name: "骑士板甲", slot: "armor", color: "#b8c2cc",
    desc: "生命上限 170，减伤 20%，移动速度 -8%。",
    maxHp: 170, dr: 0.2, speedPct: -0.08,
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
};

export interface ItemInstance {
  uid: string;
  itemId: string;
}

export type Equipment = Partial<Record<EquipSlot, string>>;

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
  projectile: string | null;
  spellPower: number;
  breaksCrack: boolean;
}

export const STARTER_ITEMS: { itemId: string; slot: EquipSlot }[] = [
  { itemId: "iron_sword", slot: "weapon" },
  { itemId: "cloth_robe", slot: "armor" },
  { itemId: "traveler_charm", slot: "trinket" },
];

export function deriveStats(inventory: ItemInstance[], equipped: Equipment): DerivedStats {
  const get = (slot: EquipSlot) => {
    const uid = equipped[slot];
    if (!uid) return null;
    const inv = inventory.find((i) => i.uid === uid);
    return inv ? ITEMS[inv.itemId] ?? null : null;
  };
  const w = get("weapon");
  const a = get("armor");
  const t = get("trinket");
  const s = get("spell");
  const maxHp = a?.maxHp ?? 80;
  const maxMp = 100 + (a?.maxMp ?? 0) + (t?.maxMp ?? 0);
  const speedMod = 1 + (a?.speedPct ?? 0) + (t?.speedPct ?? 0);
  return {
    maxHp,
    maxMp,
    speed: 150 * speedMod,
    manaRegen: 3 + (t?.manaRegen ?? 0),
    dr: a?.dr ?? 0,
    dodge: a?.dodge ?? 0,
    lifesteal: t?.lifesteal ?? 0,
    lowHpBonus: t?.lowHpBonus ?? 0,
    crit: w?.crit ?? 0.05,
    dmg: w?.dmg ?? 5,
    cd: w?.cd ?? 0.5,
    range: w?.range ?? 40,
    arc: w?.arc ?? 1.4,
    knockback: w?.knockback ?? 10,
    projectile: w?.projectile ?? null,
    spellPower: 1 + (w?.spellPower ?? 0),
    breaksCrack: !!w?.breaksCrack,
    ...(s ? {} : {}),
  };
}

export function itemName(itemId: string) {
  return ITEMS[itemId]?.name ?? itemId;
}
