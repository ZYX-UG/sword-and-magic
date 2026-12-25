"""Optional, local-only real mobile UI + four protocol peers; snapshots in SHOT_DIR."""
import json, os, time, threading, urllib.request
from urllib.parse import urlsplit
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from websockets.sync.client import connect
base=os.environ.get("GAME_URL","http://127.0.0.1:8787").rstrip("/")
assert urlsplit(base).hostname in ("localhost","127.0.0.1","::1")
out=Path(os.environ.get("SHOT_DIR",".tmp/party-field"));out.mkdir(parents=True,exist_ok=True)
stamp=str(time.time_ns()%1000000)
names=[s+stamp for s in ["小岚","阿树","夜行","橘子"]]
friends=[]; got=[[] for _ in names]
try:
    for n,name in enumerate(names):
        req=urllib.request.Request(base+"/api/register",data=json.dumps(dict(username=name,password="local-sample-123")).encode(),headers={"Content-Type":"application/json"})
        with urllib.request.urlopen(req) as r: cookie=r.headers["Set-Cookie"].split(";")[0]
        ws=connect(base.replace("http://","ws://")+"/ws",origin=base,additional_headers={"Cookie":cookie},proxy=None); friends.append(ws)
        def listen(i,s):
            try:
                for raw in s:
                    msg=json.loads(raw)
                    if msg["t"]=="partyInvite": s.send(json.dumps({"t":"party","action":"accept"}))
                    if msg["t"] in ("partyMark","chat","party"):got[i].append(msg)
            except Exception: pass
        threading.Thread(target=listen,args=(n,ws),daemon=True).start()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None,args=["--disable-dev-shm-usage"])
        ctx=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,device_scale_factor=1,locale="zh-CN")
        page=ctx.new_page();errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(base);page.locator("#tabRegister").tap();page.locator("#authUser").fill("晨风"+stamp);page.locator("#authPass").fill("local-sample-123");page.locator("#authSubmit").tap()
        expect(page.locator("#fieldGuide")).to_be_visible();expect(page.locator("#guideFold")).to_have_text("新手 1/3")
        page.locator("#guideFold").tap();expect(page.locator("#guideLine")).not_to_be_visible(); page.locator("#guideFold").tap()
        page.screenshot(path=out/"01-first-step-portrait.png")
        page.locator("#menuToggle").tap();page.locator('[data-open="social"]').tap()
        for i,name in enumerate(names):
            row=page.locator(".player-row").filter(has_text=name).filter(has=page.get_by_role("button",name="组队"))
            row.get_by_role("button",name="组队").tap();expect(page.locator("#modalBody")).to_contain_text(f"成员 {i+2}/5")
        page.locator("#modalClose").tap();page.locator("#menuToggle").tap();page.locator("#markGather").tap()
        page.locator("#minimapCanvas").tap(position={"x":46,"y":40})
        expect(page.locator("#toasts")).to_contain_text("集合点")
        assert all(any(m["t"]=="partyMark" and m["kind"]=="gather" for m in ev) for ev in got)
        page.wait_for_timeout(3400)
        friends[1].send(json.dumps(dict(t="party",action="mark",kind="danger",tx=35,ty=14,partyId=next(m for m in reversed(got[1]) if m["t"]=="party")["party"]["id"])))
        expect(page.locator("#toasts")).to_contain_text("危险点")
        page.screenshot(path=out/"02-five-party-map-portrait.png")
        page.locator("#menuClose").tap();page.locator("#chatToggle").tap();page.locator("#channelParty").tap();page.locator("#chatInput").fill("先在神龛集合")
        page.locator("#chatInput").dispatch_event("keydown",{"key":"Enter","isComposing":True,"keyCode":229});expect(page.locator("#chatInput")).to_have_value("先在神龛集合")
        page.locator("#chatSend").tap();page.locator("#chatToggle").tap();expect(page.locator("#chatLog")).to_contain_text("[队伍]")
        assert all(any(m["t"]=="chat" and m["channel"]=="party" and m["text"]=="先在神龛集合" for m in ev) for ev in got)
        page.locator("#chatInput").blur();page.screenshot(path=out/"03-party-chat-portrait.png")
        page.set_viewport_size({"width":844,"height":390});page.wait_for_timeout(250)
        if page.locator("#chatBox").is_visible(): page.locator("#chatClose").tap()
        page.locator("#menuToggle").tap();expect(page.locator("#partyHud")).to_contain_text("5/5");page.screenshot(path=out/"04-five-party-map-landscape.png")
        page.locator("#markDanger").tap()
        page.wait_for_function("""() => {const box=document.getElementById('minimapCanvas').getBoundingClientRect();return box.top>=0 && box.bottom<=innerHeight}""")
        page.locator("#minimapCanvas").tap(position={"x":120,"y":60})
        expect(page.locator("#toasts")).to_contain_text("危险点")
        assert not errors,errors
        browser.close();print("PASS mobile: real UI invitations, 5/5 HUD, map tap, 2 private marker kinds, channel, IME and portrait/landscape")
finally:
    for ws in friends:ws.close()
