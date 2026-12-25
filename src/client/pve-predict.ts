// Client-side PvE prediction: only damage numbers, shields and bars. HP, death,
// drops, rewards, mana and cooldowns stay authoritative. PvP never enters here.
import { assistMeleeAim, knockbackImpulse, meleeHitTest } from "../shared/combat-assist";
import type { DerivedStats, SpellDef } from "../shared/items";

export interface PredictTarget {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp?: number;
  shield?: number;
  radius?: number;
  boss?: boolean;
  dead?: boolean;
}

export interface PredictHit {
  targetId: string;
  total: number;
  absorbed: number;
  hpDmg: number;
  hpBefore: number;
  shieldBefore: number;
  hpAfter: number;
  shieldAfter: number;
  kvx: number;
  kvy: number;
}

export interface PredictLocal { x: number; y: number; hp: number; maxHp: number }
export type MeleeStats = Pick<DerivedStats, "dmg" | "lowHpBonus" | "range" | "arc" | "knockback">;
export type SpellStats = Pick<DerivedStats, "lowHpBonus" | "spellPower">;

export interface PredictBatch {
  aid: number;
  kind: "attack" | "cast";
  at: number;
  original: PredictHit[];
  active: PredictHit[];
  acked: boolean;
  confirmed: Set<string>;
}

const ACK_TIMEOUT_MS = 800;

function lowHpMult(local: PredictLocal, stats: Pick<DerivedStats, "lowHpBonus">): number {
  return stats.lowHpBonus > 0 && local.hp < local.maxHp * 0.4 ? 1 + stats.lowHpBonus : 1;
}

function hitAgainst(t: PredictTarget, raw: number, mult: number): PredictHit | null {
  if (t.dead || t.hp <= 0) return null;
  const final = Math.max(1, Math.round(raw * mult));
  const shieldBefore = Math.max(0, t.shield ?? 0);
  const absorbed = Math.min(shieldBefore, final);
  const hpDmg = final - absorbed;
  const hpAfter = Math.max(0, t.hp - hpDmg);
  return {
    targetId: t.id, total: final, absorbed, hpDmg,
    hpBefore: t.hp, shieldBefore, hpAfter, shieldAfter: Math.max(0, shieldBefore - absorbed),
    kvx: 0, kvy: 0,
  };
}

/** Aim assist for the next melee swing against nearby PvE enemies. */
export function aimForMelee(aim: number, local: { x: number; y: number }, stats: Pick<DerivedStats, "range" | "arc">, targets: Iterable<PredictTarget>): number {
  return assistMeleeAim(local.x, local.y, aim, targets, stats.range, stats.arc);
}

/** Non-crit predicted melee hits. Crit rolls remain server-side; corrections show on hit fx. */
export function predictMeleeHits(aid: number, local: PredictLocal, stats: MeleeStats, aim: number, targets: readonly PredictTarget[]): PredictHit[] {
  const mult = lowHpMult(local, stats);
  const out: PredictHit[] = [];
  for (const t of targets) {
    const radius = t.radius ?? 14;
    if (!meleeHitTest(local.x, local.y, aim, stats.range, stats.arc, t.x, t.y, radius, true)) continue;
    const hit = hitAgainst(t, stats.dmg, mult);
    if (!hit) continue;
    const dx = t.x - local.x, dy = t.y - local.y;
    const d = Math.hypot(dx, dy);
    const impulse = knockbackImpulse(stats.knockback, radius, !!t.boss);
    if (hit.hpAfter > 0 && impulse > 0 && d > 1) {
      hit.kvx = (dx / d) * impulse;
      hit.kvy = (dy / d) * impulse;
    }
    out.push(hit);
  }
  return out;
}

export type PredictSpell = Pick<SpellDef, "type" | "power" | "range" | "bounces" | "radius">;

/** Non-crit predicted hits for instant-damage spells (chain / nova / meteor). */
export function predictSpellHits(local: PredictLocal, stats: SpellStats, sp: PredictSpell, aim: number, targets: readonly PredictTarget[]): PredictHit[] {
  const mult = lowHpMult(local, stats);
  const power = sp.power * stats.spellPower;
  const alive = targets.filter(t => !t.dead && t.hp > 0);
  const out: PredictHit[] = [];
  if (sp.type === "chain") {
    const hitIds = new Set<string>();
    let cx = local.x, cy = local.y, hitDmg = power;
    const bounces = Math.max(1, Math.min(6, Math.floor(sp.bounces ?? 3)));
    for (let b = 0; b < bounces; b++) {
      let best: PredictTarget | null = null;
      let bestD = b === 0 ? sp.range ?? 300 : 180;
      for (const t of alive) {
        if (hitIds.has(t.id)) continue;
        const d = Math.hypot(t.x - cx, t.y - cy);
        if (d <= bestD + (t.radius ?? 14) * 0.5) { bestD = d; best = t; }
      }
      if (!best) break;
      hitIds.add(best.id);
      const hit = hitAgainst(best, hitDmg, mult);
      if (hit) out.push(hit);
      cx = best.x; cy = best.y;
      hitDmg *= 0.75;
    }
  } else if (sp.type === "nova") {
    const radius = sp.radius ?? 130;
    for (const t of alive) {
      if (Math.hypot(t.x - local.x, t.y - local.y) > radius + (t.radius ?? 14) * 0.5) continue;
      const hit = hitAgainst(t, power, mult);
      if (hit) out.push(hit);
    }
  } else if (sp.type === "meteor") {
    const dist = Math.min(sp.range ?? 360, 380);
    const tx = local.x + Math.cos(aim) * dist, ty = local.y + Math.sin(aim) * dist;
    const radius = sp.radius ?? 110;
    for (const t of alive) {
      if (Math.hypot(t.x - tx, t.y - ty) > radius + (t.radius ?? 14) * 0.5) continue;
      const hit = hitAgainst(t, power, mult);
      if (hit) out.push(hit);
    }
  }
  return out;
}

