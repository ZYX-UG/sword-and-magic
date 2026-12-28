// Decodes the small stitched patch atlas onto the existing static world texture.
// There is no draw loop, extra game object, network message or map mutation here.
type Info = {width:number;height:number;maskScale:number;patchSize:number;palettes:number[][][]};
// Source material index, saturation, red/green/blue light, red/green/blue ambient.
// Distinguish wall relief, intact plaza and shattered ruins while keeping the
// exact same grass leaves, stone faces and water strokes as the approved samples.
const tones = [
 [0,.88,.84,.84,.90,2,5,5], [0,.93,.70,.78,.91,1,3,7], [0,.59,.69,.67,.77,4,6,5],
 [1,.90,.91,.95,.99,2,2,3], [1,.58,1.15,.98,.70,21,14,3], [3,.87,.77,.90,.94,5,8,9],
 [2,.80,.46,.54,.56,1,3,4], [2,.55,.43,.42,.57,1,2,6], [2,.80,.96,1.00,.93,4,6,5],
 [2,.84,.77,.82,.90,3,2,4], [2,.60,.62,.68,.82,2,3,8], [2,.00,.0,.0,.0,25,34,58],
 [1,.78,.78,.84,.81,7,9,8], [3,.77,.45,.56,.69,2,3,4],
 [3,.92,.72,.97,.90,2,20,17], [3,.66,.58,.67,.64,51,78,81],
 [1,.48,.90,.82,.74,17,16,13],
];
function mix(x:number,y:number){let h=Math.imul(x+1179,0x7feb352d)^Math.imul(y+2383,0x846ca68b);h=Math.imul(h^(h>>>15),0x2c1b3c6d);return (h^(h>>>12))>>>0;}
export function paintForestField(c:CanvasRenderingContext2D, img:HTMLImageElement, info:Info, tile:number) {
 const mw=info.width*info.maskScale, mh=info.height*info.maskScale, patch=128, aw=patch*4;
 if(tile!==32||info.maskScale!==16||info.patchSize!==patch||mw<aw||img.width!==mw||img.height!==mh+4*patch||info.palettes.length!==4)return false;
 const scratch=document.createElement('canvas');scratch.width=mw;scratch.height=img.height;
 const read=scratch.getContext('2d',{willReadFrequently:true});if(!read)return false;
 try{
  read.drawImage(img,0,0);const raw=read.getImageData(0,0,mw,img.height).data;
  const mask=new Uint8Array(mw*mh), atlas=new Uint8Array(aw*4*patch);
  for(let p=0;p<mask.length;p++)mask[p]=raw[p*4];
  for(let y=0;y<4*patch;y++)for(let x=0;x<aw;x++)atlas[y*aw+x]=raw[((mh+y)*mw+x)*4];
  const mat=new Uint32Array(96), lutMemory=new ArrayBuffer(96*64*4), bytes=new Uint8ClampedArray(lutMemory),lut=new Uint32Array(lutMemory);
  for(let group=0;group<3;group++)for(let k=0;k<tones.length;k++){
   const [m,s,r,g,b,ar,ag,ab]=tones[k], pal=info.palettes[m], ix=group*32+k, shade=[1,.70,1.055][group];
   mat[ix]=m*aw*patch;
   for(let j=0;j<64;j++){const [rr,gg,bb]=pal[j];const l=rr*.24+gg*.6+bb*.16;const a=(ix*64+j)*4;
    bytes[a]=(ar+(l+(rr-l)*s)*r)*shade;bytes[a+1]=(ag+(l+(gg-l)*s)*g)*shade;bytes[a+2]=(ab+(l+(bb-l)*s)*b)*shade;bytes[a+3]=255;
   }
  }
  const w=info.width*tile,h=info.height*tile;
  // Streaming 128-row bands place native pixels directly on the original ground
  // canvas. Bounded scratch memory, independent of map height.
  const strip=c.createImageData(w,patch),out=new Uint32Array(strip.data.buffer);
  for(let y0=0;y0<h;y0+=patch){
   for(let x0=0;x0<w;x0+=patch){
    const index=(mix(x0/patch,y0/patch)&3)*patch;
    for(let dy=0;dy<patch&&y0+dy<h;dy++){
     const y=y0+dy,off=(y>>>1)*mw+(x0>>>1),arow=dy*aw+index;
     const end=Math.min(patch,w-x0);let dest=dy*w+x0;
     for(let dx=0;dx<end;dx+=2){const z=mask[off+(dx>>>1)],base=mat[z]+arow+dx,p=z<<6;
      out[dest++]=lut[p+atlas[base]];out[dest++]=lut[p+atlas[base+1]];
     }
    }
   }
   c.putImageData(strip,0,y0,0,0,w,Math.min(patch,h-y0));
  }
  return true;
 }catch{ return false; }finally{scratch.width=scratch.height=0;}
}
