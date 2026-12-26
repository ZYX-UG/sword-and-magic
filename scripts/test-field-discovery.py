"""Real local browser and WS peers. Usage: GAME_URL=http://127.0.0.1:19515 CHROMIUM=/tmp/chromium python scripts/test-field-discovery.py.
Baseline capture (no new controls expected): BEFORE=1. Fresh accounts/local world only; runtime files are temporary.
"""
import json,os,time,threading,urllib.request
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
from websockets.sync.client import connect
base=os.environ['GAME_URL'].rstrip('/'); assert urlsplit(base).hostname in ('127.0.0.1','localhost')
before=os.environ.get('BEFORE')=='1'; out=Path(os.environ.get('SHOT_DIR','/tmp/field-ux-proof'));out.mkdir(parents=True,exist_ok=True)
stamp='' if os.environ.get('FIELD_CAPTURE')=='1' else str(time.time_ns()%1000000); hero='晨风旅人'+stamp
# Capture natural in-world messages; use escaped input deliberately.
def peer(prefix):
 name=prefix+stamp
 req=urllib.request.Request(base+'/api/register',data=json.dumps(dict(username=name,password='local-field-only')).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(req) as r: cookie=r.headers['Set-Cookie'].split(';')[0]
 ws=connect(base.replace('http://','ws://')+'/ws',origin=base,additional_headers={'Cookie':cookie},proxy=None)
 events=[]
 def listen():
  try:
   for raw in ws:
    m=json.loads(raw);events.append(m)
    if m['t']=='partyInvite':ws.send(json.dumps(dict(t='party',action='accept')))
  except Exception: pass
 threading.Thread(target=listen,daemon=True).start();return name,ws,events
a,awa,ae=peer('青石');d,dwa,de=peer('白羽')
def say(ws,text): ws.send(json.dumps(dict(t='chat',text=text)))
def no_overlap(a,b):
 return a['x']+a['width']<=b['x']+.5 or b['x']+b['width']<=a['x']+.5 or a['y']+a['height']<=b['y']+.5 or b['y']+b['height']<=a['y']+.5
try:
 with sync_playwright() as pw:
  br=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-dev-shm-usage'])
  ctx=br.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1,locale='zh-CN')
  p=ctx.new_page();errors=[];sent=[];rx=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def wire(w):
   w.on('framesent',lambda data:sent.append(json.loads(data)))
   w.on('framereceived',lambda data:rx.append(json.loads(data)))
  p.on('websocket',wire);p.goto(base);p.locator('#tabRegister').tap();p.locator('#authUser').fill(hero);p.locator('#authPass').fill('local-field-only');p.locator('#authSubmit').tap()
  expect(p.locator('#hpText')).to_contain_text('/')
  # The real peers walk to opposite sides of the plaza; preserve the unobscured player in screenshots.
  for sock,left in ((awa,True),(dwa,False)):
   sock.send(json.dumps(dict(t='input',keys=dict(left=left,right=not left,up=False,down=False),aim=0,q=1)))
  p.wait_for_timeout(780)
  for sock in [awa,dwa]:sock.send(json.dumps(dict(t='input',keys=dict(left=False,right=False,up=False,down=False),aim=0,q=2)))
  p.wait_for_timeout(280)
  say(awa,'我到晨风村了。');p.wait_for_timeout(850);say(dwa,'先去迷雾森林找宝箱吧。');p.wait_for_timeout(850);say(awa,'好，森林西边集合！');p.wait_for_timeout(700)
  p.screenshot(path=out/('before-390.png' if before else 'after-390.png'))
  if before:
   p.set_viewport_size({'width':844,'height':390});p.wait_for_timeout(220);p.screenshot(path=out/'before-844.png');br.close();print('CAPTURED baseline');quit()
  expect(p.locator('#chatUnread')).to_have_text('3');expect(p.locator('.peek-row:visible')).to_have_count(3)
  for w,h in [(320,640),(390,844),(844,390)]:
   p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(240)
   expect(p.locator('.peek-row:visible')).to_have_count(2 if w>h else 3)
   for s in ['#packQuick','#journeyQuick','#chatToggle','#menuToggle','#peekOpen','#peekFold','#guideFold','#guideLine','[data-action=attack]','[data-action=cast]']:
    bb=p.locator(s).bounding_box();assert bb and min(bb['width'],bb['height'])>=43.8 and bb['x']>=0 and bb['y']>=0 and bb['x']+bb['width']<=w+.5 and bb['y']+bb['height']<=h+.5,(w,s,bb)
   for id1,id2 in [('#fieldTools','#vitals'),('#chatPeek','#thumbActions'),('#chatPeek','#thumbStick'),('#chatPeek','#fieldGuide')]:
    assert no_overlap(p.locator(id1).bounding_box(),p.locator(id2).bounding_box()),(w,id1,id2)
   if w!=390:p.screenshot(path=out/f'after-{w}.png')
  start=len(sent);p.locator('#packQuick').tap();expect(p.locator('#modalTitle')).to_have_text('背包与装备');p.locator('#modalClose').tap();expect(p.locator('#packQuick')).to_be_focused()
  p.locator('#journeyQuick').tap();expect(p.locator('#modalTitle')).to_have_text('边境探索');p.locator('#journeyContent summary').tap();p.locator('[data-journey-region="corridor"]').tap();expect(p.locator('.journey-current')).to_contain_text('星轨回廊')
  assert p.locator('#journeyMap').evaluate('e=>e.width===144&&e.height===216') and p.locator('#minimapCanvas').evaluate('e=>e.width===144&&e.height===216')
  p.screenshot(path=out/'explore-844.png')
  p.locator('[data-journey-region=auto]').tap();p.locator('#modalClose').tap()
  assert all(m['t'] in ('input','ping') for m in sent[start:]),sent[start:]
  p.set_viewport_size({'width':390,'height':844});p.wait_for_timeout(150)
  p.locator('#peekOpen').tap();expect(p.locator('#chatBox')).to_be_visible();expect(p.locator('#chatUnread')).to_be_hidden();expect(p.locator('#chatInput')).not_to_be_focused()
  p.locator('#chatInput').fill('测试候选');p.locator('#chatInput').dispatch_event('keydown',{'key':'Enter','isComposing':True,'keyCode':229});expect(p.locator('#chatInput')).to_have_value('测试候选');p.locator('#chatSend').tap()
  say(awa,'/w '+d+' only-for-other');p.wait_for_timeout(500)
  assert 'only-for-other' not in p.locator('#chatLog').inner_text() and 'only-for-other' not in p.locator('#peekRows').inner_text()
  say(dwa,'/w '+hero+' 私聊正文不应在战斗画面出现');p.wait_for_timeout(500)
  expect(p.locator('#peekRows')).to_contain_text('发来一条私聊');expect(p.locator('#peekRows')).not_to_contain_text('私聊正文');expect(p.locator('#chatLog')).to_contain_text('私聊正文')
  say(awa,'<b id="owned">世界消息</b>');p.wait_for_timeout(500);expect(p.locator('#peekRows')).to_contain_text('<b id="owned">');assert p.locator('#owned').count()==0
  p.locator('#peekFold').tap();expect(p.locator('#chatPeek')).to_be_hidden();expect(p.locator('#chatUnread')).to_be_visible();p.locator('#chatToggle').tap();p.locator('#peekSetting').tap();p.locator('#chatClose').tap();expect(p.locator('#chatPeek')).to_be_visible()
  # Real party messages never reach third party; archived team preview removed on exit.
  p.locator('#menuToggle').tap();p.locator('[data-open=social]').tap()
  p.locator('.player-row').filter(has_text=a).get_by_role('button',name='组队').tap();expect(p.locator('#modalBody')).to_contain_text('成员 2/5');p.locator('#modalClose').tap()
  awa.send(json.dumps(dict(t='chat',text='/p 队内标记纸鸢',partyId=next(m for m in reversed(ae) if m['t']=='party' and m.get('party'))['party']['id'])))
  expect(p.locator('#peekRows')).to_contain_text('队内标记纸鸢');assert not any(m.get('text')=='队内标记纸鸢' for m in de)
  p.locator('#menuToggle').tap();p.locator('[data-open=social]').tap();p.get_by_role('button',name='离开队伍').tap();expect(p.locator('#peekRows')).not_to_contain_text('队内标记纸鸢');p.locator('#modalClose').tap()
  p.locator('#journeyQuick').tap();p.locator('#journeyContent summary').tap();p.locator('[data-journey-region=corridor]').tap();p.locator('#journeyContent summary').tap();p.locator('#modalBody').evaluate("n=>n.closest('.modal-card').scrollTop=0");p.screenshot(path=out/'explore-390.png');p.locator('#modalClose').tap()
  p.locator('#menuToggle').tap();p.locator('[data-open=help]').tap();p.locator('button[data-pref=hand][value=right]').tap();p.locator('button[data-pref=size][value=large]').tap();p.locator('button[data-pref=height][value=raised]').tap();p.locator('#modalClose').tap()
  # Transient invitations/toasts intentionally take precedence over passive previews.
  say(dwa,'出发，继续探索。');expect(p.locator('#chatPeek')).to_be_visible(timeout=6500)
  for w,h in [(320,640),(844,390)]:
   p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(200)
   for id in ['#thumbActions','#thumbStick']:assert no_overlap(p.locator('#chatPeek').bounding_box(),p.locator(id).bounding_box()),(w,id)
  assert not errors,errors
  print('PASS real local browser mobile 320/390/844, left+right hand, large+raised; chat preview privacy/party leave/fold/open+unread/IME, escaped text; 44px/no overlaps, full map size/track/quick bag/keyboard; no app WS requests opening bag or guide; zero JS exceptions.')
  br.close()
finally:
 awa.close();dwa.close()
