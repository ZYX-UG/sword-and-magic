// Jade Atlas — original, seeded pixel scenery. Only paints the authoritative tile map;
// buildings sit at existing props, and walkable ground markings never add collision.
import { T, TILE, MAP } from "../shared/map";

type C = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const rect=(c:C,x:number,y:number,w:number,h:number,col:string)=>{c.fillStyle=col;c.fillRect(Math.round(x),Math.round(y),w,h);};
function poly(c:C,pts:number[],col:string) {
  c.fillStyle=col;
  // Scan-converted at integer pixels: no antialiasing or visible subpixel seams.
  const ys=pts.filter((_,i)=>i%2), ymin=Math.floor(Math.min(...ys)), ymax=Math.ceil(Math.max(...ys));
  for(let y=ymin;y<ymax;y++){
    const xs:number[]=[];const scan=y+.5;
    for(let i=0;i<pts.length;i+=2){const j=(i+2)%pts.length,ay=pts[i+1],by=pts[j+1];
      if((ay<=scan&&scan<by)||(by<=scan&&scan<ay))xs.push(pts[i]+(scan-ay)*(pts[j]-pts[i])/(by-ay));}
    xs.sort((a,b)=>a-b);for(let i=0;i<xs.length-1;i+=2){const x=Math.ceil(xs[i]-.5);c.fillRect(x,y,Math.ceil(xs[i+1]-.5)-x,1);}
  }
}
function line(c:C,x0:number,y0:number,x1:number,y1:number,col:string,size=1){
  x0=Math.round(x0);y0=Math.round(y0);x1=Math.round(x1);y1=Math.round(y1);
  const dx=Math.abs(x1-x0),sx=x0<x1?1:-1,dy=-Math.abs(y1-y0),sy=y0<y1?1:-1;
  let err=dx+dy;c.fillStyle=col;
  for(;;){c.fillRect(x0,y0,size,size);if(x0===x1&&y0===y1)break;
  const e=err*2;if(e>=dy){err+=dy;x0+=sx;}if(e<=dx){err+=dx;y0+=sy;}}
}
function ell(c:C,x:number,y:number,rx:number,ry:number,col:string){
  c.fillStyle=col;for(let i=-ry;i<=ry;i++){const len=Math.round(rx*Math.sqrt(Math.max(0,1-i*i/(ry*ry))));c.fillRect(x-len,y+i,2*len+1,1);}
}
function hash(x:number,y:number,s=0){let n=Math.imul(x+47,0x2c1b3c6d)^Math.imul(y+113,0x297a2d39)^s;n=Math.imul(n^(n>>>16),0x45d9f3b);return (n^(n>>>16))>>>0;}
function seeded(n:number){return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);}
const cache=new Map<string,HTMLCanvasElement>();
function groundTile(style:string,idx:number){
  const k=style+idx;if(cache.has(k))return cache.get(k)!;
  const a=document.createElement("canvas");a.width=a.height=32;const c=a.getContext("2d")!;
  const r=seeded(hash(idx,style.length,317)),f=(n:number)=>Math.floor(r()*n);
  if(style==="meadow"||style==="mire"||style==="grove"){
    const p=style==="mire"?["#405e51","#38564d","#50654d","#6c8058","#263e3b","#9fa67d"]:
            style==="grove"?["#3c7560","#356a58","#4d8263","#72a373","#295b50","#a2bd82"]:
            ["#578362","#517c5d","#658e64","#85a577","#446f58","#b4bf83"];
    rect(c,0,0,32,32,p[0]);for(let i=0;i<7;i++){let x=f(35)-3,y=f(33);poly(c,[x-2,y+1,x+2,y-1,x+6,y-1,x+7,y+1,x+4,y+2,x,y+2],i%3?p[1]:p[2]);}
    for(let i=0;i<4;i++){const x=f(31),y=f(31);line(c,x-2,y-1,x,y+1,p[4]);line(c,x,y+1,x+2,y-2,p[3]);rect(c,x+2,y-3,1,1,p[5]);}
    if(style==="mire"&&idx%3===0){ell(c,16,22,8,2,"#355958");rect(c,11,21,6,1,"#688e81");}
  } else if(style==="clay"||style==="shore"){
    const p=style==="shore"?["#bf9e6e","#af9165","#ccae7d","#e1c48d"]:["#ae8a61","#9f7e5b","#b69970","#d2b68c"];
    rect(c,0,0,32,32,p[0]);for(let i=0;i<12;i++){let x=f(38)-4,y=f(34)-1;rect(c,x,y,2+f(7),1+f(3),p[f(3)]);}
    for(let i=0;i<2;i++){let x=f(29),y=f(30);rect(c,x,y+1,3,1,p[1]);rect(c,x,y,2,1,p[3]);}
  } else if(style==="stream"){
    rect(c,0,0,32,32,"#346e74");for(let i=0;i<8;i++){const x=f(32)-3,y=f(30);rect(c,x,y,4+f(12),1+f(2),i%2?"#3b797d":"#31696f");}
    const x=f(12),y=7+f(16);line(c,x,y+1,x+8,y+1,"#69a194");line(c,x+9,y,x+14,y,"#569292");
  } else if(style==="wall"||style==="cavewall"){
    const p=style==="wall"?["#31494a","#415c5a","#526d62","#708976","#344f50"]:["#283441","#3c4655","#4b5160","#677078","#373e4e"];
    rect(c,0,0,32,32,p[0]);for(let row=0;row<3;row++)for(let col=-1;col<3;col++){
      const x=col*16+(row%2)*8,y=row*12;rect(c,x+1,y+1,15,10,p[1]);rect(c,x+2,y+1,12,2,p[2]);rect(c,x+2,y+2,5,1,p[3]);rect(c,x+3,y+9,12,1,p[4]);
      if((row+col+idx)%4===0)line(c,x+10,y+3,x+8,y+6,p[0]);}
  } else if(style==="jade"||style==="ruin"||style==="cave"||style==="celestial"){
    const p=style==="jade"?["#76877b","#98a394","#a1ac98","#b4bca6","#839588","#c4ccb3"]:
    style==="ruin"?["#526568","#75857d","#809187","#98a18b","#647b73","#adad95"]:
    style==="cave"?["#344352","#515e6a","#596771","#718087","#435563","#86999b"]:
    ["#565470","#8988a4","#9494b0","#b3b1c7","#777991","#ccbee3"];
    rect(c,0,0,32,32,p[0]);
    for(let j=0;j<2;j++){const shift=j?9:0;for(let i=-1;i<3;i++){const x=i*21+shift,y=j*16,w=20;
      rect(c,x+1,y+1,w,14,p[(f(4)===0)?2:1]);rect(c,x+2,y+1,w-2,1,p[3]);rect(c,x+1,y+2,1,8,p[2]);
      rect(c,x+3,y+14,w-3,1,p[4]);if(f(3)===0){rect(c,x+4+f(10),y+4+f(6),4,1,p[2]);}
      if(f(6)===0){line(c,x+8,y+1,x+11,y+3,p[0]);line(c,x+11,y+3,x+10,y+5,p[4]);}
    }}
  } else {
    rect(c,0,0,32,32,"#19223a");for(let i=0;i<8;i++){const x=f(32),y=f(32);rect(c,x,y,1,1,i%3?"#52647e":"#aaadb7");}
  }
  cache.set(k,a);return a;
}
export function terrain(c:C,tx:number,ty:number,t:number) {
  const x=tx*32,y=ty*32,s=hash(tx,ty),mire=ty>=38&&ty<=55&&tx<25,cave=ty>=35&&ty<=55&&tx>=26;
  const st=t===T.Void?"void":t>=T.StarFloor?"celestial":t===T.Water?"stream":t===T.Wall?(cave?"cavewall":"wall"):
  t===T.Sand?"shore":t===T.Stone||t===T.Crack||t===T.RuneGate?(cave?"cave":tx<17&&ty<14?"jade":"ruin"):
  t===T.Dirt||t===T.Vine?"clay":mire?"mire":tx>=16&&tx<=24&&ty>=27&&ty<=35?"grove":"meadow";
  c.drawImage(groundTile(st,s%11),x,y);
  const get=(dx:number,dy:number)=>MAP[ty+dy]?.[tx+dx];
  if(st==="stream"){
    const sides=[[0,-1],[1,0],[0,1],[-1,0]];
    for(const [dx,dy] of sides){if(get(dx,dy)===T.Water)continue;for(let j=0;j<32;j+=4){const wob=1+hash(tx*32+j,ty,dx+dy*4)%4;
      let gx=x+(dx<0?0:dx>0?32-wob:j),gy=y+(dy<0?0:dy>0?32-wob:j);
      rect(c,gx,gy,dx?wob:4,dy?wob:4,"#677e65");rect(c,gx+(dx<0?wob:dx>0?-1:0),gy+(dy<0?wob:dy>0?-1:0),dx?1:4,dy?1:4,"#94b49b");}}
  } else if(st==="clay"){
    for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){const n=get(dx,dy);if(n!==T.Grass&&n!==T.Flower&&n!==T.Tree)continue;
      for(let j=0;j<32;j+=4){const z=1+hash(tx*32+j,ty,dx+dy*4)%4;rect(c,x+(dx>0?32-z:dx<0?0:j),y+(dy>0?32-z:dy<0?0:j),dx?z:4,dy?z:4,"#708463");}}
  }
  if(st==="celestial"&&((tx+ty)%3===0)){const xx=x+17,yy=y+17;line(c,xx-8,yy,xx,yy-4,"#a8a1ad");line(c,xx,yy-4,xx+8,yy,"#c7b895");line(c,xx+8,yy,xx,yy+4,"#a1908f");line(c,xx,yy+4,xx-8,yy,"#afa8ad");rect(c,xx-1,yy,2,1,"#f1dbb0");}
}
function ring(c:C,cx:number,cy:number,rx:number,ry:number,col:string,n=64){for(let i=0;i<n;i++)line(c,cx+rx*Math.cos(tau*i/n),cy+ry*Math.sin(tau*i/n),cx+rx*Math.cos(tau*(i+1)/n),cy+ry*Math.sin(tau*(i+1)/n),col);}
function medal(c:C,cx:number,cy:number,r:number,p:string[]){
  ell(c,cx,cy,r,r*.66|0,p[0]);ring(c,cx,cy,r,r*.66,p[2]);ring(c,cx,cy,r-3,(r-3)*.66,p[1]);ring(c,cx,cy,r*.70,r*.46,p[1]);
  for(let i=0;i<16;i++){const a=i*tau/16,co=Math.cos(a),si=Math.sin(a);line(c,cx+co*(r-7),cy+si*(r-7)*.66,cx+co*(r-4),cy+si*(r-4)*.66,p[i%2?1:2]);}
  for(let i=0;i<8;i++){const a=i*tau/8,co=Math.cos(a),si=Math.sin(a),rr=i%2?r*.35:r*.58;poly(c,[cx,cy,cx+co*rr,cy+si*rr*.66,cx+Math.cos(a+.6)*r*.2,cy+Math.sin(a+.6)*r*.13],p[i%2?1:2]);}
  poly(c,[cx-3,cy,cx,cy-4,cx+3,cy,cx,cy+4],p[2]);
}
export function landInlays(c:C){
  // A weathered cast-brass compass set into the flagstones, not a new trigger.
  const p=["#789584","#9cae93","#d2c6a5"];
  const X=6*TILE,Y=6*TILE,W=8*TILE,H=6*TILE;
  for(let d=0;d<2;d++){const a=4+3*d;const col=d?"#c0ba9f":"#657e73";line(c,X+a,Y+a,X+W-a,Y+a,col);line(c,X+a,Y+H-a,X+W-a,Y+H-a,col);line(c,X+a,Y+a,X+a,Y+H-a,col);line(c,X+W-a,Y+a,X+W-a,Y+H-a,col);}
  for(const [xx,yy,dx,dy] of [[X+10,Y+10,1,1],[X+W-10,Y+10,-1,1],[X+10,Y+H-10,1,-1],[X+W-10,Y+H-10,-1,-1]]){
    line(c,xx,yy,xx+dx*17,yy,p[2],2);line(c,xx,yy,xx,yy+dy*17,p[2],2);
    line(c,xx+dx*7,yy+dy*4,xx+dx*12,yy+dy*9,p[0],2);line(c,xx+dx*12,yy+dy*9,xx+dx*16,yy+dy*4,p[0],2);}
  medal(c,Math.round(10.75*TILE),Math.round(9.55*TILE),45,p);
  for(let i=0;i<6;i++){const x=7*TILE+i*32;rect(c,x,Y+H-6,2,2,"#decc9c");}
  medal(c,42*TILE,13*TILE,51,["#687c75","#8c9582","#aca789"]);
  medal(c,36*TILE,50*TILE,45,["#425767","#677b80","#95a69e"]);
  medal(c,36.5*TILE,69.55*TILE,72,["#656b8e","#a49dba","#dbbf85"]);
  // Faint star paths (strictly decorative; no false planets/objectives).
  c.save();const path=[[32.5,62.6],[34.7,63.2],[36.5,64.6],[38.3,62.4],[40.5,62.6]];
  for(let i=1;i<path.length;i++)line(c,path[i-1][0]*32,path[i-1][1]*32,path[i][0]*32,path[i][1]*32,"#b7acbc");
  c.restore();
}
export function canopy(c:C,v:number){
  const r=seeded(5463+v*347),m=v===3;
  const p=m?["#233e3d","#305047","#415f4f","#54765a","#72875d","#9aa776"]:["#214b46","#2b5b4e","#387358","#52865d","#6c9b69","#98b57c"];
  ell(c,25,55,16,3,"rgba(24,41,38,.31)");
  poly(c,[15,54,19,47,20,37,16,31,18,25,24,36,29,29,29,34,25,40,25,49,31,54,25,53,22,55,20,52], "#493e32");
  line(c,21,38,21,49,"#966f4c",2);line(c,20,49,17,53,"#b08c58",1);
  const lobes=[[12,28,9,8],[29,29,11,11],[19,33,12,9],[32,22,10,8],[8,23,8,8],[17,16,11,11],[25,17,13,12],[23,9,7,6]];
  for(let z=0;z<lobes.length;z++){const [x,y,rx,ry]=lobes[z];ell(c,x,y+2,rx,ry,p[0]);ell(c,x-1,y,rx-1,ry-1,p[1]);ell(c,x-2,y-2,rx-2,ry-2,p[2]);ell(c,x-3,y-3,Math.max(3,rx-5),Math.max(3,ry-4),p[3]);
    for(let j=0;j<4;j++){const lx=x-rx+3+Math.floor(r()*(rx+1)),ly=y-ry+2+Math.floor(r()*(ry-1));rect(c,lx,ly,2+Math.floor(r()*3),1,p[4]);if(r()<.48)rect(c,lx+1,ly-1,2,1,p[5]);}}
  if(v===1){for(const [x,y] of [[11,18],[25,28],[21,11],[33,21]]){rect(c,x,y,2,2,"#c99670");rect(c,x,y,1,1,"#e4be89");}}
}
export function pavilion(c:C,variant:number){
  // Jade-tiled, upturned eaves, warm wood pillars and a floating waystone.
  const pal=[["#33615d","#496f64","#799681","#c7b98a","#7cddc3"],["#405c50","#62745a","#91a072","#d1b776","#b5dc75"],["#404859","#56647a","#8290a8","#b9ac91","#86d2e0"],["#474968","#666b94","#9798b8","#d9c298","#cba8ff"]][variant];
  const [d,m,l,b,j]=pal;
  ell(c,35,74,31,6,"rgba(26,39,39,.29)");poly(c,[4,67,33,58,65,67,65,72,34,79,4,72],"#475750");
  poly(c,[4,66,33,57,65,66,34,74],"#8e9684");poly(c,[9,65,34,59,59,65,34,71],"#b9ad8d");
  for(const x of [12,52]){rect(c,x,32,5,34,"#473c34");rect(c,x+1,32,2,32,"#b98058");rect(c,x+2,36,2,19,"#946342");rect(c,x-2,62,9,4,"#657263");rect(c,x-1,61,7,2,b);}
  poly(c,[6,30,15,23,29,15,33,7,36,10,39,17,53,24,64,28,68,23,66,31,56,36,16,37,4,32,2,26],d);
  poly(c,[7,29,18,24,30,17,34,11,40,18,54,25,63,28,50,32,18,33],m);
  for(const [x,y] of [[13,29],[19,27],[25,24],[31,20],[38,20],[43,23],[48,26],[54,28]]){line(c,34,14,x,y,l);line(c,x,y,x-1,y+2,d);}
  line(c,5,30,16,34,b);line(c,16,34,53,34,b);line(c,53,34,65,29,b);
  rect(c,12,36,45,3,"#694b39");rect(c,16,37,36,1,"#d49c67");rect(c,30,34,9,6,d);rect(c,32,35,5,3,b);
  line(c,34,7,34,2,b);rect(c,32,3,5,2,l);
  for(const x of [8,58]){line(c,x,34,x,40,b);rect(c,x-2,41,5,5,"#634d38");rect(c,x-1,41,3,4,"#f0bd75");rect(c,x,45,1,3,"#bf8255");}
  ell(c,34,64,9,3,"#586e64");poly(c,[34,39,40,51,35,62,28,53],d);
  poly(c,[34,39,34,53,28,53],j);poly(c,[34,39,40,51,34,53],l);poly(c,[28,53,34,53,35,62],m);rect(c,33,45,2,4,"#e2f4d9");
}
/** Small details lie flat within already walkable tiles; never imply a new obstacle. */
export function flora(c:C,tx:number,ty:number,t:number){
  const n=hash(tx,ty,1777),x=tx*32+5+(n%18),y=ty*32+6+((n>>>5)%17);
  if(t===T.Flower){
    const cc=ty>38?["#dfc5a5","#cfa5a9"]:["#ead19b","#efbba0"];
    for(let i=0;i<5;i++){let xx=x+(i%3)*4-6,yy=y+((i*7+(n&7))%10)-5;lnStem(c,xx,yy,"#44664e");rect(c,xx-1,yy-3,4,2,cc[i%2]);rect(c,xx,yy-4,2,4,cc[i%2]);rect(c,xx,yy-3,2,1,"#8f7753");}
  }else if(t===T.Grass&&n%9===1){
    if(ty>38&&tx<25){for(let i=0;i<4;i++){const a=x+i*2,b=y+(i%2)*2;line(c,a,b,a+i-2,b-5-i%2,"#859167");rect(c,a+i-2,b-8-i%2,2,4,"#9b795b");}}
    else{for(let i=-2;i<3;i++){line(c,x,y,x+i*3,y-3-Math.abs(2-Math.abs(i))*2,"#4b7658");line(c,x+i*3,y-4,x+i*3+1,y-6,"#9ca87b");}}
  }else if(t===T.Void&&n%8===0){line(c,x-3,y,x+3,y,"#78839d");line(c,x,y-3,x,y+3,"#97a0b4");rect(c,x,y,1,1,"#e2d5c4");}
}
function lnStem(c:C,x:number,y:number,col:string){line(c,x,y+3,x,y-1,col);rect(c,x+1,y,2,1,col);}
export function chestArt(c:C,id:string,open:boolean){
  const p=id==="sky"||id==="skyhidden"?["#504961","#807491","#bfa878","#f3d79b"]:id==="mire"?["#344e44","#64816a","#a08c65","#d3bd80"]:id==="cave"||id==="ruins"?["#3d4852","#697882","#a39b82","#e8c28c"]:["#534534","#9e6945","#a59a65","#ebc586"];
  ell(c,16,24,13,3,"rgba(22,35,34,.32)");poly(c,[2,13,4,7,8,5,24,5,29,9,29,22,24,25,5,23,2,21],"#313c37");
  poly(c,[4,13,8,9,24,9,27,12,27,20,23,23,5,21],p[0]);rect(c,5,14,19,7,p[1]);rect(c,6,18,17,1,p[0]);
  if(open){poly(c,[4,9,4,3,8,1,24,2,28,5,27,10,23,13,7,12],"#303936");poly(c,[6,8,6,4,10,3,23,4,26,6,24,9,8,10],p[0]);rect(c,6,11,20,2,p[2]);rect(c,8,12,15,2,"#293d38");}
  else{poly(c,[3,12,4,8,8,6,23,6,27,8,28,12,24,15,6,14],p[1]);rect(c,7,8,17,2,p[2]);rect(c,6,12,19,2,p[0]);}
  for(const xx of [7,22]){rect(c,xx,open?15:8,3,open?7:14,p[2]);rect(c,xx,open?15:8,1,2,p[3]);rect(c,xx+1,19,1,1,p[0]);}
  rect(c,13,13,5,5,p[0]);rect(c,14,13,3,3,p[3]);rect(c,15,15,1,2,p[0]);
}
/** Small inhabited landmark facades occupy single, already-blocking tree footprints. */
export function eaveHouse(c:C,v:number){
  const cool=v===0,roof=cool?"#3b6664":"#82514c",shade=cool?"#2e4e51":"#684546",light=cool?"#70978b":"#ad7260";
  ell(c,29,57,24,4,"rgba(23,39,37,.29)");
  poly(c,[6,30,50,26,51,52,43,56,7,53],"#473e36");
  poly(c,[9,30,42,32,42,53,9,51],"#d3be91");poly(c,[42,32,49,27,49,51,42,54],"#978b70");
  rect(c,11,32,3,20,"#865a45");rect(c,37,32,3,22,"#865a45");rect(c,9,34,32,2,"#af926d");
  rect(c,15,38,14,15,"#4a443c");rect(c,17,39,10,14,"#5a6660");rect(c,18,41,7,9,"#43544d");
  rect(c,31,38,5,9,"#695844");rect(c,32,39,1,6,"#e9b76b");rect(c,34,39,1,6,"#e9b76b");rect(c,31,42,5,1,"#725d45");
  for(const x of [10,37])rect(c,x,49,4,4,"#6c6655");
  // Asymmetrical pitched roof, downturned tile shadows and small gilded ridge ends.
  poly(c,[1,29,7,23,12,11,30,7,41,11,44,17,54,26,52,32,41,37,3,33],"#304641");
  poly(c,[3,28,11,21,15,12,31,9,40,12,44,20,52,27,40,32,11,31],roof);
  poly(c,[13,20,17,13,30,11,38,13,36,17,21,20],light);
  for(let i=0;i<8;i++){const x=11+i*4;line(c,15+i*3,14+(i%2),x,26+(i%3),shade,1);line(c,x,27+(i%3),x+2,28+(i%3),light);}
  line(c,2,30,38,34,shade,2);line(c,3,31,38,35,"#bea97f");line(c,39,34,53,28,"#b39b73");rect(c,4,33,37,2,"#584737");
  line(c,12,11,29,7,"#bba581",2);line(c,29,7,41,11,"#e4c38b");rect(c,12,9,2,3,"#d9bd8f");rect(c,40,9,2,3,"#c8ae81");
  if(cool){
    // Folded cloth hanging in shade, no quest marker or target icon.
    rect(c,15,35,19,2,"#77513c");poly(c,[16,36,32,36,31,41,27,40,26,42,22,40,21,42,16,40],"#4c7869");
    rect(c,18,37,11,1,"#a5b496");rect(c,44,33,3,2,"#b47843");rect(c,44,35,4,6,"#db9b61");rect(c,45,35,2,2,"#f0c983");
  }else{rect(c,8,36,2,4,"#76533e");rect(c,7,39,4,5,"#d7a36c");}
  for(const [x,y] of [[5,51],[42,54],[49,51]]){rect(c,x,y,5,3,"#64785a");rect(c,x+1,y-1,3,2,"#91a66d");}
}
// A hanging festival string bridges the open northern walk. Floor stays plainly visible.
export function festival(c:C){
  const points=[[0,5],[16,10],[38,15],[64,17],[90,15],[112,10],[129,5]];
  for(let i=1;i<points.length;i++)line(c,...points[i-1] as [number,number],...points[i] as [number,number],"#6d6954");
  const colors=["#c98f63","#608e85","#a66a5d","#789c89","#c18d64"];
  for(let i=0;i<5;i++){
    const x=14+i*25,y=10+Math.round(7*Math.sin(i*Math.PI/4));
    line(c,x,y,x,y+2,"#8d755a");
    if(i===2){poly(c,[x-4,y+3,x+3,y+3,x+5,y+6,x+4,y+11,x+2,y+13,x-3,y+13,x-5,y+10,x-5,y+6],"#6d4e43");rect(c,x-3,y+4,6,7,"#d79764");rect(c,x-1,y+4,2,6,"#f4d18c");rect(c,x-3,y+12,6,1,"#b7996d");rect(c,x,y+13,1,4,"#af6c4e");}
    else{poly(c,[x-3,y+2,x+4,y+3,x+3,y+10,x,y+8,x-3,y+9],colors[i]);rect(c,x-2,y+3,5,1,"#d8c79f");}
  }
}
