// Node 24+: node scripts/test-lag-comp.mjs
// Server rewinds exact hit checks to where the target was when the input was
// sent, within a bounded window; history is interpolation, not simulation.
import assert from "node:assert/strict";
import { clampLag, PositionHistory, LAG_HISTORY_MS, LAG_REWIND_MAX_MS } from "../src/shared/lag-comp.ts";

assert.equal(LAG_HISTORY_MS, 500);
assert.equal(LAG_REWIND_MAX_MS, 300);
for (const [v, e] of [[undefined, 0], [null, 0], ["abc", 0], [NaN, 0], [Infinity, 0], [-50, 0], [0, 0], [120, 120], ["120", 120], [300, 300], [301, 300], [999999, 300]]) {
  assert.equal(clampLag(v), e, `clampLag(${String(v)})`);
}

const h = new PositionHistory();
assert.equal(h.at("enemy", 100), undefined);
h.record("enemy", 1000, 0, 0);
h.record("enemy", 1050, 50, 10);
h.record("enemy", 1100, 100, 20);
assert.deepEqual(h.at("enemy", 990), { x: 0, y: 0 });
assert.deepEqual(h.at("enemy", 1000), { x: 0, y: 0 });
assert.deepEqual(h.at("enemy", 1025), { x: 25, y: 5 });
assert.deepEqual(h.at("enemy", 1075), { x: 75, y: 15 });
assert.deepEqual(h.at("enemy", 1100), { x: 100, y: 20 });
assert.deepEqual(h.at("enemy", 5000), { x: 100, y: 20 });

// The latest timestamp may be updated in place; older/out-of-order samples
// are ignored and never corrupt interpolation.
h.record("enemy", 1050, 52, 11); // older than latest → ignored
assert.deepEqual(h.at("enemy", 1025), { x: 25, y: 5 });
h.record("enemy", 1100, 104, 24); // same timestamp as latest → updated
assert.deepEqual(h.at("enemy", 1075), { x: 77, y: 17 });
h.record("enemy", 1040, 999, 999);
assert.deepEqual(h.at("enemy", 1075), { x: 77, y: 17 });
assert.deepEqual(h.at("other", 1075), undefined);

// Only ~500ms is retained; pruning drops stale actors (no unbounded leak).
for (let t = 0; t <= 800; t += 50) h.record("runner", 2000 + t, t * 0.17, 0);
h.prune(2800);
assert(Math.abs(h.at("runner", 2000).x - 51) < 1e-9, "queries older than the window clamp to the oldest kept sample");
assert(Math.abs(h.at("runner", 2300).x - 51) < 1e-9);
const kept = h.at("runner", 2800);
assert(Math.abs(kept.x - 800 * 0.17) < 1e-9);
h.prune(5000);
assert.equal(h.at("runner", 5000), undefined, "stale tracks are deleted");
assert.equal(h.at("enemy", 5000), undefined, "dead actors are deleted");
h.record("short", 6000, 1, 2); h.prune(6600);
assert.equal(h.at("short", 6000), undefined);

// Teleport/respawn discontinuity is not interpolated across the jump.
const p = new PositionHistory();
p.record("e", 0, 0, 0); p.record("e", 50, 8, 0);
p.record("e", 100, 300, 0); // >120px within 200ms → track reset
assert.deepEqual(p.at("e", 100), { x: 300, y: 0 });
assert.deepEqual(p.at("e", 120), { x: 300, y: 0 });
p.record("e", 150, 308, 0);
assert.deepEqual(p.at("e", 125), { x: 304, y: 0 });
p.clear();
assert.equal(p.at("e", 150), undefined);

// Invalid samples are ignored.
const q = new PositionHistory();
q.record("x", NaN, 1, 1); q.record("x", 10, Infinity, 1); q.record("x", 10, 1, 1);
assert.deepEqual(q.at("x", 10), { x: 1, y: 1 });
console.log("PASS lag compensation: bounded rewind, interpolation, window pruning, teleport reset, cleanup");
