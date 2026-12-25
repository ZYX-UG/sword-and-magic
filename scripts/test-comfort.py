"""Usage: python scripts/test-comfort.py http://127.0.0.1:PORT [baseline].
Launch scripts/comfort-fixture.mjs in the same isolated network first. No production accounts."""
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlsplit
import os,sys,time,json,statistics
from pathlib import Path
base=sys.argv[1];assert urlsplit(base).hostname=="127.0.0.1"
old=(sys.argv[2:] and sys.argv[2]=="baseline")
out=Path(os.getenv("SHOT_DIR",".tmp/comfort"));out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None,args=["--disable-gpu","--disable-dev-shm-usage"])
 def enter(name,size=(390,844)):
  c=b.new_context(viewport={"width":size[0],"height":size[1]},has_touch=True,is_mobile=True,device_scale_factor=1,locale="zh-CN",reduced_motion="reduce")
  p=c.new_page();events=[];tx=[];errs=[]
  def wire(ws):
   ws.on("framereceived",lambda f:events.append(json.loads(f)));ws.on("framesent",lambda f:tx.append(json.loads(f)))
  p.on("websocket",wire);p.on("pageerror",lambda e:errs.append(str(e)))
  p.goto(base);p.locator("#authUser").fill("体验"+name);p.locator("#authPass").fill("local-test-123");p.locator("#authSubmit").tap()
  expect(p.locator("#hud")).to_be_visible();p.wait_for_timeout(120);return c,p,events,tx,errs
 def run(s,fn):
  end=time.time()+s
  while time.time()<end:
   if fn(): return True
   pg.wait_for_timeout(20)
  return bool(fn())
 def menu(p,n):
  p.locator("#menuToggle").tap();p.locator('[data-open="'+n+'"]').tap()
 c,p,rx,tx,errs=enter("步行测试");pg=p;cd=c.new_cdp_session(p)
 def touch(name,pts):cd.send("Input.dispatchTouchEvent",{"type":name,"touchPoints":pts})
 def centers(p,s):
  v=p.locator(s).bounding_box();return {"x":v["x"]+v["width"]/2,"y":v["y"]+v["height"]/2,"id":1}
 stick=centers(p,"#thumbStick")
 p.evaluate("""() => { window.counts={hud:0,raf:[]};const ids=['hpText','mpText','goldText','onlineText','spellName','bossText','dashCd','spellCd'];
 const ob=new MutationObserver(rs=>window.counts.hud+=rs.length);ids.forEach(id=>ob.observe(document.getElementById(id),{childList:true,characterData:true,subtree:true}));
 let last=performance.now();let go=true;function frame(t){if(t>=last)window.counts.raf.push(t-last);last=t;if(go)requestAnimationFrame(frame)}requestAnimationFrame(frame);window.endCounts=()=>{go=false;ob.disconnect();return window.counts};}""")
 n0=len(rx);m0=len(tx);touch("touchStart",[stick]);
 for sign in [1,-1,1,-1,1,-1]:
  touch("touchMove",[dict(stick,x=stick["x"]+34*sign)]);p.wait_for_timeout(500)
 touch("touchEnd",[]);metrics=p.evaluate("endCounts()")
 frames=sorted(metrics['raf']); print("HUD_BENCH",json.dumps(dict(version="old" if old else "candidate",changedNodes=metrics["hud"],snapshots=sum(z['t'] in ('s','sd') for z in rx[n0:]),inputs=sum(z['t']=='input' for z in tx[m0:]),rafP95ms=round(frames[int(.95*(len(frames)-1))],2))),flush=True)
 if old:b.close();sys.exit(0)
 menu(p,"help");expect(p.locator("#comfortPanel")).to_be_visible()
 for setting,px in [('compact','44px'),('normal','48px'),('large','56px')]:
  p.locator(f'button[data-pref="size"][value="{setting}"]').tap()
  assert p.locator('#thumbActions [data-action="cast"]').evaluate('(n)=>getComputedStyle(n).width')==px
 for k,v in [('shake','off'),('size','large'),('hand','right'),('height','raised')]:p.locator(f'button[data-pref="{k}"][value="{v}"]').tap()
 p.locator("#comfortPanel").screenshot(path=out/"01-display-controls.png");p.locator("#modalClose").tap()
 for w,h in [(320,640),(844,390),(390,844)]:
  p.set_viewport_size(dict(width=w,height=h));p.wait_for_timeout(200)
  a=p.locator('#thumbStick').bounding_box();e=p.locator('#thumbActions [data-action="attack"]').bounding_box();assert a['x']>e['x'] and e['width']==70 and e['y']+e['height']<h-15
  assert a['x']+a['width']<=w+1 and a['x']>e['x']+e['width'];assert p.locator('#thumbActions button').first.bounding_box()['width']>=44
  stick=centers(p,'#thumbStick');attack=dict(centers(p,'#thumbActions [data-action="attack"]'),id=2);m=len(tx)
  touch("touchStart",[stick]);touch("touchMove",[dict(stick,x=stick['x']+33)]);p.wait_for_timeout(120);touch("touchStart",[dict(stick,x=stick['x']+33),attack]);p.wait_for_timeout(140);touch("touchEnd",[]);p.wait_for_timeout(150)
  assert any(z['t']=='attack' for z in tx[m:]) and any(z['t']=='input' and z['keys']['right'] for z in tx[m:])
 p.screenshot(path=out/"02-left-actions-portrait.png");p.reload();expect(p.locator('#hud')).to_be_visible();assert p.locator('#hud').get_attribute('data-stick-side')=='right'
 print("PASS handedness, three sizes/raised safe areas, real two-finger inputs, persistence",flush=True)
 c.close()
 ca,pa,ra,ta,ea=enter("晨风");cb,pb,rb,tb,eb=enter("青石");pg=pb
 menu(pa,"social");row=pa.locator(".player-row").filter(has_text="体验青石").filter(has=pa.get_by_role("button",name="友好切磋"));row.get_by_role("button",name="友好切磋").tap()
 expect(pb.locator("#duelInvite")).to_contain_text("不计积分");pb.screenshot(path=out/"03-practice-invitation.png")
 pb.locator("#duelInvite").get_by_role("button",name="接受").tap();assert run(3,lambda:any(z.get("kind")=="duelStart" for z in rb));assert not ea+eb+errs
 print("PASS browser sends/accepts unranked mode explicitly",flush=True);ca.close();cb.close()
 cc,pg,rr,tt,ee=enter("遗迹旅人");assert run(16,lambda:any(z.get("kind")=="telegraph" and z.get("skill")=="slam" for z in rr))
 for w,h in [(390,844),(844,390)]:
  pg.set_viewport_size(dict(width=w,height=h));pg.wait_for_timeout(50)
  a=pg.locator('#fieldGuide').bounding_box();bar=pg.locator('#bossBar').bounding_box();assert a and bar and a['y']>=bar['y']+bar['height'],(a,bar)
  expect(pg.locator('#guideFold')).to_contain_text('1/3')
 pg.set_viewport_size(dict(width=390,height=844));pg.wait_for_timeout(50);pg.screenshot(path=out/"04-world-slam-warning.png");print("PASS photographed live boss telegraph in local game",flush=True)
 b.close()
