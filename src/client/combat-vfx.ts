// Cosmetic only. Inputs are either a local wind-up or facts already presented by
// GameScene. No global timers, collisions, velocities, audio or packets here.
import type Phaser from "phaser";
import { shakeFactor } from "./comfort";

type Point = {x:number; y:number};
type Kind = "swing"|"windup"|"impact"|"fireball"|"heal"|"blink"|"chain"|"novaSpell"|"meteor";
type Mark = { kind:Kind; tag:string; x:number; y:number; a:number; r:number;
  at:number; life:number; seed:number; toX?:number; toY?:number; pts?:Point[] };
export interface SpellEvent { kind:string; x?:number; y?:number; x2?:number; y2?:number; radius?:number; points?:Point[] }
export interface ImpactStyle { crit?:boolean; shield?:boolean; hurt?:boolean; predicted?:boolean; accentOnly?:boolean }
type Trail = {kind:string; x:number;y:number; angle:number; length:number; at:number};
type G = Phaser.GameObjects.Graphics;

const TAU=Math.PI*2, ink=0x202d41, ivory=0xfff1cb;
const MAX_MARKS=46, MAX_TRAILS=36;
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));
const ok=(x:unknown):x is number=>typeof x==="number" && Number.isFinite(x);
const tip=(p:number)=>1-Math.pow(1-p,2);
const rgba=(g:G,color:number,alpha:number)=>g.fillStyle(color,clamp(alpha,0,1));
type P=[number,number];
function pt(x:number,y:number,a:number,r:number):P {return [x+Math.cos(a)*r,y+Math.sin(a)*r];}
function axis(x:number,y:number,a:number,f:number,s:number):P {
  const c=Math.cos(a),n=Math.sin(a);return [x+c*f-n*s,y+n*f+c*s];
}
function poly(g:G,p:P[],color:number,alpha:number) {
  if(p.length<3||alpha<.015)return;
  rgba(g,color,alpha);g.beginPath();g.moveTo(p[0][0],p[0][1]);
  for(let i=1;i<p.length;i++) g.lineTo(p[i][0],p[i][1]);
  g.closePath();g.fillPath();
}
function line(g:G,p:P[],color:number,w:number,alpha:number){
  if(p.length<2||alpha<.015)return;
  g.lineStyle(w,color,clamp(alpha,0,1));g.beginPath();g.moveTo(p[0][0],p[0][1]);
  for(let i=1;i<p.length;i++) g.lineTo(p[i][0],p[i][1]); g.strokePath();
}
// A lozenge, not a scaled circle: facets keep their edge on a phone.
function shard(g:G,x:number,y:number,a:number,len:number,w:number,c:number,h:number,al:number){
  const t=axis(x,y,a,len,0),l=axis(x,y,a,0,-w),b=axis(x,y,a,-len*.54,0),r=axis(x,y,a,0,w);
  poly(g,[t,l,b,r],c,al);poly(g,[t,r,b],h,al*.9);
}
function star(g:G,x:number,y:number,s:number,c:number,al:number){
  poly(g,[[x,y-s],[x+s*.23,y-s*.22],[x+s*.72,y],[x+s*.21,y+s*.21],
    [x,y+s],[x-s*.19,y+s*.22],[x-s*.72,y],[x-s*.2,y-s*.2]],c,al);
}
function arc(g:G,x:number,y:number,r:number,st:number,en:number,c:number,w:number,al:number,sy=1){
  const n=Math.min(20,Math.max(3,Math.ceil(Math.abs(en-st)*4))),p:P[]=[];
  for(let i=0;i<=n;i++){const a=st+(en-st)*i/n;p.push([x+Math.cos(a)*r,y+Math.sin(a)*r*sy]);}
  line(g,p,c,w,al);
}
function slash(g:G,x:number,y:number,r:number,st:number,en:number,width:number,col:number,edge:number,al:number){
  const p:P[]=[],q:P[]=[],n=12;
  for(let i=0;i<=n;i++){const t=i/n,ang=st+(en-st)*t;
    const radius=r*(.80+.22*t),thick=width*Math.pow(Math.sin(t*Math.PI),.7)*(.5+.5*t);
    p.push(pt(x,y,ang,radius));q.push(pt(x,y,ang,radius-thick));}
  poly(g,p.concat(q.reverse()),col,al);line(g,p.slice(4),edge,1.5,al*.95);
}
const weapons:Record<string,[number,number]>={iron_sword:[0x80b5bd,0xe6ffff],great_sword:[0xca7837,0xffdf8c],
  twin_daggers:[0x9861c4,0xf2ccff],blood_reaper:[0xb33359,0xffa29b],starfall_blade:[0xcb9139,0xfff3aa],
  ember_staff:[0xd95728,0xffbd69],frost_wand:[0x5095ca,0xc3fbff],comet_staff:[0xa274c3,0xffe9a4],storm_bow:[0xb1a454,0xe5ff9a]};
