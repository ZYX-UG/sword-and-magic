"""Compare *built* guest entrypoints, same local server/browser. No authentication writes.
python3 scripts/bench-entry.py [path/to/dist/client]; optional CHROMIUM. Requires Python Playwright.
"""
import argparse
import functools
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import threading
import time
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright


def benchmark(root):
    class Static(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            path = unquote(urlsplit(self.path).path)
            if path in ("/api/me", "/api/health"):
                self.send_response(401 if path.endswith("/me") else 200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":false}' if path.endswith("/me") else b'{"ok":true,"version":"fixture"}')
                return
            file = (root / (path.lstrip("/") or "index.html")).resolve()
            if not file.is_relative_to(root) or not file.is_file():
                self.send_error(404)
                return
            compressed = data(file)
            if self.server.case == "css-5s" and file.suffix == ".css":
                time.sleep(5)
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(file.name)[0] or "application/octet-stream")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(compressed)))
            self.end_headers()
            try:
                for i in range(0, len(compressed), 6144):
                    chunk = compressed[i:i + 6144]
                    if self.server.case == "js-48KiBps" and file.suffix == ".js":
                        time.sleep(len(chunk) / (48 * 1024))
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass

    @functools.cache
    def data(file):
        return gzip.compress(file.read_bytes(), compresslevel=6, mtime=0)

    assert (root / "index.html").is_file()
    server = ThreadingHTTPServer(("127.0.0.1", 0), Static)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None,
                                         args=["--disable-dev-shm-usage"])
            for case in ("normal", "css-5s", "js-48KiBps"):
                server.case = case
                ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
                page = ctx.new_page()
                page.add_init_script("""const add = EventTarget.prototype.addEventListener;
                    EventTarget.prototype.addEventListener = function(type, fn, ...rest) {
                       const r = add.call(this,type,fn,...rest);
                       if (this.id==='authForm' && type==='submit') window.formBoundAt = performance.now();
                       return r;
                    };""")
                page.goto(f"http://127.0.0.1:{server.server_port}/", wait_until="commit")
                page.wait_for_function("window.formBoundAt && performance.getEntriesByName('first-contentful-paint').length")
                page.locator("#tabRegister").tap()
                assert page.locator("#authSubmit").inner_text() == "创建账号"
                stats = page.evaluate("""() => ({
                  firstPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0].startTime),
                  formBoundMs: Math.round(window.formBoundAt),
                  js: performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname.endsWith('.js')).map(e=>e.encodedBodySize),
                  canvasBeforeLogin: !!document.querySelector('#game canvas')
                })""")
                print(json.dumps({"case": case, **stats}), flush=True)
                ctx.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("root", nargs="?", default="dist/client", type=Path)
    benchmark(cli.parse_args().root.resolve())
