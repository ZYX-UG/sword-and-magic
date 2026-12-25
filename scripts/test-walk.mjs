// Node 24+: node scripts/test-walk.mjs
import assert from "node:assert/strict";
import { canStand, defaultFlags } from "../src/shared/map.ts";
import { WalkPreview } from "../src/client/walk-preview.ts";
const free = () => true, ms = 1000/60, speed = 150;
const w = new WalkPreview(), p = {x: 0, y: 0};
const step = (n, dx, dy, stand=free, tx=0, ty=0) =>
  w.step(p, tx, ty, dx, dy, speed, ms/1000, n*ms, stand);
w.snapshot(0);
assert(step(1,1,0) && p.x > 1);                     // no round-trip
for(let n=2;n<=34;n++) step(n,1,0);
assert(Math.abs(p.x-82.5)<1e-6);                     // silent server: 550ms lead bound
const before=p.x;
assert(step(35,-1,0) && p.x<before);                   // immediate reversal
const stopped=p.x;
step(36,0,0); step(40,0,0);
assert.equal(p.x,stopped);                             // no stale snap on lift
w.snapshot(45*ms); step(47,0,0);
assert(p.x<stopped);                                   // server wins after grace
w.suspend(50*ms,200); assert(!step(51,1,0));          // dash/respawn lockout
const diag = new WalkPreview(), pos = {x:0,y:0};
for(let i=0;i<12;i++) {
  diag.snapshot(i*ms);
  diag.step(pos,pos.x,pos.y,1,1,speed,ms/1000,i*ms,(x,y)=>x<5&&y<80);
  assert(pos.x<5 && pos.y<80);
}
assert(pos.y>18);                                     // slide along a wall
assert(!diag.step(pos,pos.x,pos.y,1,1,speed,ms/1000,1200,free)); // stale
assert(!diag.step(pos,600,400,1,0,speed,ms/1000,1201,free));    // no teleport guess
console.log("PASS walk preview: start, cap, reversal, stop, correction, locks, walls, stale state");

// A wall can reject just one axis of a legal projected endpoint. The other
// axis must not take the sprite outside its lead circle (QA corner repro).
const corner = new WalkPreview(), foot = {x:20,y:460}, flags = defaultFlags();
const field = (x,y) => canStand(x,y,9,flags);
corner.snapshot(0);
for (let i=0;i<22;i++) {
  corner.step(foot,20,460,i<12?0:1,i<12?-1:0,150,1/60,(i+1)*ms,field);
  assert(field(foot.x,foot.y));
  assert(Math.hypot(foot.x-20,foot.y-460)<=150*0.55+1e-6, "axis-separated wall slide exceeded the lead cap");
}
// An updated server anchor can itself move the circle under a previously
// legal foot, including on the first stopped frame.
const rec = new WalkPreview(), rp = {x:21,y:0};
rec.snapshot(0); rec.step(rp,0,0,1,0,150,1/60,1,free);
rec.snapshot(20); rec.step(rp,-5,0,0,0,150,1/60,20,free);
assert(Math.hypot(rp.x+5,rp.y)<=150*0.55+1e-6);
console.log("PASS wall-slide and moved-anchor radius invariants");
