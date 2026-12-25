// node scripts/test-stride.mjs — no network or long-running timers.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { WalkPreview } from "../src/client/walk-preview.ts";
import { canStand, defaultFlags } from "../src/shared/map.ts";
const js = (await build({entryPoints: ["src/client/walk-replay.ts"], bundle: true, write: false, format: "esm"})).outputFiles[0].contents;
const { WalkReplay } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const w = new WalkReplay(), dt = 1/60, free = () => true, p = { x: 0, y: 0 };
const step = (t, tx = 0) => w.step(p, tx, 0, 170, dt, t, free);
const SPAN = 1400, SILENCE = 1000, RADIUS = 420;
const neutral = w.sent(0,0), east = w.sent(8,60);
assert.equal(w.sent(8,120), east); // lease/aim, not an additional edge
assert(!step(120));
w.sample(undefined,undefined,10000,150);
assert(!step(150));
w.sample(neutral,8000,8100,160);
assert(!step(160)); // no confirmed movement: old 24px fallback
w.sample(east,8020,8070,230);
for (let i=0; i<50; i++) assert(step(230+i*1000/60,8.5));
assert(p.x>150 && p.x<=8.5+170*SPAN/1000+1e-6);
for(let t=1060;t<1800;t+=20) step(t,8.5);
const held = p.x;
for(let t=1800;t<2400;t+=20) step(t,8.5);
assert.equal(p.x,held); // packet silence cannot move indefinitely
assert(Math.abs(held-(8.5+170*(230+SILENCE-110)/1000))<0.01); // stops at last snapshot + 1s
const west=w.sent(4,2420);
w.sample(east,8020,9470,2440); step(2440,80);
const last=p.x; step(2460,80); assert(p.x<last); // newer unconfirmed reversal
const stop=w.sent(0,2480);
w.sample(stop,9500,9500,2500);
for(let t=2500;t<=3900;t+=1000/60) step(t,66);
assert(Math.abs(p.x-66)<0.01); // confirmed stop converges
w.suspend(3000,250); w.sample(west,8000,8290,3140); assert(!step(3150));
w.reset(); w.sample(west,8000,8300,3500); assert(!step(3510)); // old session invalid
const flags=defaultFlags(), stand=(x,y)=>canStand(x,y,9,flags);
for(const speed of [120,150,293]) {
  const walk=new WalkReplay(), foot={x:20,y:460};
  let q;
  for(let n=0;n<2000;n++) {
    const t=n*1000/60;
    if(n%12===0) q=walk.sent([1,8,2,5,9,6][(n/12)%6],t);
    if(n%7===0) walk.sample(q,10000,10050,t);
    walk.step(foot,20,460,speed,dt,t,stand);
    assert(stand(foot.x,foot.y) && Math.hypot(foot.x-20,foot.y-460)<=Math.min(RADIUS,speed*SPAN/1000)+1e-6);
  }
}
console.log("PASS stride: optional ack, renewal, bounded progress, silence, reversal, stop, lifecycle and wall/cap invariants");


// Ordinary old eastbound ack arrives during an unacknowledged turn west.
// The authority circle moved ~17px: project only its ~9px overflow, never
// snap all the way across the circle to the predicted eastbound target.
const turn = new WalkReplay(), foot = { x: 619.8 - 250, y: 0 };
const oldEast = turn.sent(8, 0); turn.sent(4, 560);
turn.sample(oldEast, 10000, 10450, 760);
assert(turn.step(foot, 619.8, 0, 170, 1/30, 780, free));
assert(Math.abs(foot.x - (619.8 - 170*SPAN/1000)) < 1e-6);
assert(Math.hypot(foot.x-619.8,foot.y) <= Math.min(RADIUS,170*SPAN/1000)+1e-6);
console.log("PASS moving authority circle during an unconfirmed reversal: minimal projection");


// Simulate a busy renderer: Phaser passes 16.7ms smoothed delta while actual
// paint intervals span 70ms. With steady authority, keep the live stride rate.
const busy=new WalkReplay(), slowFoot={x:0,y:0};
const eastQ=busy.sent(8,0);
for(let t=0;t<=1400;t+=70){
  busy.sample(eastQ,3000,3000+t,t);
  busy.step(slowFoot,t*.17,0,170,1/60,t,free);
}
assert(Math.abs(slowFoot.x-238)<3, "smoothed Phaser delta must not permanently slow a held walk");
console.log("PASS real elapsed display time despite a smoothed game delta");

// The confirmed renderer owns the STOP. Later the quiet server has not yet
// acknowledged a second start: the short preview must still see a new press.
const firstStep = new WalkPreview(), ackWalk = new WalkReplay(), parked = {x:217.2,y:0};
const compose = (t,dx) => {
  const handled = ackWalk.step(parked,217.2,0,170,1/30,t,free);
  return firstStep.step(parked,217.2,0,dx,0,170,1/30,t,free,handled);
};
firstStep.snapshot(0);
const qLeft = ackWalk.sent(4,0);
compose(33,-1); assert(parked.x<217.2);
ackWalk.sample(qLeft,10000,10033,180); compose(180,-1);
const qIdle = ackWalk.sent(0,730);
ackWalk.sample(qIdle,10700,10730,780); firstStep.snapshot(780);
for(let t=780;t<1350;t+=1000/30) compose(t,0);
assert(Math.abs(parked.x-217.2)<0.01);
ackWalk.sent(8,1350); compose(1350,1);
assert(parked.x>=222, "restart after quiet STOP must move on this frame without an ack");
for(let t=1380;t<2010;t+=1000/30) compose(t,1);
assert(parked.x>300 && parked.x<=217.2+170*0.55+1e-6, "unconfirmed restart respects the 550ms lead cap");
console.log("PASS confirmed stop -> parked world -> immediately preview the next unacknowledged start");
