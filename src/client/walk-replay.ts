// Enhanced visual path only. Authority is still the server snapshot. Each edge
// labels a change of held directions, not a frame. No position leaves the client.
import { MOVE_LEASE_MS } from "../shared/cadence";
import { walkTo } from "./walk-preview";
type XY = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;
type Edge = { q: number; at: number; mask: number };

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
  private lastTarget?: XY;
  reset() {
    this.edges = []; this.serial = 0; this.anchor = undefined;
    this.lastFrame = -Infinity; this.lastBits = 0; this.blocked = -Infinity;
    this.lastTarget = undefined;
  }
  suspend(now: number, ms: number) {
    this.anchor = undefined; this.lastFrame = -Infinity; this.lastTarget = undefined;
    this.blocked = Math.max(this.blocked, now + ms);
  }
  sent(bits: number, now: number) {
    let e = this.edges.at(-1);
    if (!e || bits !== e.mask) {
      e = { q: ++this.serial, mask: bits, at: now };
      this.edges.push(e);
      if (this.edges.length > 256) this.edges.shift();
    }
    return e.q;
  }
  confirmsMotion(q:unknown) {
    return typeof q==="number" && !!this.edges.find(edge=>edge.q===q)?.mask;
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
    // Quiet unrelated actors keep the generic interpolation path.
    if (!ack.mask && !latest.mask && (now - latest.at > 1200 || !this.lastBits && this.lastFrame === -Infinity)) return false;

    // Rebuild where local input would be now: authority + every unacknowledged
    // direction edge replayed up to *now*. No duration or radius freeze.
    const target: XY = { x: tx, y: ty };
    // A parked world may not send samples until our first non-neutral input.
    const wake = !ack.mask && this.edges[i+1]?.mask ? this.edges[i+1].at : a.received;
    const end = Math.min(now, Math.max(a.received,wake) + MOVE_LEASE_MS);
    let start = Math.max(a.sourceAt,a.received - MOVE_LEASE_MS), bits = ack.mask;
    for (let j = i + 1; j < this.edges.length; j++) {
      const e = this.edges[j];
      if (e.at > end) break;
      travel(target, bits, speed * Math.max(0, e.at - start) / 1000, stand);
      start = Math.max(start, e.at);
      bits = e.mask;
    }
    travel(target, bits, speed * Math.max(0, end - start) / 1000, stand);

    const previous = this.lastFrame;
    const frameDt = Number.isFinite(previous) ? Math.max(0, Math.min((now - previous) / 1000, 0.12)) : Math.min(Math.max(dt, 0.001), 0.05);
    if (!this.lastTarget || !Number.isFinite(previous)) this.lastTarget = { x: target.x, y: target.y };

    // Feed the target's predicted displacement to the sprite. Clamp a sudden
    // jump (correction/teleport) so it is handled by smooth error correction.
    let mx = target.x - this.lastTarget.x, my = target.y - this.lastTarget.y;
    const ml = Math.hypot(mx, my);
    const maxDelta = speed * frameDt * 1.5 + 1;
    if (ml > maxDelta) { mx *= maxDelta / ml; my *= maxDelta / ml; }
    if (ml > 0.0001) walkTo(p, p.x + mx, p.y + my, stand);

    // Close the remaining predicted-vs-rendered error over a few frames at a
    // bounded speed: small correction feels instant, wrong-way drift eases back.
    const ex = target.x - p.x, ey = target.y - p.y, err = Math.hypot(ex, ey);
    if (err > 0.001) {
      const settled = !latest.mask;
      const rate = settled ? 16 : 12;
      const wanted = err * (1 - Math.exp(-rate * frameDt));
      const cap = Math.max(140, speed * 1.6) * frameDt;
      const dist = Math.min(err, wanted, cap);
      if (dist > 0) walkTo(p, p.x + ex / err * dist, p.y + ey / err * dist, stand);
    }
    this.lastTarget = { x: target.x, y: target.y };
    this.lastFrame = now; this.lastBits = latest.mask;
    return true;
  }
}
