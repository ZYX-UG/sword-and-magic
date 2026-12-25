// Boot one disposable local world. Never use external URLs or production identities.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import WebSocket from 'ws';
const name='practice-test',baseWorld={name:'world'};
const built=await build({entryPoints:['src/server/index.ts'],write:false,bundle:true,format:'esm',target:'es2022',external:['cloudflare:workers']});
const mf=new Miniflare({...convertV4MiniflareOptions({name,modules:true,script:built.outputFiles[0].text,host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2026-12-01',durableObjects:{WORLD:{className:'World',useSQLite:true}}}),unsafeInspectDurableObjects:true});
const base=(await mf.ready).origin;assert.equal(new URL(base).hostname,'127.0.0.1');
const db=await mf.unsafeGetDurableObjectStorage(name,'World',baseWorld);
async function saved(who){const [r]=await db.exec('SELECT data FROM players WHERE username=?',who);return JSON.parse(r.data);}
const peers=[];
async function create(n,x,y){
 const r=await fetch(base+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:n,password:'local-practice-test'})});assert.equal(r.status,200);
 const p={name:n,cookie:r.headers.get('set-cookie').split(';')[0],events:[]};
 await put(p,x,y);peers.push(p);return p;
}
async function put(p,x,y){
 const d=await saved(p.name);Object.assign(d,{x,y,checkpoint:{x,y}});await db.exec('UPDATE players SET data=? WHERE username=?',JSON.stringify(d),p.name);
}
async function wait(p,pred,ms=5000){const end=Date.now()+ms;while(Date.now()<end){const m=p.events.findLast(pred);if(m)return m;await sleep(12);}throw Error('timeout '+pred+' : '+p.events.slice(-4).map(x=>x.t));}
async function connect(p,modern=true){
 p.events=[];p.ws=new WebSocket(base.replace('http:','ws:')+(modern?'/ws?practice=1':'/ws'),{headers:{Cookie:p.cookie,Origin:base}});
 p.ws.on('message',s=>p.events.push(JSON.parse(s)));p.ws.on('error',()=>{});await wait(p,m=>m.t==='s');
}
const tx=(p,m)=>p.ws.send(JSON.stringify(m));
const ratings=async()=>Promise.all(peers.map(async p=>{const d=await saved(p.name);return [d.arenaRating,d.arenaWins,d.arenaLosses,d.gold,d.inventory.length];}));
const reset=()=>peers.forEach(p=>p.events.length=0);
async function enter(a,b,practice){
 reset();tx(a,{t:'duel',action:practice?'requestPractice':'request',target:b.name});
 const invite=await wait(b,m=>m.t===(practice?'practiceInvite':'duelInvite'));
 if(practice){ // Old visible ranked invitation must not opt-in to an overwritten pending practice.
  tx(b,{t:'duel',action:'accept'});await wait(b,m=>m.t==='toast'&&m.msg.includes('未开始对战'));assert(!a.events.some(m=>m.kind==='duelStart'));
 }
 tx(b,practice?{t:'duel',action:'acceptPractice',ref:invite.ref}:{t:'duel',action:'accept'}); // second is legacy protocol
 await wait(a,m=>m.kind==='duelStart');return invite;
}
async function defeat(a,b){
 for(let n=0;n<25&&!b.events.some(m=>m.kind==='death'&&m.who===b.name);n++){tx(a,{t:'attack',aim:0});await sleep(430);}
 await wait(b,m=>m.kind==='death'&&m.who===b.name,2500);await wait(b,m=>m.t==='respawn');await sleep(2350);
}
async function bothAt(a,b,x,y){a.ws.terminate();b.ws.terminate();await sleep(250);await put(a,x,y);await put(b,x+12,y);await connect(a);await connect(b);}
try{
 // Below the arena: both nearby, outside the village/arena. Fixtures set positions only.
 const a=await create('PracticeA',594,274),b=await create('PracticeB',606,274);
 await connect(a);await connect(b,false);
 assert.equal((await wait(a,m=>m.t==='welcome')).practiceDuels,true);
 tx(a,{t:'duel',action:'requestPractice',target:b.name});await wait(a,m=>m.t==='toast'&&m.msg.includes('不支持友好切磋'));
 assert(!b.events.some(m=>m.t==='duelInvite'||m.t==='practiceInvite'));
 b.ws.terminate();await sleep(200);await connect(b);
 console.log('PASS legacy recipient never receives misleading ranked invite; sender gets clear compatibility feedback');
 const before=await ratings();
 await enter(a,b,true); await connect(b,false);
 await wait(a,m=>m.t==='toast'&&m.msg.includes('切换连接')&&m.msg.includes('中止'));
 reset();tx(a,{t:'attack',aim:0});await sleep(600);assert(!b.events.some(m=>m.kind==='hit'&&m.target===b.name));assert.deepEqual(await ratings(),before);
 await connect(b,true);reset();tx(a,{t:'duel',action:'requestPractice',target:b.name});const pending=await wait(b,m=>m.t==='practiceInvite');
 await connect(a,false);await wait(b,m=>m.t==='practiceCancel'&&m.ref===pending.ref);
 tx(b,{t:'duel',action:'acceptPractice',ref:pending.ref});await wait(b,m=>m.t==='toast'&&m.msg.includes('已过期'));assert(!a.events.some(m=>m.kind==='duelStart'));
 await connect(a,true);console.log('PASS duplicate-tab takeover clears both live/pending practice; legacy page cannot inherit consent or receive practice damage');
 await enter(a,b,true);await defeat(a,b);assert.deepEqual(await ratings(),before);
 console.log('PASS genuine unranked duel: accepted separately, damage / defeat / respawn, no score, gold or inventory change');
 await enter(a,b,false);await defeat(a,b);
 const after=await ratings();assert.deepEqual(after[0].slice(0,3),[1016,1,0]);assert.deepEqual(after[1].slice(0,3),[984,0,1]);assert.deepEqual(after[0].slice(3),before[0].slice(3));assert.deepEqual(after[1].slice(3),before[1].slice(3));
 console.log('PASS ordinary legacy request/accept retains actual K=32 Elo and win/loss');
 await enter(a,b,true);b.ws.terminate();await wait(a,m=>m.t==='toast'&&m.msg.includes('切磋')&&m.msg.includes('中止'));await sleep(160);await connect(b);assert.deepEqual(await ratings(),after);
 console.log('PASS disconnect cancels practice without settlement');
 await bothAt(a,b,610,212);reset();tx(a,{t:'duel',action:'requestPractice',target:b.name});await wait(a,m=>m.t==='toast'&&m.msg.includes('竞技场外'));assert(!b.events.some(m=>m.t==='practiceInvite'));
 reset();await defeat(a,b);const arena=await ratings();assert(arena[0][0]>1016&&arena[0][1]===2&&arena[1][2]===2);
 console.log('PASS practice refused inside arena; original automatic arena rating remains');
}finally{for(const p of peers)p.ws?.terminate();await mf.dispose();}
