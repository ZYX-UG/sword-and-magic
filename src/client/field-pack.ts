// Render from the authoritative bag; a selection is an instance uid, not an item type.
import {ITEMS, EQUIP_SLOTS, SLOT_NAMES, SETS, QUALITY_NAMES, MAX_PLUS, deriveStats, enhanceCost, affixText} from "../shared/items";
import type {Equipment, EquipSlot, ItemInstance, DerivedStats} from "../shared/items";
import {itemIcon} from "./relic-icons";

type View = { items:ItemInstance[]; equipped:Equipment; gold:number; name:string; ready:boolean;
 equip:(uid:string|null,slot:EquipSlot)=>void; enhance:(uid:string)=>void };
type State = { uid:string|null; opener:string|null; filter:EquipSlot|"all"; statsOpen:boolean; confirm:string|null; awaiting:string|null; fingerprint:string };
const initial=():State=>({uid:null, opener:null, filter:"all", statsOpen:false, confirm:null, awaiting:null, fingerprint:""});
let state=initial();
export function resetPack(){
 document.querySelector<HTMLDialogElement>("#fp-inspector[open]")?.close();
 state=initial();
}
export function packCardOpen(){return !!document.querySelector("#fp-inspector[open]");}

export function rejectPackCommand(message:string){if(state.awaiting && /没有这件|无法强化|强化等级|只有武器|金币不足|稍后重试|操作太快|操作过于频繁|保存失败/.test(message)){state.awaiting=null;return true;}return false;}
export function acknowledgePackSync(){state.awaiting=null;}
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text="")=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
function button(text:string, cls:string, key:string, fn:()=>void){const b=make("button",cls,text);b.type="button";b.dataset.packKey=key;b.onclick=fn;return b;}
function art(id:string){const i=make("img","relic-icon");i.src=itemIcon(id);i.alt="";i.draggable=false;return i;}
const fullName=(i:ItemInstance)=>`${ITEMS[i.itemId]?.name??i.itemId}${i.plus?` +${i.plus}`:""}`;
const tier=(i:ItemInstance)=>QUALITY_NAMES[i.q??0]??"普通";
const plain=(v:number)=>String(+v.toFixed(2));
const pct=(v:number)=>plain(v*100)+"%";
const rows:Array<[keyof DerivedStats,string,(n:number)=>string,number?]>=[
 ["dmg","武器伤害",plain],["cd","攻击间隔",v=>plain(v)+" 秒",-1],["crit","暴击率",pct],["range","攻击距离",plain],
 ["arc","攻击弧度",v=>plain(v)+" rad"],["knockback","击退",plain],["maxHp","生命上限",plain],
 ["maxMp","法力上限",plain],["dr","减伤",pct],["dodge","闪避",pct],["lifesteal","吸血",pct],["lowHpBonus","濒死增伤",pct],
 ["speed","移动速度",plain],["manaRegen","法力回复",v=>plain(v)+"/秒"],["spellPower","法术强度",v=>"×"+plain(v)],
 ["slow","命中减速",pct],["slowMs","减速时长",v=>plain(v/1000)+" 秒"]];
const projectile=(s:DerivedStats)=>s.projectile==="arrow"?"箭矢":s.projectile==="bolt"?"法弹":"近战";
function comparison(now:DerivedStats,after:DerivedStats) {
 const list=make("div","fp-delta");
 for(const [k,label,fmt,direction=1] of rows){const a=now[k],b=after[k]; if(typeof a!=="number"||typeof b!=="number"||Math.abs(a-b)<0.00001)continue;
  const line=make("div","fp-stat");line.append(make("span","",label),make("s","",fmt(a)),make("strong",(b-a)*direction>0?"fp-gain":"fp-loss",fmt(b)));list.append(line);}
 for(const [name,a,b] of [["攻击方式",projectile(now),projectile(after)],["碎岩能力",now.breaksCrack?"有":"无",after.breaksCrack?"有":"无"]]){
  if(a===b) continue;const line=make("div","fp-stat");line.append(make("span","",name),make("s","",a),make("strong","",b));list.append(line);}
 return list;
}
const ord=(n:number)=>String(n).padStart(2,"0");

