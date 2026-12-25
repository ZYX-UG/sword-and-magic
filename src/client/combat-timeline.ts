// Client-only presentation. The world tick, sockets and collision/hit decisions are unchanged.
export class ServerTimeline {
  private offset = -Infinity; // server time minus monotonic browser time, before transit correction
  private stamp = -Infinity;
  private seenAt = -Infinity;
  private transit = 0;
  private clockFloor = -Infinity;
  private cursor = -Infinity;
  private drawAt = -Infinity;
  delay = 85;
  reset() {
    this.offset = this.stamp = this.seenAt = this.clockFloor = this.cursor = this.drawAt = -Infinity;
    this.transit = 0; this.delay = 85;
  }
  // Welcome handshake is only a coarse initial estimate, refined using the
  // in-order, already-required heartbeat and action acknowledgments. No probe packets.
  roundTrip(ms: number, first = false) {
    if (!Number.isFinite(ms) || ms < 0) return;
    const oneWay = Math.min(first ? 100 : 200, ms / 2);
    this.transit = first ? oneWay : 0.7 * this.transit + 0.3 * oneWay;
  }
  observe(server: number, received: number) {
    if (!Number.isFinite(server) || server <= this.stamp) return;
    const localDt = received - this.seenAt, sourceDt = server - this.stamp;
    if (localDt > 250 && sourceDt > 350) this.cursor = -Infinity; // first frame after quiet-world wake
    if (localDt < 2000 && sourceDt > 0 && sourceDt < 300 && localDt > sourceDt + 28) {
      this.delay = Math.min(175, Math.max(this.delay, 85 + localDt - sourceDt));
    } else if (Number.isFinite(localDt)) {
      this.delay = Math.max(85, this.delay - Math.min(localDt, 200) * 0.028);
    }
    // Least-delayed recent arrival approximates the server's clock without
    // trusting client wall time. Drift down slowly instead of following a burst.
    this.offset = Math.max(server - received, this.offset - Math.min(localDt, 1000) * 0.001);
    this.seenAt = received; this.stamp = server;
  }
  serverNow(local: number) {
    this.clockFloor = Math.max(this.clockFloor, this.offset + local + this.transit);
    return this.clockFloor;
  }
  // How far behind "now" the client is rendering remote targets: one-way
  // transit up to send + one-way transit back down + presentation buffer.
  // Capped at the server's history rewind limit.
  rewindMs() {
    if (!Number.isFinite(this.offset)) return 0;
    return Math.max(0, Math.min(300, Math.round(this.transit * 2 + this.delay)));
  }
  renderTime(local: number) {
    if (!Number.isFinite(this.offset)) return -Infinity;
    const target = this.offset + local - this.delay;
    if (!Number.isFinite(this.cursor) || local - this.drawAt > 1500) this.cursor = target;
    else {
      const elapsed = Math.max(0, local - this.drawAt);
      // Under repeated long head-of-line stalls, a permanent +12% cap
      // accumulates hundreds of ms of extra lag *after* reversals arrive.
      // Repay actual accumulated debt progressively, never teleport.
      const debt = target - this.cursor - elapsed;
      const rate = 1 + Math.max(0, Math.min(0.85, (debt-10)/80));
      let step = Math.max(0, Math.min(elapsed * rate, Math.max(elapsed * 0.78, target - this.cursor)));
      const left = this.stamp-this.cursor;
      // The next sample is late: ease into the tail of the last *known*
      // segment. This spreads out real travel instead of a hard stop, but
      // never invents positions and needs no remote-input prediction.
      if (local-this.seenAt > 60 && left>1 && left<100)
        step = Math.min(step,left*(1-Math.exp(-elapsed/100)));
      this.cursor += step;
    }
    // Hold the clock itself on underflow. Otherwise a late FIFO batch
    // would jump the actors to a playhead that marched on without samples.
    this.cursor = Math.min(this.stamp,this.cursor);
    this.drawAt = local; return this.cursor;
  }
}
type Sample = { t: number; x: number; y: number };
export class RemoteTrack {
  private points: Sample[] = [];
  private lastMoved = -Infinity;
  reset() { this.points.length = 0; this.lastMoved=-Infinity; }
  add(t: number, x: number, y: number, cut = false) {
    if (!Number.isFinite(t) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const old = this.points.at(-1);
    if (cut) this.reset();
    else if (old) {
      if (t < old.t) return;
      if (t === old.t) { old.x = x; old.y = y; return; }
      const gap = t - old.t, dist = Math.hypot(x - old.x, y - old.y);
      if (dist>0.1 && dist<=24 && t-this.lastMoved>280) {
        // First real movement after an idle actor: put the first *known*
        // step on screen now, rather than making it wait for old static
        // history to replay. Resume ordinary interpolation afterwards.
        this.reset();
      } else if (dist > 72 && dist > gap * 0.8 + 10) this.reset(); // discontinuity
      else if (gap > 500) { // suppressed stationary snapshots, not a slow journey
        this.reset();
        if (dist < 40) this.points.push({...old, t:t - 50});
      }
    }
    if (!old || cut || this.lastMoved === -Infinity || old.x !== x || old.y !== y) this.lastMoved=t;
    this.points.push({ t, x, y });
    if (this.points.length > 32) this.points.shift();
  }
  draw(out: { x: number; y: number }, t: number): boolean {
    if (!this.points.length || !Number.isFinite(t)) return false;
    while (this.points.length > 1 && this.points[1].t <= t) this.points.shift();
    const [a,b] = this.points;
    const f = b ? Math.min(1,Math.max(0,(t-a.t)/(b.t-a.t))) : 0;
    out.x = b ? a.x + (b.x-a.x)*f : a.x;
    out.y = b ? a.y + (b.y-a.y)*f : a.y;
    return true;
  }
}
export type ActionKind = "attack" | "cast";
export class ActionLedger {
  private seq = 0;
  private pending = new Map<number,{kind:ActionKind, at:number}>();
  private available = { attack:0, cast:0 };
  reset() { this.pending.clear(); this.seq=0; this.available={attack:0,cast:0}; }
  begin(kind:ActionKind, at:number, cooldown:number) {
    if (at < this.available[kind]) return undefined;
    this.available[kind]=at+cooldown;
    const id=++this.seq; this.pending.set(id,{kind,at});
    if (this.pending.size>128) this.pending.delete(this.pending.keys().next().value!);
    return id;
  }
  confirm(id:unknown,kind:ActionKind) {
    if(typeof id!=="number") return undefined;
    const p=this.pending.get(id);
    if(!p||p.kind!==kind) return undefined;
    this.pending.delete(id); return p.at;
  }
  remaining(kind:ActionKind, at:number) {
    return Math.max(0, this.available[kind]-at);
  }
}
export const combatClock = new ServerTimeline();
