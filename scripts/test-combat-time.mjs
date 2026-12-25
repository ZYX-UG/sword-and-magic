// Deterministic render-pipeline A/B. Source snapshots 20 Hz, target 60 Hz,
// no network/production endpoint. Compare identical FIFO traces after warmup.
import assert from "node:assert/strict";
import { ServerTimeline, RemoteTrack, ActionLedger } from "../src/client/combat-timeline.ts";
const FPS=60, speed=150, duration=10_000;
for(const [label,base,block,period] of [["steady",160,0,1],["bursts",160,320,850],["long",160,550,1400]]) {
 const c=new ServerTimeline(), tr=new RemoteTrack(), out={x:0,y:0};
 const samples=[];let tail=0;
 for(let t=0;t<duration;t+=50){
  let due=t+base; if(block && t%period<block) due+=block-t%period;
  samples.push({t,due:tail=Math.max(tail,due),x:t*speed/1000});
 }
 let i=0,tx=0,old=0;const traces=[[],[]];let last=[0,0];
 for(let k=0;k<FPS*duration/1000;k++){
  const now=k*1000/FPS;
  while(i<samples.length&&samples[i].due<=now) {
   const p=samples[i++];c.observe(p.t,p.due);tr.add(p.t,p.x,0);tx=p.x;
  }
  old+=(tx-old)*(1-Math.exp(-12/FPS));
  tr.draw(out,c.renderTime(now));
  assert(out.x<=tx+1e-7); // never extrapolate beyond received snapshots
  if(now>1800) for(const [j,pos] of [old,out.x].entries()) traces[j].push((pos-last[j])*FPS);
  last=[old,out.x];
 }
 function describe(v){
  const a=v.slice().sort((x,y)=>x-y),q=p=>Math.round(a[Math.floor(a.length*p)]);
  return {p10:q(.1),p90:q(.9),nearStopPct:Math.round(1000*v.filter(x=>x<25).length/v.length)/10,
    worstJump:Math.round(Math.max(...v)/FPS*100)/100};
 }
 const before=describe(traces[0]),after=describe(traces[1]);console.log(label,{before,after});
 assert(after.p90-after.p10<before.p90-before.p10);
 assert(after.worstJump<before.worstJump);
}
const tr=new RemoteTrack(),out={x:0,y:0};
tr.add(100,1,5); tr.add(150,11,5);tr.draw(out,125);assert.equal(out.x,6);
tr.add(200,1000,9,true);tr.draw(out,175);assert.equal(out.x,1000);
tr.add(3000,1005,9);tr.draw(out,2000);assert.equal(out.x,1005);
const a=new ActionLedger();const first=a.begin("attack",100,450);assert.equal(first,1);
assert.equal(a.begin("attack",120,450),undefined);assert.equal(a.confirm(1,"cast"),undefined);
assert.equal(a.confirm(1,"attack"),100);assert.equal(a.confirm(1,"attack"),undefined);
assert.equal(a.begin("attack",555,450),2);a.reset();assert.equal(a.confirm(2,"attack"),undefined);
const c=new ServerTimeline();c.roundTrip(320);c.observe(1e6,1e3);
const estimate=c.serverNow(1020);assert(estimate>=1e6);
c.observe(1e6-500,1100);assert(c.serverNow(1100)>=estimate);
c.reset();assert.equal(c.serverNow(100),-Infinity);
console.log("PASS remote no-extrapolation/cuts/session reset; tagged action cooldown/ack; monotonic clock");
// A smooth but increasingly late opponent is not a win. Measure reversal after
// the first NEW authoritative coordinate actually travelling in the other direction.
for (const [block,period] of [[0,1],[320,850],[550,1400]]) {
 const c=new ServerTimeline(),tr=new RemoteTrack(),o={x:0,y:0}, src=[];
 let tail=0,x=0;
 for(let t=0;t<18_000;t+=50){let sign=Math.floor(t/1550)%2?-1:1;
   x+=sign*speed*.05;let due=t+160+(block ? Math.max(0,block-t%period):0);
   src.push({t,sign,x,due:tail=Math.max(tail,due)});
 }
 let i=0,netDir=1,visualDir=1,prior=0;const edges=[];
 for(let k=0;k<18*30;k++){const now=k*1000/30;
   while(i<src.length&&src[i].due<=now){const p=src[i++];c.observe(p.t,p.due);tr.add(p.t,p.x,0);
    if(p.sign!==netDir){netDir=p.sign;edges.push({dir:netDir,at:p.due,lag:null});}}
   tr.draw(o,c.renderTime(now));const v=(o.x-prior)*30;prior=o.x;
   if(Math.abs(v)>16 && Math.sign(v)!==visualDir){visualDir=Math.sign(v);
    const e=edges.findLast(e=>e.dir===visualDir&&e.lag===null);if(e)e.lag=now-e.at;}
 }
 const seen=edges.filter(e=>e.at<17000);const lags=seen.map(e=>e.lag);
 assert(lags.every(n=>n!==null), "missed an entire direction change");
 lags.sort((a,b)=>a-b);const p50=Math.round(lags[Math.floor(lags.length/2)]),max=Math.round(lags.at(-1));
 console.log("reversal after arrival",{block,p50,max});
 assert(p50<210 && max<440,"presentation timeline accumulated excessive source-time debt");
}
