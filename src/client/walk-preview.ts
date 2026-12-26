// Presentation only: never writes snapshots, sends positions, or decides hits.
// Local-first: held input moves immediately with wall-clock speed and no
// distance/time guess about how far the server has acknowledged. When input is
// released the sprite stops and eases back only if authority disagrees.
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;

// Same 9px collision footprint / axis order as world.tryMovePlayer. Use
// short substeps so even a late frame cannot jump through a corner.
export function walkTo(p: XY, x: number, y: number, stand: Stand) {
  const dx = x - p.x, dy = y - p.y;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
  for (let i = 0; i < n; i++) {
    const ox=p.x, oy=p.y;
    if (dx && stand(p.x + dx / n, p.y)) p.x += dx / n;
    if (dy && stand(p.x, p.y + dy / n)) p.y += dy / n;
    if (p.x===ox && p.y===oy) break;
  }
}

export class WalkPreview {
  private until = -Infinity;
  private lastAt = -Infinity;
  // Kept as a no-op so callers from older prediction code stay compatible.
  snapshot(_now: number) { /* local-first has no acknowledged-distance window */ }
  suspend(now: number, ms = 0) {
    this.until = Math.max(this.until, now + ms);
    this.lastAt = -Infinity;
  }

  step(p: XY, tx: number, ty: number, dx: number, dy: number, speed: number,
       dt: number, now: number, stand: Stand, handledByReplay = false): boolean {
    if (now < this.until || !(speed > 0)) return handledByReplay;
    if (handledByReplay) { this.lastAt = now; return true; }
    const moving = dx !== 0 || dy !== 0;
    const elapsed = Number.isFinite(this.lastAt) ? (now - this.lastAt) / 1000 : dt;
    // Bound a single visual catch-up after a suspended tab, not steady-state input.
    const seconds = Math.max(0, Math.min(elapsed, 0.1));
    this.lastAt = now;
    if (moving) {
      const len = Math.hypot(dx, dy) || 1;
      // Local control is never gated on an acknowledgement or distance budget.
      walkTo(p, p.x + dx / len * speed * seconds, p.y + dy / len * speed * seconds, stand);
      return true;
    }
    // Released: stop at once, then smoothly approach the authoritative foot.
    // Usually local prediction and authority already agree, so nothing moves.
    const ex = tx - p.x, ey = ty - p.y, err = Math.hypot(ex, ey);
    if (err < 0.01) return false;
    const rate = 12;
    const desired = err * (1 - Math.exp(-rate * seconds));
    const maxStep = Math.max(160, speed * 1.6) * seconds;
    const dist = Math.min(err, desired, maxStep);
    walkTo(p, p.x + ex / err * dist, p.y + ey / err * dist, stand);
    return true;
  }
}
