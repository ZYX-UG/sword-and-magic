// Read-only exploration journal. Map facts come from the same geometry as server collision.
// A world gate is shared; never confuse it with the viewer's own first-clear or loot.
import { ARENA, CAVE, CHESTS, CRACK_TILE, ENEMY_SPAWNS, MAP, MAP_H, MAP_W, SEALS, SHRINES, STAR_GATE_TILE, STAR_SEALS, TILE, TOTEM_TILE, VINE_TILES, isBlockingTile, type WorldFlags } from "../shared/map";

export type JourneyId = "village"|"forest"|"grove"|"ruins"|"mire"|"cave"|"corridor"|"palace"|"arena";
type Point = { x:number; y:number };
export type JourneyTarget = {tx:number;ty:number;label:string};
export type JourneyInput = {
  flags: WorldFlags; opened: readonly string[]; bossClears: readonly string[]; waygates: readonly string[];
  firstFireball:boolean; inventory: readonly {uid:string;itemId:string}[];
  equipped: Readonly<Record<string,string|undefined>>; player?:Point|null;
};
export type JourneyGuide = {
  id:JourneyId; title:string; area:string; next:string; detail:string; progress:string;
  target?:JourneyTarget; extras: string[];
  regions: {id:JourneyId;title:string;status:string;summary:string}[];
};
const names:Record<JourneyId,string> = {village:"晨风村",forest:"迷雾森林",grove:"古树秘境",ruins:"远古遗迹",mire:"腐沼湿地",cave:"龙眠洞窟",corridor:"星轨回廊",palace:"星陨天宫",arena:"决斗竞技场"};
const pin=(p:{tx:number;ty:number},label:string):JourneyTarget=>({tx:p.tx,ty:p.ty,label});
const chest=(id:string)=>{const c=CHESTS.find(e=>e.id===id)!;return pin(c,c.name)};
const shrine=(id:string)=>{const c=SHRINES.find(e=>e.id===id)!;return pin(c,c.name)};
const boss=(type:string,name:string)=>pin(ENEMY_SPAWNS.find(e=>e.type===type)!,name);
type Card=Omit<JourneyGuide,"regions"|"extras"|"id"|"title">;
function card(area:string,next:string,detail:string,progress:string,target?:JourneyTarget):Card {return {area,next,detail,progress,target}}
const caveRoute="从古树秘境右侧上石路，在尽头转向下走，进入洞窟北厅。";
const corridorRoute="星门在龙眠洞窟南墙中央，就在泰坦身后。门开后直接往地图下方走，不必点交互。";
function currentZone(p?:Point|null){
 const x=Math.floor((p?.x??-TILE)/TILE),y=Math.floor((p?.y??-TILE)/TILE);
 return {mire:x>=2&&x<=21&&y>=39&&y<=54, ruins:x>=29&&x<=45&&y>=5&&y<=19, grove:x>=17&&x<=24&&y>=28&&y<=34, cave:x>=CAVE.x0&&x<=CAVE.x1&&y>=CAVE.y0&&y<=54,
 corridor:x>=33&&x<=39&&y>=55&&y<=60, sky:x>=31&&x<=43&&y>=61&&y<=71};
}
export function getJourneyGuide(s:JourneyInput,track?:JourneyId):JourneyGuide {
 const f=s.flags, opened=(id:string)=>s.opened.includes(id), killed=(id:string)=>s.bossClears.includes(id), known=(id:string)=>s.waygates.includes(id);
 const has=(id:string)=>s.inventory.some(it=>it.itemId===id), worn=(id:string,slot:string)=>s.inventory.some(it=>it.itemId===id&&it.uid===s.equipped[slot]);
 const z=currentZone(s.player), seals=SEALS.filter(v=>f[v.id as keyof WorldFlags]), stars=STAR_SEALS.filter(v=>f[v.id as keyof WorldFlags]);
 const own=(id:string)=>opened(id)?"已领取":"未领取", waypoint=(id:string)=>known(id)?"已点亮，可传送":"未点亮";
 function first():Card {
   if(!opened("forest1"))return card("迷雾森林","从晨风村往下走，开森林宝箱。","沿村南土路进森林，宝箱在路的左侧、池塘东面。靠近点「交互」（键盘 E）。这是个人宝箱，别人开过不影响你。","个人首箱 · 未领取",chest("forest1"));
   if(!has("fireball")&&!s.firstFireball)return card("迷雾森林","补回火球术，再放入法术槽。","个人首箱已经领取，不能重开；若已卖出或交易，查看拍卖行或向玩家求购。火球练习可暂缓，不会重置已开放的世界。","已开宝箱 · 火球术不在背包");
   if(!s.firstFireball&&!worn("fireball","spell"))return card("迷雾森林","在背包把火球术装入法术槽。","打开「背包」，选火球术再点「装备」，随后轻点空地瞄准。","个人首箱已开 · 待装备火球");
   if(!s.firstFireball)return card("迷雾森林","瞄准空地，点一次「施法」。","电脑可按 Q 或右键；需要足够法力。成功施放后完成个人引导，也可以直接打中村东藤蔓。","已装备火球 · 待首次施法");
   return card("迷雾森林","森林训练完成，可去村东的遗迹。","沿村东石路走到藤蔓前；森林巨魔与古树秘境是从森林分出去的另一条探索线。","个人火球练习已完成",pin(VINE_TILES[1],"遗迹入口"));
 }
 function grove():Card {
   if(!f.boulder&&!has("great_sword"))return card("迷雾森林","去森林右侧击败森林巨魔，取得裂岩巨剑。","巨魔在森林主路东侧、古树秘境入口的北面。装备裂岩巨剑可击碎入口的裂纹巨岩。","共享巨岩未碎 · 缺少裂岩巨剑",boss("troll","森林巨魔"));
   if(!f.boulder&&!worn("great_sword","weapon"))return card("古树秘境","装备裂岩巨剑，前往秘境北口。","点「背包」将裂岩巨剑装入武器槽。抵达地图标出的裂纹巨岩后，面对它点「攻击」，不是点交互。","已持有巨剑 · 待碎岩",pin(CRACK_TILE,"裂纹巨岩"));
   if(!f.boulder)return card("古树秘境","面对裂纹巨岩，用裂岩巨剑攻击。","入口在森林主路右侧、树墙北边中央。巨岩碎裂为全世界共享；秘境宝箱是个人奖励。","共享巨岩未碎",pin(CRACK_TILE,"裂纹巨岩"));
   return card("古树秘境",opened("grove")?"从秘境右侧石路可以前往洞窟。":"进秘境深处，点交互开古树宝箱。","裂纹巨岩已破。宝箱在秘境内；从右侧石路向东，再转向南就是龙眠洞窟。","共享通道已开 · 个人宝箱"+own("grove"),opened("grove")?shrine("cave"):chest("grove"));
 }
 function ruins():Card {
   if(!f.vines&&!has("fireball"))return opened("forest1")?card("遗迹入口","先取得火球术，再烧开藤蔓。","首箱已领取，若火球术已卖出可向玩家求购；同伴也可以用火球烧开共享的藤蔓。","共享藤蔓未开",pin(VINE_TILES[1],"遗迹入口藤蔓")):first();
   if(!f.vines)return card("遗迹入口",worn("fireball","spell")?"瞄准村东藤蔓施放火球。":"将火球术装备到法术槽。","从晨风村东口（向右）走到石廊尽头。火球弹道需碰到藤蔓；普通攻击和交互打不开它。","共享藤蔓未开",pin(VINE_TILES[1],"遗迹入口藤蔓"));
   return killed("boss")?card("远古遗迹",opened("ruins")?"遗迹首领与宝箱已完成。":"到大厅北侧领取遗迹宝箱。","共享通道已开。首领个人记录与自己的宝箱分别保存。","摩洛克已击败 · 个人宝箱"+own("ruins"),chest("ruins")):
     card("远古遗迹","穿过遗迹大厅右侧门洞，挑战摩洛克。","从村东向右进大厅；沿隔墙找中间缺口，进入右侧首领房。遗迹宝箱可选，不是开门条件。","共享藤蔓已开 · 个人首领未完成",boss("boss","遗迹守卫·摩洛克"));
 }
 function mire():Card {
   if(!f.mireGate)return card("腐沼湿地","沿村南林道到底，在湿地右上转动图腾。","进入湿地后往右上绕过树丛，靠近图腾点「交互」。荆棘门在湿地中段，转动图腾后世界共享开启。","共享荆棘门未开",pin(TOTEM_TILE,"腐沼图腾"));
   if(!killed("mireboss"))return card("腐沼湿地","穿过荆棘门往下，挑战格鲁姆。","从图腾向南进入湿地下半区；可先在西侧点亮神龛。打完这里不是开星门的条件。","共享荆棘门已开 · 个人首领未完成",boss("mireboss","腐沼领主·格鲁姆"));
   return card("腐沼湿地",opened("mire")?"湿地首领与宝箱已完成。":"到湿地西南开腐沼宝箱。","荆棘已退。湿地左侧的神龛用于解锁个人传送与复活点。","格鲁姆已击败 · 个人宝箱"+own("mire"),chest("mire"));
 }
 function caveNeed():Card {
   if(!f.caveGate) {
     const i=SEALS.findIndex(v=>!f[v.id as keyof WorldFlags]);
     if(i>=0){const loc=["西北","东北","中部靠南"][i];return card("龙眠洞窟", "靠近"+loc+"符文石柱，点「交互」。", caveRoute+" 三座石柱都在地脉之门北面，顺序不限；已亮的不用重复点。","共享石柱 "+seals.length+"/3",pin(SEALS[i],loc+"符文石柱"))}
   }
   return card("龙眠洞窟","穿过地脉之门，击败洞窟深处的泰坦。",caveRoute+" 集齐三座符文后向下穿门。泰坦倒下会打开世界共享的星门，不要求先清遗迹或腐沼。","地脉之门"+(f.caveGate?"已开":"未开")+" · 星门"+(f.starGate?"已开":"未开"),boss("caveboss","地脉守卫·泰坦"));
 }
 function corridor():Card {
   if(!f.starGate) {const a=caveNeed();return {...a,detail:"要进星轨回廊，先让泰坦倒下。"+a.detail,progress:"共享星门未开 · "+a.progress}}
   if(z.sky||z.corridor)return card("星轨回廊","顺着星桥向下，抵达观星台。","回廊在星门与观星台之间。三枚星盘只开启天宫核心，不是进入回廊的条件。","共享星门已开 · 已越过星门",shrine("sky"));
   return card("星轨回廊","从泰坦身后向下，穿过南墙中央星门。",caveRoute+" "+corridorRoute+" 别人已经开门时无需自己再击败一次。","共享星门已开",pin(STAR_GATE_TILE,"星门 · 南墙中央"));
 }
 function palace():Card {
   if(!f.starGate)return corridor();
   if(!z.sky&&!known("sky")&&!f.starCore&&!killed("starlord"))return corridor();
   if(!f.starCore) {
     const i=STAR_SEALS.findIndex(v=>!f[v.id as keyof WorldFlags]);
     if(i>=0){const loc=["左","右","中下"][i];return card("观星台","点亮观星台"+loc+"的星盘。","沿星桥往下是观星台。靠近星盘点「交互」；三枚都亮后，南面的核心结界才会开启。", "共享星盘 "+stars.length+"/3",pin(STAR_SEALS[i],loc+"星盘"))}
   }
   if(!killed("starlord"))return card("天宫核心","从观星台向下穿过结界，挑战阿斯特拉。","共享结界已经打开，进门不必再点交互。若已点亮观星神龛，可以用「传送」回到观星台。","共享核心已开 · 个人终章未完成",boss("starlord","星陨守望·阿斯特拉"));
   const remaining=["sky","skyhidden"].find(id=>!opened(id));
   return card("星陨天宫",remaining?"终章已通关，可回观星台寻找秘藏。":"终章已通关，可切换探区补齐个人收藏。","终章通关是个人记录；未开的个人宝箱、悬赏、竞技场或和朋友组队都可继续。","个人终章已完成",remaining?chest(remaining):undefined);
 }
 const all:Record<JourneyId,()=>Card>={
 village:()=>card("晨风村","靠近晨风神龛点「交互」，补满状态并设复活点。","村南去森林，村东去遗迹，北口小路通向竞技场。找到其他神龛并交互后，就能在「传送」里选择它们。","个人神龛 "+s.waygates.filter(id=>SHRINES.some(v=>v.id===id)).length+"/"+SHRINES.length,shrine("village")),
 forest:first,grove,ruins,mire,cave:()=>!f.starGate||!killed("caveboss")?caveNeed():card("龙眠洞窟",opened("cave")?"沿南墙中央星门进入回廊。":"到洞窟右下方开龙眠宝箱。",corridorRoute,"个人泰坦已击败 · 个人宝箱"+own("cave"),opened("cave")?pin(STAR_GATE_TILE,"星门"):chest("cave")),
 corridor,palace,arena:()=>card("决斗竞技场","从晨风村北口向上，在北侧小路向右转。","竞技场在村的东北，沙地是地标。这里是可选的对战玩法，不必参加也能推进探索。","可选区域 · 无主线门槛",pin({tx:Math.floor((ARENA.x0+ARENA.x1)/2),ty:Math.floor((ARENA.y0+ARENA.y1)/2)},"决斗竞技场"))};
 let auto:JourneyId;
 if(z.sky||z.corridor)auto="palace";
 else if(z.cave)auto=f.starGate?"corridor":"cave";
 else if(z.mire&&!killed("mireboss"))auto="mire";
 else if(z.ruins&&!killed("boss"))auto="ruins";
 else if(z.grove&&!opened("grove"))auto="grove";
 else if(!s.firstFireball&&(!opened("forest1")||has("fireball")))auto="forest";
 else if(killed("starlord"))auto="palace";
 // Personal discovery, not a stranger opening a later world gate, drives recommendations.
 else if(known("sky"))auto="palace";
 else if(killed("caveboss")||known("cave"))auto=f.starGate?"corridor":"cave";
 else if(!f.vines||!killed("boss"))auto="ruins";
 else if(!f.mireGate||!killed("mireboss"))auto="mire";
 else if(!f.boulder&&!opened("grove")&&!f.caveGate&&!seals.length)auto="grove";
 else auto=f.starGate?"corridor":"cave";
 const id=track??auto, c=all[id]();
 const chestIds:Partial<Record<JourneyId,string[]>>={forest:["forest1"],grove:["grove"],ruins:["ruins"],mire:["mire"],cave:["cave"],palace:["sky","skyhidden"]};
 const shrineIds:Partial<Record<JourneyId,string>>={village:"village",mire:"mire",cave:"cave",palace:"sky",corridor:"sky"};
 const status:Record<JourneyId,string>={village:"安全区",forest:s.firstFireball?"已完成练习":"个人练习",grove:f.boulder?"入口已开":"巨岩未碎",ruins:killed("boss")?"已击败首领":f.vines?"入口已开":"藤蔓未开",mire:killed("mireboss")?"已击败首领":f.mireGate?"荆棘已退":"图腾未转",cave:killed("caveboss")?"已击败首领":f.caveGate?"地脉门已开":"石柱 "+seals.length+"/3",corridor:f.starGate?"星门已开":"星门未开",palace:killed("starlord")?"个人已通关":!f.starGate?"待开星门":f.starCore?"核心已开":"星盘 "+stars.length+"/3",arena:"可选对战"};
 const summaries:Record<JourneyId,string>={village:"存档与传送",forest:"个人首箱与火球",grove:"击碎裂岩",ruins:"村东藤蔓与首领",mire:"转动图腾",cave:"石柱与地脉祭坛",corridor:"洞窟南墙后的通道",palace:"观星台与核心",arena:"从村北小路进入"};
 const extras=(chestIds[id]??[]).map(k=>chest(k).label+" · "+own(k));if(shrineIds[id])extras.unshift(shrine(shrineIds[id]!).label+" · "+waypoint(shrineIds[id]!));
 return {id,title:names[id],...c,extras,regions:(Object.keys(names) as JourneyId[]).map(k=>({id:k,title:names[k],status:status[k],summary:summaries[k]}))};
}

