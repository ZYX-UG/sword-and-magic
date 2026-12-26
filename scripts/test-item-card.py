"""Exercise tap-to-inspect in a built game on loopback (Playwright Chromium).
Start an isolated local game first. No production account or network host accepted.
GAME_URL=http://127.0.0.1:8787 CHROMIUM=/path/to/chromium python3 scripts/test-item-card.py
"""
import json, os, time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

base = os.environ.get("GAME_URL", "http://127.0.0.1:8787").rstrip("/")
assert urlsplit(base).hostname in {"127.0.0.1", "::1", "localhost"}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None,
                                 args=["--disable-dev-shm-usage", "--enable-unsafe-swiftshader"])
    for width, height in [(320, 640), (390, 844), (844, 390), (1280, 800)]:
        touch = width < 1000
        ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=touch, has_touch=touch)
        page = ctx.new_page()
        sent, errors = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("websocket", lambda ws: ws.on("framesent", lambda raw: sent.append(json.loads(raw))))
        page.goto(base)
        page.locator("#tabRegister").click()
        page.locator("#authUser").fill("鉴定" + str(time.time_ns())[-8:])
        page.locator("#authPass").fill("local-inspect-test")
        page.locator("#authSubmit").click()
        expect(page.locator("#hpText")).to_contain_text("/")
        quick = page.locator("#packQuick") if touch else page.locator('[data-open="inventory"]').first
        quick.click()
        expect(page.locator(".fp-item")).to_have_count(3)
        expect(page.locator(".fp-gear-btn")).to_have_count(4)
        expect(page.locator(".fp-tab")).to_have_count(5)
        expect(page.locator(".fp-band-label")).to_have_text(["武器", "护甲", "饰品"])
        expect(page.locator(".fp-cell-name")).to_have_text(["铁剑","学徒布袍","旅者护符"])
        expect(page.locator('[data-pack-key="filter-all"] small')).to_have_text("3")
        page.locator('[data-pack-key="filter-armor"]').click()
        expect(page.locator(".fp-cell-name")).to_have_text(["学徒布袍"])
        page.locator('[data-pack-key="filter-spell"]').click()
        expect(page.locator(".fp-nothing")).to_be_visible()
        page.locator('[data-pack-key="filter-all"]').click()
        dialog = page.locator("#fp-inspector")
        expect(dialog).not_to_be_visible()
        opener = page.locator(".fp-item").filter(has=page.locator("img")).first
        opener.scroll_into_view_if_needed()
        scroll = page.locator(".modal-card").evaluate("e=>e.scrollTop")
        cut = len(sent)
        opener.tap() if touch else opener.click()
        expect(dialog).to_be_visible()
        assert dialog.evaluate("d=>d.matches(':modal')")
        expect(dialog.locator("#fp-inspector-title")).to_have_text("铁剑")
        expect(dialog.locator(".fp-metric dd")).to_have_text(["14", "0.45 秒", "8%", "58"])
        # Verify values are actually visible, not just present offscreen.
        for el in dialog.locator(".fp-metric dd").all():
            assert el.evaluate("""e=>{const r=e.getBoundingClientRect(),v=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.top>=0&&r.bottom<=innerHeight&&!!v&&(e===v||e.contains(v));}""")
        close = dialog.get_by_role("button", name="关闭物品详情")
        expect(close).to_be_focused()
        page.keyboard.press("Shift+Tab")
        assert dialog.evaluate("d=>d.contains(document.activeElement)")
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        expect(opener).to_be_focused()
        expect(page.locator("#modal")).to_be_visible()
        assert abs(page.locator(".modal-card").evaluate("e=>e.scrollTop") - scroll) < 2
        armor = page.locator('[data-pack-key="gear-armor"]')
        armor.focus(); page.keyboard.press("Enter")
        expect(dialog.locator(".fp-metrics")).to_contain_text("生命上限")
        dialog.locator('[data-pack-key="enhance"]').click()
        expect(dialog.locator(".fp-confirm")).to_contain_text("金币")
        page.keyboard.press("Escape")
        expect(dialog).to_be_visible()
        expect(dialog.locator(".fp-confirm")).to_have_count(0)
        expect(dialog.locator('[data-pack-key="enhance"]')).to_be_focused()
        close.click(); expect(armor).to_be_focused()
        assert not [m for m in sent[cut:] if m["t"] not in ("input","ping")], sent[cut:]
        assert not errors, errors
        print(f"PASS {width}×{height}: immediate weapon stats, safe inspection and focus return")
        ctx.close()
    browser.close()
