"""Real touch input/postrender benchmark; start with bash scripts/bench-stride.sh."""
import os,json,sys,time
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
build,port=sys.argv[1:3]
profiles=sys.argv[3:] or ['clean','steady320','bursts','cpu4']
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--disable-dev-shm-usage'])
 for profile in profiles:
  ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=2.5)
  p=ctx.new_page();cd=ctx.new_cdp_session(p)
  p.add_init_script("""(()=>{
    const d=window.D={frames:[],inputs:[],recv:[],start:0,last:0,up:0,down:0,burst:0,gap:0,record:false};
    const queue=[];let timer=0;
    function drain(){
      timer=0; while(queue.length && queue[0].due<=performance.now()+0.3)queue.shift().f();
      if(queue.length)timer=setTimeout(drain, Math.max(0,queue[0].due-performance.now()));
    }
    class W extends WebSocket{
      send(data){if(d.record){const m=JSON.parse(data);if(m.t==='input')d.inputs.push([performance.now(),m.keys,m.q])}
        if(!d.up)return super.send(data);setTimeout(()=>{if(this.readyState===1)super.send(data)},d.up)}
      set onmessage(fn){super.onmessage=ev=>{
        const f=()=>{let t=performance.now();fn.call(this,ev);if(d.record&&(ev.data.startsWith('{"t":"s",')||ev.data.startsWith('{"t":"sd",')))d.recv.push([t,performance.now()-t,ev.data.length]);};
        if(!d.down)return f();
        let t=performance.now(),due=t+d.down;
        if(d.burst){let phase=(t-d.start)%d.gap;if(phase<d.burst)due+=d.burst-phase}
        d.last=Math.max(d.last,due);queue.push({due:d.last,f});if(!timer)timer=setTimeout(drain,Math.max(0,queue[0].due-t));
      }}
    }window.WebSocket=W
  })()""")
  p.goto('http://127.0.0.1:'+port+('/?stride30' if profile=='bursts30' else '/'));p.locator('#tabRegister').tap();name='stride'+str(time.time_ns())[-10:];p.locator('#authUser').fill(name);p.locator('#authPass').fill('local-check');p.locator('#authSubmit').tap();expect(p.locator('#hpText')).to_contain_text('/');p.wait_for_function('()=>window.__scene?.()?.local')
  p.evaluate("""()=>{const sc=__scene(),c=sc.cameras.main;sc.game.events.on('postrender',()=>{if(D.record){let l=sc.local;D.frames.push([performance.now(),l.sprite.x,c.scrollX,l.tx,l.sprite.y,c.scrollY,l.ty,c.midPoint.x,c.midPoint.y,l.data.dead?1:0,sc.stickX,l.data.q||0]);}})}""")
  if profile in ('cpu4','bursts30'):cd.send('Emulation.setCPUThrottlingRate',{'rate':3 if profile=='bursts30' else 4})
  up,down,burst,gap={'clean':(0,0,0,1),'steady320':(160,160,0,1),'bursts':(160,160,320,850),'cpu4':(0,0,0,1),'bursts30':(160,160,320,850),'stall':(180,180,550,1400)}[profile]
  p.evaluate('([u,d,b,g])=>Object.assign(D,{up:u,down:d,burst:b,gap:g,start:performance.now(),record:true})',[up,down,burst,gap])
  r=p.locator('#thumbStick').bounding_box()
  legs=[]
  for i in range(6):
   sign=1 if i%2==0 else -1
   x=r['x']+r['width']*(.5+.3*sign);y=r['y']+r['height']*.5
   cd.send('Input.dispatchTouchEvent',{'type':'touchStart' if i==0 else 'touchMove','touchPoints':[{'x':x,'y':y,'id':1}]})
   start=p.evaluate('performance.now()');p.wait_for_timeout(1650);end=p.evaluate('performance.now()');legs.append((start,end,sign))
  cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});p.wait_for_timeout(900)
  data=p.evaluate('()=>{D.record=false;return {f:D.frames,s:D.recv,i:D.inputs,cv:[innerWidth,innerHeight,document.querySelector("#game canvas").width,document.querySelector("#game canvas").height],pos:[__scene().local.sprite.x,__scene().local.tx]}}')
  (Path(os.environ['STRIDE_OUTPUT'])/(profile+'.json')).write_text(json.dumps(dict(**data,legs=legs)))
  vs=[];cs=[];times=[];screen=[];dead=0;maxPause=0
  for t,e,sign in legs:
   ff=[f for f in data['f'] if t+400<f[0]<e];pa=0
   for a,z in zip(ff,ff[1:]):
    dt=z[0]-a[0]
    if dt<=0:continue
    v=sign*(z[1]-a[1])*1000/dt;vs.append(v);cs.append(sign*(z[2]-a[2])*1000/dt);times.append(dt);dead+=z[9];screen.append(abs((z[1]-z[2])-(a[1]-a[2]))*1.25)
    pa=pa+dt if abs(v)<25 else 0;maxPause=max(maxPause,pa)
  q=lambda a,k:round(sorted(a)[round((len(a)-1)*k)],2) if a else None
  sc=[z[0]-a[0] for a,z in zip(data['s'],data['s'][1:])]
  print(json.dumps(dict(build=build,profile=profile,frames=len(vs),dead=dead,renderMs=[q(times,.5),q(times,.95)],v10_90=[q(vs,.1),q(vs,.9)],slowPct=round(sum(abs(x)<25 for x in vs)*100/len(vs),1),reversePct=round(sum(x< -15 for x in vs)*100/len(vs),1),maxPause=round(maxPause),camV=[q(cs,.1),q(cs,.9)],screenP95=q(screen,.95),snapP95=q(sc,.95),wsHandlerP95=q([x[1] for x in data['s']],.95),bytesPerSnap=q([x[2] for x in data['s']],.5),outInputs=len(data['i']),canvas=data['cv'],stopDiff=round(abs(data['pos'][0]-data['pos'][1]),2))),flush=True)
  ctx.close()
 b.close()
