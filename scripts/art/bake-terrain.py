"""Cool Forest production material compiler: four approved original sources -> four
edge-compatible swatches per material + low-resolution geometric mask. No full-map art download.
All computation below is offline; no ML or third party runtime dependency."""
import argparse, json, subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'src/client/art'; SOURCES=Path(__file__).parent/'sources'
SEED,CELL,SIZE=14819,16,128
MATS=['grass','cobbles','masonry','water']
MEADOW,GROVE,MIRE,TRACK,SAND,WATER,WALL,BASALT,PLAZA,RUIN,CAVE,SKY=range(12)
def seam(cost):
    """Minimum squared-error top-to-bottom seam (dynamic programming + backtracking)."""
    h,w=cost.shape;cost=cost.copy();cost[:,0]=1e8;cost[:,-1]=1e8;dp=cost[0].copy();back=np.zeros((h,w),np.int8)
    for i in range(1,h):
        padded=np.pad(dp,1,constant_values=1e9)
        alternatives=np.stack([padded[:w],padded[1:w+1],padded[2:]])
        steps=alternatives.argmin(axis=0);back[i]=steps-1
        dp=cost[i]+alternatives[steps,np.arange(w)]
    xs=np.empty(h,int);xs[-1]=dp.argmin()
    for i in range(h-1,0,-1):xs[i-1]=xs[i]+back[i,xs[i]]
    return np.arange(w)[None,:] < xs[:,None]

def read_map():
    cmd=['node','--input-type=module','-e',"import {MAP,T} from './src/shared/map.ts'; console.log(JSON.stringify({map:MAP,t:T}))"]
    z=json.loads(subprocess.check_output(cmd,cwd=ROOT));return np.asarray(z['map']),z['t']

def zones(grid,t):
    ty,tx=np.indices(grid.shape); a=np.full(grid.shape,MEADOW)
    a[(ty>=27)&(ty<=35)&(tx>=16)&(tx<=24)]=GROVE
    a[(ty>=38)&(ty<=55)&(tx<25)]=MIRE
    cave=(ty>=35)&(ty<=55)&(tx>=26)
    a[np.isin(grid,[t['Dirt'],t['Vine']])]=TRACK; a[grid==t['Sand']]=SAND;a[grid==t['Water']]=WATER
    wall=grid==t['Wall'];a[wall]=WALL;a[wall&cave]=BASALT
    stone=np.isin(grid,[t['Stone'],t['Crack'],t['RuneGate']]);a[stone]=RUIN;a[stone&(tx<17)&(ty<14)]=PLAZA;a[stone&cave]=CAVE
    a[grid>=t['Void']]=SKY
    return a

