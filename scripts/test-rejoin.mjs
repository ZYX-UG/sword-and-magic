// Never connects to a public endpoint: both "origins" route through local workerd dispatch.
// Real WebSocket upgrades, the checked-in Pages bridge, one SQLite world, clean restart.
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions as options } from "miniflare";
const root=await mkdtemp(join(tmpdir(),"sword-rejoin-")), worker="world-local", world={name:"world"};
const bundled=async path=>(await build({entryPoints:[path],bundle:true,format:"esm",external:["cloudflare:workers"],write:false})).outputFiles[0].text;
const code=await bundled("src/server/index.ts"), pages=await readFile("ops/pages-alternate/_worker.js","utf8");
const map=await import("data:text/javascript;base64,"+Buffer.from(await bundled("src/shared/map.ts")).toString("base64"));
const direct="https://primary.test", alternate="https://"+JSON.parse(await readFile("ops/pages-alternate/wrangler.jsonc","utf8")).env.production.vars.PUBLIC_HOST;
const peers=[], sockets=[];let mf,db;
async function boot(){
  const shared={modules:true,compatibilityDate:"2026-12-01"};
  mf=new Miniflare({...options({host:"127.0.0.1",port:0,cf:false,durableObjectsPersist:root,workers:[
    {...shared,name:"alternate",script:pages,routes:[new URL(alternate).host+"/*"],bindings:{PUBLIC_HOST:new URL(alternate).host},serviceBindings:{GAME:worker}},
    {...shared,name:worker,script:code,routes:["primary.test/*"],bindings:{ADMIN_TOKEN:"local-rejoin-fixture"},durableObjects:{WORLD:{className:"World",useSQLite:true}}}
  ]}),resourcePersistencePath:root,unsafeInspectDurableObjects:true});
  assert.equal((await mf.ready).hostname,"127.0.0.1");
  db=await mf.unsafeGetDurableObjectStorage(worker,"World",world);
}
const api=(host,path,body,cookie)=>mf.dispatchFetch(host+"/api/"+path,{method:body?"POST":"GET",headers:{origin:host,...(body?{"content-type":"application/json"}:{}),...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined});
async function auth(host,user,mode){
  const r=await api(host,mode,{username:user,password:"fixture-rejoin"});assert.equal(r.status,200);
  return r.headers.get("set-cookie").split(";")[0];
}
async function until(p,fn,timeout=5000){
  const end=Date.now()+timeout;
  do{const m=p.events.find(fn);if(m)return m;await sleep(15);}while(Date.now()<end);
  throw Error(p.name+" waiting "+fn+" recent "+JSON.stringify(p.events.filter(m=>m.t!=="s").slice(-4)).slice(0,1200));
}
async function open(p,host=p.host,cookie=p.cookie){
  const r=await mf.dispatchFetch(host+"/ws",{headers:{upgrade:"websocket",origin:host,cookie}});
  assert.equal(r.status,101);
  p.host=host;p.cookie=cookie;p.ws=r.webSocket;sockets.push(p.ws);
  const events=p.events=[];p.ws.addEventListener("message",e=>events.push(JSON.parse(e.data)));p.ws.accept();
  await until(p,m=>m.t==="welcome");await until(p,m=>m.t==="s");
  return await until(p,m=>m.t==="sync");
}
const send=(p,msg)=>p.ws.send(JSON.stringify(msg));
const clear=(...ps)=>ps.forEach(p=>{p.events.length=0});
const state=async p=>JSON.parse((await db.exec("SELECT data FROM players WHERE username=?",p.name))[0].data);
const savedParty=async()=>{const [r]=await db.exec("SELECT value FROM meta WHERE key='partyRejoin'");return r?JSON.parse(r.value):[]};
const waitParty=(p,pred)=>until(p,m=>m.t==="party"&&m.party&&pred(m.party));
const pass=s=>console.log("PASS",s);
const online=n=>g=>g.members.filter(it=>it.online).length===n;

async function rosterFaults(){
 const local=async n=>{const p={host:direct,name:"Roster"+n,cookie:await auth(direct,"Roster"+n,"register")};await open(p);return p};
 const ps=[];for(const n of ["One","Two","Three","Four"])ps.push(await local(n));const [a,b,c,d]=ps;
 const invite=async p=>{clear(a,p);send(a,{t:"party",action:"invite",target:p.name});await until(p,m=>m.t==="partyInvite");};
 const accept=p=>send(p,{t:"party",action:"accept"});
 const fault=()=>db.exec("CREATE TRIGGER local_roster_failure BEFORE UPDATE ON meta WHEN OLD.key='partyRejoin' BEGIN SELECT RAISE(ABORT,'local party fault'); END");
 const recover=()=>db.exec("DROP TRIGGER local_roster_failure");
 for(const [i,p] of [b,c].entries()){await invite(p);accept(p);await waitParty(a,g=>g.members.length===i+2)}
 const id=(await savedParty())[0].id;
 await invite(d);await fault();accept(d);await until(d,m=>m.t==="toast"&&m.msg.includes("尚未加入"));
 assert(!d.events.some(m=>m.t==="party"&&m.party?.id===id));assert.equal((await savedParty())[0].seats.length,3);
 clear(a,b,c,d);send(b,{t:"party",action:"leave"});await until(b,m=>m.t==="toast"&&m.msg.includes("仍在原队"));
 assert(!b.events.some(m=>m.t==="party"&&m.party===null));assert(!a.events.some(m=>m.t==="party"&&!m.party?.members.some(x=>x.name===b.name)));
 send(a,{t:"chat",partyId:id,text:"/p member-check"});for(const p of [a,b,c])await until(p,m=>m.channel==="party"&&m.text==="member-check");
 assert(!d.events.some(m=>m.text==="member-check"));
 // Do not cancel a good old stream on a replacement whose new lease could not be committed.
 const newer=await auth(alternate,b.name,"login"),r=await mf.dispatchFetch(alternate+"/ws",{headers:{origin:alternate,upgrade:"websocket",cookie:newer}});
 assert.equal(r.status,503);await r.text();clear(a,b);send(b,{t:"chat",partyId:id,text:"/p original-still-live"});await until(a,m=>m.text==="original-still-live");
 await recover();accept(d);await waitParty(d,g=>g.id===id&&g.members.length===4);
 clear(a,b);send(b,{t:"party",action:"leave"});await until(b,m=>m.t==="party"&&m.party===null);await waitParty(a,g=>!g.members.some(x=>x.name===b.name));
 await mf.dispose();await boot();assert.equal((await open(b)).party,null);
 for(const p of [a,c,d])assert.equal((await open(p)).party.id,id);
 pass("failed roster changes never announce a different private audience; retry, takeover and cold leave remain consistent");
 clear(a,c,d);c.ws.close(1001);await waitParty(a,g=>g.members.some(x=>x.name===c.name&&!x.online));
 await fault();
 assert.equal((await api(c.host,"logout",{},c.cookie)).status,200);assert.equal((await api(c.host,"me",undefined,c.cookie)).status,401);
 const reset=await mf.dispatchFetch(direct+"/api/admin/reset-password",{method:"POST",headers:{origin:direct,"content-type":"application/json",authorization:"Bearer local-rejoin-fixture"},body:JSON.stringify({username:d.name,newPassword:"fixture-rejoin"})});
 assert.equal(reset.status,200);assert.equal((await api(d.host,"me",undefined,d.cookie)).status,401);
 await waitParty(a,g=>g.members.every(x=>x.name===a.name));
 // Force the exact stale durable list to survive across a runtime restart.
 assert.equal((await savedParty())[0].seats.length,3);await mf.dispose();await boot();
 for(const p of [c,d])assert.equal((await open(p,alternate,await auth(alternate,p.name,"login"))).party,null);
 await recover();assert.equal((await open(a)).party.members.length,1);
 pass("successful logout of an offline seat and password reset of a live one cannot resurrect revoked party access after a cold start with failed metadata cleanup");
}

try {
 await boot();
 if(process.argv.includes("--roster-fault")) await rosterFaults();
 else {
 const safe=[];for(let y=0;y<map.MAP_H;y++)for(let x=0;x<map.MAP_W;x++){
   const px=(x+.5)*map.TILE,py=(y+.5)*map.TILE;
   if(!map.inVillage(px,py)&&!map.inArena(px,py)&&map.canStand(px,py,9,{})&&
       Math.min(...map.ENEMY_SPAWNS.map(e=>Math.hypot(px-(e.tx+.5)*map.TILE,py-(e.ty+.5)*map.TILE)))>365)safe.push({x:px,y:py});
 }
 assert(safe.length);
 for(let i=0;i<5;i++){
   const host=i%2?alternate:direct,name="JoinCase"+i,p={host,name,cookie:await auth(host,name,"register")};peers.push(p);
   const d=await state(p);Object.assign(d,safe[0]);
   if(i===4){d.x=(18+.5)*map.TILE;d.y=(21+.5)*map.TILE;d.inventory.find(it=>it.uid===d.equipped.weapon).affixes=[{k:"atk",v:4000}];}
   d.inventory.find(it=>it.uid===d.equipped.armor).affixes=[{k:"hp",v:4000}];
   const spell={uid:"local-nova-"+i,itemId:"frost_nova"};d.inventory.push(spell);d.equipped.spell=spell.uid;
   await db.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(d),name);await open(p);
 }
 const [a,b,c,d,e]=peers;
 for(const [i,p] of [b,c,d,e].entries()){
   send(a,{t:"party",action:"invite",target:p.name});await until(p,m=>m.t==="partyInvite");
   send(p,{t:"party",action:"accept"});await waitParty(a,online(i+2));
 }
 const group=(await waitParty(a,online(5))).party;assert.equal(new Set(group.members.map(x=>x.name)).size,5);
 // Run the ordinary trade + duel handshakes; confirmed gold must not move at a takeover.
 send(a,{t:"trade",action:"request",target:b.name});await until(b,m=>m.t==="tradeRequest");send(b,{t:"trade",action:"accept"});await until(a,m=>m.t==="trade"&&m.trade);
 send(a,{t:"trade",action:"offer",gold:7,items:[]});await until(b,m=>m.trade?.theirGold===7);send(a,{t:"trade",action:"confirm"});await until(b,m=>m.trade?.theirConfirm);
 send(b,{t:"duel",action:"request",target:a.name});await until(a,m=>m.t==="duelInvite");send(a,{t:"duel",action:"accept"});await until(b,m=>m.kind==="duelStart");
 send(b,{t:"attack",aim:0});await until(a,m=>m.kind==="hit"&&m.target===a.name);
 send(a,{t:"cast",aim:0});await until(a,m=>m.kind==="novaSpell"&&m.user===a.name);
 const borrowed=await auth(alternate,a.name,"login"), originalCookie=a.cookie;
 const old=a.ws;clear(b,c,d,e);
 const switched=await open(a,alternate,borrowed);
 assert(switched.hp < switched.stats.maxHp);assert(switched.mp<switched.stats.maxMp);assert.equal(switched.party.id,group.id);
 await until(b,m=>m.t==="trade"&&m.trade===null);await until(b,m=>m.msg?.includes("决斗中止"));assert.equal((await state(a)).gold,30);
 // A late close or logout from the replaced cookie cannot remove the new connection or its seat.
 try{old.close(1000)}catch{};assert.equal((await api(direct,"logout",{},originalCookie)).status,200);
 clear(a,b);send(a,{t:"cast",aim:0});send(b,{t:"trade",action:"confirm"});await sleep(110);
 assert(!a.events.some(m=>m.kind==="novaSpell"&&m.user===a.name));
 assert.equal((await state(a)).arenaWins,0);assert.equal((await state(b)).arenaWins,0);
 pass("cross-entry takeover retains HP/MP/cooldown/one seat; old consent, late close, old cookie and second confirm cannot grant a trade or Elo");
 // A real transport close, not a logout: held in the party but absent from gameplay.
 clear(b,c,d,e);a.ws.close(1001,"switch network");
 const held=(await waitParty(b,g=>g.members.some(m=>m.name===a.name&&!m.online&&m.rejoinUntil))).party;
 assert.equal(held.leader,b.name);assert.equal(held.members.length,5);const deadline=held.members.find(m=>m.name===a.name).rejoinUntil;
 assert(deadline>Date.now()+25000&&deadline<=Date.now()+30000);
 await until(b,m=>m.t==="s"&&!m.players.some(x=>x.name===a.name));
 const offline=await state(a),before=await state(e);
 clear(e);send(e,{t:"attack",aim:0});await until(e,m=>m.kind==="death"&&m.etype==="troll");
 const after=await state(a);assert.equal(after.gold,offline.gold);assert.deepEqual(after.inventory,offline.inventory);
 assert((await state(e)).gold>before.gold);
 // In the same process, reconnect after measurable delay. Offline time does not regenerate resources.
 await sleep(700);const resumed=await open(a);
 assert.equal(resumed.hp,Math.round(offline.combat.hp));assert.equal(resumed.mp,Math.round(offline.combat.mp));
 assert.equal(resumed.party.id,group.id);assert.equal(resumed.party.leader,b.name);assert.equal(resumed.party.members.length,5);
 clear(a);send(a,{t:"cast",aim:0});await sleep(100);assert(!a.events.some(m=>m.kind==="novaSpell"&&m.user===a.name));
 pass("30s hold is offline (no avatar or fresh elite rewards), leader transfers; exact close-time vitals and same party on reconnect");
 // Separate test-world forces actual hibernation in a settled party. This group is in active PvE.
 clear(...peers);send(b,{t:"chat",partyId:group.id,text:"/p before-restart"});for(const p of peers)await until(p,m=>m.channel==="party"&&m.text==="before-restart");
 clear(...peers);a.ws.close(1001);await waitParty(b,g=>g.members.some(m=>m.name===a.name&&!m.online));
 const aSaved=await state(a);assert((await savedParty())[0].seats.some(s=>s.name===a.name));
 // Restart from the same SQLite while everyone else also loses their transport.
 await mf.dispose();await boot();const restart=await open(a);assert.equal(restart.party.id,group.id);assert.equal(restart.hp,Math.round(aSaved.combat.hp));assert.equal(restart.mp,Math.round(aSaved.combat.mp));
 for(const p of [b,c,d,e])await open(p);
 clear(a,b,c,e);d.ws.close(1001);await waitParty(b,g=>g.members.some(m=>m.name===d.name&&!m.online));
 assert.equal((await api(d.host,"logout",{},d.cookie)).status,200);
 await waitParty(b,g=>g.members.length===4&&!g.members.some(m=>m.name===d.name));
 clear(a,b,e);send(c,{t:"party",action:"leave"});await waitParty(b,g=>g.members.length===3&&!g.members.some(m=>m.name===c.name));
 pass("cold reconstruction, genuine drop plus runtime restart, explicit logout while disconnected and ordinary party leave all honor the original seat");
 // All remaining seats expire on the original single DO alarm. No browser or health poll drives cleanup.
 for(const p of [a,b,c,e])try{p.ws.close(1001)}catch{};await sleep(300);
 assert((await savedParty())[0].seats.length===3);
 const late=(await savedParty())[0].seats.reduce((t,h)=>Math.max(t,h.until),0);
 await sleep(Math.max(0,late-Date.now())+1000);
 assert.deepEqual(await savedParty(),[]);const back=await open(a);assert.equal(back.party,null);
 assert.equal(back.hp,Math.round(aSaved.combat.hp));assert(back.mp<back.stats.maxMp);
 pass("zero-player deadline cleans all reservations automatically; a late login is alone, not newly healed");
 // Lethal hit -> immediate cross-origin reconnect is still down; only the normal
 // server respawn deadline permits a checkpoint heal. Disconnect is not a match result.
 const target=await state(e);Object.assign(target,safe[0]);
 target.inventory.find(it=>it.uid===target.equipped.weapon).affixes=[{k:"atk",v:10000}];
 await db.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(target),e.name);await open(e);
 clear(a,e);send(e,{t:"duel",action:"request",target:a.name});await until(a,m=>m.t==="duelInvite");
 send(a,{t:"duel",action:"accept"});await until(e,m=>m.kind==="duelStart");
 send(e,{t:"attack",aim:0});await until(a,m=>m.kind==="death"&&m.who===a.name);
 a.ws.close(1001);await sleep(100);const down=await open(a);
 assert.equal(down.hp,0);assert((await until(a,m=>m.t==="s")).players.find(it=>it.name===a.name).dead);
 const ranked=await state(e),loss=await state(a);
 assert.equal(ranked.arenaWins,1);assert.equal(loss.arenaLosses,1);
 a.ws.close(1001);await sleep(2300);
 const healed=await open(a);assert.equal(healed.hp,healed.stats.maxHp);
 const body=(await until(a,m=>m.t==="s")).players.find(it=>it.name===a.name);
 assert(!body.dead);assert.equal(body.x,loss.checkpoint.x);assert.equal((await state(e)).arenaWins,1);
 pass("confirmed death survives reconnect, one normal timed checkpoint respawn, no duplicate Elo");
 }
} finally{for(const s of sockets)try{s.close(1000)}catch{};if(mf)await mf.dispose();await rm(root,{recursive:true,force:true});}
