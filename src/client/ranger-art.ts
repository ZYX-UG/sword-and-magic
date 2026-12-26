// Locally selected cosmetic only. No equipment sprite is inferred from the skin.
import Phaser from "phaser";
import { ITEMS } from "../shared/items";

type C=CanvasRenderingContext2D;
type Dir="down"|"up"|"left"|"right";
type Pose="idle"|"walk1"|"walk2"|"hurt"|"attack"|"wind"|"follow";
const ink="#342f37", chest="#563929", rust="#9f5534", amber="#d99a59", skin="#efbb8a", light="#ffdeb1";
const mulberry="#65465a",plum="#866173",deep="#463747", slate="#41424a", blue="#647275";
function box(c:C,x:number,y:number,w:number,h:number,col:string){c.fillStyle=col;c.fillRect(x,y,w,h);}
function shape(c:C,p:number[],col:string){c.fillStyle=col;
  const ys=p.filter((_,i)=>i%2);for(let y=Math.floor(Math.min(...ys));y<Math.ceil(Math.max(...ys));y++){
  const xs:number[]=[];for(let i=0;i<p.length;i+=2){const j=(i+2)%p.length;
    if(Math.min(p[i+1],p[j+1])<=y+.5&&Math.max(p[i+1],p[j+1])>y+.5)xs.push(p[i]+(y+.5-p[i+1])*(p[j]-p[i])/(p[j+1]-p[i+1]));}
  xs.sort((a,b)=>a-b);for(let i=0;i<xs.length-1;i+=2){const x=Math.ceil(xs[i]-.5);c.fillRect(x,y,Math.ceil(xs[i+1]-.5)-x,1);}}}
