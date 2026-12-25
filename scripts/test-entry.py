"""Optional regression: run against a disposable *built*, local Wrangler world only.
Creates one game account; never use against production. pip install playwright; playwright install chromium.
"""
import asyncio
import os
import time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright, expect

ORIGIN = os.getenv("GAME_URL", "http://127.0.0.1:8787").rstrip("/")
url = urlsplit(ORIGIN)
if url.scheme != "http" or url.hostname not in ("localhost", "127.0.0.1", "::1") or url.path or url.query or url.fragment or url.username:
    raise SystemExit("GAME_URL must be a plain loopback HTTP origin")
MOBILE = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True}


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None,
                                           args=["--disable-dev-shm-usage"])
        # A static fallback is part of HTML; disabled JS cannot submit credentials or show a broken HUD.
        disabled = await browser.new_context(**MOBILE, java_script_enabled=False)
        p = await disabled.new_page()
        await p.goto(ORIGIN)
        await expect(p.locator(".no-script")).to_contain_text("启用")
        await expect(p.locator(".no-script")).to_be_visible()
        await expect(p.locator("#authFields")).to_be_hidden()
        await expect(p.locator("#hud")).to_be_hidden()
        await disabled.close()
        print("PASS no-JS guidance is visible and the auth form cannot submit")

        # The shell/its native recovery link must survive the tiny entry module itself failing.
        failed = await browser.new_context(**MOBILE)
        await failed.route("**/assets/index-*.js", lambda route: route.fulfill(status=503, body="unavailable"))
        p = await failed.new_page()
        await p.goto(ORIGIN)
        await expect(p.locator("#entryFallback .entry-failed")).to_be_visible(timeout=12000)
        await expect(p.locator("#entryFallback a")).to_be_visible()
        await expect(p.locator("#authSubmit")).to_be_disabled()
        await failed.unroute("**/assets/index-*.js")
        await p.locator("#entryFallback a").click()
        await expect(p.locator("#authSubmit")).to_be_enabled()
        await failed.close()
        print("PASS entry failure has a native recovery link")

        ctx = await browser.new_context(**MOBILE)
        page = await ctx.new_page()
        errors, paths, posts = [], [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        def track(request):
            path = urlsplit(request.url).path
            paths.append(path)
            if request.method == "POST":
                posts.append(path)
        page.on("request", track)
        # A slow game stylesheet cannot block a guest from using the auth tabs.
        css_gate = asyncio.Event()
        async def hold_css(route):
            await css_gate.wait()
            await route.continue_()
        await page.route("**/assets/*.css", hold_css)
        await page.goto(ORIGIN, wait_until="domcontentloaded")
        await page.locator("#tabRegister").tap()
        await expect(page.locator("#authSubmit")).to_have_text("创建账号")
        assert not any(p.endswith(".css") or "/assets/main-" in p or p == "/api/health" for p in paths), paths
        assert await page.locator("#game canvas").count() == 0
        # Import fails on the first authenticated launch, but the real server has already set its cookie.
        await page.route("**/assets/main-*.js", lambda r: r.fulfill(status=503, content_type="text/javascript", body=""))
        await page.locator("#authUser").fill("Boot" + str(time.time_ns())[-10:])
        await page.locator("#authPass").fill("local-entry-only")
        # Two synchronous submits model an impatient double-tap/Enter; only one POST may leave the browser.
        await page.locator("#authForm").evaluate("(f) => { f.requestSubmit(); f.requestSubmit(); }")
        await expect(page.locator("#bootStatus")).to_contain_text("已登录")
        await expect(page.locator("#authFields")).to_be_hidden()
        await expect(page.locator("#hud")).to_be_hidden()
        css_gate.set()
        await expect(page.locator("#bootRetry")).to_have_text("重新加载游戏")
        await expect(page.locator("#bootRetry")).to_be_visible()
        await expect(page.locator("#bootStatus")).to_contain_text("未能")
        assert posts == ["/api/register"], posts
        await page.unroute("**/assets/main-*.js")
        await page.locator("#bootRetry").tap()
        await expect(page.locator("#gearMini img").first).to_be_attached(timeout=12000)
        await expect(page.locator("#auth")).to_be_hidden(timeout=12000)
        await expect(page.locator("#game canvas")).to_be_visible()
        assert posts == ["/api/register"], posts
        print("PASS no game JS/CSS before auth; resource failure and retry preserve real session with one POST")

        # Existing session with a stalled game fetch: keep the shell and expose a recovery path.
        saved = await ctx.storage_state()
        await ctx.close()
        ctx = await browser.new_context(storage_state=saved, **MOBILE)
        p = await ctx.new_page()
        gate = asyncio.Event()
        async def stall(route):
            await gate.wait()
            await route.continue_()
        await p.route("**/assets/main-*.js", stall)
        seen = []
        p.on("request", lambda req: seen.append((req.method, urlsplit(req.url).path)))
        await p.goto(ORIGIN, wait_until="domcontentloaded")
        await expect(p.locator("#bootStatus")).to_contain_text("已登录")
        await expect(p.locator("#bootRetry")).to_be_visible(timeout=23500)
        await expect(p.locator("#bootStatus")).to_contain_text("继续等待")
        gate.set()
        await expect(p.locator("#auth")).to_be_hidden(timeout=12000)
        for width, height in [(844, 390), (390, 844)]:
            await p.set_viewport_size({"width": width, "height": height})
            await expect(p.locator("#thumbStick")).to_be_visible()
            await p.wait_for_function("""() => { const c=document.querySelector('#game canvas'); return c &&
                c.width===innerWidth && c.height===innerHeight }""")
        assert not any(method == "POST" for method, _ in seen), seen
        assert not errors, errors
        await ctx.close()
        print("PASS direct session, slow-resource timeout, late completion, portrait/landscape")

        # A 5xx does not prove a registration rolled back. Recovery uses only a session check.
        uncertain = await browser.new_context(**MOBILE)
        p = await uncertain.new_page()
        counts = []
        p.on("request", lambda req: counts.append((req.method, urlsplit(req.url).path)))
        await p.route("**/api/register", lambda r: r.fulfill(status=503, json={"error": "fixture"}))
        await p.goto(ORIGIN)
        await p.locator("#tabRegister").tap()
        await p.locator("#authUser").fill("LocalFixture")
        await p.locator("#authPass").fill("local-only")
        await p.locator("#authSubmit").tap()
        await expect(p.locator("#bootRetry")).to_have_text("检查登录状态")
        await expect(p.locator("#authSubmit")).to_be_disabled()
        await p.locator("#bootRetry").tap()
        await expect(p.locator("#bootStatus")).to_contain_text("不要重复注册")
        await expect(p.locator("#authSubmit")).to_have_text("进入世界")
        assert counts.count(("POST", "/api/register")) == 1 and counts.count(("GET", "/api/me")) == 2, counts
        await uncertain.close()
        print("PASS uncertain registration checks the session and never repeats a POST")
        await browser.close()

if __name__ == "__main__":
    asyncio.run(main())
