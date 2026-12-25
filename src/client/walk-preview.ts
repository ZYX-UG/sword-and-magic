// Presentation only: never writes snapshots, sends positions, or decides hits.
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;

// First movement after an idle state is unconfirmed until its ack arrives.
// Allow a typical high-latency round trip instead of freezing after a fixed small distance.
const MAX_LEAD_MS = 550;
const STALE_MS = 650;

// Same 9px collision footprint / axis order as world.tryMovePlayer. Use
// short substeps as even a late frame must not jump through a corner.
export function walkTo(p: XY, x: number, y: number, stand: Stand) {
  const dx = x - p.x, dy = y - p.y;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
  for (let i = 0; i < n; i++) {
    if (dx && stand(p.x + dx / n, p.y)) p.x += dx / n;
    if (dy && stand(p.x, p.y + dy / n)) p.y += dy / n;
  }
}

export class WalkPreview {
  private received = -Infinity;
  private started = -Infinity;
  private stopped = -Infinity;
  private walking = false;
  private until = -Infinity;
  snapshot(now: number) { this.received = now; }
  suspend(now: number, ms = 0) {
    this.walking = false; this.stopped = -Infinity;
    this.until = Math.max(this.until, now + ms);
  }

  // True when this visual step replaces the old "follow last snapshot" lerp.
  step(p: XY, tx: number, ty: number, dx: number, dy: number, speed: number,
       dt: number, now: number, stand: Stand, handledByReplay = false): boolean {
    const moving = dx !== 0 || dy !== 0;
    if (now < this.until || !(speed > 0)) return handledByReplay;
    if (moving && !this.walking) this.started = now;
    if (!moving && this.walking) this.stopped = now;
    this.walking = moving;
    // Replay owns the sprite on confirmed frames, but must never hide a lift
    // from the fallback. Otherwise the next unconfirmed start looks stale.
    if (handledByReplay) return true;
    // A parked world need not send idle snapshots. Permit a short start, not
    // an unbounded extrapolation if the connection is silent.
    const cap = speed * MAX_LEAD_MS / 1000;
    const distance = Math.hypot(p.x - tx, p.y - ty);
    const bounded: Stand = (x, y) => (x - tx) ** 2 + (y - ty) ** 2 <= cap * cap + 1e-8 && stand(x, y);
    if (now - Math.max(this.started, this.received) > STALE_MS) {
      // Waiting for the first acknowledged edge: freeze a legal preview.
      // The ordinary lerp would run a held joystick backwards to stale data.
      return moving && distance > 0.001 && distance <= cap + 1e-6 && stand(p.x, p.y);
    }
    if (distance > cap + 1e-6) {
      // A fresh anchor can move the entire circle. Rebuild the nearest
      // legal preview from the authoritative foot, never through geometry.
      const x = tx + (p.x - tx) * cap / distance, y = ty + (p.y - ty) * cap / distance;
      p.x = tx; p.y = ty;
      if (distance > cap + 12) { this.suspend(now, 120); return true; }
      walkTo(p, x, y, bounded);
    }
    if (!moving) {
      // Don't run backwards toward a pre-release snapshot while STOP travels.
      if (now - this.stopped < 105) return true;
      if (now - this.stopped > 400) return false;
      const f = 1 - Math.exp(-dt * 18);
      walkTo(p, p.x + (tx - p.x) * f, p.y + (ty - p.y) * f, bounded);
      return true;
    }
    const step = speed * Math.min(dt, 0.05) / Math.hypot(dx, dy);
    let x = p.x + dx * step, y = p.y + dy * step;
    const lead = Math.hypot(x - tx, y - ty);
    if (lead > cap) {
      x = tx + (x - tx) * cap / lead;
      y = ty + (y - ty) * cap / lead;
    }
    // Validate each accepted axis, not just the proposed endpoint: a wall
    // can reject its inward component while allowing its outward component.
    walkTo(p, x, y, bounded);
    return true;
  }
}
