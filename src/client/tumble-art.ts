// Eight hand-keyed somersault poses. Reuses the current skin's own face,
// jacket and boots so all eight legacy skins and the local ranger keep identity.
import type Phaser from "phaser";
type Dir="up"|"down"|"left"|"right";
type CanvasSrc=HTMLCanvasElement;
type PartBox={x:number;y:number;w:number;h:number};
const cuts=[0,21,44,67,90,113,137,164,195,232] as const;
export const TUMBLE_END=cuts[cuts.length-1];
export function tumbleCel(age:number){if(!(age>=0)||age>=TUMBLE_END)return -1;
  for(let i=0;i<cuts.length-1;i++)if(age<cuts[i+1])return i;return -1;}
type Cel={theta:number; tuck:number; rise:number};
const poses:Cel[]=[
 {theta:12,tuck:.37,rise:0},{theta:43,tuck:.87,rise:1},{theta:96,tuck:1,rise:2},
 {theta:154,tuck:1,rise:3},{theta:218,tuck:1,rise:3},{theta:276,tuck:.99,rise:2},
 {theta:324,tuck:.84,rise:1},{theta:351,tuck:.9,rise:0},{theta:360,tuck:.38,rise:0}
];
// Bounds come from the sprite generators themselves: ranger 48x48 without its
// contact shadow; the legacy 16x16 tile drawn at 2px, offset 2,3 in a 36px cel.
// Reading a generated texture back from the GPU here caused a first-roll hitch.
export function tumbleAtlas(scene:Phaser.Scene,source:string,d:Dir):string{
 if(!scene.textures.exists(source))return source;
 const key="tumble_"+source;if(scene.textures.exists(key))return key;
 const src=scene.textures.get(source).getSourceImage() as CanvasSrc;
 if(!src?.getContext)return source;
 const W=src.width,H=src.height,ranger=source.startsWith("ranger_");
 const B:PartBox=ranger?{x:11,y:2,w:23,h:38}:{x:2,y:3,w:32,h:32};
 const tr={head:ranger?.40:.50,chest:ranger?.40:.28};
 const tex=scene.textures.createCanvas(key,W*3,H*3);if(!tex)return source;
 const c=tex.getContext();c.imageSmoothingEnabled=false;
 for(let i=0;i<poses.length;i++){
   const ox=i%3*W,oy=Math.floor(i/3)*H;
   c.save();c.translate(ox,oy);c.beginPath();c.rect(0,0,W,H);c.clip();
 const p=poses[i],ang=p.theta*Math.PI/180,ct=Math.cos(ang),st=Math.sin(ang),q=p.tuck;
 const horizontal=d==="right"||d==="left",sg=d==="left"||d==="up"?-1:1;
 const unit=B.h/35,x0=W*.5,y0=H*.82;
 // A complete *tucked* turn changes the position/order of the head, boots and
 // jacket. No world/sprite transform; foot and name anchors remain unchanged.
 const center=y0-(14-3*q+p.rise)*unit;
 c.fillStyle="rgba(34,42,38,.22)";c.fillRect(Math.round(x0-7*unit),Math.round(y0),Math.round(14*unit),Math.max(1,Math.round(2*unit)));
 type Part={lat:number;f:number;h:number;sw:number;sh:number;cy:number;ch:number;lean:number;slot:number};
 const parts:Part[]=[
  {lat:0,f:-2.5*q,h:.8,sw:.79,sh:1-.24*q,cy:tr.head-.02,ch:tr.chest+.035,lean:16*q,slot:1},
  {lat:0,f:5*q,h:11-5.7*q,sw:.90,sh:1-.12*q,cy:0,ch:tr.head+.012,lean:26*q,slot:2},
  ...[-1,1].map((s,j)=>({lat:s*3,f:1.5+2.2*q+s*1.6,h:-10+6.7*q+s*1.15,sw:.36,sh:.86-.18*q,
       cy:tr.head+tr.chest-.02,ch:1-tr.head-tr.chest+.02,lean:-37*q+s*8,slot:3+j}))
 ];
 const projected=parts.map(part=>{
   const f=part.f*ct+part.h*st,h=part.h*ct-part.f*st,lat=part.lat;
   const u=horizontal?f*sg:lat,v=horizontal?-h+lat*.12:-h+f*sg*.65;
   return {part,x:Math.round(x0+u*unit),y:Math.round(center+v*unit),
     depth:horizontal?lat*.22+(part.slot===2?.6:part.slot===1?0:.2):f*sg+.16*part.slot};
 }).sort((a,b)=>a.depth-b.depth);
 for(const n of projected){const z=n.part,leg=z.slot>=3,sy=B.y+B.h*z.cy,sh=Math.max(1,Math.min(B.h*z.ch,B.y+B.h-sy));
   const sx=leg?B.x+B.w*(z.slot===3?.13:.49):B.x,sw=leg?B.w*.40:B.w;
   let ow=B.w*z.sw,oh=sh*z.sh;
   c.save();c.translate(n.x,n.y);
   if(horizontal)c.rotate(sg*(ang+z.lean*Math.PI/180));
   else {
     // Vertical roll is a forward/back somersault in depth, not a cartwheel:
     // face and soles pass over and behind each other along the travel line.
     const pitch=ct-st*sg*.56;
     const sgn=pitch<0?-1:1;c.scale(1,sgn);oh*=.4+.6*Math.abs(pitch)/1.15;
     c.rotate(sg*(.035+.09*q)*(z.slot%2?1:-1)*st);
   }
   c.drawImage(src,Math.floor(sx),Math.floor(sy),Math.max(1,Math.floor(sw)),Math.ceil(sh),
      Math.round(-ow/2),Math.round(-oh/2),Math.max(1,Math.round(ow)),Math.max(1,Math.round(oh)));
   c.restore();
 }
 c.restore();tex.add(String(i),0,ox,oy,W,H);
 }
 tex.refresh();return key;
}
