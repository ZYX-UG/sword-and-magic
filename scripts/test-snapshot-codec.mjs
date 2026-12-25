import assert from "node:assert/strict";
import { deltaBetween, NEED_FULL, SnapshotReceiver } from "../src/shared/snapshot-wire.ts";
const wire = x=>JSON.parse(JSON.stringify(x));
const g="test-generation", full=(s,seq,gen=g)=>wire({...s,v:1,g:gen,seq});
let seed=6317; const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
const s={t:"s",now:5000,players:[{name:"A",x:1,q:1,mt:3000}],enemies:[],projectiles:[],flags:{vines:false}};
let before=wire(s), seq=1;
const r=new SnapshotReceiver();
assert.deepEqual(r.read(full(s,seq)),before);
for(let i=0;i<2600;i++) {
  s.now+=50;
  s.players[0].x+=rnd(3)-1; s.players[0].w=rnd(2)?null:"sword";
  if (rnd(8)<3) delete s.players[0].q; else s.players[0].q=i;
  if (rnd(6)<3) s.players[0].mt=undefined; else s.players[0].mt=s.now-50;
  if (i%23===0) s.flags.vines=!s.flags.vines;
  const tab=i%2?s.projectiles:s.enemies;
  if(tab.length<8 && rnd(3)) tab.push({id:i,kind:"orb",x:20,y:10,hp:19});
  if(tab.length) {tab[rnd(tab.length)].hp=rnd(20);if(rnd(4)===0)tab.splice(rnd(tab.length),1);if(rnd(5)===0)tab.reverse();}
  if (i%7===0) s.warnings=[{id:i,hitAt:s.now+1000,enemy:"boss#1"}];
  if (i%7===5) s.warnings=[]; if(i%7===6) delete s.warnings;
  const d=wire(deltaBetween(before,s,g,seq,++seq)), got=r.read(d);
  assert.deepEqual(got,wire(s)); assert.equal(r.read(d),undefined);
  assert.throws(()=>{got.players[0].x=999;},TypeError);
  before=wire(s);
}
const d=wire(deltaBetween(before,{...before,now:450000},g,seq+2,seq+3));
assert.equal(r.read(d),NEED_FULL);assert.equal(r.read(d),undefined);
assert.deepEqual(r.read(wire(s)),wire(s)); // authority's full-response fallback
assert.deepEqual(r.read(full(s,1,"after-wake")),wire(s));
assert.equal(r.read({...d,g:"after-wake",base:1,seq:2,rows:{players:{set:[["ghost",{x:2}]]}}}),NEED_FULL);
console.log("PASS 2600 canonical reconstructions: order, sparse fields/removals, full/absent/empty warnings, clocks, duplicate, gap, epoch, immutable render view");

// Force a boundary unreachable on ordinary uptime without waiting millions of years.
const { build }=await import("esbuild");
const obj=(await build({entryPoints:["src/server/snapshot-stream.ts"],bundle:true,write:false,format:"esm"})).outputFiles[0].contents;
const { SnapshotStream }=await import("data:text/javascript;base64,"+Buffer.from(obj).toString("base64"));
const stream=new SnapshotStream(), messages=[], peer={send(raw){messages.push(JSON.parse(raw))}};
stream.initial(peer,s,true);stream.changed(s,[{ws:peer,delta:true}],9000);const oldGen=messages.at(-1).g;
stream.seq=Number.MAX_SAFE_INTEGER;
stream.changed({...s,now:s.now+50},[{ws:peer,delta:true}],9000);
assert.equal(messages.at(-1).t,"s");assert.equal(messages.at(-1).seq,1);assert.notEqual(messages.at(-1).g,oldGen);
stream.changed({...s,now:s.now+100},[{ws:peer,delta:true}],9000);assert.equal(messages.at(-1).base,1);
console.log("PASS safe-integer rollover begins a new generation with a full frame");
