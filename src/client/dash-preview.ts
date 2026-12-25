// Presentation only: local roll prediction. The server still decides where
// the dash ends, whether it is allowed, invulnerability and every hit.
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;

export const DASH_MS = 170;
export const DASH_SPEED = 520;
export const DASH_COOLDOWN_MS = 1120;
export const DASH_ACK_TIMEOUT_MS = 900;
export const DASH_MAX_HOLD_MS = 2600;
const SILENCE_MS = 1000;
const MAX_WALK_STEP_MS = 120;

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

  // Hand off only once a snapshot generated after the server's dash ended has
  // actually arrived. A snapshot generated mid-dash must not pull the preview back.
  readyToHandoff() {
    return this.active && this.ackAt !== undefined && this.lastSnapNow !== undefined &&
      this.lastSnapNow >= this.ackAt + DASH_MS;
  }

  // No FX or post-dash snapshot in time: stop predicting, resume ordinary paths.
  done(now: number) {
    if (!this.active) return true;
    if (now - this.startAt >= DASH_MAX_HOLD_MS) return true;
    return this.ackAt === undefined && now - this.startAt >= DASH_ACK_TIMEOUT_MS;
  }

  // Advance the local sprite. Dash displacement and post-dash walking use wall
  // time, so smoothed Phaser deltas cannot slow the roll or leave it behind.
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
    // After the roll, keep walking locally while the server's post-roll
    // snapshots are still in flight. Silence or no held direction never drifts.
    if (now - this.lastSnapAt > SILENCE_MS) return;
    if (!bits || !(walkSpeed > 0)) return;
    const dx = (bits & 8 ? 1 : 0) - (bits & 4 ? 1 : 0);
    const dy = (bits & 2 ? 1 : 0) - (bits & 1 ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1;
    const seconds = Math.min(now - from, MAX_WALK_STEP_MS) / 1000;
    const dist = walkSpeed * seconds;
    walkTo(p, p.x + dx / len * dist, p.y + dy / len * dist, stand);
  }
}