// Present the selected instance, not a static item catalogue entry. Use the
// same formulas as the server for enhancements/affixes and equipment changes.
function itemMetrics(i:ItemInstance,after:DerivedStats){
 const d=ITEMS[i.itemId], self=deriveStats([i],{[d.slot]:i.uid});
 const group=make("section","fp-metrics");
 const grid=make("dl","fp-metric-grid");
 function tile(k:string,v:string){
  const cell=make("div","fp-metric");
  cell.append(make("dt","",k),make("dd","",v)); grid.append(cell);
 }
 if(d.slot==="weapon"){
  tile("武器伤害",plain(self.dmg));tile("攻击间隔",plain(self.cd)+" 秒");
  tile("暴击率",pct(self.crit));tile("攻击距离",plain(self.range));
 }else if(d.spell){
  const sp=d.spell;
  tile("法力消耗",plain(sp.cost));tile("冷却时间",plain(sp.cd)+" 秒");
  tile(sp.type==="blink"?"闪现距离":sp.type==="heal"?"基础治疗":"基础威力",plain(sp.power));
  if(sp.bounces)tile("最多目标",String(sp.bounces));else if(sp.radius)tile("作用半径",plain(sp.radius));
 }else{
  // These are total stats with this piece worn, not misleading item-only stats.
  const keys=(d.slot==="armor"?["maxHp","dr"]:[]) as (keyof DerivedStats)[];
  const affected:[boolean,keyof DerivedStats][]=[
   [!!(d.maxHp || i.plus), "maxHp"],[!!(d.maxMp || d.slot==="trinket"&&i.plus),"maxMp"],
   [!!d.speedPct,"speed"],[!!d.dodge,"dodge"],[!!d.lifesteal,"lifesteal"],
   [!!d.crit,"crit"],[!!d.spellPower,"spellPower"],[!!d.manaRegen,"manaRegen"],[!!d.lowHpBonus,"lowHpBonus"]];
  const affixKeys:Record<string,keyof DerivedStats>={atk:"dmg",hp:"maxHp",mp:"maxMp",crit:"crit",dr:"dr",dodge:"dodge",speed:"speed",lifesteal:"lifesteal",spell:"spellPower",regen:"manaRegen"};
  for(const [active,key] of affected)if(active)keys.push(key);
  for(const affix of i.affixes??[])keys.push(affixKeys[affix.k]);
  for(const key of new Set(keys)){const row=rows.find(r=>r[0]===key),n=after[key];if(row&&typeof n==="number")tile(row[1],row[2](n));}
 }
 group.append(make("h4","fp-subtitle",d.slot==="weapon"?"本件属性 · 含强化及词条":d.spell?"法术属性":"穿戴后角色属性"),grid);
 return group;
}
export function showPack(body:HTMLElement,v:View) {
 const card=body.closest<HTMLElement>(".modal-card");
 const focused=document.activeElement instanceof HTMLElement?document.activeElement.dataset.packKey:undefined;
 const scroll=card?.scrollTop??0;
 const fp=JSON.stringify([v.items,v.equipped,v.gold,v.ready]);if(fp!==state.fingerprint){state.awaiting=null;state.confirm=null;state.fingerprint=fp;}
 const all=v.items.filter(i=>!!ITEMS[i.itemId]);
 const displayed=all.filter(i=>state.filter==="all"||ITEMS[i.itemId].slot===state.filter);
 const selected=all.find(i=>i.uid===state.uid);
 const lost=!!state.opener&&!selected;
 const from=state.opener;
 if(lost){state.uid=null;state.opener=null;state.confirm=null;}
 const refresh=()=>showPack(body,v);
 const select=(uid:string, opener:string)=>{state.uid=uid;state.opener=opener;state.confirm=null;refresh();};
 const shell=make("div","field-pack");
 // One quiet summary above the loadout. The modal header is the only title.
 const mast=make("div","fp-rack-caption");
 const worn=EQUIP_SLOTS.filter(slot=>all.some(i=>v.equipped[slot]===i.uid)).length;
 const rackLabel=make("span","fp-rack-label","已装备");
 rackLabel.append(make("small","",worn+" / "+EQUIP_SLOTS.length));
 const purse=make("span","fp-wallet");purse.append(make("span","","金币"),make("b","",String(v.gold)));
 mast.append(rackLabel,purse);shell.append(mast);
 const gear=make("div","fp-gear");gear.setAttribute("aria-label","已装备");gear.setAttribute("role","group");
 for(const slot of EQUIP_SLOTS){
  const i=all.find(x=>x.uid===v.equipped[slot]);
  const b=button("","fp-gear-btn","gear-"+slot,()=>{if(i)select(i.uid,"gear-"+slot)});
  b.disabled=!i;b.setAttribute("aria-haspopup","dialog");b.title=i?fullName(i):"此部位未装备";
  b.setAttribute("aria-label",SLOT_NAMES[slot]+"："+(i?fullName(i):"空"));
  const top=make("span","fp-gear-top");
  if(i)top.append(art(i.itemId));else top.append(make("span","fp-empty","—"));
  top.append(make("small","",SLOT_NAMES[slot]));
  b.append(top,make("b","fp-equipped-name",i?fullName(i):"未装备"));gear.append(b);
 }
 shell.append(gear);
 const columns=make("div","fp-columns");const collection=make("section","fp-collection");
 const section=make("div","fp-section");section.append(make("b","","随身物品"),make("small","","轻点查看属性"));collection.append(section);
 const filters=make("div","fp-filters");filters.setAttribute("role","group");filters.setAttribute("aria-label","按部位筛选");
 for(const f of ["all",...EQUIP_SLOTS] as const){
  const n=all.filter(i=>f==="all"||ITEMS[i.itemId].slot===f).length;
  const label=f==="all"?"全部":SLOT_NAMES[f];
  const b=button("","fp-tab","filter-"+f,()=>{state.filter=f;state.confirm=null;refresh()});
  b.append(make("span","",label),make("small","",String(n)));b.setAttribute("aria-label",label+"，"+n+" 件");
  b.setAttribute("aria-pressed",String(state.filter===f));filters.append(b);
 }
 collection.append(filters);
 // Preserve instance identity/ordinals. Copies always stay adjacent; sort
 // group headers by equipped → highest quality → canonical item definition.
 const groups=new Map<string,ItemInstance[]>(), ordinal=new Map<string,number>();
 const catalogOrder=new Map(Object.keys(ITEMS).map((id,index)=>[id,index]));
 for(const i of all){const group=groups.get(i.itemId)??[];group.push(i);groups.set(i.itemId,group);ordinal.set(i.uid,group.length);}
 const sorted=(slot:EquipSlot)=>{
  const blocks=Array.from(groups.entries()).filter(([id])=>ITEMS[id].slot===slot);
  const isWorn=(group:ItemInstance[])=>group.some(i=>v.equipped[slot]===i.uid);
  const highest=(group:ItemInstance[])=>group.reduce((max,i)=>Math.max(max,i.q??0),0);
  blocks.sort(([a,ag],[b,bg])=>Number(isWorn(bg))-Number(isWorn(ag))||highest(bg)-highest(ag)||(catalogOrder.get(a)??0)-(catalogOrder.get(b)??0));
  return blocks.flatMap(([,items])=>[...items].sort((x,y)=>Number(v.equipped[slot]===y.uid)-Number(v.equipped[slot]===x.uid)||(y.q??0)-(x.q??0)||(y.plus??0)-(x.plus??0)||(ordinal.get(x.uid)??0)-(ordinal.get(y.uid)??0)));
 };
 for(const slot of EQUIP_SLOTS){
  if(state.filter!=="all"&&state.filter!==slot)continue;
  const items=sorted(slot);if(!items.length)continue;
  const band=make("section","fp-band");band.setAttribute("aria-label",SLOT_NAMES[slot]);
  if(state.filter==="all"){const heading=make("h4","fp-band-label",SLOT_NAMES[slot]);band.append(heading);}
  const grid=make("div","fp-grid");grid.setAttribute("aria-label",SLOT_NAMES[slot]+"物品格");
  for(const i of items){
   const q=i.q??0,isOn=v.equipped[slot]===i.uid;
   const btn=button("","fp-item bag-slot q-"+q+(isOn?" equipped":"")+(i.uid===state.uid?" selected":""),"item-"+i.uid,()=>select(i.uid,"item-"+i.uid));
   const n=ordinal.get(i.uid)??1,duplicate=(groups.get(i.itemId)?.length??0)>1;
   const copyNumber=duplicate?" · "+String(n):"";
   btn.setAttribute("aria-label",fullName(i)+copyNumber+"，"+tier(i)+(isOn?"，已装备":""));
   btn.setAttribute("aria-haspopup","dialog");btn.title=btn.getAttribute("aria-label")!;
   btn.append(art(i.itemId),make("span","fp-cell-name",ITEMS[i.itemId].name+copyNumber));
   if(isOn){const check=make("span","fp-worn-check","✓");check.setAttribute("aria-hidden","true");btn.append(check);}
   if(i.plus)btn.append(make("small","fp-plus","+"+i.plus));grid.append(btn);
  }
  band.append(grid);collection.append(band);
 }
 if(!displayed.length)collection.append(make("p","fp-nothing","这个分类还没有物品。"));
 const stats=deriveStats(v.items,v.equipped);
 const details=make("details","fp-record");details.open=state.statsOpen;
 details.addEventListener("toggle",()=>{if(details.isConnected)state.statsOpen=details.open});
 const summary=make("summary","","查看当前角色属性");summary.dataset.packKey="stats";details.append(summary);
 for(const [k,label,fmt] of rows){const n=stats[k];if(typeof n!=="number")continue;const l=make("div","fp-stat");l.append(make("span","",label),make("b","",fmt(n)));details.append(l);}
 collection.append(details);
 columns.append(collection);

 shell.append(columns);
 const old=body.querySelector(":scope > .fp-library");
 shell.classList.add("fp-library");
 if(old)old.replaceWith(shell);else body.replaceChildren(shell);
 const buttonFor=(key:string|null|undefined)=>key?Array.from(body.querySelectorAll<HTMLElement>("[data-pack-key]")).find(n=>n.dataset.packKey===key):undefined;
 let dialog=body.querySelector<HTMLDialogElement>("#fp-inspector");
 if(!dialog){dialog=make("dialog","field-pack fp-inspector");dialog.id="fp-inspector";dialog.setAttribute("aria-labelledby","fp-inspector-title");body.append(dialog);}
 const pop=dialog, wasOpen=pop.open;
 if(!state.opener || !selected){
  if(pop.open)pop.close();pop.replaceChildren();
  const target=buttonFor(lost?from:focused)??(lost?buttonFor("filter-"+state.filter):undefined);
  target?.focus({preventScroll:true});if(card)card.scrollTop=scroll;return;
 }
 const previousBodyScroll=pop.querySelector<HTMLElement>(".fp-inspect-body")?.scrollTop??0;
 const close=()=>{const key=state.opener;state.opener=null;state.confirm=null;pop.close();pop.replaceChildren();(buttonFor(key)??buttonFor("filter-"+state.filter))?.focus({preventScroll:true});if(card)card.scrollTop=scroll;};
 const back=()=>{if(state.confirm){state.confirm=null;refresh();buttonFor("enhance")?.focus({preventScroll:true});}else close();};
 pop.oncancel=e=>{e.preventDefault();back();};
 pop.onkeydown=e=>{
  if(e.key==="Escape"){e.preventDefault();e.stopPropagation();if(!e.isComposing)back();}
  if(e.key==="Tab"){
   const btns=Array.from(pop.querySelectorAll<HTMLElement>("button:not(:disabled),[tabindex='0']")).filter(n=>n.getClientRects().length);
   if(btns.length&&((e.shiftKey&&document.activeElement===btns[0])||(!e.shiftKey&&document.activeElement===btns.at(-1)))){e.preventDefault();btns[e.shiftKey?btns.length-1:0].focus();}
  }
 };
 let outsideDown=false;
 const outside=(e:MouseEvent)=>{const r=pop.getBoundingClientRect();return e.target===pop&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);};
 pop.onpointerdown=e=>{outsideDown=outside(e);};
 pop.onclick=e=>{if(outsideDown&&outside(e))back();outsideDown=false;};
 const sheet=make("section","fp-inspect-body fp-sheet bag-detail");
 const head=make("header","fp-inspect-head");
 const footer=make("footer","fp-inspect-foot");
 {
  const d=ITEMS[selected.itemId],q=selected.q??0,on=v.equipped[d.slot]===selected.uid;
  const sheetHead=make("div","fp-sheet-head");const emblem=make("span","fp-emblem q-"+q);emblem.append(art(d.id));
  const itemTitle=make("div","fp-item-title");itemTitle.append(make("small","fp-eyebrow","RELIC  /  "+SLOT_NAMES[d.slot]),make("strong","",fullName(selected)),make("span","fp-grade q-"+q,tier(selected)+(on?" · 已装备":" · 未装备")));
  itemTitle.querySelector("strong")!.id="fp-inspector-title";
  const exit=button("×","fp-inspect-close","detail-close",close);exit.setAttribute("aria-label","关闭物品详情");exit.title="返回背包";exit.autofocus=true;
  sheetHead.append(emblem,itemTitle,exit);head.append(sheetHead);
  const loadout={...v.equipped,[d.slot]:selected.uid}, after=deriveStats(v.items,loadout);
  sheet.append(itemMetrics(selected,after),make("p","fp-desc",d.desc));
  if(selected.affixes?.length)sheet.append(make("p","fp-affix",selected.affixes.map(affixText).join(" · ")));
  const copy=all.filter(x=>x.itemId===selected.itemId);if(copy.length>1)sheet.append(make("p","fp-copyinfo",`同名物品 ${ord(copy.findIndex(x=>x.uid===selected.uid)+1)} / ${ord(copy.length)}，仅操作当前这件。`));
  if(d.set&&SETS[d.set]){const set=SETS[d.set];const worn=Object.values(v.equipped).map(uid=>all.find(i=>i.uid===uid)?.itemId).filter(id=>id&&set.pieces.includes(id)).length;
   const next=Object.values(loadout).map(uid=>all.find(i=>i.uid===uid)?.itemId).filter(id=>id&&set.pieces.includes(id)).length;
   sheet.append(make("p","fp-set",`${set.name} · ${worn}${next!==worn?" → "+next:""}/${set.need} 件　${set.desc}`));}
  if(!on){const current=all.find(i=>i.uid===v.equipped[d.slot]);sheet.append(make("h4","","换装对比"),make("p","fp-compareto","替换："+(current?fullName(current):"空槽")));
   const list=comparison(stats,after);if(list.childElementCount)sheet.append(list);else sheet.append(make("p","fp-compareto",d.slot==="spell"?"更换快捷施法，不改变基础数值。":"角色基础数值不变。"));}
  const actions=make("div","fp-actions");
  const btn=button(on?"卸下":"装备","btn primary","wear",()=>{if(v.ready)v.equip(on?null:selected.uid,d.slot);});
  btn.disabled=!v.ready;actions.append(btn);
  if(d.slot!=="spell"){
   const cost=enhanceCost(selected),plus=selected.plus??0;const can=v.ready&&v.gold>=cost&&plus<MAX_PLUS&&state.awaiting!==selected.uid;
   const eb=button(plus>=MAX_PLUS?"已达 +"+MAX_PLUS:state.awaiting===selected.uid?"等待确认…":"强化 · "+cost+" 金币","btn","enhance",()=>{if(can){state.confirm=selected.uid;refresh();document.querySelector<HTMLElement>('[data-pack-key="cancel-enhance"]')?.focus({preventScroll:true});}});
   eb.disabled=!can;actions.append(eb);
  }
  if(state.confirm!==selected.uid)footer.append(actions);
  if(state.confirm===selected.uid){const ask=make("div","fp-confirm");ask.setAttribute("aria-label","确认强化");
   ask.append(make("p","","花费 "+enhanceCost(selected)+" 金币，将当前这件强化到 +"+((selected.plus??0)+1)+"？"));
   ask.append(button("取消","btn","cancel-enhance",()=>{state.confirm=null;refresh();document.querySelector<HTMLElement>('[data-pack-key="enhance"]')?.focus({preventScroll:true});}),
      button("确认强化","btn primary","confirm-enhance",()=>{if(!v.ready||state.confirm!==selected.uid)return;state.confirm=null;state.awaiting=selected.uid;v.enhance(selected.uid);refresh();}));footer.append(ask);}
 }
 pop.replaceChildren(head,sheet,footer);
 if(!wasOpen){pop.showModal();buttonFor("detail-close")?.focus({preventScroll:true});}
 else {const b=buttonFor(focused);if(b&&pop.contains(b)&&!b.matches(":disabled"))b.focus({preventScroll:true});else buttonFor("detail-close")?.focus({preventScroll:true});}
 sheet.scrollTop=wasOpen?previousBodyScroll:0;
 if(card)card.scrollTop=scroll;
}
