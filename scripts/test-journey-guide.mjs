import assert from "node:assert/strict";
import { build } from "esbuild";
async function mod(entry){const out = await build({entryPoints:[entry],bundle:true,platform:"node",format:"esm",write:false});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"))}
const {getJourneyGuide:g,getJourneyRoute:route,getJourneyHeading:heading}=await mod("src/client/progression-guide.ts");
const {TILE,MAP,MAP_W,MAP_H,T,defaultFlags,canStand,STAR_GATE_TILE,STAR_SEALS,SEALS,CHEST_POS,SHRINE_POS_LIST}=await mod("src/shared/map.ts");
let checks=0;const ok=(v,txt)=>{assert.ok(v,txt);checks++};
const P=(x,y)=>({x:(x+.5)*TILE,y:(y+.5)*TILE});
const init=()=>({flags:defaultFlags(),opened:[],bossClears:[],waygates:["village"],inventory:[],equipped:{},firstFireball:false,player:P(10,11)});
const s=init(); const pg=id=>g(s,id);
const reach=(view,start=s.player)=>{const p=route(start,view.target,s.flags);ok(p.length>0,"reachable "+view.target?.label);for(let i=0;i<p.length;i++){const n=p[i],x=n%MAP_W,y=Math.floor(n/MAP_W);assert.ok(canStand((x+.5)*TILE,(y+.5)*TILE,9,s.flags),"legal tile "+n+" "+view.target.label);if(i)assert.equal(Math.abs(x-p[i-1]%MAP_W)+Math.abs(y-Math.floor(p[i-1]/MAP_W)),1)}return p};
ok(pg().id==="forest"&&pg().target.label==="森林宝箱","fresh");
ok(pg().regions.length===9&&new Set(pg().regions.map(r=>r.id)).size===9,"nine destinations");
reach(pg());ok(pg("village").extras[0].includes("已点亮"),"starter gate");
for(const id of ["grove","mire","cave","corridor","palace","arena"])reach(pg(id));
s.opened=["forest1"];s.inventory.push({uid:"a",itemId:"fireball"});ok(pg().next.includes("法术槽"),"equip");
s.equipped.spell="a";ok(pg().next.includes("施法"),"cast");s.firstFireball=true;ok(pg().id==="ruins"&&pg().target.label.includes("藤蔓"),"vines");reach(pg());
s.flags.vines=true;ok(pg().target.label.includes("摩洛克"),"ruins boss");reach(pg());
s.bossClears.push("boss");ok(pg().target.label==="腐沼图腾","independent mire");reach(pg());s.flags.mireGate=true;ok(pg().target.label.includes("格鲁姆"),"mire boss");reach(pg());
s.bossClears.push("mireboss");ok(pg().id==="grove"&&pg().target.label==="森林巨魔","crack hint");
s.inventory.push({uid:"b",itemId:"great_sword"});ok(pg().next.includes("装备"),"crack equip");s.equipped.weapon="b";ok(pg().target.label==="裂纹巨岩","aim crack");reach(pg());
s.flags.boulder=true;ok(pg().id==="cave"&&pg().target.label.includes("符文石柱"),"cave");
for(let i=0;i<SEALS.length;i++){const a=pg("corridor");ok(a.target.tx===SEALS[i].tx&&a.target.ty===SEALS[i].ty&&a.progress.includes(i+"/3"),"exact need missing seal");reach(a);s.flags[SEALS[i].id]=true}
s.flags.caveGate=true;ok(pg("corridor").target.label.includes("泰坦"),"star gate not tracked from personal boss");reach(pg("corridor"));
s.bossClears=[];s.flags.starGate=true;s.player=P(36,50);ok(pg("corridor").target.tx===STAR_GATE_TILE.tx&&pg("corridor").target.ty===54&&pg("corridor").next.includes("向下"),"world opened by teammate, not personal clear");reach(pg("corridor"));
s.player=P(36,56);ok(pg("palace").target.label==="观星神龛","cross gate to star bridge");reach(pg("palace"));s.player=P(35,62);
for(let i=0;i<3;i++){const v=pg();ok(v.target.tx===STAR_SEALS[i].tx&&v.target.ty===STAR_SEALS[i].ty&&v.progress.includes(i+"/3"),"next not-yet-lit star");reach(v);s.flags[STAR_SEALS[i].id]=true}
s.flags.starCore=true;ok(pg().target.label.includes("阿斯特拉"),"open core");reach(pg());
s.bossClears.push("starlord");ok(pg().next.includes("通关"),"clear");reach(pg());s.opened.push("sky","skyhidden");ok(!pg().target,"complete personal sky loot");
s.player=P(10,11);ok(pg("mire").extras.some(x=>x.includes("腐沼神龛")&&x.includes("未点亮")),"independent personal gate");
s.waygates.push("mire");ok(pg("mire").extras.some(x=>x.includes("可传送")),"waygate rejoin state");
ok(heading(P(36,50),pg("corridor").target).includes("下方"),"true screen direction");ok(heading(P(36,54),pg("corridor").target).includes("附近"),"near");
const t={...STAR_GATE_TILE,ty:55,label:"门后"};const f=defaultFlags();
ok(route(P(36,53),t,f).length===0,"no way through closed star gate");f.starGate=true;ok(route(P(36,53),t,f).length===3,"open gate path cache invalidated");
f.starCore=false;ok(!route(P(36,65),{tx:36,ty:67,label:"核心"},f).length,"no through locked core");
const personal=init();personal.flags.starGate=true;personal.flags.caveGate=true;ok(g(personal,"corridor").progress.includes("已开"),"shared / personal progress split");ok(g(personal).id==="forest","personal first chest stays personal");
personal.opened=["forest1"];ok(g(personal,"forest").detail.includes("不能重开"),"lost fireball isn't re-rewarded");
ok(!route({x:-1,y:-20},t,f).length&&!route(undefined,t,f).length,"no invalid origin");ok(MAP_H===72&&MAP[STAR_GATE_TILE.ty][STAR_GATE_TILE.tx]===T.StarGate,"actual gate tile");
console.log("PASS exploration journal: "+checks+" state, marker, reachable route & shared/personal assertions");
