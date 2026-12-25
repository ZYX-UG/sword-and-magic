// Node 24+: node scripts/test-stride.mjs
// Server-clock input replay is the realtime render engine now. No movement
// budget, no freeze after silence, bounded smooth error correction.
import assert from "node:assert/strict";
import { canStand, defaultFlags } from "../src/shared/map.ts";
import { build } from "esbuild";
// walk-replay.ts uses an extensionless import for Vite; bundle it for Node.
const bundled = (await build({ entryPoints: ["src/client/walk-replay.ts"], bundle: true, write: false, format: "esm", platform: "node" })).outputFiles[0].text;
const { WalkReplay } = await import(`data:text/javascript;base64,${Buffer.from(bundled).toString("base64")}`);

const free = () => true, ms = 1000 / 60, speed = 150;
const near = (a, b, e = 2) => assert(Math.abs(a - b) < e, `${a} != ${b}`);
const stepAt = (r, p, n, tx, ty, freeFn = free, extraDt = 0) =>
  r.step(p, tx, ty, speed, ms / 1000 + extraDt, n, freeFn);

// No acknowledged anchor yet: WalkReplay yields to local-first WalkPreview.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(8, 10);
  assert(!r.step(p, 0, 0, speed, ms / 1000, 100, free));
  assert.equal(p.x, 0);
  r.suspend(50, 200);
  assert(!r.step(p, 0, 0, speed, ms / 1000, 100, free));
}

// Neutral ack, then held input with no further ack: replay drives indefinitely.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(0, 0); // q1
  r.sent(8, 20); // q2: hold east
  r.sample(1, 10000, 10020, 40); // server ran q1 for 20ms; sourceAt=20
  for (let i = 0; i < 120; i++) {
    const n = 40 + i * ms;
    assert(r.step(p, 0, 0, speed, ms / 1000, n, free));
  }
  const last120 = 40 + 119 * ms;
  near(p.x, (last120 - 20) * speed / 1000);
  assert(p.x > 280, `2s held movement: ${p.x}`);
  for (let i = 120; i < 600; i++) stepAt(r, p, 40 + i * ms, 0, 0);
  const last600 = 40 + 599 * ms;
  near(p.x, (last600 - 20) * speed / 1000);
  assert(p.x > 1500, "no freeze after old silence/radius limits");

  // Immediate held reversal (east → west) without waiting for an ack.
  const T = 40 + 600 * ms;
  r.sent(4, T);
  let prev = p.x;
  for (let i = 0; i < 12; i++) {
    stepAt(r, p, T + (i + 1) * ms, 0, 0);
    // Frame 0 holds position at the turnaround; west travel starts next frame.
    if (i > 0) assert(p.x < prev, `reversal frame ${i} must move west`);
    prev = p.x;
  }
  near(p.x, (T - 20) * speed / 1000 - 12 * ms * speed / 1000);
  // Stop: settles at predicted stop position.
  const Tstop = T + 200;
  r.sent(0, Tstop);
  for (let i = 0; i < 60; i++) stepAt(r, p, Tstop + i * ms, 0, 0);
  const stopAt = (T - 20 - (Tstop - T)) * speed / 1000;
  near(p.x, stopAt, 0.05);
}

// Busy renderer: 70ms frames still track real elapsed time and speed.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(0, 0); r.sent(8, 20);
  r.sample(1, 10000, 10020, 40);
  let now = 50;
  for (let i = 0; i < 20; i++, now += 70) {
    r.step(p, 0, 0, speed, 1 / 60, now, free);
  }
  near(p.x, (now - 70 - 20) * speed / 1000, 0.2);
  assert(p.x > 180, "wall-clock frames keep pace");
}

