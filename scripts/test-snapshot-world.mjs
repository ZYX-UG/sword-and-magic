// Local workerd only. Compare concurrently emitted bytes, not two stochastic worlds.
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import WebSocket from "ws";
import {NEED_FULL, SnapshotReceiver} from "../src/shared/snapshot-wire.ts";
const worker="snapshot-test", world={name:"world"};
const script=(await build({entryPoints:["src/server/index.ts"],bundle:true,format:"esm",write:false,external:["cloudflare:workers"]})).outputFiles[0].text;
const mf=new Miniflare({...convertV4MiniflareOptions({name:worker,script,modules:true,host:"127.0.0.1",port:0,cf:false,compatibilityDate:"2026-12-01",durableObjects:{WORLD:{className:"World",useSQLite:true}}}),unsafeInspectDurableObjects:true});
const peers=[]; let base;
const wait=async(predicate,msg,ms=5000)=>{const end=Date.now()+ms;do{if(predicate())return;await sleep(20)}while(Date.now()<end);throw Error("timed out: "+msg)};
const tx=(p,m)=>p.ws.send(JSON.stringify(m));
async function connect(p) {
  const decode=new SnapshotReceiver(); p.frames=[];p.events=[];p.repair=0;p.skip=false;p.first=[];
  const url=base.replace("http:","ws:")+"/ws"+(p.modern?"?snap=1":"");
  p.ws=new WebSocket(url,{headers:{Origin:base,Cookie:p.cookie}});p.ws.on("error",()=>{});
  p.ws.on("message",bytes=>{
    const m=JSON.parse(bytes);p.events.push(m);if(p.first.length<12)p.first.push(m.t);
    if(m.t!=="s" && m.t!=="sd")return;
    if(p.skip && m.t==="sd"){p.skip=false;return;}
    const s=decode.read(m);
    if(s===NEED_FULL){p.repair++;tx(p,{t:"snapshotFull"});return;}
    if(s)p.frames.push({s,n:bytes.length,t:m.t,g:m.g,seq:m.seq});
  });
  await wait(()=>p.frames.length,"initial snapshot");
  assert.equal(p.frames[0].t,"s");assert.equal(!!p.frames[0].g,p.modern);
}
function compare(label,start,end) {
  const a=peers[0].frames.filter(f=>f.s.now>=start&&f.s.now<=end);
  assert(a.length>=8,label);
  const sums=[];
  for(const p of peers) {
    const b=p.frames.filter(f=>f.s.now>=start&&f.s.now<=end);
    assert.equal(b.length,a.length,"one send for each changed world in every mode");
    for(let i=0;i<a.length;i++)assert.deepEqual(b[i].s,a[i].s);
    sums.push(b.reduce((n,x)=>n+x.n,0));
    if(p.modern)assert(b.some(x=>x.t==="sd"));
    assert.equal(p.repair,0);
  }
  assert(sums[1]<sums[0]*.45);
  console.log("PASS",label,JSON.stringify({framesPerPeer:a.length,legacyBytes:sums[0],modernBytes:sums[1],savingPct:+(100*(1-sums[1]/sums[0])).toFixed(1)}));
}
try {
  base=(await mf.ready).origin;assert.equal(new URL(base).hostname,"127.0.0.1");
  for(let i=0;i<5;i++){
    const name="SnapQA"+i;const r=await fetch(base+"/api/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({username:name,password:"local-world-only"})});assert.equal(r.status,200);
    peers.push({name,cookie:r.headers.get("set-cookie").split(";")[0],modern:i%2===1||i===4});
  }
  for(const p of peers)await connect(p);
  // Events stay outside the snapshot codec and maintain their own identities.
  tx(peers[0],{t:"chat",text:"all five"});await wait(()=>peers.every(p=>p.events.some(m=>m.text==="all five")),"chat across protocols");
  await sleep(300);
  let start=Date.now();tx(peers[1],{t:"input",q:1,keys:{right:true},aim:0});await sleep(1150);
  tx(peers[1],{t:"input",q:2,keys:{left:true},aim:3.1});await sleep(850);tx(peers[1],{t:"input",q:3,keys:{},aim:3.1});await sleep(150);
  compare("one moving, four observers",start,Date.now());
  start=Date.now();
  for(const [i,p] of peers.entries()){tx(p,{t:"input",q:4,keys:{[i%2?"left":"right"]:true},aim:i});tx(p,{t:"attack",aim:i});}
  await sleep(950);
  for(const [i,p] of peers.entries())tx(p,{t:"input",q:5,keys:{[i%2?"right":"left"]:true},aim:i});
  await sleep(750);for(const p of peers)tx(p,{t:"input",q:6,keys:{},aim:0});
  await sleep(150);compare("all five moving + attack FX",start,Date.now());
  assert(peers.every(p=>p.events.some(m=>m.t==="fx"&&m.kind==="swing")));
  const trouble=peers[1];trouble.skip=true;
  tx(peers[3],{t:"input",keys:{right:true},q:7,aim:0});await wait(()=>trouble.repair===1&&trouble.frames.at(-1)?.g===undefined,"one loss -> plain full recovery");
  await sleep(230);tx(peers[3],{t:"input",keys:{},q:8,aim:0});await sleep(150);
  assert.equal(trouble.repair,1);assert.deepEqual(trouble.frames.at(-1).s,peers[0].frames.at(-1).s);
  trouble.ws.terminate();await wait(()=>peers[3].frames.at(-1).s.players.every(p=>p.name!==trouble.name),"departure removed from delta peer");
  assert.deepEqual(peers[3].frames.at(-1).s,peers[0].frames.at(-1).s);
  await connect(trouble);assert.equal(trouble.repair,0);
  await wait(()=>peers[3].frames.at(-1).s.players.filter(p=>p.name===trouble.name).length===1,"rejoined avatar restored exactly once");
  const parkedFallback=peers[4];
  parkedFallback.skip=true;tx(peers[3],{t:"input",keys:{left:true},q:9,aim:0});
  await wait(()=>parkedFallback.repair===1 && !parkedFallback.frames.at(-1)?.g,"second peer falls back before hibernation");
  tx(peers[3],{t:"input",keys:{},q:10,aim:0});
  await sleep(11_000);for(const p of peers)p.frames.length=0;
  for(const p of peers)tx(p,{t:"ping"});await wait(()=>peers.every(p=>p.events.some(m=>m.t==="pong")),"heartbeat");
  await sleep(350);assert(peers.every(p=>p.frames.length===0));
  await mf.unsafeEvictDurableObject(worker,"World",{...world,webSockets:"hibernate"});
  tx(peers[0],{t:"input",keys:{right:true},aim:0});await wait(()=>peers.every(p=>p.frames.length>=3),"wake full then changes");
  for(const p of peers){assert.equal(p.frames[0].t,"s");if(p.modern && p!==parkedFallback){assert(p.frames[0].g);assert(p.frames.some(f=>f.t==="sd"))}else assert(p.frames.every(f=>f.t==="s"&&!f.g));assert.equal(p.repair,p===parkedFallback?1:0);}
  console.log("PASS: shared world, initial full, legacy FX, dropped baseline/recovery, reconnect, parked heartbeat zero snapshots, hibernation first full without resync");
} finally {for(const p of peers)p.ws?.terminate();await mf.dispose();}
