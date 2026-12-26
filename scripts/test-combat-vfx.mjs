// Deterministic presentation contract. No gameplay fixture, network or DB.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
let gentle=false;globalThis.matchMedia=()=>({get matches(){return gentle}});
const bundle=await build({entryPoints:['src/client/combat-vfx.ts'],format:'esm',bundle:true,platform:'node',write:false});
const {CombatVfx}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const itemBundle=await build({entryPoints:['src/shared/items.ts'],format:'esm',bundle:true,platform:'node',write:false});
const {ITEMS}=await import('data:text/javascript;base64,'+Buffer.from(itemBundle.outputFiles[0].text).toString('base64'));
let log=[],graphics=0;const g=new Proxy({}, {get(_,name){return(...args)=>{assert(args.every(Number.isFinite));log.push([name,...args]);return g;}}});
const scene={time:{now:100},add:{graphics(){graphics++;return g;}},cameras:{main:{worldView:{left:0,top:0,right:390,bottom:840}}}};
const fx=new CombatVfx(scene);
function pose(start,at=62){fx.reset();scene.time.now=100;start();scene.time.now+=at;log=[];fx.draw();return log;}
const signs=new Set();
for(const w of ['fist',...Object.values(ITEMS).filter(x=>x.slot==='weapon').map(x=>x.id)]){
 const draws=pose(()=>fx.swing(180,220,.22,w,ITEMS[w]?.range??42));assert(draws.some(x=>x[0]==='fillPath'||x[0]==='strokePath'),w);
 signs.add(JSON.stringify(draws));}
assert.equal(signs.size,10,'all nine weapons plus unarmed are visually distinct');
for(const sp of Object.values(ITEMS).filter(x=>x.slot==='spell')){
 const {type}=sp.spell;
 const wind=pose(()=>fx.windup(150,250,.3,type));assert(wind.some(x=>x[0]==='fillPath'));
 const kind=type==='nova'?'novaSpell':type;
 const active=pose(()=>fx.spell({kind,x:100,y:160,x2:180,y2:147,points:[{x:93,y:130},{x:145,y:147},{x:170,y:101}],radius:110}),155);
 assert(active.some(x=>x[0]==='fillPath'||x[0]==='strokePath'),kind);
}
assert.equal(pose(()=>fx.spell({kind:'chain',points:[{x:30,y:30},null,{x:300,y:200}]})).length,0);
assert(fx.confirmContact(51,'slime'));assert(!fx.confirmContact(51,'slime'));assert(fx.confirmContact(51,'wolf'));assert(fx.confirmContact(52,'slime'));assert(fx.confirmContact(undefined,'slime'));assert(fx.confirmContact(undefined,'slime'));
fx.reset();assert(fx.confirmContact(51,'slime'));
const noDupe=pose(()=>fx.impact(100,100,{accentOnly:true}));assert.equal(noDupe.length,0);
const disappearing=pose(()=>{fx.trail(1,'fireball',250,150,247,150);fx.forgetTrail(1)},10);assert.equal(disappearing.length,0);
assert(!pose(()=>fx.trail(1,'fireball',250,150,247,150),80).some(x=>x[0]==='fillPath'));
assert(!pose(()=>fx.swing(2000,2000,1,'great_sword'),40).some(x=>x[0]==='fillPath'));
assert(!pose(()=>fx.windup(200,200,.3,'heal'),700).some(x=>x[0]==='fillPath'));
const dense=pose(()=>{for(let i=0;i<300;i++)fx.impact(200,200,{});}).length;
const capped=pose(()=>{for(let i=0;i<46;i++)fx.impact(200,200,{});}).length;
assert.equal(dense,capped);
const full=pose(()=>fx.spell({kind:'novaSpell',x:170,y:200,radius:130})).length;
gentle=true;const reduced=pose(()=>fx.spell({kind:'novaSpell',x:170,y:200,radius:130})).length;
assert(reduced<full&&reduced>4);assert.equal(graphics,1);
console.log('PASS distinct 10 attack silhouettes, all 6 local/confirmed spell gestures, finite geometry, bounded graphics, remote projectile lifecycle, hit dedup and reset, reduced-motion detail.');
