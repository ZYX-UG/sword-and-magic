import { SnapshotReceiver, NEED_FULL } from "../src/shared/snapshot-wire.ts";
// No external endpoint: this test owns the entire temporary local world and accounts.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";
const script=(await build({entryPoints:["src/server/index.ts"],bundle:true,format:"esm",target:"es2022",external:["cloudflare:workers"],write:false})).outputFiles[0].text;
const name="combat-local", mf=new Miniflare({...convertV4MiniflareOptions({name,modules:true,script,compatibilityDate:"2026-12-01",host:"127.0.0.1",port:0,cf:false,durableObjects:{WORLD:{className:"World",useSQLite:true}}}),unsafeInspectDurableObjects:true});
const peers=[];
try {
const base=(await mf.ready).origin;assert.equal(new URL(base).hostname,"127.0.0.1");
async function register(username){
 const r=await fetch(base+"/api/register",{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({username,password:"local-check-1"})});
 assert.equal(r.status,200);return {username,cookie:r.headers.get("set-cookie").split(";")[0],events:[]};
}
async function until(p,fn,ms=5000){for(const end=Date.now()+ms;Date.now()<end;){const m=p.events.find(fn);if(m)return m;await sleep(8)} throw Error("Missing: "+fn)}
async function connect(p){p.events=[];const delta=process.argv.includes("--delta")&&p!==b, receiver=new SnapshotReceiver();p.ws=new WebSocket(base.replace("http:","ws:")+(delta?"/ws?snap=1":"/ws"),{headers:{Cookie:p.cookie,Origin:base}});
 p.ws.on("message",raw=>{
  const m=JSON.parse(raw);
  if(m.t==="sd"){
   p.sawDelta=true;
   if(m.rows?.warnings===null || m.rows?.warnings?.drop?.length) p.sawWarningRemoval=true;
  }
  if(m.t==="s"||m.t==="sd"){const f=receiver.read(m);assert.notEqual(f,NEED_FULL);if(f)p.events.push(f);}
  else p.events.push(m);
 });p.ws.on("error",()=>{});await until(p,m=>m.t==="s");}
const a=await register("LocalA"), b=await register("LocalB"), c=await register("LocalC");
peers.push(a,b,c);
const sql=await mf.unsafeGetDurableObjectStorage(name,"World",{name:"world"});
const row=(await sql.exec("select data from players where username=?",a.username))[0];
const d=JSON.parse(row.data);d.x=42*32+16;d.y=12*32+16;
d.inventory.push({uid:"local-fire",itemId:"fireball"});d.equipped.spell="local-fire";
await sql.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(d),a.username);
await connect(b);await connect(a);assert.equal((await until(a,m=>m.t==="welcome")).combatTiming,1);
const s=m=>a.ws.send(JSON.stringify(m));
s({t:"attack",aid:1,aim:0});s({t:"attack",aid:2,aim:0});s({t:"cast",aid:3,aim:0});s({t:"cast",aid:4,aim:0});
for(const p of [a,b]){
 const swing=await until(p,m=>m.kind==="swing"&&m.aid===1);assert(Number.isFinite(swing.at));
 assert.equal((await until(p,m=>m.kind==="cast"&&m.aid===3)).user,a.username);
}
await sleep(200);for(const p of [a,b]) {
 assert.equal(p.events.filter(m=>(m.kind==="swing"||m.kind==="cast")&&m.aid===1).length,1);
 assert.equal(p.events.filter(m=>(m.kind==="swing"||m.kind==="cast")&&m.aid===3).length,1);
 assert.equal(p.events.filter(m=>m.aid===2||m.aid===4).length,0);
}
b.ws.send(JSON.stringify({t:"attack",aim:0}));assert(!("aid" in await until(b,m=>m.kind==="swing"&&m.user===b.username)));
console.log("PASS real authenticated two-peer actions: success echoed once, cooldown rejects have no extra packet, old input compatible");
const warn=await until(a,m=>m.kind==="telegraph",9500);
assert.equal(warn.hitAt-warn.startAt,warn.dur);assert(warn.dur>500);
await sleep(170);await connect(c);
const initial=c.events.find(m=>m.t==="s"), live=initial.warnings?.find(t=>t.id===warn.id);
assert(live && live.hitAt===warn.hitAt && initial.now>warn.startAt+100 && initial.now<live.hitAt);
const burst=await until(c,m=>m.kind==="telegraphBurst"&&m.id===warn.id);
assert(burst.at>=live.hitAt&&burst.at-live.hitAt<200);
await until(c,m=>m.t==="s"&&m.now>=burst.at&&!(m.warnings||[]).some(t=>t.id===warn.id));
if (process.argv.includes("--delta")) assert(a.sawDelta && c.sawDelta && !b.sawDelta && c.sawWarningRemoval);
console.log("PASS late join sees existing boss warning; remaining time",Math.round(live.hitAt-initial.now),"ms, not full",warn.dur,"ms; authoritative burst lateness",burst.at-live.hitAt,"ms; removal converged");
} finally {for(const p of peers) p.ws?.terminate(); await mf.dispose();}
