"""Optional local browser smoke: pip install playwright; playwright install chromium."""
from snapshot_probe import SnapshotProbe
import json
import os
import time
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

url = os.getenv("GAME_URL", "http://127.0.0.1:8787")
assert urlsplit(url).hostname in {"127.0.0.1", "localhost", "::1"}, "local world only"
out = Path(os.getenv("SHOT_DIR", ".tmp/touch"))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None,
                                 args=["--disable-dev-shm-usage"])
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, device_scale_factor=1, locale="zh-CN")
    page = ctx.new_page()
    errors, tx, rx = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def wire(ws):
        ws.on("framesent", lambda data: tx.append(json.loads(data)))
        probe = SnapshotProbe()
        def received(data):
            msg = json.loads(data)
            rx.append(probe.read(msg) or msg)
        ws.on("framereceived", received)

    page.on("websocket", wire)
    page.goto(url)
    page.locator("#tabRegister").tap()
    name = f"晨风旅人{int(time.time()) % 1000000}"
    page.locator("#authUser").fill(name)
    page.locator("#authPass").fill("local-playtest")
    page.locator("#authSubmit").tap()
    expect(page.locator("#hpText")).to_contain_text("/")
    page.wait_for_timeout(500)
    cdp = ctx.new_cdp_session(page)

    def center(selector, id=1):
        b = page.locator(selector).bounding_box()
        assert b, selector
        return {"x": b["x"] + b["width"] / 2, "y": b["y"] + b["height"] / 2, "id": id}

    def touch(kind, *points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": list(points)})

    def player_pos():
        snap = next(msg for msg in reversed(rx) if msg["t"] == "s")
        me = next(p for p in snap["players"] if p["name"] == name)
        return me["x"], me["y"]

    def check_canvas():
        page.wait_for_function("""() => {
          const c = document.querySelector('#game canvas'), r = c.getBoundingClientRect();
          return c.width === innerWidth && c.height === innerHeight && r.x === 0 && r.y === 0;
        }""", timeout=4000)

    page.screenshot(path=out / "portrait.png")
    for viewport in [{"width": 390, "height": 844}, {"width": 844, "height": 390}]:
        page.set_viewport_size(viewport)
        page.wait_for_timeout(350)
        check_canvas()
        stick = center("#thumbStick")
        # Walk back and forth in the starting plaza rather than into the village wall.
        for n, act in enumerate(["attack", "cast", "dash", "interact"]):
            sign = 1 if n % 2 == 0 else -1
            edge = dict(stick, x=stick["x"] + sign * 35)
            x0, _ = player_pos()
            touch("touchStart", stick)
            touch("touchMove", edge)
            page.wait_for_timeout(240)
            assert sign * (player_pos()[0] - x0) > 0, (viewport, act, x0, player_pos(), tx[-3:])
            start = len(tx)
            touch("touchStart", edge, center(f'[data-action="{act}"]', 2))
            page.wait_for_timeout(240)
            intent = [m for m in tx[start:] if m["t"] == act]
            assert len(intent) == 1, (act, intent)
            if act != "interact":
                assert abs(abs(intent[0]["aim"]) - (0 if sign == 1 else 3.14159)) < 0.2, intent
            # The new protocol holds the direction until its edge/renewal: an extra
            # duplicate movement packet during every action is no longer required.
            assert next(m["keys"] for m in reversed(tx) if m["t"] == "input")["right" if sign == 1 else "left"], act
            assert not any(m["t"] == "input" and not any(m["keys"].values()) for m in tx[start:]), act
            touch("touchCancel" if act == "interact" else "touchEnd")
            page.wait_for_timeout(320)
            assert not any(next(m["keys"] for m in reversed(tx) if m["t"] == "input").values())
            p1 = player_pos()
            page.wait_for_timeout(180)
            assert player_pos() == p1, "release must stop server movement"
    page.screenshot(path=out / "landscape.png")
    page.locator("#menuToggle").tap()
    expect(page.locator("#thumbStick")).not_to_be_visible()
    expect(page.locator("#minimap")).to_be_visible()
    page.locator('[data-open="inventory"]').tap()
    expect(page.locator("#modalTitle")).to_have_text("背包与装备")
    page.locator("#modalClose").tap()
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("#menuToggle").tap()
    check_canvas()
    page.screenshot(path=out / "menu.png")
    expect(page.locator("#motionDiag")).not_to_be_visible()
    page.locator('[data-open="help"]').tap()
    page.locator("#motionDiagToggle").tap()
    page.locator("#modalClose").tap()
    expect(page.locator("#motionDiag")).to_contain_text("FPS")
    page.screenshot(path=out / "motion-diagnostic.png")
    page.locator("#menuToggle").tap()
    page.locator('[data-open="help"]').tap()
    page.locator("#motionDiagToggle").tap()
    page.locator("#modalClose").tap()
    expect(page.locator("#motionDiag")).not_to_be_visible()
    page.locator("#chatToggle").tap()
    field = page.locator("#chatInput")
    field.fill("候选词")
    field.dispatch_event("keydown", {"key": "Enter", "code": "Enter", "isComposing": True})
    expect(field).to_have_value("候选词")
    page.locator("#chatSend").tap()
    page.locator("#chatToggle").tap()
    expect(page.locator("#chatLog")).to_contain_text("候选词")
    assert not errors, errors
    browser.close()
    print("PASS portrait + landscape, real registration/WS movement, four two-finger actions,"
          " aim, cancel/stop, inventory, menu, IME/chat; screenshots:", out)
