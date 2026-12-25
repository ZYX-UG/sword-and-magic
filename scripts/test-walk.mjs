// Node 24+: node scripts/test-walk.mjs
// Local-first walking: immediate held-input motion, no acknowledgment budget,
// smooth correction to authority, and wall collision. No network.
import assert from "node:assert/strict";
import { canStand, defaultFlags } from "../src/shared/map.ts";
import { WalkPreview } from "../src/client/walk-preview.ts";

const free = () => true, ms = 1000 / 60, speed = 150;
const w = new WalkPreview(), p = { x: 0, y: 0 };
const step = (n, dx, dy, stand = free, tx = 0, ty = 0) =>
  w.step(p, tx, ty, dx, dy, speed, ms / 1000, n * ms, stand);

assert(step(1, 1, 0) && p.x > 2); // first frame moves without an ack
for (let n = 2; n <= 121; n++) step(n, 1, 0);
assert(Math.abs(p.x - speed * 121 * ms / 1000) < 0.05, "2s of local walking is not capped");
assert(p.x > 290, `old lead limits must be gone: ${p.x}`);

const before = p.x;
assert(step(122, -1, 0) && p.x < before); // immediate reversal
const stopped = p.x;
assert(step(123, 0, 0)); // lift: start easing to authority, no snap
assert(p.x < stopped, "smooth correction should begin after release");
assert(p.x > stopped - 5, "correction must not teleport");
const firstDrop = stopped - p.x;
assert(firstDrop <= Math.max(160, speed * 1.6) * (ms / 1000) + 1e-6);
for (let n = 0; n < 120; n++) step(124 + n, 0, 0); // authority stays at 0
assert(Math.abs(p.x) < 0.02, `should settle at authority: ${p.x}`);
assert(!step(300, 0, 0), "settled idle releases control to generic interpolation");

w.suspend(400 * ms, 200);
assert(!step(401, 1, 0)); // dash/respawn/transition lockout

// Held input continues moving even where old 550ms/650ms windows froze it.
const silent = new WalkPreview(), sp = { x: 0, y: 0 };
for (let n = 0; n < 180; n++) silent.step(sp, 0, 0, 1, 0, speed, 1 / 60, n * ms, free);
assert(Math.abs(sp.x - speed * 180 * ms / 1000) < 0.05);
assert(sp.x > 420, "silent server keeps local control");

// Collision: axis-separated slide along walls stays legal at every step.
const diag = new WalkPreview(), pos = { x: 0, y: 0 };
for (let i = 0; i < 120; i++) {
  diag.step(pos, 0, 0, 1, 1, speed, ms / 1000, i * ms, (x, y) => x < 5 && y < 80);
  assert(pos.x < 5 && pos.y < 80);
}
assert(pos.x < 5 && pos.y > 79, `wall slide wrong: ${pos.x},${pos.y}`);

// Real map collision footprint and a large authority correction remain smooth.
const corner = new WalkPreview(), foot = { x: 20, y: 460 }, flags = defaultFlags();
const field = (x, y) => canStand(x, y, 9, flags);
for (let i = 0; i < 60; i++) {
  corner.step(foot, 20, 460, i < 30 ? 0 : 1, i < 30 ? -1 : 0, 150, 1 / 60, i * ms, field);
  assert(field(foot.x, foot.y), "collision violation");
}
const rec = new WalkPreview(), rp = { x: 200, y: 0 };
rec.step(rp, 0, 0, 0, 0, 150, 1 / 60, 16, free);
assert(rp.x > 190 && rp.x < 200, `large correction jumped: ${rp.x}`);
for (let i = 2; i < 200; i++) rec.step(rp, 0, 0, 0, 0, 150, 1 / 60, i * ms, free);
assert(Math.abs(rp.x) < 0.02, `large correction did not finish: ${rp.x}`);

console.log("PASS local-first walk: immediate move, no caps, reversal, smooth correction, offline, walls");
