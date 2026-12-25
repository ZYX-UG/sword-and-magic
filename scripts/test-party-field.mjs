// Local-only black-box checks. All names, sockets and persisted data live in one disposable world.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import WebSocket from 'ws';
const worker='party-field-test', world={name:'world'};
const script=(await build({entryPoints:['src/server/index.ts'],bundle:true,format:'esm',target:'es2022',external:['cloudflare:workers'],write:false})).outputFiles[0].text;
const mf=new Miniflare({...convertV4MiniflareOptions({name:worker,script,modules:true,compatibilityDate:'2026-12-01',host:'127.0.0.1',port:0,cf:false,durableObjects:{WORLD:{className:'World',useSQLite:true}}}),unsafeInspectDurableObjects:true});
const peers=[]; let base;
async function until(p, f, ms=5000) {
 const end=Date.now()+ms;
 while(Date.now()<end){const match=p.ev.findLast(f);if(match)return match;await sleep(20);}
 throw Error('Timed out: '+p.name+' '+f);
}
async function register(name){const r=await fetch(base+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:name,password:'Only-in-local-tests'})});assert.equal(r.status,200);return {name,cookie:r.headers.get('set-cookie').split(';')[0],ev:[]};}
async function connect(p){p.ev=[];p.ws=new WebSocket(base.replace('http:', 'ws:')+'/ws',{headers:{Origin:base,Cookie:p.cookie}});p.ws.on('message',b=>p.ev.push(JSON.parse(b)));p.ws.on('error',()=>{});await until(p,m=>m.t==='s');}
const tx=(p,m)=>p.ws.send(JSON.stringify(m));
const clear=()=>peers.forEach(p=>p.ev=[]);
const sql=()=>mf.unsafeGetDurableObjectStorage(worker,'World',world);
async function change(p,fn){const db=await sql(),[row]=await db.exec('SELECT data FROM players WHERE username=?',p.name),d=JSON.parse(row.data);fn(d);await db.exec('UPDATE players SET data=? WHERE username=?',JSON.stringify(d),p.name);}
async function read(p){const [row]=await (await sql()).exec('SELECT data FROM players WHERE username=?',p.name);return JSON.parse(row.data);}
function pass(s){console.log('PASS',s);}
try {
 base=(await mf.ready).origin;assert.equal(new URL(base).hostname,'127.0.0.1');
 for(let i=0;i<6;i++) peers.push(await register('PartyCase'+i));
 const [a,b,c,d,e,f]=peers;
 await change(a,p=>{p.x=8*32+16;p.y=25*32+16;});
 await change(f,p=>{delete p.firstFireball; p.bossKills=1;p.bossClears=['boss'];});
 await (await sql()).exec("INSERT OR REPLACE INTO meta (key,value) VALUES ('flags',?)",JSON.stringify({vines:true,boulder:false,mireGate:false,seal1:false,seal2:false,seal3:false,caveGate:false}));
 await mf.unsafeEvictDurableObject(worker,'World',world);
 for(const p of peers) await connect(p);
 assert.equal((await until(a,m=>m.t==='welcome')).flags.vines,true);
 assert.equal((await until(a,m=>m.t==='sync')).firstFireball,false);
 assert.equal((await until(f,m=>m.t==='sync')).firstFireball,true);
 tx(a,{t:'interact'});const chest=await until(a,m=>m.t==='sync'&&m.opened.includes('forest1')&&m.inventory.some(i=>i.itemId==='fireball'));
 const fire=chest.inventory.find(i=>i.itemId==='fireball');assert.equal(chest.firstFireball,false);
 tx(a,{t:'cast',aim:0});await until(a,m=>m.t==='toast'&&m.msg.includes('尚未装备'));assert.equal((await read(a)).firstFireball,false);
 tx(a,{t:'equip',slot:'spell',uid:fire.uid});const eq=await until(a,m=>m.t==='sync'&&m.equipped.spell===fire.uid);assert.equal(eq.firstFireball,false);
 tx(a,{t:'cast',aim:0});await until(a,m=>m.t==='fx'&&m.user===a.name&&m.spell==='fireball');assert.equal((await read(a)).firstFireball,true);
 a.ws.terminate();await sleep(180);await connect(a);assert.equal((await until(a,m=>m.t==='sync')).firstFireball,true);
 pass('old world + new account: individual chest, rejected unarmed cast, equip, authorized first fireball, reconnect; legacy veteran not forced back');
 let group;
 for(const [i,p] of [b,c,d,e].entries()){
   tx(a,{t:'party',action:'invite',target:p.name});await until(p,m=>m.t==='partyInvite'&&m.from===a.name);
   tx(p,{t:'party',action:'accept'});group=(await until(a,m=>m.t==='party'&&m.party?.members.length===i+2)).party;
 }
 assert.equal(group.maxMembers,5);assert.equal(group.markers,true);
 clear();tx(a,{t:'party',action:'invite',target:f.name});await until(a,m=>m.t==='toast'&&m.msg.includes('队伍已满'));assert(!f.ev.some(m=>m.t==='partyInvite'));
 pass('five in one group, sixth full, party capabilities advertised');
 tx(e,{t:'chat',text:'/p hello5',partyId:group.id});for(const p of [a,b,c,d,e])await until(p,m=>m.t==='chat'&&m.channel==='party'&&m.text==='hello5');assert(!f.ev.some(m=>m.text==='hello5'));
 tx(b,{t:'party',action:'mark',kind:'danger',partyId:group.id,tx:3,ty:7});
 for(const p of [a,b,c,d,e]){const mark=await until(p,m=>m.t==='partyMark');assert.equal(mark.from,b.name);assert.equal(mark.kind,'danger');assert.equal(mark.tx,3);assert.equal(mark.ty,7);assert(mark.expiresAt>Date.now()+10000&&mark.expiresAt<=Date.now()+12000);}
 assert(!f.ev.some(m=>m.t==='partyMark'));
 tx(b,{t:'party',action:'mark',kind:'gather',partyId:group.id});await sleep(160);assert.equal(a.ev.filter(m=>m.t==='partyMark').length,1);
 tx(c,{t:'party',action:'mark',kind:'gather',partyId:group.id});await until(e,m=>m.t==='partyMark'&&m.from===c.name&&m.tx>=0);
 pass('private 5-person chat, gather/self and danger/map only to party, TTL 12s and cooldown 3s');
 clear();tx(a,{t:'party',action:'leave'});await until(d,m=>m.t==='party'&&m.party?.leader===b.name);
 tx(b,{t:'party',action:'invite',target:f.name});await until(f,m=>m.t==='partyInvite');tx(f,{t:'party',action:'accept'});await until(f,m=>m.t==='party'&&m.party?.members.length===5);assert(!f.ev.some(m=>m.t==='partyMark'));
 tx(d,{t:'party',action:'mark',kind:'gather',partyId:group.id});await until(f,m=>m.t==='partyMark'&&m.from===d.name);assert(!a.ev.some(m=>m.t==='partyMark'));
 tx(a,{t:'chat',text:'/p still-private',partyId:group.id});await until(a,m=>m.t==='toast'&&m.msg.includes('不在队伍'));assert(!b.ev.some(m=>m.text==='still-private'));
 b.ws.terminate();await until(f,m=>m.t==='party'&&m.party?.leader===c.name&&m.party.members.length===5&&m.party.members.some(it=>it.name===b.name&&!it.online&&it.rejoinUntil));
 pass('leader handoff, non-replayed old markers, former member isolation, disconnect updates membership');
} finally {for(const p of peers)p.ws?.terminate();await mf.dispose();}
