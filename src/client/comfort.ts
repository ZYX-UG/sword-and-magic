type Prefs = { shake: "system"|"gentle"|"off"|"full"; size: "normal"|"large"|"compact"; hand: "left"|"right"; height: "low"|"raised" };
const values = {shake:["system","gentle","off","full"], size:["normal","large","compact"], hand:["left","right"], height:["low","raised"]} as const;
const initial:Prefs={shake:"system",size:"normal",hand:"left",height:"low"};
const key="sword:comfort-v1";
const prefs:Prefs={...initial};
const os=matchMedia("(prefers-reduced-motion: reduce)");
try {
  const v=JSON.parse(localStorage.getItem(key)||"null");
  for(const k of Object.keys(initial) as (keyof Prefs)[]) {
    if(v && (values[k] as readonly string[]).includes(v[k])) Object.assign(prefs,{[k]:v[k]});
  }
} catch { /* storage may be unavailable in private windows */ }
function apply(){
  const hud=document.getElementById("hud"); if(!hud)return;
  hud.dataset.thumbSize=prefs.size; hud.dataset.stickSide=prefs.hand; hud.dataset.thumbHeight=prefs.height;
}
export function shakeFactor() { return prefs.shake==="off"?0:prefs.shake==="gentle"?.25:prefs.shake==="full"?1:os.matches?.25:1; }
export function initComfort(){apply();}
export function bindComfort(panel:HTMLElement){
 const groups=[["shake","镜头摇晃",["跟随系统","轻微","关闭","完整"]],["size","按键尺寸",["标准","加大","紧凑"]],["hand","摇杆位置",["左侧","右侧"]],["height","底部位置",["靠下","上移"]]] as const;
 const box=document.createElement("section");box.className="comfort-card";
 const title=document.createElement("h3");title.textContent="显示与触控";box.append(title);
 const note=document.createElement("p");note.className="hint";note.textContent="仅保存在本机。跟随系统会在系统开启减少动态效果时减弱摇晃；触屏布局不改变动作判定。";box.append(note);
 const refresh=()=>{for(const b of box.querySelectorAll<HTMLButtonElement>("button[data-pref]"))b.setAttribute("aria-pressed",String(prefs[b.dataset.pref as keyof Prefs]===b.value));};
 for(const [k,label,names] of groups){
   const group=document.createElement("div");group.className="comfort-row";group.setAttribute("role","group");group.setAttribute("aria-label",label);
   const l=document.createElement("span");l.textContent=label;group.append(l);
   for(const [i,value] of values[k].entries()){
      const b=document.createElement("button");b.type="button";b.className="btn";b.dataset.pref=k;b.value=value;b.textContent=names[i];
      b.onclick=()=>{Object.assign(prefs,{[k]:value});apply();refresh();try{localStorage.setItem(key,JSON.stringify(prefs))}catch{/* local only */}};group.append(b);
   }
   box.append(group);
 }
 panel.replaceChildren(box);refresh();
}
