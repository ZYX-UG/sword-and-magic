// Node 24+: node scripts/test-dash.mjs
// Local-first roll: fixed displacement, wall safety, and handoff only when the
// snapshot stream actually proves the server has moved past the roll.
import assert from "node:assert/strict";
import { DashPreview, DASH_MS, DASH_SPEED, DASH_COOLDOWN_MS } from "../src/client/dash-preview.ts";
const near = (a, b, e = 0.01) => assert(Math.abs(a - b) < e, `${a} != ${b}`);
const free = () => true;
const R = 0.170 * DASH_SPEED;
assert.equal(DASH_COOLDOWN_MS, 1120);

// Roll, diagonal, walls.
{
  const d = new DashPreview(), q = { x: 0, y: 0 };
  assert(!d.isActive);
  d.ack(5000); d.observeSnapshot(5000, 500); d.step(q, 8, 150, 100, free);
  assert(!d.readyToHandoff(5000)); d.begin(q, 1, 0, 500);
  d.ack(5000); d.observeSnapshot(5000, 500); // pre-begin snapshot must not confirm
  d.step(q, 8, 150, 508, free); near(q.x, 4.16); assert(d.rolling(508));
  d.step(q, 8, 150, 670, free); near(q.x, R);
  // Server clock +4500ms; roll ends at server 5170 (client 670), but the
  // pre-end snapshot can arrive after the local roll finished.
  d.observeSnapshot(5169, 700); assert(!d.readyToHandoff(700));
  d.observeSnapshot(5170, 720); assert(d.readyToHandoff(720));
  d.step(q, 8, 150, 686, free); near(q.x, R + 150 * 0.016);
  d.step(q, 8, 150, 786, free); near(q.x, R + 150 * 0.116);
  d.step(q, 0, 150, 900, free); near(q.x, R + 150 * 0.116);
}
{
  const d = new DashPreview(), q = { x: 0, y: 0 }, l = Math.hypot(2, 1);
  d.begin(q, 2, 1, 0); d.step(q, 0, 150, 170, free);
  near(q.x, R * 2 / l); near(q.y, R / l);
  const w = new DashPreview(), p = { x: 0, y: 0 };
  w.begin(p, 1, 0, 0); w.step(p, 0, 150, 170, (x) => x < 25);
  assert(p.x > 19 && p.x < 25, `wall stop: ${p.x}`);
}

// No ack, no snapshot: keep rolling AND keep walking with held input.
{
  const d = new DashPreview(), q = { x: 0, y: 0 };
  d.begin(q, 1, 0, 0); d.step(q, 8, 150, 170, free); near(q.x, R);
  for(let n=180;n<1540;n+=20)d.step(q,8,150,n,free);
  d.step(q, 8, 150, 1540, free);
  near(q.x, R + 150 * 1.37, 0.05);
  d.step(q, 8, 150, 5000, free);
  near(q.x, R + 150 * (1.37+.12), 0.1); // unsampled render gap is bounded
  assert(!d.readyToHandoff(5000), "dead link must not hand off to stale replay");
}

// Snapshot stream alive after roll but ack missing/rejected → after grace hand
// back to WalkReplay, which repairs the unsupported roll smoothly.
{
  const d = new DashPreview(), q = { x: 0, y: 0 };
  d.begin(q, 1, 0, 0); d.observeSnapshot(5000, 300);
  d.step(q, 0, 150, DASH_MS + 1500 - 1, free);
  assert(!d.readyToHandoff(DASH_MS + 1500 - 1));
  assert(d.readyToHandoff(DASH_MS + 1500));
}
// Ack but snapshot stream stalls: still walk locally, then repair after grace.
{
  const d = new DashPreview(), q = { x: 0, y: 0 };
  d.begin(q, 1, 0, 0); d.ack(5000); d.observeSnapshot(5000, 50);
  d.step(q, 0, 150, 170, free); near(q.x, R);
  assert(!d.readyToHandoff(DASH_MS + 1500 - 1));
  assert(d.readyToHandoff(DASH_MS + 1500));
}
// Cancel/new begin wipes old acks and snapshots; inactive never predicts.
{
  const d = new DashPreview(), q = { x: 0, y: 0 };
  d.begin(q, 1, 0, 0); d.ack(5000); d.observeSnapshot(5200, 10);
  assert(d.readyToHandoff(20));
  d.cancel(); assert(!d.isActive); d.step(q, 8, 150, 500, free); near(q.x, 0);
  assert(!d.readyToHandoff(9999));
  d.begin(q, -1, 0, 1000); d.ack(9000); d.step(q, 0, 150, 1000 + DASH_MS, free); near(q.x, -R);
  assert(!d.readyToHandoff(1000 + DASH_MS + 1499));
  d.observeSnapshot(9000, 2000); assert(!d.readyToHandoff(2000));
  d.begin(q, 0, 1, 3000); d.step(q, 0, 150, 3000 + DASH_MS, free); near(q.y, R);
}
console.log("PASS local-first dash: roll, walls, held walk, ack/snapshot handoff, grace repair");