export function getJourneyHeading(player:Point|null|undefined,t:JourneyTarget|undefined):string {
 if(!player||!t)return "";
 const dx=t.tx+.5-player.x/TILE,dy=t.ty+.5-player.y/TILE,dist=Math.hypot(dx,dy);
 if(dist<1.65)return "已在目标附近";
 const names=["右","右下","下","左下","左","左上","上","右上"];
 return "地图"+names[(Math.round(Math.atan2(dy,dx)/(Math.PI/4))+8)%8]+"方 · 约"+Math.round(dist)+"格";
}

export function drawJourneyTarget(ctx:CanvasRenderingContext2D,s:number,t:JourneyTarget|undefined) {
 if(!t)return;const x=(t.tx+.5)*s,y=(t.ty+.5)*s,r=Math.max(4,s*1.65);
 ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.strokeStyle="#122522";ctx.lineWidth=3.5;ctx.stroke();ctx.strokeStyle="#fff1a1";ctx.lineWidth=1.5;ctx.stroke();
 ctx.fillStyle="#fff1a1";ctx.fillRect(x-1,y-r-3,2,3);ctx.restore();
}
const VW=MAP_W,VH=MAP_H,dirs=[-VW,-1,1,VW];
let lastField:{key:string;dist:Int16Array}|undefined;
function neighbors(i:number,fn:(k:number)=>void){const x=i%VW;for(const d of dirs){if(d===-1&&x===0||d===1&&x===VW-1)continue;const k=i+d;if(k>=0&&k<VW*VH)fn(k)}}
// Reverse field cached by goal + world gate topology. On a moving player we only trace
// down the prepared distances. No network queries, background timers, or wall-crossing hints.
export function getJourneyRoute(player:Point|null|undefined,t:JourneyTarget|undefined,f:WorldFlags):number[] {
 if(!player||!t||!Number.isFinite(player.x)||!Number.isFinite(player.y))return [];
 const sx=Math.floor(player.x/TILE),sy=Math.floor(player.y/TILE);
 if(sx<0||sx>=VW||sy<0||sy>=VH||t.tx<0||t.tx>=VW||t.ty<0||t.ty>=VH)return [];
 const goal=t.ty*VW+t.tx, key=goal+":"+[f.vines,f.boulder,f.mireGate,f.caveGate,f.starGate,f.starCore].map(Number).join("");
 const pass=(k:number)=>!isBlockingTile(MAP[Math.floor(k/VW)][k%VW],f);
 if(!lastField||lastField.key!==key){
   const dist=new Int16Array(VW*VH);dist.fill(-1); const q=new Int16Array(VW*VH);let front=0,end=0;
   const seed=(k:number)=>{if(pass(k)&&dist[k]<0){dist[k]=0;q[end++]=k}};
   if(pass(goal))seed(goal);else neighbors(goal,seed);
   while(front<end){const k=q[front++];neighbors(k,j=>{if(dist[j]<0&&pass(j)){dist[j]=dist[k]+1;q[end++]=j}})}
   lastField={key,dist};
 }
 const D=lastField.dist;let cur=sy*VW+sx;if(D[cur]<0)return [];const path=[cur];
 while(D[cur]>0){let best=cur;neighbors(cur,k=>{if(best===cur&&D[k]===D[cur]-1)best=k});if(best===cur)break;path.push(best);cur=best;}
 return path;
}
export function drawJourneyRoute(ctx:CanvasRenderingContext2D,s:number,player:Point|null|undefined,t:JourneyTarget|undefined,f:WorldFlags){
 const path=getJourneyRoute(player,t,f);if(path.length<2)return;
 ctx.save();ctx.beginPath();path.forEach((k,i)=>{const x=(k%VW+.5)*s,y=(Math.floor(k/VW)+.5)*s;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)});ctx.strokeStyle="rgba(242,216,116,.8)";ctx.setLineDash([2.5,2]);ctx.lineWidth=1.3;ctx.stroke();ctx.restore();
}

