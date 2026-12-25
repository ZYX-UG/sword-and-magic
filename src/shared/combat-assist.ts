// Shared PvE combat-assist rules. Client prediction and the server both read
// these constants so assisted hits never diverge from authoritative results.
// PvP never calls these with assist enabled.
export const ASSIST_RANGE_MULT = 1.15;
export const ASSIST_ARC_MULT = 1.3;
export const ASSIST_AIM_ARC = 0.35; // extra aim snap on either side of the melee arc

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface AssistTarget {
  x: number;
  y: number;
  radius?: number;
  dead?: boolean;
}

/** Snap a melee aim toward the most aligned living enemy within reach. */
export function assistMeleeAim(
  ox: number, oy: number, aim: number, targets: Iterable<AssistTarget>, range: number, arc: number,
): number {
  let best: { diff: number; angle: number; d: number } | null = null;
  for (const t of targets) {
    if (t.dead) continue;
    const dx = t.x - ox, dy = t.y - oy;
    const d = Math.hypot(dx, dy);
    const r = t.radius ?? 14;
    if (d > range * ASSIST_RANGE_MULT + r) continue;
    const angle = Math.atan2(dy, dx);
    const diff = Math.abs(wrapAngle(angle - aim));
    if (diff > arc / 2 + ASSIST_AIM_ARC) continue;
    if (!best || diff < best.diff - 1e-6 || (Math.abs(diff - best.diff) <= 1e-6 && d < best.d)) best = { diff, angle, d };
  }
  return best ? best.angle : aim;
}

/** Melee hit test shared by server PvE checks and client prediction. */
export function meleeHitTest(
  ox: number, oy: number, aim: number, range: number, arc: number,
  tx: number, ty: number, radius: number, assist: boolean,
): boolean {
  const dx = tx - ox, dy = ty - oy;
  const d = Math.hypot(dx, dy);
  const reach = assist ? range * ASSIST_RANGE_MULT : range;
  if (d > reach + radius) return false;
  if (d > 20) {
    const half = (assist ? arc * ASSIST_ARC_MULT : arc) / 2;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - aim)) > half) return false;
  }
  return true;
}

/** Knockback impulse scaled by body size; bosses hold their ground. */
export function knockbackImpulse(knockback: number, radius: number, isBoss: boolean): number {
  if (isBoss || knockback <= 0) return 0;
  return Math.min(170, knockback * 2.2 * (24 / Math.max(12, radius)));
}
