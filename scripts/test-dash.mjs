// node scripts/test-dash.mjs — local roll prediction invariants, no network.
import assert from "node:assert/strict";
import {
  DashPreview, DASH_MS, DASH_SPEED, DASH_ACK_TIMEOUT_MS, DASH_MAX_HOLD_MS,
} from "../src/client/dash-preview.ts";

const free = () => true;
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// Wall-clock roll distance: 520px/s for 170ms = 88.4px, independent of frame count.
{
  const d = new DashPreview(), p = { x: 0, y: 0 };
  d.begin(p, 1, 0, 1000);
  d.step(p, 0, 165, 1016, free); near(p.x, 8.32);
  d.step(p, 0, 165, 1084, free); near(p.x, 43.68);
  d.step(p, 0, 165, 1170, free); near(p.x, 88.4);
  assert.equal(p.y, 0);
  assert(d.rolling(1000) && !d.rolling(1170));
  d.observeSnapshot(5000, 1170);
  d.step(p, 0, 165, 1400, free); near(p.x, 88.4); // idle after roll never drifts
  assert(d.isActive);
  console.log("PASS roll moves 88.4px immediately at 520px/s and never drifts when idle");
}

// Diagonal intent is normalized, nearest-neighbour wall axis order never enters walls.
{
  const d = new DashPreview(), p = { x: 10, y: 20 };
  d.begin(p, 2, 2, 0);
  d.step(p, 0, 165, DASH_MS, free);
  near(Math.hypot(p.x - 10, p.y - 20), 88.4, 0.01);
  near(p.x - 10, p.y - 20, 1e-9);
  const wall = new DashPreview(), q = { x: 0, y: 0 };
  wall.begin(q, 1, 0, 0);
  wall.step(q, 0, 165, DASH_MS, (x) => x <= 20);
  assert(q.x <= 20 && q.x > 15, `wall clamp wrong: ${q.x}`);
  const corner = new DashPreview(), c = { x: 0, y: 0 };
  corner.begin(c, 1, 1, 0);
  corner.step(c, 0, 165, DASH_MS, (x, y) => x <= 5 && y <= 100);
  assert(c.x <= 5 && c.x > 0 && c.y > 40, `axis separation wrong: ${c.x},${c.y}`);
  console.log("PASS normalized diagonal and wall-clamped roll");
}

// Handoff requires both the accepted FX timestamp and a snapshot generated after the roll.
{
  const d = new DashPreview(), p = { x: 0, y: 0 };
  d.observeSnapshot(99999, 0); // stale observation before begin is ignored
  d.begin(p, 1, 0, 0);
  assert(!d.readyToHandoff());
  d.ack(5000);
  assert(!d.readyToHandoff(), "ack without any snapshot cannot hand off");
  d.step(p, 8, 165, 100, free); near(p.x, 52);
  d.observeSnapshot(5000, 102);
  assert(!d.readyToHandoff());
  d.step(p, 8, 165, 170, free); near(p.x, 88.4);
  d.observeSnapshot(5169, 180);
  assert(!d.readyToHandoff(), "mid-roll snapshot cannot pull the sprite back");
  d.observeSnapshot(5170, 190);
  assert(d.readyToHandoff(), "post-roll snapshot hands off");
  d.step(p, 8, 165, 186, free); near(p.x, 88.4 + 2.64);
  d.step(p, 8, 165, 286, free); near(p.x, 88.4 + 2.64 + 16.5);
  console.log("PASS acknowledged roll + post-roll snapshot handoff into continued walking");
}

// No keys after roll; silence stops post-roll walking; no ack times out or hard-caps.
{
  const d = new DashPreview(), p = { x: 0, y: 0 };
  d.begin(p, 1, 0, 0); d.observeSnapshot(5000, 5); d.ack(5000);
  d.step(p, 0, 165, DASH_MS, free);
  d.step(p, 0, 165, 400, free); near(p.x, 88.4);
  const late = new DashPreview(), q = { x: 0, y: 0 };
  late.begin(q, 1, 0, 0); late.observeSnapshot(5000, 500); late.ack(5000);
  late.step(q, 8, 165, DASH_MS, free);
  late.step(q, 8, 165, 1540, free); // 1040ms since last snapshot: silence blocks walking
  near(q.x, 88.4);
  const old = new DashPreview(), r = { x: 0, y: 0 };
  old.begin(r, 1, 0, 0);
  assert(!old.done(DASH_ACK_TIMEOUT_MS - 1));
  assert(old.done(DASH_ACK_TIMEOUT_MS), "missing FX/snapshot must time out");
  old.cancel(); assert(!old.isActive);
  const held = new DashPreview(), s = { x: 0, y: 0 };
  held.begin(s, 1, 0, 0); held.ack(5000);
  assert(!held.done(DASH_MAX_HOLD_MS - 1));
  assert(held.done(DASH_MAX_HOLD_MS), "acked prediction is hard-capped");
  held.cancel(); held.begin(s, 1, 0, 10);
  assert(held.isActive && !held.readyToHandoff(), "rebegin clears old ack/snapshots");
  console.log("PASS idle stop, packet-silence stop, ack timeout, hard cap and cancel/rebegin");
}

console.log("ALL DASH CHECKS PASSED (4 groups)");