// A fresh moving ack from authority continues seamlessly; each frame samples
// its own q and the rendered sprite stays with the authoritative position.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(0, 0); r.sent(8, 20);
  let f = 0, lastNow = 0;
  for (let now = 50; now <= 1500; now += 70, f++) {
    r.sample(2, 3000, 3000 + now, now); // authority moving since client t=20
    const tx = (now - 20) * speed / 1000;
    assert(r.step(p, tx, 0, speed, 1 / 60, now, free));
    // Initial 4.5px lead converges within a few frames; after that tracking is tight.
    if (f >= 4) near(p.x, tx, 1.5);
    else assert(p.x > 0);
    lastNow = now;
  }
  near(p.x, (lastNow - 20) * speed / 1000, 1.5);
  assert(p.x > 200);
}

// Server rejects/rolls back the walk: correction is bounded and monotonic,
// never a teleport, then replay goes quiet for the generic idle path.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(0, 0); r.sent(8, 20);
  r.sample(1, 5000, 5020, 40);
  for (let n = 40; n <= 1000; n += ms) r.step(p, 0, 0, speed, ms / 1000, n, free);
  near(p.x, (1000 - 20) * speed / 1000, 2);
  r.sent(0, 1000); // stop edge
  for (let i = 1; i <= 6; i++) r.step(p, 0, 0, speed, ms / 1000, 1000 + i * ms, free);
  near(p.x, (1000 - 20) * speed / 1000, 2);
  const before = p.x;
  // Server confirms stop q=3 but authority tx=0 (walk was refused).
  let n = 1000 + 7 * ms, prev = before, maxStep = 0;
  for (let i = 0; i < 100; i++, n += ms) {
    r.sample(3, 6000, 6980, n - 40);
    r.step(p, 0, 0, speed, ms / 1000, n, free);
    const moved = prev - p.x;
    assert(moved >= -0.01, "correction must not overshoot");
    maxStep = Math.max(maxStep, moved);
    prev = p.x;
  }
  assert(maxStep <= Math.max(140, speed * 1.6) * ms / 1000 + speed * ms / 1000 * 1.5 + 1.2, `teleport: ${maxStep}`);
  near(p.x, 0, 0.02);
  assert(!r.step(p, 0, 0, speed, ms / 1000, n + 500, free), "quiet idle releases to generic interpolation");
}

// Wall-sliding stays legal every frame, including reversals on a real map.
{
  const r = new WalkReplay(), p = { x: 20, y: 460 }, flags = defaultFlags();
  const field = (x, y) => canStand(x, y, 9, flags);
  r.sent(0, 0); r.sent(4, 10); // hold west
  r.sample(1, 8000, 8010, 20);
  let n = 30;
  for (let i = 0; i < 240; i++, n += ms) {
    if (i === 120) r.sent(2, n); // then south, sliding along whatever blocks west
    r.step(p, 20, 460, speed, ms / 1000, n, field);
    assert(field(p.x, p.y), `illegal position at frame ${i}: ${p.x},${p.y}`);
  }
  assert(p.y > 470, "wall slide should progress south");
}

// Reset/suspend drop anchors; stale q cannot revive a session.
{
  const r = new WalkReplay(), p = { x: 0, y: 0 };
  r.sent(0, 0); r.sent(8, 20); r.sample(1, 10000, 10020, 40);
  assert(r.step(p, 0, 0, speed, ms / 1000, 60, free));
  r.reset();
  const frozen = p.x;
  assert(frozen > 0 && frozen < 2, `first frame correction must be smooth: ${frozen}`);
  assert(!r.step(p, 0, 0, speed, ms / 1000, 80, free));
  near(p.x, frozen, 1e-9);
  r.sent(8, 100); r.sample(r.sent(8, 100), 11000, 11100, 120);
  r.suspend(200, 300);
  assert(!r.step(p, 0, 0, speed, ms / 1000, 250, free));
  r.sample(r.sent(8, 510), 12000, 12410, 520);
  assert(r.step(p, 0, 0, speed, ms / 1000, 530, free));
}
console.log("PASS replay: unbounded hold, reversal, stop, busy frames, moving ack, rollback, walls, reset");