function ln(c:C,x0:number,y0:number,x1:number,y1:number,col:string,w=1){let dx=Math.abs(x1-x0),dy=-Math.abs(y1-y0),err=dx+dy;const sx=x0<x1?1:-1,sy=y0<y1?1:-1;c.fillStyle=col;for(;;){c.fillRect(x0,y0,w,w);if(x0===x1&&y0===y1)break;const e=2*err;if(e>=dy){err+=dy;x0+=sx;}if(e<=dx){err+=dx;y0+=sy;}}}
function limb(c:C,x:number,y:number,walk:number){
  box(c,x,y+walk,5,8,ink);box(c,x+1,y+walk,3,4,blue);
  box(c,x-1,y+5+walk,6,5,ink);box(c,x,y+5+walk,4,3,"#8b634a");box(c,x+1,y+5+walk,3,1,"#be8d59");box(c,x-1,y+9+walk,6,2,"#3b342e");
}
function tool(c:C,x:number,y:number,id:string,pose:Pose) {
  const d=ITEMS[id];if(!d||d.slot!=="weapon")return;
  const stage=pose==="wind"?0:pose==="attack"?1:pose==="follow"?2:-1;
  let dx=stage===0?2:stage===1?12:stage===2?11:6,dy=stage===0?-15:stage===1?-6:stage===2?3:-13;
  if(d.projectile==="arrow"){
    const pts=[x+1,y-10,x+6,y-7,x+8,y-2,x+8,y+3,x+4,y+8,x+1,y+10];for(let i=0;i<pts.length-2;i+=2)ln(c,pts[i],pts[i+1],pts[i+2],pts[i+3],ink,2);
    for(let i=0;i<pts.length-2;i+=2)ln(c,pts[i],pts[i+1],pts[i+2],pts[i+3],"#ceaa66");ln(c,x+1,y-9,x+1,y+9,"#d7d5bb");return;
  }
  if(d.projectile==="bolt"){dx=stage===1?10:4;dy=stage===1?-9:-14;
    ln(c,x-2,y+5,x+dx,y+dy,ink,3);ln(c,x-1,y+4,x+dx+1,y+dy,"#b69465");shape(c,[x+dx-3,y+dy,x+dx,y+dy-5,x+dx+4,y+dy-1,x+dx+1,y+dy+4],ink);box(c,x+dx-1,y+dy-2,3,4,d.color);box(c,x+dx,y+dy-2,1,1,"#fff4cc");return;}
  const nx = dy<0?2:-1,ny=dx>7?2:1;
  if(id==="blood_reaper"){ln(c,x-2,y+3,x+dx,y+dy,ink,3);ln(c,x-1,y+3,x+dx+1,y+dy,"#b6956b");shape(c,[x+dx-1,y+dy-1,x+dx+1,y+dy-4,x+dx+6,y+dy-3,x+dx+10,y+dy+3,x+dx+5,y+dy,x+dx,y+dy+1],ink);rectHighlight(c,x+dx+1,y+dy-3,4,d.color);return;}
  if(id==="twin_daggers"){dx=Math.round(dx*.62);dy=Math.round(dy*.62);}
  const broad=id==="great_sword"?2:1;
  let ex=x+dx,ey=y+dy;
  shape(c,[x+1-nx,y-2-ny,x+1+nx*broad,y-2+ny*broad,ex+nx,ey+ny,ex+2,ey-3,ex-nx,ey-ny],ink);
  shape(c,[x+1,y-3,x+1+nx*broad,y-3+ny*broad,ex,ey,ex+1,ey-1],id==="starfall_blade"?"#f0cd84":"#a0bdc0");
  ln(c,x+1,y-3,ex,ey-1,id==="starfall_blade"?"#fff0ab":"#e5e9d8");
  ln(c,x-2,y-4,x+4,y,ink,2);ln(c,x-2,y-4,x+4,y,"#d6b477");box(c,x-2,y+1,3,3,chest);
}
function rectHighlight(c:C,x:number,y:number,w:number,col:string){box(c,x,y,w,1,col);}
function draw(c:C,dir:Dir,pose:Pose,id:string){
  const side=dir==="right"||dir==="left",back=dir==="up";
  if(dir==="left"){c.translate(48,0);c.scale(-1,1);}
  const a=pose==="walk1"?1:pose==="walk2"?-1:0,swing=pose==="wind"||pose==="attack"||pose==="follow";
  if(a||pose==="hurt")c.translate(0,-1);
  if(swing&&side)c.translate(pose==="attack"?2:1,0);
  // Soft ground shadow, with split legs and individually articulated boots.
  box(c,14,40,18,2,"rgba(30,46,38,.28)");box(c,16,42,13,1,"rgba(30,46,38,.15)");
  limb(c,side?20:17,30,a);limb(c,side?24:25,30,-a);
  if(back)tool(c,31,27,id,pose);
  // Short aubergine cloak with a deliberately asymmetrical silhouette.
  shape(c,side?[16,16,23,15,27,19,24,30,18,33,12,32,15,25]:[15,17,22,14,30,17,32,23,32,30,29,32,22,31,15,33,12,30],ink);
  shape(c,side?[17,18,23,16,24,22,21,29,15,31]:[16,19,22,16,28,18,30,24,30,29,24,28,16,31],mulberry);
  ln(c,17,20,15,29,plum,2);box(c,15,30,4,1,"#a77e73");
  if(!back){
    shape(c,[17,17,24,15,29,18,29,23,27,25,29,31,18,31,17,26,16,23],ink);
    shape(c,[18,19,24,17,28,18,27,23,25,26,27,29,18,29],plum);
    box(c,18,27,10,3,chest);box(c,20,27,6,1,"#b68c61");box(c,24,27,3,2,"#e1bd7c");
    ln(c,side?25:27,18,19,26,"#4d3834",3);ln(c,side?25:27,18,19,26,"#b7885b",1);
    box(c,16,22,5,4,ink);box(c,16,23,3,3,rust);box(c,16,26,3,3,skin);box(c,16,26,2,1,light);
  }else{
    shape(c,[18,18,25,16,29,20,30,30,20,28,15,30],plum);ln(c,26,19,20,28,"#ac815a",2);
    box(c,17,20,8,8,chest);box(c,18,21,6,5,"#ae784e");box(c,18,21,6,2,"#c49460");box(c,20,23,2,3,"#ddbd78");
  }
  // Visible cheek, nose and forehead; rear pose has hair and a nape, not a darkened face.
  const xx=side?1:0;c.translate(xx,0);
  shape(c,[15,7,18,3,24,2,28,4,30,7,29,11,30,13,28,14,27,17,22,18,17,16,15,13,14,10],ink);
  shape(c,[15,8,18,4,24,3,28,5,29,8,27,11,19,12,16,14,15,11],chest);
  shape(c,[16,8,18,5,23,4,27,6,26,8,21,8,18,10,16,10],rust);
  box(c,18,6,5,1,amber);box(c,21,4,4,1,"#b37648");
  if(!back){
    shape(c,side?[22,8,27,8,28,11,31,12,29,14,27,16,24,16,21,14,20,11]:[18,9,23,8,27,8,28,10,28,13,25,16,21,16,18,14],skin);
    box(c,side?24:20,10,2,2,light);box(c,side?27:19,11,2,1,ink);if(!side)box(c,25,11,2,1,ink);
    box(c,side?27:23,13,2,1,"#c18063");box(c,22,16,4,2,"#bb8061");box(c,17,11,2,3,"#ca875b"); 
  }else{shape(c,[16,9,21,7,28,7,28,12,26,16,20,16,16,13],chest);box(c,16,9,6,2,"#955634");box(c,18,12,4,2,"#78432f");box(c,22,15,4,1,"#a47753");}
  c.translate(-xx,0);
  shape(c,side?[18,16,26,16,27,18,23,20,17,18,14,22,12,21,15,17]:[16,16,22,17,29,16,28,19,22,20,17,18,14,23,12,22,14,18],chest);
  ln(c,18,17,23,18,"#dd9660",2);ln(c,23,18,27,17,"#af6746",1);
  const wx=side&&swing?33:30,wy=pose==="wind"?21:pose==="attack"?24:27;
  if(!back){
    shape(c,[27,18,30,19,30,22,wx+2,wy-1,wx,wy+2,27,wy,25,23],ink);box(c,27,19,3,4,"#a17b58");ln(c,28,22,wx,wy-1,slate,2);box(c,wx-1,wy-1,3,3,skin);
    tool(c,wx,wy,id,pose);box(c,wx-1,wy,3,2,skin);box(c,wx,wy,1,1,light);
  }
  if(pose==="hurt"){c.globalCompositeOperation="source-atop";box(c,0,0,48,48,"rgba(255,116,83,.27)");c.globalCompositeOperation="source-over";}
}
export function rangerFrame(scene:Phaser.Scene,dir:Dir,pose:Pose,weapon?:string){
  const id=weapon&&Object.hasOwn(ITEMS,weapon)&&ITEMS[weapon]?.slot==="weapon"?weapon:"unarmed";
  const key=`ranger_${dir}_${pose}_${id}`;
  if(!scene.textures.exists(key)){
    const t=scene.textures.createCanvas(key,48,48);if(t){const c=t.getContext();c.save();c.imageSmoothingEnabled=false;draw(c,dir,pose,id);c.restore();t.refresh();}
  }
  return key;
}