const panelCache=new WeakMap<HTMLElement,string>();
export function renderJourneyPanel(container:HTMLElement,g:JourneyGuide,onSelect:(id:JourneyId|undefined)=>void,track?:JourneyId){
 const key=JSON.stringify([track,g.id,g.next,g.detail,g.progress,g.extras,g.regions.map(r=>r.status)]);if(panelCache.get(container)===key&&container.childElementCount)return;panelCache.set(container,key);
 const focused=container.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.journeyRegion:undefined;
 const regionOpen=container.querySelector("details")?.open??false;
 const title=document.createElement("h3");title.textContent=(track?"正在追踪":"推荐下一步")+" · "+g.title;
 const box=document.createElement("div");box.className="journey-current";box.append(title);
 for(const [cls,msg] of [["journey-next",g.next],["journey-detail",g.detail],["journey-progress",g.progress],["journey-extras",g.extras.join(" ｜ ")]]){if(!msg)continue;const p=document.createElement("p");p.className=cls;p.textContent=msg;box.append(p)}
 if(g.target){const p=document.createElement("p");p.dataset.journeyTarget="";p.textContent="地图标记："+g.target.label;box.append(p)}
 const btn=(id:JourneyId|undefined,label:string)=>{const b=document.createElement("button");b.type="button";b.className=id?"btn journey-region":"btn journey-auto";b.textContent=label;b.dataset.journeyRegion=id??"auto";b.setAttribute("aria-pressed",String(track===id));b.onclick=()=>onSelect(id);return b;};
 const views=document.createElement("details");views.open=regionOpen||!!track;const h=document.createElement("summary");h.textContent="切换探索区域（"+g.regions.length+"）";views.append(h);
 const picks=document.createElement("div");picks.className="journey-regions";picks.append(btn(undefined,"跟随推荐"));for(const r of g.regions)picks.append(btn(r.id,r.title+" · "+r.status));views.append(picks);
 container.replaceChildren(box,views);
 if(focused)container.querySelector<HTMLElement>("[data-journey-region='"+focused+"']")?.focus({preventScroll:true});
}