def dual_grid(z):
    """Corner-centred dual cells read the four authoritative tile centres. Dominant
    bilinear membership makes convex/concave turns; diagonal ties preserve source quadrant."""
    h,w=z.shape;Y,X=np.indices((h*CELL,w*CELL)); exact=z[Y//CELL,X//CELL]
    # Subpixel offsets keep grid lines exact; only a narrow strip can curve around a corner.
    fx=(X+.5+1.25*np.sin(Y/8+np.sin(X/23))+.7*np.sin(Y/5+X/19))/CELL-.5
    fy=(Y+.5+1.15*np.sin(X/11+np.sin(Y/29))+.7*np.sin(X/6-Y/22))/CELL-.5;ix=np.floor(fx).astype(int);iy=np.floor(fy).astype(int)
    u=np.clip((fx-ix-.5)*1.25+.5,0,1);v=np.clip((fy-iy-.5)*1.25+.5,0,1)
    def at(dx,dy):return z[np.clip(iy+dy,0,h-1),np.clip(ix+dx,0,w-1)]
    weights=[(at(0,0),(1-u)*(1-v)),(at(1,0),u*(1-v)),(at(0,1),(1-u)*v),(at(1,1),u*v)]
    best=np.full(exact.shape,-1.);ans=exact.copy()
    for k in range(SKY+1):
        score=sum((n==k)*s for n,s in weights)+1e-5*(exact==k)
        ans=np.where(score>best,k,ans);best=np.maximum(best,score)
    # Preserve the exact occluder/walkability silhouette of masonry, void and scripted gates.
    fixed=(exact>=WALL)|(ans>=WALL);ans[fixed]=exact[fixed]
    return ans

def erode(a,n):
    return np.asarray(Image.fromarray(a.astype('uint8')*255).filter(ImageFilter.MinFilter(2*n+1)))>0

def signature(grid):
    v=2166136261
    for t in grid.flat:v=((v^int(t))*16777619)&0xffffffff
    return v


def quilt(ex,pal,seed,n):
    # Source coordinates are compared in true RGB rather than arbitrary palette indices.
    # 22% overlap; curve the minimum-error cut around the pebble faces or leaf clusters.
    rng=np.random.default_rng(seed); P,O=(25,6) if len(ex)<70 else (41,9);step=P-O
    q=np.zeros((n+P,n+P),np.uint8); lookup=np.sum((pal[:,None,:].astype(float)-pal[None,:,:])**2,axis=2)
    for y in range(0,n,step):
        for x in range(0,n,step):
            patch=q[y:y+P,x:x+P]
            uv=rng.integers(0,len(ex)-P+1,(24,2));s=np.stack([ex[j:j+P,i:i+P] for j,i in uv])
            d=lookup[s,patch];e=d[:,:,:O].sum((1,2))*bool(x)+d[:,:O,:].sum((1,2))*bool(y)
            if x and y:e-=d[:,:O,:O].sum((1,2))
            k=rng.choice(np.flatnonzero(e<=e.min()*1.08+1)); keep=np.zeros((P,P),bool)
            if x:keep[:,:O]=seam(d[k,:,:O])
            if y:keep[:O]|=seam(d[k,:O].T).T
            patch[~keep]=s[k][~keep]
    return q[:n,:n],lookup

def masonry_variants(ex):
    # Rebuild the masonry at the centre crossing, using complete original A faces.
    # Do not run a free cut straight across the bricks: their mortar becomes impossible.
    # The periodic panel is painted with 50% X/Y offsets so paired touching pieces of
    # one brick come from adjacent texels on opposite edges. Outer bricks are identical
    # across variants; internal faces and their positions can vary without breaking the joint.
    faces=[(16,97,79,137),(77,68,136,97),(58,18,95,63),(1,52,32,96),
           (33,52,55,93),(16,1,56,32),(78,101,109,120),(98,43,143,63)]
    sheet=Image.fromarray(ex)
    # Half-width/height offset moves the original panel edges to the centre for painting.
    # Pre-offset rows are laid out around this crossing, then rolled back for export.
    out=[]
    for v in range(4):
        can=np.zeros((128,128),dtype=np.uint8)
        for row,(yy,hh,ws,phase) in enumerate([(0,22,[39,32,25,32],-14),(22,27,[29,47,33,19],-4),(49,20,[31,39,34,24],-20),(69,33,[43,26,32,27],-7),(102,26,[27,34,38,29],-19)]):
            # Retain global external edge design but let interior bricks shift their joint.
            if row in (0,3,4):
                d=((row+v*3)%9)-4 if v else 0;ws=ws.copy();ws[0]+=d;ws[1]-=d
            xx=phase
            for j,ww in enumerate(ws):
                boundary=(xx<65 and xx+ww>62) or (yy<65 and yy+hh>62)
                pick=(row*5+j*3+(0 if boundary else v))%len(faces)
                b=sheet.crop(faces[pick]);b=b.resize((ww,hh),Image.Resampling.NEAREST)
                a=np.asarray(b).copy()
                # A clean uninterrupted mortar at every stone boundary; palette is sorted
                # by brightness, use the darkest values sampled from the source edge.
                a[-1]=np.maximum(a[-1],58);a[:,-1]=np.maximum(a[:,-1],57)
                for dx in range(ww):can[yy:yy+hh,(xx+dx)%128]=a[:,dx]
                xx+=ww
        out.append(np.roll(can,(64,64),(0,1)))
    return np.stack(out)

def variants(idx):
    im=Image.open(SOURCES/(MATS[idx]+'.png')); ex=np.array(im);pal=np.array(im.getpalette()[:192],dtype='uint8').reshape(64,3)
    if idx==2:return masonry_variants(ex),pal
    O=16;N=SIZE
    raw,d=quilt(ex,pal,SEED+idx*389,N+O)
    # Put mismatch crossing in the interior and reconstruct overlap using real source pixels.
    # The wrapped edge is taken from adjacent pixels of the original quilt.
    def wrap(a):
        a=a.copy(); a[:,:O]=np.where(seam(d[a[:,N:N+O],a[:,:O]]),a[:,N:N+O],a[:,:O]);return a[:,:N]
    tile=wrap(wrap(raw).T).T.copy()
    vs=[tile];rim=5
    for v in range(1,4):
        q,_=quilt(ex,pal,SEED+idx*389+v*527,N)
        keep=np.zeros_like(q,bool);keep[:rim,:]=keep[-rim:,:]=True;keep[:,:rim]=keep[:,-rim:]=True
        a=tile[rim:-rim,rim:-rim];b=q[rim:-rim,rim:-rim];mask=keep[rim:-rim,rim:-rim]
        mask[:,:O]|=seam(d[a[:,:O],b[:,:O]]);mask[:,-O:]|=seam(d[a[:,-O:][:,::-1],b[:,-O:][:,::-1]])[:,::-1]
        mask[:O,:]|=seam(d[a[:O,:],b[:O,:]].T).T;mask[-O:,:]|=seam(d[a[-O:,:][::-1],b[-O:,:][::-1]].T).T[::-1]
        vs.append(np.where(keep,tile,q))
    return np.stack(vs),pal

def build():
    grid,t=read_map();logical=zones(grid,t);region=dual_grid(logical); h,w=region.shape
    # IDs 0..11 are visually distinct biome palettes of the four real source materials.
    # Additional IDs 12..15 encode the damp bank, a dark contact edge, shallow water and foam.
    mask=region.astype('uint8');water=region==WATER
    w1=erode(water,1);w2=erode(water,2);w4=erode(water,4)
    mask[water&~w2]=12;mask[w2&~erode(water,3)]=13;mask[erode(water,3)&~erode(water,5)]=14
    y,x=np.indices(region.shape)
    mask[(erode(water,3)&~w4)&((np.sin(x/7+y/12)+np.sin(x/17-y/5))>0.2)]=15
    # Consistent sun direction across world; narrow occlusion on ground below blocking walls.
    walls=(region==WALL)|(region==BASALT)
    above=np.vstack((np.zeros((1,w),bool),walls[:-1]))
    # The village already has broad walkable lanes; calmer warm-grey stones there
    # distinguish the settlement from the cooler forest track without laying new roads.
    village=(x>=4*CELL)&(x<17*CELL)&(y>=4*CELL)&(y<14*CELL)
    mask[village&(region==TRACK)]=16
    mask[(~walls)&above&(region!=SKY)]+=32
    # Mild tonal meadow modulation, controlled to preserve relative contrast of clusters.
    light=(np.sin(x/37+y/25)+.6*np.sin(x/62-y/78))>1.08
    mask[(region<=MIRE)&light&(mask<32)]+=64
    # Soft clustered tree shadows, in the same world space as the blocking tree anchors.
    ty,tx=np.nonzero(grid==t['Tree'])
    for yy,xx in zip(ty,tx):
        cx=xx*CELL+12;cy=yy*CELL+12
        a=max(0,cy-7);b=min(h,cy+7);l=max(0,cx-14);r=min(w,cx+15)
        if a>=b or l>=r:continue
        shadow=((x[a:b,l:r]-cx)/14)**2+((y[a:b,l:r]-cy)/6)**2<1
        mm=mask[a:b,l:r];mm[shadow & (region[a:b,l:r]<=MIRE)]=(region[a:b,l:r][shadow & (region[a:b,l:r]<=MIRE)]+32)
    panels=[];pals=[]
    for i in range(4):
        v,p=variants(i);panels.append(np.hstack(list(v)));pals.append(p.tolist())
    atlas=np.vstack(panels);field=np.full((h+atlas.shape[0],w),255,np.uint8);field[:h]=mask;field[h:,:atlas.shape[1]]=atlas
    info={'width':grid.shape[1],'height':grid.shape[0],'fingerprint':signature(grid),'maskScale':CELL,'patchSize':SIZE,'palettes':pals}
    assert np.array_equal(region[8::16,8::16],logical)
    assert np.array_equal(region>=WALL,np.repeat(np.repeat(logical>=WALL,CELL,0),CELL,1))
    return Image.fromarray(field),info

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--check',action='store_true');args=ap.parse_args()
    im,info=build(); art=OUT/'terrain-field.webp';meta=OUT/'terrain-field.json'
    if args.check:
        assert np.array_equal(np.asarray(im),np.asarray(Image.open(art).convert('L')))
        assert info==json.loads(meta.read_text());print('PASS exact deterministic atlas and mask')
    else:
        im.convert('RGB').save(art,'WEBP',lossless=True,method=6)
        meta.write_text(json.dumps(info,separators=(',',':'))+'\n');print(art.stat().st_size,'atlas bytes',im.size)
