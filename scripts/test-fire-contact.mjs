// No remote URL: the production WS path, driven in a fresh local world. A
// projectile's appearance comes only from the server that resolved contact.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import WebSocket from 'ws';
const script=(await build({entryPoints:['src/server/index.ts'],write:false,bundle:true,target:'es2022',format:'esm',external:['cloudflare:workers']})).outputFiles[0].text;
const name='vfx-contact-fixture';
const mf=new Miniflare({...convertV4MiniflareOptions({name,script,modules:true,host:'127.0.0.1',port:0,compatibilityDate:'2026-12-01',cf:false,durableObjects:{WORLD:{className:'World',useSQLite:true}}}),unsafeInspectDurableObjects:true});
const peers=[];
try{
 const base=(await mf.ready).origin; assert.equal(new URL(base).hostname,'127.0.0.1');
 const db=await mf.unsafeGetDurableObjectStorage(name,'World',{name:'world'});
 async function character(username,x,y){
   const r=await fetch(base+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password:'local-peer-123'})});
   assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];
   const [row]=await db.exec('SELECT data FROM players WHERE username=?',username), d=JSON.parse(row.data);
   Object.assign(d,{x,y,checkpoint:{x,y}});d.inventory.push({uid:'test-fire',itemId:'fireball'});d.equipped.spell='test-fire';
   await db.exec('UPDATE players SET data=? WHERE username=?',JSON.stringify(d),username);
   const ev=[];const ws=new WebSocket(base.replace('http:','ws:')+'/ws',{headers:{Cookie:cookie,Origin:base}});peers.push(ws);
   ws.on('message',b=>ev.push(JSON.parse(b)));ws.on('error',()=>{});
   async function wait(fn){for(let end=Date.now()+3500;Date.now()<end;){const m=ev.find(fn);if(m)return m;await sleep(5);}throw Error('missing '+fn);}
   await wait(m=>m.t==='s');return {ev,wait,send:m=>ws.send(JSON.stringify(m)),username};
 }
 const a=await character('ContactA',628,160),b=await character('ContactB',669,160);
 a.send({t:'cast',aim:Math.PI,aid:1});
 await a.wait(m=>m.kind==='cast'&&m.aid===1);await sleep(900);
 assert.equal(a.ev.some(m=>m.projectileKind==='fireball'),false,'no target on left: no fire hit FX');
 a.ev.length=0;a.send({t:'attack',aim:0,aid:2,projectileKind:'fireball'});
 const melee=await a.wait(m=>m.kind==='hit'&&m.target===b.username);
 assert.equal(melee.projectileKind,undefined,'melee cannot forge a fire tag');
 a.ev.length=0;a.send({t:'cast',aim:0,aid:3});
 const pv=await a.wait(m=>m.kind==='hit'&&m.target===b.username&&m.projectileKind==='fireball');assert(pv.dmg>0);await sleep(120);
 assert.equal(a.ev.filter(m=>m.kind==='hit'&&m.projectileKind==='fireball').length,1);
 const c=await character('ContactC',128,624);c.send({t:'cast',aim:0,aid:4});
 const mob=await c.wait(m=>m.kind==='hit'&&m.by===c.username&&m.projectileKind==='fireball');assert(mob.dmg+mob.absorbed>0);
 assert.equal(mob.target,'slime_0');assert.equal(c.ev.some(m=>m.kind==='fireball'),false,'no duplicate impact message');
 console.log('PASS: whiff, ordinary melee, real PvP and PvE fireball contacts; no fabricated or extra network FX.');
}finally{for(const w of peers)w.terminate();await mf.dispose();}