export interface AckResult { confirmed: string[]; rolledBack: string[] }
export interface Overlay { hpDmg: number; absorbed: number }

/**
 * Keeps unacknowledged PvE predictions until the authoritative ack + snapshot
 * arrive. A batch without `hits` (or with fewer ids) is rolled back immediately.
 */
export class PvePredictor {
  readonly batches = new Map<number, PredictBatch>();

  private store(aid: number, kind: PredictBatch["kind"], at: number, hits: PredictHit[]): PredictBatch | null {
    if (!hits.length) return null;
    this.prune(at);
    const batch: PredictBatch = { aid, kind, at, original: hits, active: [...hits], acked: false, confirmed: new Set() };
    this.batches.set(aid, batch);
    return batch;
  }

  predictAttack(aid: number, at: number, local: PredictLocal, stats: MeleeStats, aim: number, targets: readonly PredictTarget[]): PredictBatch | null {
    return this.store(aid, "attack", at, predictMeleeHits(aid, local, stats, aim, targets));
  }

  predictCast(aid: number, at: number, local: PredictLocal, stats: SpellStats, sp: PredictSpell, aim: number, targets: readonly PredictTarget[]): PredictBatch | null {
    if (!["chain", "nova", "meteor"].includes(sp.type)) return null;
    return this.store(aid, "cast", at, predictSpellHits(local, stats, sp, aim, targets));
  }

  /** Server ack lists actually-hit enemy ids. Missing ids are rolled back at once. */
  ack(aid: number, kind: string, hitIds: readonly string[]): AckResult | null {
    const batch = this.batches.get(aid);
    if (!batch) return null;
    if (batch.kind !== kind) return null;
    if (batch.acked) return null;
    const actual = new Set(hitIds);
    const confirmed: string[] = [], rolledBack: string[] = [];
    for (const h of batch.original) (actual.has(h.targetId) ? confirmed : rolledBack).push(h.targetId);
    batch.acked = true;
    batch.confirmed = new Set(confirmed);
    batch.active = batch.active.filter(h => batch!.confirmed.has(h.targetId));
    if (!batch.active.length) this.batches.delete(aid);
    return { confirmed, rolledBack };
  }

  /** Was this hit already shown optimistically for this action? */
  pendingHit(aid: number | undefined, targetId: string): PredictHit | undefined {
    if (!aid) return undefined;
    const batch = this.batches.get(aid);
    return batch?.original.find(h => h.targetId === targetId);
  }

  /** Remaining predicted damage/shield loss for a target, applied on top of snapshot values. */
  overlayFor(targetId: string): Overlay {
    let hpDmg = 0, absorbed = 0;
    for (const b of this.batches.values()) {
      for (const h of b.active) {
        if (h.targetId !== targetId) continue;
        hpDmg += h.hpDmg; absorbed += h.absorbed;
      }
    }
    return { hpDmg, absorbed };
  }

  /** Unacknowledged batches older than the timeout are rolled back. */
  prune(now: number): string[] {
    const rolledBack: string[] = [];
    for (const [aid, b] of this.batches) {
      if (b.acked || now - b.at <= ACK_TIMEOUT_MS) continue;
      for (const h of b.active) rolledBack.push(h.targetId);
      this.batches.delete(aid);
    }
    return rolledBack;
  }

  /**
   * After a snapshot lands: confirmed hits whose predicted values are reflected in
   * the snapshot stop overriding; dead/removed targets drop their overlays.
   */
  reconcile(targets: ReadonlyMap<string, { hp: number; shield?: number; dead?: boolean }>): void {
    for (const [aid, b] of this.batches) {
      if (!b.acked) continue; // wait for ack; overlay is clamped visually
      b.active = b.active.filter(h => {
        const t = targets.get(h.targetId);
        if (!t || t.dead || t.hp <= 0) return false;
        const reflected = t.hp <= h.hpAfter && Math.max(0, t.shield ?? 0) <= h.shieldAfter;
        return !reflected;
      });
      if (!b.active.length) this.batches.delete(aid);
    }
  }

  reset(): void { this.batches.clear(); }
}
