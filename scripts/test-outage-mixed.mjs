// Offline determinism: no endpoints, no accounts or persistent data.
import assert from "node:assert/strict";
import {build} from "esbuild";
async function imp(path) { const js=(await build({entryPoints:[path],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text;
return import("data:text/javascript;base64,"+Buffer.from(js).toString("base64")); }
const {MotionLease}=await imp("src/client/motion-lease.ts");
const {parseTargetRewinds}=await imp("src/shared/target-rewind.ts");
const {WalkReplay}=await imp("src/client/walk-replay.ts");
const {ServerTimeline}=await imp("src/client/combat-timeline.ts");
const {assistMeleeAim,meleeHitTest}=await imp("src/shared/combat-assist.ts");
const f=new MotionLease();f.reset(false);f.observe(0,true);
assert(f.canAdvance(80000));f.input(80000);assert(f.canAdvance(82000));assert(!f.canAdvance(82501));
f.input(92000);assert(!f.canAdvance(92000),"held/edges cannot renew without authority");
f.reset(true);f.input(94000);assert(!f.canAdvance(94100),"welcome waits for first fresh position");
f.observe(94200,false);const p={x:110,y:0};
let max=0;
for(let i=0;i<90;i++){const old=p.x;f.correct(p,0,0,150,1/60,()=>true);max=Math.max(max,Math.abs(old-p.x));}
assert(max<=6.01 && p.x<1.6);
const g=new MotionLease();g.reset(true);g.observe(0,false);
const w={x:0,y:0},stand=(x)=>x<11 || x>29;
for(let i=0;i<90;i++){g.correct(w,40,0,150,1/60,stand);assert(stand(w.x));}
assert(Math.abs(w.x-40)<1.6,"when a wall separates the two, recover at a legal authority point");
const r=new WalkReplay();r.sent(8,0);r.sample(1,0,1,1);let count=0;
r.step({x:0,y:0},0,0,150,1/60,100000,()=>{count++;return true;});
assert(count<120,"4px collision work bounded despite 100s outage: "+count);
const oneWay=new MotionLease();oneWay.reset(false);oneWay.observe(0,true);oneWay.input(10);
for(let t=60;t<=5010;t+=50)oneWay.observe(t,false,false);
assert(!oneWay.canAdvance(5010),"unrelated world snapshots cannot renew unconfirmed self motion");
const ghost={x:150,y:0};oneWay.correct(ghost,0,0,150,1/60,()=>true);assert(ghost.x<150 && ghost.x>143);
oneWay.observe(5011,false,true);assert(oneWay.canAdvance(5011),"confirmed movement resumes control");
const map=parseTargetRewinds([["测试甲",0],["测试乙",299]]);assert.equal(map.get("测试甲"),0);assert.equal(map.get("测试乙"),299);
for(const bad of [null,{},[[{},50]],[["甲乙",-1]],[["甲乙",301]],[["甲乙","50"]],[["甲乙",1.1]],[["甲乙",1],["甲乙",2]],Array(9).fill(["甲乙",50]),[["bad!",10]]])assert.equal(parseTargetRewinds(bad),undefined);
const clock=new ServerTimeline();clock.observe(1000,0);clock.delay=175;assert.equal(clock.rewindMs(150),150);assert.equal(clock.rewindMs(245),245);
const aim=-.55, mob={x:45,y:0,radius:11},ta=assistMeleeAim(0,0,aim,[mob],58,1.5);assert.equal(ta,0);
const a=-1.05,x=40*Math.cos(a),y=40*Math.sin(a);
assert(meleeHitTest(0,0,aim,58,1.5,x,y,10,false));assert(!meleeHitTest(0,0,ta,58,1.5,x,y,10,false));
console.log("PASS parked grace, short/long loss, repeated edges, reconnect legal correction, 100s replay checks="+count+", distinct rewind/invalid data, PvE vs manual angle");
