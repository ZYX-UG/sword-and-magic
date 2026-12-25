// Enhanced visual path only. Authority is still the server snapshot. Each edge
// labels a change of held directions, not a frame. No position leaves the client.
import { walkTo } from "./walk-preview";
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;
type Edge = { q: number; at: number; mask: number };
// Presentation-only bounds. They cover measured cross-border round trips and
// bursts of delayed snapshots (~750ms on the backup entry), then stop:
// a lost connection must never keep advancing forever.
export const MAX_SPAN_MS = 1400; // round trip + snapshot stall + frame phase
export const MAX_SILENCE_MS = 1000; // stop advancing 1s after the last snapshot
export const MAX_RADIUS = 420; // spatial guard; normal walk speeds use the full window

function travel(p: XY, bits: number, distance: number, stand: Stand) {
  const dx = +(!!(bits & 8)) - +(!!(bits & 4)), dy = +(!!(bits & 2)) - +(!!(bits & 1));
  const len = Math.hypot(dx, dy);
  if (len && distance > 0) walkTo(p, p.x + dx * distance / len, p.y + dy * distance / len, stand);
}

export class WalkReplay {
  private edges: Edge[] = [];
  private serial = 0;
  private anchor?: { sourceAt: number; received: number; q: number };
  private blocked = -Infinity;
  private lastFrame = -Infinity;
  private lastBits = 0;
  reset() {
    this.edges = []; this.serial = 0; this.anchor = undefined;
    this.lastFrame = -Infinity; this.lastBits = 0; this.blocked = -Infinity;
  }
  suspend(now: number, ms: number) {
    this.anchor = undefined; this.lastFrame = -Infinity;
    this.blocked = Math.max(this.blocked, now + ms);
  }
  sent(bits: number, now: number) {
    let e = this.edges.at(-1);
    if (!e || bits !== e.mask) {
      e = { q: ++this.serial, mask: bits, at: now };
      this.edges.push(e);
      if (this.edges.length > 64) this.edges.shift();
    }
    return e.q;
  }
  sample(q: number | undefined, serverStart: number | undefined, serverNow: number, received: number) {
    this.anchor = undefined;
    if (!Number.isSafeInteger(q) || !Number.isFinite(serverStart) || received < this.blocked) return;
    const e = this.edges.find(edge => edge.q === q);
    const elapsed = serverNow - serverStart!;
    if (!e || !Number.isFinite(elapsed) || elapsed < 0) return;
    // Durations only, never compare client wall time with the server clock.
    // The simulation integrated this acknowledged edge starting at serverStart.
    this.anchor = { q: e.q, sourceAt: Math.min(received, e.at + elapsed), received };
  }
  step(p: XY, tx: number, ty: number, speed: number, dt: number, now: number, stand: Stand): boolean {
    const a = this.anchor, latest = this.edges.at(-1);
    if (!a || !latest || now < this.blocked || !(speed > 0)) return false;
    const i = this.edges.findIndex(e => e.q === a.q);
    if (i < 0) return false;
    const ack = this.edges[i];
    // Unconfirmed starts from an idle world are handled by the bounded WalkPreview lead.
    if (!ack.mask && latest.mask) return false;
    // Idle unrelated actors keep their original interpolation path.
    if (!ack.mask && !latest.mask && (now - latest.at > 1200 || !this.lastBits && this.lastFrame === -Infinity)) return false;

    const radius = Math.min(MAX_RADIUS, speed * MAX_SPAN_MS / 1000);
    const inRange: Stand = (x, y) =>
      (x - tx) ** 2 + (y - ty) ** 2 <= radius * radius + 1e-8 && stand(x, y);
    const target = { x: tx, y: ty };
    const end = Math.min(now, a.sourceAt + MAX_SPAN_MS, a.received + MAX_SILENCE_MS);
    let start = a.sourceAt, bits = ack.mask;
    for (let j = i + 1; j < this.edges.length; j++) {
      const e = this.edges[j];
      if (e.at > end) break;
      travel(target, bits, speed * Math.max(0, e.at - start) / 1000, inRange);
      start = Math.max(start, e.at);
      bits = e.mask;
    }
    travel(target, bits, speed * Math.max(0, end - start) / 1000, inRange);

    const distance = Math.hypot(p.x - tx, p.y - ty);
    if (distance > radius + 0.00001 || !stand(p.x, p.y)) {
      // An ordinary authority step can move the circle under our foot,
      // especially on a reversal while the old direction is acknowledged.
      // Restore the nearest legal boundary, NOT the replay target across
      // the circle. Try from the old legal foot first for wall continuity.
      const f = distance ? Math.min(1, radius / distance) : 1;
      const edge = { x: tx + (p.x - tx) * f, y: ty + (p.y - ty) * f };
      if (stand(p.x, p.y)) walkTo(p, edge.x, edge.y, stand);
      if (!inRange(p.x, p.y)) {
        p.x = tx; p.y = ty;
        walkTo(p, edge.x, edge.y, inRange);
      }
      // No extra drift correction on the frame that restored the cap.
    } else if (end > this.lastFrame || !latest.mask) {
      // Interpolate only up to the prediction horizon. During a longer outage,
      // hold the last legal point rather than bouncing back to old packets.
      // Phaser smooths/clamps its delta; under CPU pressure a 100ms real
      // render interval can be reported as a near-60Hz game step. Replaying
      // a wall-clock server interval with that delta makes the foot fall
      // behind every frame. Use actual elapsed display time in short,
      // collision-checked substeps; still bound stalls and tab resumes.
      const previous = Number.isFinite(this.lastFrame) ? this.lastFrame : now - Math.min(dt, 0.05) * 1000;
      const frameDt = Math.max(0, Math.min((now - previous) / 1000, 0.12));
      const seconds = Math.max(0, Math.min(frameDt, (end - previous) / 1000));
      travel(p, latest.mask, speed * seconds, inRange);
      const x = target.x - p.x, y = target.y - p.y, err = Math.hypot(x, y);
      if (err > 0.001) {
        const settled = !latest.mask && ack.q === latest.q;
        const f = Math.min(1, frameDt * (settled ? 24 : 10), speed * frameDt * (latest.mask ? 0.28 : 1.2) / err);
        walkTo(p, p.x + x * f, p.y + y * f, inRange);
      }
    }
    this.lastFrame = now; this.lastBits = latest.mask;
    return true;
  }
}
