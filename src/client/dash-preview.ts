// Presentation only: local-first roll. The server still decides where the dash
// ends, whether it is allowed, invulnerability and every hit. Prediction never
// freezes because an ack/snapshot is late; when snapshots flow again the replay
// layer smoothly reconciles to authority.
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;

export const DASH_MS = 170;
export const DASH_SPEED = 520;
export const DASH_COOLDOWN_MS = 1120;
// A live snapshot stream should take over by then even if the ack was rejected
// or late; a completely silent link keeps walking locally.
const HANDOFF_GRACE_MS = 1500;

// Same 9px footprint / axis order as walk preview. Short substeps keep a
// late frame from stepping through a corner.
function walkTo(p: XY, x: number, y: number, stand: Stand) {
  const dx = x - p.x, dy = y - p.y;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
  for (let i = 0; i < n; i++) {
    if (dx && stand(p.x + dx / n, p.y)) p.x += dx / n;
    if (dy && stand(p.x, p.y + dy / n)) p.y += dy / n;
  }
}

export class DashPreview {
  private active = false;
  private startAt = 0;
  private dirX = 0;
  private dirY = 0;
  private movedUntil = 0;
  private walkAt = 0;
  private ackAt?: number;
  private lastSnapNow?: number;
  private lastSnapAt = -Infinity;

  get isActive() { return this.active; }
  rolling(now: number) { return this.active && now < this.startAt + DASH_MS; }

  begin(p: XY, dirX: number, dirY: number, now: number) {
    const len = Math.hypot(dirX, dirY) || 1;
    this.active = true;
    this.startAt = now;
    this.movedUntil = now;
    this.walkAt = now;
    this.dirX = dirX / len;
    this.dirY = dirY / len;
    this.ackAt = undefined;
    this.lastSnapNow = undefined;
    this.lastSnapAt = -Infinity;
  }

  cancel() {
    this.active = false;
    this.ackAt = undefined;
    this.lastSnapNow = undefined;
  }

  // Server start time from the accepted dash FX, on the server's clock.
  ack(serverAt: number) {
    if (!this.active || !Number.isFinite(serverAt)) return;
    this.ackAt = serverAt;
  }

  observeSnapshot(serverNow: number, receivedAt: number) {
    if (!this.active) return;
    this.lastSnapNow = serverNow;
    this.lastSnapAt = receivedAt;
  }

  // Prefer handoff on the first snapshot generated after the server's dash
  // ended. If snapshots resumed after the roll but no ack arrived (rejected or
  // lost FX), hand back to WalkReplay after a grace period for smooth repair.
  readyToHandoff(now: number) {
    if (!this.active) return false;
    if (this.ackAt !== undefined && this.lastSnapNow !== undefined &&
        this.lastSnapNow >= this.ackAt + DASH_MS) return true;
    return this.lastSnapAt > this.startAt && now - this.startAt >= DASH_MS + HANDOFF_GRACE_MS;
  }

  // Advance the local sprite. Dash displacement and post-dash walking use wall
  // time, so smoothed Phaser deltas cannot slow the roll or leave it behind.
  // Held input keeps moving after the roll even while the link is silent.
  step(p: XY, bits: number, walkSpeed: number, now: number, stand: Stand) {
    if (!this.active) return;
    const dashEnd = this.startAt + DASH_MS;
    const moveEnd = Math.min(now, dashEnd);
    if (moveEnd > this.movedUntil) {
      const dist = DASH_SPEED * (moveEnd - this.movedUntil) / 1000;
      walkTo(p, p.x + this.dirX * dist, p.y + this.dirY * dist, stand);
      this.movedUntil = moveEnd;
    }
    if (now <= dashEnd) return;
    if (this.walkAt < dashEnd) this.walkAt = dashEnd;
    const from = this.walkAt;
    if (now <= from) return;
    this.walkAt = now;
    if (!bits || !(walkSpeed > 0)) return;
    const dx = (bits & 8 ? 1 : 0) - (bits & 4 ? 1 : 0);
    const dy = (bits & 2 ? 1 : 0) - (bits & 1 ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1;
    // Discard an unsampled suspended-tab gap rather than bursting across the map.
    const dist = walkSpeed * Math.min(120,now - from) / 1000;
    walkTo(p, p.x + dx / len * dist, p.y + dy / len * dist, stand);
  }
}