const spellColor:Record<string,number>={fireball:0xff9955,heal:0x80ecae,blink:0xc3a3ff,
  nova:0x97e8ff,frost_nova:0x97e8ff,chain:0x8ceaff,chain_lightning:0x8ceaff,meteor:0xffca70};
const spellTypes=new Set(["fireball","heal","blink","chain","novaSpell","meteor"]);

export class CombatVfx {
  private g:G; private list:Mark[]=[];private trails=new Map<number,Trail>();private serial=0;
  private dirty=false; private contacts=new Set<string>();
  constructor(private scene:Phaser.Scene){
    // Below all attack warnings (5200), names and HUD; never add a fullscreen layer.
    this.g=scene.add.graphics().setDepth(4470);
  }
  reset(){this.list.length=0;this.trails.clear();this.contacts.clear();this.g.clear();this.dirty=false;}
  confirmContact(aid:unknown,target:unknown){
    if(typeof aid!=="number"||!Number.isSafeInteger(aid)||aid<1||typeof target!=="string"||!target)return true;
    const key=aid+":"+target;
    if(this.contacts.has(key))return false;
    this.contacts.add(key);
    if(this.contacts.size>180)this.contacts.delete(this.contacts.values().next().value!);
    return true;
  }
  private add(kind:Kind,tag:string,x:number,y:number,a:number,r:number,life:number) {
    if(!ok(x)||!ok(y))return;
    const m:Mark={kind,tag,x,y,a:ok(a)?a:0,r,at:this.scene.time.now,life,seed:++this.serial};
    if(this.list.length>=MAX_MARKS)this.list.shift();this.list.push(m);return m;
  }
  swing(x:number,y:number,aim:number,weapon:string,range=42){
    const w=Object.hasOwn(weapons,weapon)?weapon:"fist";
    this.add("swing",w,x,y-10,aim,clamp(range*.73,18,66),w==="great_sword"?255:w==="twin_daggers"?170:205);
  }
  windup(x:number,y:number,aim:number,spell:string){
    this.add("windup",spell,x,y-10,aim,18,190);
  }
  impact(x:number,y:number,o:ImpactStyle={}){
    // Existing prediction ledger owns dedup. A confirmed crit/absorb can add a
    // small distinct emblem after a speculative contact, not replay the bloom.
    if(o.accentOnly&&!o.crit&&!o.shield)return;
    const tag=o.accentOnly?(o.crit?"critAccent":"shieldAccent"):o.crit?"crit":o.shield?"shield":o.hurt?"hurt":o.predicted?"predicted":"normal";
    this.add("impact",tag,x,y,0,0,o.accentOnly?175:210);
  }
  spell(e:SpellEvent){
    if(!e||!spellTypes.has(e.kind))return;
    if(e.kind==="chain"){
      const raw=Array.isArray(e.points)?e.points:[];
      // Never invent another target or leap over an invalid point.
      const pts:Point[]=[];for(const p of raw.slice(0,5)){if(!p||!ok(p.x)||!ok(p.y))break;pts.push({x:p.x,y:p.y-10});}
      if(pts.length<2)return; const m=this.add("chain","",pts[0].x,pts[0].y,0,0,225);if(m)m.pts=pts;
      return;
    }
    if(!ok(e.x)||!ok(e.y))return;
    if(e.kind==="blink"&&(!ok(e.x2)||!ok(e.y2)))return;
    const m=this.add(e.kind as Kind,"",e.x,e.y-(e.kind==="blink"||e.kind==="heal"?10:0),0,
      clamp(ok(e.radius)?e.radius:e.kind==="novaSpell"?130:e.kind==="meteor"?110:36,6,170),
      e.kind==="blink"?290:e.kind==="heal"?430:e.kind==="meteor"?510:e.kind==="novaSpell"?430:355);
    if(m&&e.kind==="blink"){m.toX=e.x2;m.toY=e.y2!-10;}
  }
  // Call only for visible authoritative (interpolated) projectile sprites. No
  // extrapolation, no updates to sprites, and no invented projectile or impact.
  trail(id:number,kind:string,x:number,y:number,px:number,py:number){
    if(!ok(id)||!ok(x)||!ok(y)||!ok(px)||!ok(py))return;
    const dx=x-px,dy=y-py,d=Math.hypot(dx,dy);
    if(d<.15||d>80)return;
    if(!this.trails.has(id)&&this.trails.size>=MAX_TRAILS)return;
    const old=this.trails.get(id);
    this.trails.set(id,{kind,x,y,angle:Math.atan2(dy,dx),length:Math.min((old?.length||0)+d,kind==="arrow"?24:30),at:this.scene.time.now});
  }
  forgetTrail(id:number){this.trails.delete(id);}
  draw(){
    const now=this.scene.time.now,g=this.g, sparse=shakeFactor()<.5;
    if(!this.list.length&&!this.trails.size&&!this.dirty)return;
    g.clear();this.dirty=!!(this.list.length||this.trails.size);
    const v=this.scene.cameras.main.worldView;
    const near=(x:number,y:number,m:number)=>x>=v.left-m&&x<=v.right+m&&y>=v.top-m&&y<=v.bottom+m;
    for(const [id,t] of this.trails){
      if(now-t.at>50){this.trails.delete(id);continue;}if(!near(t.x,t.y,35))continue;
      const k=t.kind,color=k==="fireball"?0xed7134:k==="arrow"?0xc4c696:k==="shard"?0x80c4ff:k==="orb"?0xbc7dd1:k==="lightning"?0xffe9a0:0xafadec;
      const a=t.angle,x=t.x,y=t.y,l=t.length,w=k==="arrow"?1.7:k==="fireball"?5.3:3.2;
      poly(g,[axis(x,y,a,-2,-w),axis(x,y,a,-l,0),axis(x,y,a,-3,w)],color,.64);
      if(!sparse&&k!=="arrow")line(g,[axis(x,y,a,-4,w*.35),axis(x,y,a,-l*.8,0)],ivory,1,.65);
    }
    for(let n=this.list.length-1;n>=0;n--)if(now-this.list[n].at>=this.list[n].life)this.list.splice(n,1);
    for(const m of this.list){
      if(m.kind!=="chain"&&m.kind!=="blink"&&!near(m.x,m.y,Math.max(85,m.r+35)))continue;
      this.paint(m,clamp((now-m.at)/m.life,0,1),sparse);
    }
  }
  private paint(m:Mark,p:number,sparse:boolean){
    const g=this.g,{x,y,a,kind:k,tag:w}=m,t=tip(p),al=clamp((1-p)*2.4,0,1),dark=0x29333e;
    if(k==="swing"){
      const [col,edge]=weapons[w]||[0xd19767,0xffe5ab],r=m.r;
      if(w==="fist"){const [u,v]=axis(x,y,a,12+t*13,0);shard(g,u,v,a,6*(1-p)+2,3,col,edge,al);
        for(const side of [-1,1])line(g,[axis(x,y,a,8+t*8,side*5),axis(x,y,a,16+t*8,side*3)],edge,1.6,al);return;}
      if(w==="storm_bow"){
        // Bow limbs stay put; the string snaps ahead of its resting line.
        const b=axis(x,y,a,17,0),ang=p<.3?-5+9*p/.3:4*(1-t);
        const u=axis(...b,a,-4,-13),v=axis(...b,a,-4,13),mid=axis(...b,a,4,0);
        line(g,[u,axis(...b,a,1,-7),mid,axis(...b,a,1,7),v],dark,4,al);
        line(g,[u,axis(...b,a,1,-7),mid,axis(...b,a,1,7),v],col,2,al);
        line(g,[u,axis(...b,a,ang-4,0),v],edge,1.3,al);
        if(!sparse)for(const i of [-1,1])line(g,[axis(...b,a,5+t*5,i*6),axis(...b,a,12+t*6,i*7)],edge,1.3,al*.65);
        return;
      }
      if(w.endsWith("staff")||w==="frost_wand"){
        const [u,v]=axis(x,y,a,19,0),s=5+7*t, sides=w==="frost_wand"?6:w==="comet_staff"?5:4,verts:P[]=[];
        for(let i=0;i<=sides;i++)verts.push(pt(u,v,a+(i%sides)*TAU/sides+.55*t,s));
        line(g,verts,col,3,al*.75);line(g,verts,edge,1.1,al);
        for(let i=0;i<(sparse?2:sides);i++){const d=a+i*TAU/sides+.55*t;line(g,[pt(u,v,d,s+2),pt(u,v,d,s+4+4*p)],edge,1,al);}
        star(g,u,v,4+2*(1-p),edge,al);return;
      }
      const heavy=w==="great_sword",daggers=w==="twin_daggers",scythe=w==="blood_reaper",astral=w==="starfall_blade";
      const span=heavy?2.04:scythe?2.23:daggers?1.35:1.68;
      const phase=clamp(.23+t*1.19,0,1),head=a-span*.54+span*phase;
      const tail=a-span*.54+span*Math.max(0,phase-.74)*(p>.62?1.8:1);
      const width=heavy?12:scythe?8:daggers?4:7;
      slash(g,x,y,r,tail,head,width+2,dark,col,al*.9);
      slash(g,x,y,r-1,tail+.02,head,width,col,edge,al);
      if(daggers)slash(g,x,y,r*.69,a+.75-span*phase,a+.75-span*Math.max(0,phase-.64),4,0x775e9f,edge,al);
      if(scythe){const [u,v]=pt(x,y,head,r);shard(g,u,v,head+2.3,6,2,0xad3252,edge,al);}
      if(!sparse&&heavy)for(let i=0;i<3;i++){const [u,v]=pt(x,y,tail+(head-tail)*(.2+i*.23),r*(.67+i*.045));
        shard(g,u,v,head+1.5,3+t*2,1.8,0x976141,0xe8ba76,al*.78);}
      if(astral){const [u,v]=pt(x,y,head,r);star(g,u,v,7*(1-.35*p),edge,al);
        if(!sparse){const [j,h]=pt(x,y,tail+.15,r*.82);star(g,j,h,3,ivory,al);}}
      return;
    }
    if(k==="windup"){
      const col=spellColor[w]||0xb1ddde,[u,v]=axis(x,y,a,17,0),r=6+(1-t)*8;
      const side=w==="heal"?4:w==="meteor"?5:w==="chain"||w==="chain_lightning"?3:6;
      for(let i=0;i<side;i++){const ang=i*TAU/side+a+.55*p,base=pt(u,v,ang,r);
        line(g,[base,pt(u,v,ang+.26,r*.68)],col,2,al);}
      star(g,u,v,2+3*t,col,al);return;
    }
    if(k==="impact"){
      const baseA=((m.seed*17)%37)*.07-.8, shield=w.includes("shield"),crit=w.includes("crit");
      const col=shield?0x68cce2:crit?0xf6ad3d:w==="hurt"?0xec756c:0xf4c88c;
      if(w.endsWith("Accent")){star(g,x+6,y-9,3+3*(1-p),col,al);return;}
      const n=sparse?3:crit?7:5,r=(crit?6:4)+t*(crit?14:9);
      for(let i=0;i<n;i++){const ang=baseA+i*TAU/n,[u,v]=pt(x,y,ang,r);
        shard(g,u,v,ang,(crit?7:4)*(1-.5*p),shield?2.7:1.6,col,ivory,al);}
      if(crit)star(g,x,y,9*(1-t),ivory,al);return;
    }
    if(k==="chain"){
      const pts=m.pts||[];for(let i=1;i<pts.length;i++){const u=pts[i-1],v=pts[i];
        const dx=v.x-u.x,dy=v.y-u.y,d=Math.hypot(dx,dy);if(d<1)continue;
        const n=clamp(Math.ceil(d/18),3,12),arr:P[]=[];
        for(let j=0;j<=n;j++){const q=j/n,amp=Math.sin(q*Math.PI)*Math.min(8,d*.09),
          z=(j%2?1:-1)*amp*(.6+.4*Math.cos(j*1.6+i*2+m.seed));arr.push([u.x+dx*q-dy*z/d,u.y+dy*q+dx*z/d]);}
        line(g,arr,0x4569ac,sparse?4:6,al*.72);line(g,arr,0x87dcff,3,al);line(g,arr,0xebfeff,1.25,al);
        if(!sparse){const b=arr[Math.floor(n*.6)],sgn=i%2?1:-1;
          line(g,[b,[b[0]+dx/d*4-dy/d*7*sgn,b[1]+dy/d*4+dx/d*7*sgn],
                 [b[0]+dx/d*10-dy/d*9*sgn,b[1]+dy/d*10+dx/d*9*sgn]],0xa4dbff,1.4,al*.9);}
      }return;
    }
    if(k==="blink"){
      const u=m.toX!,v=m.toY!,dx=u-x,dy=v-y,d=Math.hypot(dx,dy),ang=Math.atan2(dy,dx);
      for(let i=0;i<2;i++){const ex=i?u:x,ey=i?v:y,rr=5+(i?1-t:t)*7;
        line(g,[axis(ex,ey,ang,0,-rr),axis(ex,ey,ang,i?-4:4,0),axis(ex,ey,ang,0,rr)],0xcba7ff,3,al);
        if(!sparse)star(g,ex+3,ey-3,4,0xe0cdff,al*.8);}
      if(d>6)for(let i=0;i<(sparse?2:4);i++){const q=(i+.4)/4+t*.08;if(q>.96)continue;
        const ex=x+dx*q,ey=y+dy*q;line(g,[axis(ex,ey,ang,-Math.min(d*.05,6),2),axis(ex,ey,ang,3,-2)],0xb69fe9,2,al*.75);}
      return;
    }
    if(k==="heal"){
      const rr=11+t*9;arc(g,x,y+10,rr,.15,2.9,0x4eaa92,2,al*.83,.35);
      for(let i=0;i<(sparse?3:5);i++){const a=i*TAU/5+1.1*p,rx=x+Math.cos(a)*(5+6*Math.sin(p*Math.PI)),ry=y+4-20*t+5*Math.sin(a);
        shard(g,rx,ry,-1+.6*Math.sin(a),4,2.4,0x45b695,0xb7f7ad,al);}
      star(g,x,y-8-14*t,5.5*(1-p),0xe6ffcb,al);return;
    }
    if(k==="novaSpell"){
      const r=m.r*Math.min(1,.18+.82*t),n=sparse?6:10;
      for(let i=0;i<n;i++){const a=i*TAU/n+.15,dir=a+.04*Math.sin(i*2),[u,v]=pt(x,y,dir,r*.88);
        const h=Math.min(14,m.r*.14)*(1-.6*p),width=2.8+2*Math.sin(p*Math.PI);
        line(g,[pt(x,y,dir,r*.37),pt(x,y,dir+.05,r*.61),[u,v]],0x79d3ed,2,al*.6);
        shard(g,u,v,dir,h,width,0x5c9dcb,0xd4faff,al);
        if(!sparse)arc(g,x,y,r,dir+.12,dir+.36,0xafeeff,1.8,al*.73);
      }return;
    }
    if(k==="meteor"){
      const impact=.27;
      if(p<.58){const f=Math.min(1,p/impact),mx=x+(1-f)*55,my=y-(1-f)*88,ang=2.13;
        poly(g,[axis(mx,my,ang,-68,-2),axis(mx,my,ang,-7,-7),axis(mx,my,ang,7,0),axis(mx,my,ang,-10,8)],0xb74d42,al*.66);
        poly(g,[axis(mx,my,ang,-46,0),axis(mx,my,ang,-3,-5),axis(mx,my,ang,6,0),axis(mx,my,ang,-6,4)],0xffc366,al);
        shard(g,mx,my,ang,8,5,0xff9755,0xffefad,al);}
      if(p<impact)return;
      const f=(p-impact)/(1-impact),rr=m.r*(.2+.76*tip(f));
      for(let i=0;i<(sparse?5:8);i++){const ang=i*TAU/(sparse?5:8)+.2;
        arc(g,x,y,rr,ang,ang+.39,0xefbc6b,2,al*.83,.85);
        const [jx,jy]=pt(x,y,ang+.18,rr*.78);
        shard(g,jx,jy,ang+.4,7*(1-.5*f),3,0xab584c,0xffc864,al);}
      if(!sparse)star(g,x,y,14*(1-f),ivory,al);return;
    }
    if(k==="fireball"){
      const n=sparse?5:8,rr=5+25*t;
      for(let i=0;i<n;i++){const ang=i*TAU/n+(m.seed%3)*.19,j=i%2?1:.74,[u,v]=pt(x,y,ang,rr*j);
        const b=axis(u,v,ang,-6*(1-p),0),l=axis(u,v,ang,0,-3.5*(1-p)),h=axis(u,v,ang,9*(1-p)+2,1),r=axis(u,v,ang,1,3.4*(1-p));
        poly(g,[b,l,h,r],0xd9582d,al);poly(g,[b,h,r],0xffbc62,al);}
      star(g,x,y,12*(1-t),0xffdf85,al);
    }
  }
}
