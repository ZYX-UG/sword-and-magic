// Node 24+: node scripts/test-walk.mjs
import assert from "node:assert/strict";
import { WalkPreview } from "../src/client/walk-preview.ts";
const free = () => true, ms = 1000/60, speed = 150;
const w = new WalkPreview(), p = {x: 0, y: 0};
const step = (n, dx, dy, stand=free, tx=0, ty=0) =>
  w.step(p, tx, ty, dx, dy, speed, ms/1000, n*ms, stand);
w.snapshot(0);
assert(step(1,1,0) && p.x > 1);                     // no round-trip
for(let n=2;n<20;n++) step(n,1,0);
assert(p.x<=22.501);                                 // silent server: bound
const before=p.x;
assert(step(20,-1,0) && p.x<before);                   // immediate reversal
const stopped=p.x;
step(21,0,0); step(25,0,0);
assert.equal(p.x,stopped);                             // no stale snap on lift
w.snapshot(27*ms); step(29,0,0);
assert(p.x<stopped);                                   // server wins after grace
w.suspend(30*ms,200); assert(!step(31,1,0));          // dash/respawn lockout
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
