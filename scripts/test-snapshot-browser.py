"""Optional local two-origin acceptance. Primary and backup must share one disposable world."""
import json
import os
import time
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import expect, sync_playwright
from snapshot_probe import SnapshotProbe

origins = [os.environ.get("GAME_URL", "http://127.0.0.1:8787"), os.environ.get("ALT_URL", "http://localhost:8787")]
for url in origins:
    o=urlsplit(url)
    assert o.scheme=="http" and o.hostname in {"127.0.0.1","localhost","::1"} and not o.username and not o.password and o.path in ("","/") and not o.query and not o.fragment
assert origins[0]!=origins[1]
stamp=str(time.time_ns())[-8:]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None,args=["--disable-dev-shm-usage"])
    people=[]
    for i,url in enumerate(origins):
        ctx=browser.new_context(is_mobile=True,has_touch=True,viewport={"width":390,"height":844})
        page=ctx.new_page();rx=[];tx=[];errors=[];name="Snap"+stamp+str(i)
        page.on("pageerror",lambda e,out=errors:out.append(str(e)))
        # A WebSocket is ordered/reliable. This intentional *application* drop
        # exercises the discontinuity handling; it does not simulate raw UDP.
        page.add_init_script("""(()=>{const Native=window.WebSocket;window.WebSocket=class extends Native {
            constructor(...a){super(...a);window.testSocket=this;}
            set onmessage(f){super.onmessage=e=>{if(window.dropDelta && e.data.startsWith('{"t":"sd",')){window.dropDelta=false;return;}f.call(this,e);};}
        }})()""")
        def opened(ws, r=rx, t=tx):
            assert parse_qs(urlsplit(ws.url).query)=={"snap":["1"],"practice":["1"]}
            ws.on("framereceived",lambda f:r.append(json.loads(f)))
            ws.on("framesent",lambda f:t.append(json.loads(f)))
        page.on("websocket",opened);page.goto(url)
        page.locator("#tabRegister").tap();page.locator("#authUser").fill(name);page.locator("#authPass").fill("OnlyLocal123")
        page.locator("#authSubmit").tap();expect(page.locator("#hpText")).to_contain_text("/",timeout=25000)
        assert next(f for f in rx if f["t"] in ("s","sd"))["v"]==1
        people.append((page,ctx,rx,tx,errors,name))
    a,b=(p[0] for p in people)
    assert people[0][1].request.get(origins[1]+"/api/me").status==401
    a.evaluate("window.dropDelta=true")
    b.keyboard.down("KeyD");b.wait_for_timeout(650);b.keyboard.up("KeyD");b.wait_for_timeout(250)
    assert len([f for f in people[0][3] if f["t"]=="snapshotFull"])==1
    assert any(f["t"]=="s" and "v" not in f for f in people[0][2])
    assert any(f["t"]=="sd" for f in people[1][2])
    # Reconnect naturally through the main UI. The hibernating world may send
    # no idle packets, so verify the full baseline before sending more input.
    old=sum(f["t"]=="welcome" for f in people[0][2])
    cut=len(people[0][2])
    a.evaluate("window.testSocket.close(4000,'local reconnect test')")
    for _ in range(120):
        a.wait_for_timeout(100)
        recent=people[0][2][cut:]
        welcome=next((j for j,f in enumerate(recent) if f["t"]=="welcome"),None)
        if welcome is not None and any(f["t"] in ("s","sd") for f in recent[welcome+1:]):break
    assert sum(f["t"]=="welcome" for f in people[0][2])==old+1
    for n in range(len(people[0][2])-1,-1,-1):
        if people[0][2][n]["t"]=="welcome":break
    assert next(f for f in people[0][2][n:] if f["t"] in ("s","sd"))["v"]==1
    b.keyboard.down("KeyA");b.wait_for_timeout(450);b.keyboard.up("KeyA");b.wait_for_timeout(180)
    assert any(f["t"]=="sd" for f in people[0][2][n:])
    a.locator("#chatToggle").tap();a.locator("#chatInput").fill("after repair");a.locator("#chatSend").tap()
    b.wait_for_timeout(250)
    assert all(any(f.get("text")=="after repair" for f in p[2]) and not p[4] for p in people)
    # The independent wire observer saw all frames (including the app-dropped
    # one) and agrees on the final authoritative roster/coordinates.
    def latest(frames):
        probe=SnapshotProbe()
        for f in frames:
            if f["t"]=="welcome":probe=SnapshotProbe()
            elif f["t"] in ("s","sd"):probe.read(f)
        return probe.frame
    assert latest(people[0][2])==latest(people[1][2])
    browser.close()
    print("PASS real primary + alternate entry: query negotiation, full join, dropped delta -> single recovery, reconnect -> full then delta, shared roster/chat and no page errors")
