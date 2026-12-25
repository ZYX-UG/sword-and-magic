from snapshot_probe import SnapshotProbe
from playwright.async_api import async_playwright
import argparse, asyncio, collections, json, os, time
from urllib.parse import urlparse
# End-to-end benchmark for disposable loopback worlds only. Creates 5 new game accounts.
cfg=argparse.ArgumentParser(description="Local 1/5-player Chromium idle + aim/move/attack workload; one JSON record per phase")
cfg.add_argument('--seconds',type=float,default=14,help='duration per phase, in seconds (5–600)')
args=cfg.parse_args();duration=args.seconds
if not 5 <= duration <= 600: cfg.error('--seconds must be between 5 and 600')
BASE=os.getenv('GAME_URL','http://127.0.0.1:8787').rstrip('/')
u=urlparse(BASE)
if (u.scheme not in ('http','https') or u.hostname not in ('127.0.0.1','::1','localhost') or u.username or u.password or u.path or u.params or u.query or u.fragment):
 cfg.error('GAME_URL must be an HTTP(S) loopback origin with no path, credentials, query or fragment')
exe=os.getenv('CHROMIUM')


def ms():return round(time.time()*1000)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage','--no-sandbox','--disable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'])
  async def setup(i):
   c=await b.new_context(viewport=dict(width=640,height=420))
   # Refuse redirects or external HTTP requests, even if a local proxy is misconfigured.
   async def restrict(route):
    dest=urlparse(route.request.url)
    if dest.scheme not in ('http','https') or dest.netloc==u.netloc: await route.continue_()
    else: await route.abort()
   await c.route('**/*',restrict)
   a=await c.new_page();sx=[];rx=[];errs=[];ps=[];times=[]
   user='qb'+str(ms())[-8:]+str(i)
   def ws(w):
    if urlparse(w.url).netloc!=u.netloc: raise RuntimeError('unexpected WebSocket host')
    probe=SnapshotProbe()
    def receive(f):
     x=json.loads(f);t=x['t']; rx.append((ms(),t,len(f.encode())))
     x=probe.read(x)
     if x:
      for me in x['players']:
       if me['name']==user:ps.append((me['x'],me['y']));times.append(x['now'])
    w.on('framesent',lambda f:sx.append((ms(),json.loads(f)['t'])));w.on('framereceived',receive)
   a.on('websocket',ws);a.on('pageerror',lambda e:errs.append(str(e)))
   await a.goto(BASE);await a.locator('#tabRegister').click();await a.locator('#authUser').fill(user);await a.locator('#authPass').fill('LocalOnly123');await a.locator('#authSubmit').click(); await a.wait_for_selector('#gearMini img',state='attached');await a.wait_for_timeout(300)
   return c,a,sx,rx,errs,ps,times
  parties=[await setup(0)]
  for n in [1,5]:
   while len(parties)<n:parties.append(await setup(len(parties)))
   for kind in ['idle','play','idleAfter']:
    lo=ms()
    async def play(client):
     _,a,*_=client
     # ordinary key/aim pattern, single direction for 2s then reverse, one swing each 1s.
     await a.evaluate("""(dur)=>new Promise(done=>{const go=performance.now();let prev=null,attack=-1;
     const key=(down,code)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key:({KeyA:'a',KeyD:'d',KeyJ:'j'})[code],bubbles:true,cancelable:true}));
     const timer=setInterval(()=>{const t=performance.now()-go;if(t>=dur){clearInterval(timer);if(prev)key(false,prev);done();return}
       const dir=Math.floor(t/2000)%2?'KeyA':'KeyD';if(dir!==prev){if(prev)key(false,prev);key(true,dir);prev=dir}
       const q=Math.floor(t/1000);if(q!==attack){attack=q;key(true,'KeyJ');key(false,'KeyJ')}
       window.dispatchEvent(new PointerEvent('pointermove',{clientX:320+120*Math.sin(t/1000*2),clientY:210+120*Math.cos(t/1000*2),pointerType:'mouse',bubbles:true}))
     },65)})""",duration*1000)
    if kind=='play':await asyncio.gather(*[play(cl) for cl in parties])
    else:await asyncio.sleep(duration)
    hi=ms();secs=(hi-lo)/1000; rr=[(x,s,l) for c in parties for x,s,l in c[3] if lo<=x<hi];ss=collections.Counter(s for c in parties for x,s in c[2] if lo<=x<hi)
    gaps=[v-t for c in parties for t,v in zip(c[6],c[6][1:]) if lo<=t<v<hi]
    pos=[len(set(c[5])) for c in parties]
    attacks=ss.get('attack',0)
    if kind=='play' and (attacks<n or not all(k>1 for k in pos)): raise RuntimeError('game input was not observed')
    if any(c[4] for c in parties): raise RuntimeError('JavaScript error: '+str([c[4] for c in parties]))
    print(json.dumps(dict(n=n,kind=kind,lo=lo,hi=hi,secs=secs,ws=dict(ss),out=len(rr),bytes=sum(k[2] for k in rr),snap=sum(1 for x,s,l in rr if s in ('s','sd')),p95snap=sorted(gaps)[int(len(gaps)*.95)] if gaps else None,distinctxy=pos,errors=[c[4] for c in parties],avgInputPerClientSec=round(ss.get('input',0)/secs/n,3),avgOutboundSnapshotsPerClientSec=round(sum(1 for x,s,l in rr if s in ('s','sd'))/secs/n,3))),flush=True)
  for c,*_ in parties:await c.close()
  lo=ms();await asyncio.sleep(12);print(json.dumps(dict(n=0,kind='empty',lo=lo,hi=ms(),secs=12,ws={})),flush=True)
  await b.close()
asyncio.run(main())
