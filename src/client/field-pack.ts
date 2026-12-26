// Render from the authoritative bag; a selection is an instance uid, not an item type.
import {ITEMS, EQUIP_SLOTS, SLOT_NAMES, SETS, QUALITY_NAMES, MAX_PLUS, deriveStats, enhanceCost, affixText} from "../shared/items";
import type {Equipment, EquipSlot, ItemInstance, DerivedStats} from "../shared/items";
import {itemIcon} from "./relic-icons";

type View = { items:ItemInstance[]; equipped:Equipment; gold:number; name:string; ready:boolean;
 equip:(uid:string|null,slot:EquipSlot)=>void; enhance:(uid:string)=>void };
type State = { uid:string|null; filter:EquipSlot|"all"; statsOpen:boolean; confirm:string|null; awaiting:string|null; fingerprint:string };
const initial=():State=>({uid:null, filter:"all", statsOpen:false, confirm:null, awaiting:null, fingerprint:""});
let state=initial();
export function resetPack(){state=initial();}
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
export function showPack(body:HTMLElement,v:View) {
 const card=body.closest<HTMLElement>(".modal-card");
 const focused=document.activeElement instanceof HTMLElement?document.activeElement.dataset.packKey:undefined;
 const scroll=card?.scrollTop??0;
 const fp=JSON.stringify([v.items,v.equipped,v.gold,v.ready]);if(fp!==state.fingerprint){state.awaiting=null;state.confirm=null;state.fingerprint=fp;}
 const all=v.items.filter(i=>!!ITEMS[i.itemId]);
 const displayed=all.filter(i=>state.filter==="all"||ITEMS[i.itemId].slot===state.filter);
 if(!displayed.some(i=>i.uid===state.uid))state.uid=displayed[0]?.uid??null;
 const selected=displayed.find(i=>i.uid===state.uid);
 const refresh=()=>showPack(body,v);
 const select=(uid:string, resetFilter=false)=>{if(resetFilter)state.filter="all";state.uid=uid;state.confirm=null;refresh();};
 const shell=make("div","field-pack");
 const mast=make("div","fp-mast");const title=make("div","fp-mast-text");
 title.append(make("span","fp-eyebrow","FRONTIER  /  FIELD KIT"),make("strong","","冒险行囊"));
 const meta=make("div","fp-purse");meta.append(make("span","","持有金币"),make("b","",String(v.gold)));mast.append(title,meta);shell.append(mast);

 const gear=make("div","fp-gear");gear.setAttribute("aria-label","已装备");
 for(const s of EQUIP_SLOTS){
  const i=all.find(x=>x.uid===v.equipped[s]);const b=button("","fp-gear-btn","gear-"+s,()=>{if(i)select(i.uid,true)});
  b.disabled=!i;b.title=i?fullName(i):"此部位未装备";b.setAttribute("aria-label",SLOT_NAMES[s]+"："+(i?fullName(i):"空"));
  if(i)b.append(art(i.itemId));else b.append(make("span","fp-empty","◇"));
  const t=make("span","fp-gear-caption");t.append(make("small","",SLOT_NAMES[s]),make("b","",i?fullName(i):"未装备"));b.append(t);gear.append(b);
 }
 shell.append(gear);
 const columns=make("div","fp-columns");const collection=make("section","fp-collection");
 const titleRow=make("div","fp-section");titleRow.append(make("b","","随身物品"),make("span","",`${ord(displayed.length)} / ${ord(all.length)}`));collection.append(titleRow);
 const filters=make("div","fp-filters");filters.setAttribute("aria-label","按部位筛选");
 for(const f of ["all",...EQUIP_SLOTS] as const){const b=button(f==="all"?"全部":SLOT_NAMES[f],"fp-tab","filter-"+f,()=>{state.filter=f;state.confirm=null;refresh()});b.setAttribute("aria-pressed",String(state.filter===f));filters.append(b);}
 collection.append(filters);
 const grid=make("div","fp-grid");grid.setAttribute("aria-label","物品格");
 const totals=new Map<string,number>();const variants=new Map<string,number>();
 all.forEach(i=>totals.set(i.itemId,(totals.get(i.itemId)??0)+1));
 all.forEach(i=>{variants.set(i.itemId,(variants.get(i.itemId)??0)+1);if(!displayed.includes(i))return;
  const q=i.q??0, isOn=v.equipped[ITEMS[i.itemId].slot]===i.uid;
  const b=button("","fp-item bag-slot q-"+q+(isOn?" equipped":"")+(i.uid===state.uid?" selected":""),"item-"+i.uid,()=>select(i.uid));
  const mark=(totals.get(i.itemId)??0)>1?" · "+ord(variants.get(i.itemId)!):"";
  b.setAttribute("aria-label",fullName(i)+mark+"，"+tier(i)+(isOn?"，已装备":"")); b.setAttribute("aria-pressed",String(i.uid===state.uid));b.title=b.getAttribute("aria-label")!;
  b.append(art(i.itemId));if(isOn)b.append(make("small","fp-on","装"));if(i.plus)b.append(make("small","fp-plus","+"+i.plus));if(mark)b.append(make("small","fp-copy",ord(variants.get(i.itemId)!)));
  const tierbar=make("span","fp-tierline");tierbar.setAttribute("aria-hidden","true");b.append(tierbar);grid.append(b);
 });
 collection.append(grid);
 if(!displayed.length)collection.append(make("p","fp-nothing","这个分类还没有物品。"));
 const stats=deriveStats(v.items,v.equipped);
 const details=make("details","fp-record");details.open=state.statsOpen;
 details.addEventListener("toggle",()=>{if(details.isConnected)state.statsOpen=details.open});
 const summary=make("summary","","查看当前角色属性");summary.dataset.packKey="stats";details.append(summary);
 for(const [k,label,fmt] of rows){const n=stats[k];if(typeof n!=="number")continue;const l=make("div","fp-stat");l.append(make("span","",label),make("b","",fmt(n)));details.append(l);}
 collection.append(details);
 columns.append(collection);

 const sheet=make("section","fp-sheet bag-detail");sheet.setAttribute("aria-label","物品详情");
 if(selected){
  const d=ITEMS[selected.itemId],q=selected.q??0,on=v.equipped[d.slot]===selected.uid;
  const sheetHead=make("div","fp-sheet-head");const emblem=make("span","fp-emblem q-"+q);emblem.append(art(d.id));
  const itemTitle=make("div","fp-item-title");itemTitle.append(make("small","fp-eyebrow","RELIC  /  "+SLOT_NAMES[d.slot]),make("strong","",fullName(selected)),make("span","fp-grade q-"+q,tier(selected)+(on?" · 已装备":" · 未装备")));
  sheetHead.append(emblem,itemTitle);sheet.append(sheetHead,make("p","fp-desc",d.desc));
  if(selected.affixes?.length)sheet.append(make("p","fp-affix",selected.affixes.map(affixText).join(" · ")));
  const copy=all.filter(x=>x.itemId===selected.itemId);if(copy.length>1)sheet.append(make("p","fp-copyinfo",`同名物品 ${ord(copy.findIndex(x=>x.uid===selected.uid)+1)} / ${ord(copy.length)}，仅操作当前这件。`));
  const loadout={...v.equipped,[d.slot]:selected.uid};
  if(d.set&&SETS[d.set]){const set=SETS[d.set];const worn=Object.values(v.equipped).map(uid=>all.find(i=>i.uid===uid)?.itemId).filter(id=>id&&set.pieces.includes(id)).length;
   const next=Object.values(loadout).map(uid=>all.find(i=>i.uid===uid)?.itemId).filter(id=>id&&set.pieces.includes(id)).length;
   sheet.append(make("p","fp-set",`${set.name} · ${worn}${next!==worn?" → "+next:""}/${set.need} 件　${set.desc}`));}
  if(!on){const current=all.find(i=>i.uid===v.equipped[d.slot]);sheet.append(make("h4","","换装对比"),make("p","fp-compareto","替换："+(current?fullName(current):"空槽")));
   const list=comparison(stats,deriveStats(v.items,loadout));if(list.childElementCount)sheet.append(list);else sheet.append(make("p","fp-compareto",d.slot==="spell"?"更换快捷施法，不改变基础数值。":"角色基础数值不变。"));}
  if(d.spell){const strip=make("p","fp-spell",`消耗 ${d.spell.cost} 法力　·　冷却 ${d.spell.cd} 秒`);sheet.append(strip);}
  const actions=make("div","fp-actions");
  const btn=button(on?"卸下":"装备","btn primary","wear",()=>{if(v.ready)v.equip(on?null:selected.uid,d.slot);});
  btn.disabled=!v.ready;actions.append(btn);
  if(d.slot!=="spell"){
   const cost=enhanceCost(selected),plus=selected.plus??0;const can=v.ready&&v.gold>=cost&&plus<MAX_PLUS&&state.awaiting!==selected.uid;
   const eb=button(plus>=MAX_PLUS?"已达 +"+MAX_PLUS:state.awaiting===selected.uid?"等待确认…":"强化 · "+cost+" 金币","btn","enhance",()=>{if(can){state.confirm=selected.uid;refresh();document.querySelector<HTMLElement>('[data-pack-key="cancel-enhance"]')?.focus({preventScroll:true});}});
   eb.disabled=!can;actions.append(eb);
  }
  sheet.append(actions);
  if(state.confirm===selected.uid){const ask=make("div","fp-confirm");ask.setAttribute("aria-label","确认强化");
   ask.append(make("p","","花费 "+enhanceCost(selected)+" 金币，将当前这件强化到 +"+((selected.plus??0)+1)+"？"));
   ask.append(button("取消","btn","cancel-enhance",()=>{state.confirm=null;refresh();document.querySelector<HTMLElement>('[data-pack-key="enhance"]')?.focus({preventScroll:true});}),
      button("确认强化","btn primary","confirm-enhance",()=>{if(!v.ready||state.confirm!==selected.uid)return;state.confirm=null;state.awaiting=selected.uid;v.enhance(selected.uid);refresh();}));sheet.append(ask);}
 }else sheet.append(make("p","fp-nothing","选择物品以查看详情。"));
 columns.append(sheet);shell.append(columns);body.replaceChildren(shell);
 if(focused){Array.from(body.querySelectorAll<HTMLElement>("[data-pack-key]")).find(x=>x.dataset.packKey===focused)?.focus({preventScroll:true});}
 if(card)card.scrollTop=scroll;
}
