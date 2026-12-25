// Actual HTTP/WS game protocol + a disposable local workerd/SQLite. No remote URL,
// admin endpoint or production fault-injection hook. Expected storage errors are intentional.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions as options } from "miniflare";
import WebSocket from "ws";
const root = await mkdtemp(join(tmpdir(),"sword-economy-")), name = "local-economy", peers=[];
const script=(await build({entryPoints:["src/server/index.ts"],bundle:true,format:"esm",external:["cloudflare:workers"],write:false})).outputFiles[0].text;
let mf, base, sql;
async function start() {
  mf=new Miniflare({...options({name,modules:true,script,compatibilityDate:"2026-12-01",host:"127.0.0.1",port:0,cf:false,
    bindings:{ADMIN_TOKEN:"local-fixture-only"},durableObjectsPersist:root,durableObjects:{WORLD:{className:"World",useSQLite:true}}}),
    unsafeInspectDurableObjects:true,resourcePersistencePath:root});
  base=(await mf.ready).origin; assert.equal(new URL(base).hostname,"127.0.0.1");
}
async function api(path, body, headers={}) {
  return fetch(base+"/api/"+path,{method:body?"POST":"GET",headers:{"content-type":"application/json",...headers},
    body:body?JSON.stringify(body):undefined,redirect:"error"});
}
async function credentials(user,action="register") {
  const r=await api(action,{username:user,password:"local-fixture-only"});assert.equal(r.status,200);
  return r.headers.get("set-cookie").split(";")[0];
}
async function until(p,pred) {
  const stop=Date.now()+4000; do {const found=p.events.find(pred);if(found)return found;await sleep(10);}while(Date.now()<stop);
  throw Error(p.user+" missing "+pred+" recent="+JSON.stringify(p.events.filter(x=>x.t!=="s").slice(-8)).slice(0,1500));
}
async function connect(p) {
  p.events=[];const u=new URL("/ws",base);u.protocol="ws:";
  p.ws=new WebSocket(u,{headers:{origin:base,cookie:p.cookie}});
  p.ws.on("error",()=>{}); const events=p.events;p.ws.on("message",v=>events.push(JSON.parse(v)));
  p.stream=(await until(p,m=>m.t==="welcome")).economyStream; assert.ok(p.stream);
  await until(p,m=>m.t==="sync"); await until(p,m=>m.t==="s");
}
const send=(p,msg)=>p.ws.send(JSON.stringify(msg));
const op=(p,seq)=>({stream:p.stream,seq});
const clear=(...ps)=>ps.forEach(p=>p.events.length=0);
const toast=(p,txt)=>until(p,m=>m.t==="toast"&&m.msg.includes(txt));
const state=async p=>JSON.parse((await sql.exec("SELECT data FROM players WHERE username=?",p.user))[0].data);
const count=async table=>(await sql.exec("SELECT count(*) AS n FROM "+table))[0].n;
const fault=async p=>sql.exec("CREATE TRIGGER local_fault BEFORE UPDATE ON players WHEN OLD.username='"+p.user+"' BEGIN SELECT RAISE(ABORT,'local test failure'); END");
const unfault=async()=>sql.exec("DROP TRIGGER local_fault");
const listing=async uid=>(await sql.exec("SELECT id,uid FROM market WHERE uid=?",uid))[0]?.id;
const pass=s=>console.log("PASS",s);
try {
  await start();
  for(const user of ["FixtureA","FixtureB","FixtureC"]) peers.push({user,cookie:await credentials(user)});
  const [a,b,c]=peers;
  const storage=()=>mf.unsafeGetDurableObjectStorage(name,"World",{name:"world"});sql=await storage();
  for(const p of peers){const d=await state(p);d.gold=500;await sql.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(d),p.user);await connect(p);}
  const weapon=(await state(a)).equipped.weapon, uid=(await state(a)).equipped.trinket;
  const grade=d=>d.inventory.find(i=>i.uid===weapon).plus||0;
  const enhance={t:"enhance",uid:weapon,op:op(a,1)};
  await fault(a);clear(a);send(a,enhance);await toast(a,"未生效");assert.equal(grade(await state(a)),0);
  assert(!a.events.some(m=>m.t==="sync"&&m.gold<500||m.msg?.includes("强化成功"))); await unfault();
  clear(a);send(a,enhance);send(a,enhance);await until(a,m=>m.t==="sync"&&m.gold===480);await sleep(100);
  assert.equal((await state(a)).gold,480);assert.equal(grade(await state(a)),1);
  send(a,{...enhance,op:op(a,2)});await until(a,m=>m.t==="sync"&&m.gold===445);
  send(a,{t:"enhance",uid:weapon});send(a,{t:"enhance",uid:weapon});await until(a,m=>m.t==="sync"&&m.gold===330);
  assert.equal(grade(await state(a)),4);
  pass("one failed enhancement, one retried command charged once, distinct clicks + two legacy clicks all charged at the original prices");
  const release={t:"equip",slot:"trinket",uid:null};send(a,release);await until(a,m=>m.t==="sync"&&!m.equipped.trinket);
  const sell={t:"market",action:"sell",uid,price:73,op:op(a,3)};
  await fault(a);clear(a);send(a,sell);await toast(a,"未生效");assert.equal(await count("market"),0);assert((await state(a)).inventory.some(i=>i.uid===uid));await unfault();
  clear(a);send(a,sell);await toast(a,"已上架");const id=await listing(uid);assert.ok(id);
  const cancel={t:"market",action:"cancel",id,op:op(a,4)};
  await fault(a);clear(a);send(a,cancel);await toast(a,"未生效");assert.equal(await listing(uid),id);assert(!(await state(a)).inventory.some(i=>i.uid===uid));await unfault();
  pass("listing and cancellation storage failures preserve exactly one owner");
  a.ws.close();await sleep(200);
  const buy={t:"market",action:"buy",id,op:op(b,1)};
  await fault(a);clear(b);send(b,buy);await toast(b,"未生效");assert.equal(await listing(uid),id);
  assert.equal(await count("market_sales"),0);assert.equal((await state(b)).gold,500);assert.equal((await state(a)).gold,330);
  assert(!b.events.some(m=>m.msg?.includes("购得")));await unfault();
  clear(b,c);send(b,buy);send(c,{t:"market",action:"buy",id,op:op(c,1)});
  await until(b,m=>m.t==="marketList"&&m.sales.some(s=>s.price===73));await sleep(100);
  const seller=await state(a), buyer1=await state(b),buyer2=await state(c);
  assert.equal(seller.gold,399);assert.equal(buyer1.gold+buyer2.gold,927);assert.equal(await count("market_sales"),1);
  assert.equal([seller,buyer1,buyer2].flatMap(d=>d.inventory).filter(i=>i.uid===uid).length,1);assert.equal(await count("market"),0);
  const fee=73-Math.floor(73*.95);assert.equal(seller.gold+buyer1.gold+buyer2.gold+fee,1330);
  pass("offline seller failure rolls back sale log + both balances; two simultaneous buyers make exactly one sale, one UID and fee 4");
  await connect(a);
  clear(a,b);send(a,{t:"trade",action:"request",target:b.user});await until(b,m=>m.t==="tradeRequest");
  send(b,{t:"trade",action:"accept"});const trade=(await until(b,m=>m.t==="trade"&&m.trade)).trade;
  const act=(action,revision,fields={})=>({t:"trade",action,tradeId:trade.id,revision,...fields});
  clear(a,b);send(a,act("offer",0,{items:[],gold:11}));await until(b,m=>m.trade?.revision===1);
  send(b,act("confirm",0));await toast(b,"报价已更新");
  clear(a,b);send(a,act("confirm",1));await until(b,m=>m.trade?.theirConfirm);
  const oldA=(await state(a)).gold, oldB=(await state(b)).gold;
  await fault(b);send(b,act("confirm",1));await toast(a,"未生效");await until(b,m=>m.trade?.revision===2&&!m.trade.myConfirm&&!m.trade.theirConfirm);
  assert.equal((await state(a)).gold,oldA);assert.equal((await state(b)).gold,oldB);assert(!a.events.some(m=>m.msg?.includes("交易完成")));
  await unfault();clear(a,b);send(a,act("confirm",2));send(b,act("confirm",2));send(b,act("confirm",2));await toast(b,"交易完成");
  assert.equal((await state(a)).gold,oldA-11);assert.equal((await state(b)).gold,oldB+11);
  pass("trade checks exact rendered revision, failed second save clears both confirmations, two fresh accepts settle once");
  const snapshots=await Promise.all(peers.map(state)), stale={...enhance,op:op(a,19)};
  await mf.dispose();await start();sql=await storage();
  for(const [i,p] of peers.entries()){await connect(p);const m=await until(p,m=>m.t==="sync");assert.equal(m.gold,snapshots[i].gold);assert.deepEqual(m.inventory,snapshots[i].inventory);}
  clear(a);send(a,stale);await until(a,m=>m.t==="sync");assert.equal(grade(await state(a)),4);
  pass("restart preserves balances, items, sessions; retired connection command cannot run on new stream");
  clear(a,b,c);
  for(let i=0;i<12;i++)send(a,{t:"market",action:"list"});
  await toast(a,"操作较频繁");await sleep(150);
  assert(a.events.filter(m=>m.t==="marketList").length<=3);
  assert(!b.events.some(m=>m.t==="marketList"));
  send(b,{t:"market",action:"list"});await until(b,m=>m.t==="marketList");
  send(a,{t:"chat",text:"lane-still-open"});await until(b,m=>m.text==="lane-still-open");
  send(a,{t:"attack",aim:1});await until(c,m=>m.kind==="swing");
  pass("one player's list burst has no cross-client fanout or effect on other lanes/peers");
  const firstCookie=a.cookie;a.cookie=await credentials(a.user,"login");await connect(a);
  await api("logout",{},{cookie:firstCookie});
  clear(a,b);send(a,{t:"chat",text:"second session active"});await until(b,m=>m.text==="second session active");
  let closed=new Promise(r=>a.ws.once("close",r));await api("logout",{},{cookie:a.cookie});assert.equal(await closed,4003);
  assert.equal((await api("me",null,{cookie:a.cookie})).status,401);
  closed=new Promise(r=>b.ws.once("close",r));assert.equal((await api("admin/reset-password",{username:b.user,newPassword:"local-changed"},{authorization:"Bearer local-fixture-only"})).status,200);assert.equal(await closed,4003);
  assert.equal((await api("me",null,{cookie:b.cookie})).status,401);clear(c);send(c,{t:"social",action:"list"});await until(c,m=>m.t==="online");
  pass("logout closes only matching session; password reset closes all sessions of that user; unrelated peer remains");
  // Boot from an old-format, locally seeded near-chest row, not a protocol shortcut.
  const chest={user:"FixtureLoot",cookie:await credentials("FixtureLoot")};peers.push(chest);
  const old=await state(chest);old.x=8*32+16;old.y=25*32+16;old.bounty.have=old.bounty.need;
  await sql.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(old),chest.user);
  await connect(chest);clear(chest);await fault(chest);send(chest,{t:"interact"});await toast(chest,"未生效");
  assert(!(await state(chest)).opened.includes("forest1"));assert(!chest.events.some(m=>m.kind==="chest"||m.msg?.startsWith("获得装备")));
  await unfault();clear(chest);send(chest,{t:"interact"});await until(chest,m=>m.t==="sync"&&m.opened.includes("forest1"));
  const loot=await state(chest);assert.equal(loot.gold,old.gold+30);assert.equal(loot.inventory.filter(i=>i.itemId==="fireball").length,1);
  const claim={t:"bounty",action:"claim",op:op(chest,1)};clear(chest);await fault(chest);send(chest,claim);await toast(chest,"未生效");
  assert.deepEqual((await state(chest)).bounty,old.bounty);await unfault();clear(chest);send(chest,claim);send(chest,claim);
  await until(chest,m=>m.t==="sync"&&m.gold===old.gold+30+old.bounty.gold);assert.equal((await state(chest)).bounty.index,1);
  pass("chest opening, loot, gold and bounty rotation are all-or-nothing; retries cannot grant duplicate rewards");
  const end=once(chest.ws,"close");chest.ws.close();await end;
  // Shorten this fixture's natural expiry *before* the new upgrade reads it.
  await sql.exec("UPDATE sessions SET expires_at=? WHERE username=?",Date.now()+1200,chest.user);
  await connect(chest);const expires=once(chest.ws,"close");await sleep(1300);
  if(chest.ws.readyState===WebSocket.OPEN) send(chest,{t:"social",action:"list"});
  assert.equal((await expires)[0],4003);assert.equal((await api("me",null,{cookie:chest.cookie})).status,401);
  pass("natural expiry checked from trusted attachment on traffic, without a SQL read on each frame");
  // Real boss lethal hit by a test-only SQLite-seeded geared character; the
  // executable Worker, damage handling, reward table and WS messages are unmodified.
  const raid=[];
  for(const user of ["RaidOne","RaidTwo"]){
    const p={user,cookie:await credentials(user)};peers.push(p);raid.push(p);
    const d=await state(p);d.x=42*32+16;d.y=12*32+16;
    d.inventory.find(i=>i.uid===d.equipped.weapon).affixes=[{k:"atk",v:4000}];
    d.bounty={index:5,type:"boss",need:1,have:0,gold:180};
    await sql.exec("UPDATE players SET data=? WHERE username=?",JSON.stringify(d),user);await connect(p);
  }
  const [r1,r2]=raid;
  send(r1,{t:"party",action:"invite",target:r2.user});await until(r2,m=>m.t==="partyInvite");
  send(r2,{t:"party",action:"accept"});await until(r1,m=>m.t==="party"&&m.party.members.length===2);
  await fault(r2);clear(r1,r2);send(r1,{t:"attack",aim:0});await toast(r1,"自动重试");
  const jobs=async()=>await sql.exec("SELECT value FROM meta WHERE key GLOB 'pendingKill:*'");
  const [entry]=await jobs();const plan=JSON.parse(entry.value);assert.equal(plan.credits.length,2);
  assert(!r1.events.some(m=>m.kind==="death"&&m.boss||m.msg?.includes("首杀奖励")));
  for(const p of raid){const d=await state(p);assert.equal(d.gold,30);assert.equal(d.bossKills,0);}
  send(r1,{t:"attack",aim:0});await sleep(5300);assert.equal((await jobs())[0].value,entry.value);
  for(const p of raid)assert.equal((await state(p)).gold,30,"failed retry rolls back journal deletion and earlier peer's update");
  // Nobody returns to the game or re-kills the monster. Same SQLite, new
  // workerd, locked prize UIDs, original party gone, both recipients offline.
  for(const p of peers) p.ws?.terminate();await sleep(100);
  await mf.dispose();await start();sql=await storage();
  assert.equal((await jobs())[0].value,entry.value);await unfault();
  const deadline=Date.now()+45_000;
  while((await jobs()).length && Date.now()<deadline) await sleep(350);
  assert.equal((await jobs()).length,0,"durable watchdog settled outstanding reward with zero players");
  for(const [i,p] of raid.entries()){
    const d=await state(p),credit=plan.credits.find(c=>c.name===p.user);
    assert.equal(d.gold,230);assert.equal(d.bossKills,1);assert.deepEqual(d.bossClears,["boss"]);
    assert.equal(d.bounty.have,i===0?1:0);assert.equal(credit.items.length,3);
    for(const item of credit.items)assert.deepEqual(d.inventory.find(i=>i.uid===item.uid),item);
    await connect(p);assert.equal((await until(p,m=>m.t==="sync")).gold,230);
  }
  await mf.dispose();await start();sql=await storage();
  for(const p of raid){await connect(p);assert.equal((await state(p)).gold,230);assert.equal((await state(p)).inventory.length,6);}
  pass("late boss payout: no death/success or partial rewards on failure; one persistent frozen drop plan, both offline + runtime restart + alarm pay exact original UIDs once; second restart does not repay");
  // If even the error-journal INSERT is temporarily unavailable, the hit is
  // NOT a committed death. Recover on the same instance without another swing.
  await fault(r1);
  await sql.exec("CREATE TRIGGER local_journal_fault BEFORE INSERT ON meta WHEN NEW.key GLOB 'pendingKill:*' BEGIN SELECT RAISE(ABORT,'local journal unavailable'); END");
  clear(r1,r2);send(r1,{t:"attack",aim:0});await toast(r1,"自动重试");
  assert.equal((await jobs()).length,0);assert.equal((await state(r1)).gold,230);
  assert(!r1.events.some(m=>m.kind==="death"&&m.boss));
  await unfault();await sql.exec("DROP TRIGGER local_journal_fault");
  await sleep(5400);await toast(r1,"已补发");
  assert.equal((await state(r1)).gold,310);assert.equal((await state(r2)).gold,230);
  assert.equal((await state(r1)).bossKills,1);
  pass("even if journal and payout both fail, no death/respawn confirmation; storage recovery pays in-memory pending repeat kill without a second attack");
  // Isolated HTTP rate-budget boundary; invalid short forms avoid hashing, writes or live targets.
  let limited;for(let i=0;i<16;i++)limited=await api("register",{username:"a",password:"x"});
  assert.equal(limited.status,429);assert(Number(limited.headers.get("Retry-After"))>0);
  assert.equal((await api("login",{username:"",password:""})).status,401);
  assert.equal((await api("health")).status,200);
  pass("register/login independent admission buckets; saturation doesn't block reads");
} finally { for(const p of peers)p.ws?.terminate();if(mf)await mf.dispose();await rm(root,{recursive:true,force:true}); }
