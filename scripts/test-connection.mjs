// Run against a disposable local build. Optional Node Playwright >=1.48 + Chromium.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const origin = process.env.GAME_URL || "http://127.0.0.1:8787";
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const mobile = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true };
const expectText = (p, id, s) => p.waitForFunction(([id,s]) => document.getElementById(id).textContent.includes(s), [id,s], {timeout:10000});
const pass = s => console.log("PASS", s);
const openHelp = p => p.locator("#connectionHelp summary").click();
async function fits(p) {
  assert.ok(await p.evaluate(() => {
    const a = document.querySelector("#auth"), r = document.querySelector("#connectionHelp").getBoundingClientRect();
    return a.scrollWidth <= a.clientWidth && r.left >= 0 && r.right <= innerWidth;
  }));
}
try {
  const nojs = await browser.newPage({...mobile,javaScriptEnabled:false});
  await nojs.goto(origin);
  assert(await nojs.locator(".no-script").isVisible());
  assert(await nojs.locator("#authFields").isHidden());
  await nojs.close();
  pass("无脚本时有说明，账号表单不可提交");

  // Static fixture only. Intercept every request, including the nominal production hosts.
  const shell = await readFile("dist/client/index.html","utf8");
  const hosts = ["sword-and-magic.524889292.workers.dev","sword-and-magic-play.pages.dev"];
  for (const [i,host] of hosts.entries()) {
    const p = await browser.newPage(mobile);
    await p.route("**/*",r => r.request().resourceType()==="document"
      ? r.fulfill({body:shell,contentType:"text/html; charset=utf-8"}) : r.abort());
    await p.goto("https://"+host+"/?token=fixture");
    await p.locator(".entry-failed").waitFor({timeout:12000});
    assert(await p.locator("#authSubmit").isDisabled());
    await openHelp(p);
    assert.equal(await p.locator("#switchGate").getAttribute("href"),"https://"+hosts[1-i]+"/");
    await fits(p);
    await p.setViewportSize({width:844,height:390});
    await fits(p);
    assert(await p.locator("#switchGate").evaluate(a=>a.getBoundingClientRect().bottom<=innerHeight));
    await p.close();
  }
  pass("主备入口静态模拟，入口 JS 失败仍可切换，链接不带参数");

  const p = await browser.newPage(mobile);
  p.setDefaultTimeout(11000);
  const requests=[], errors=[];
  p.on("request",r=>requests.push([r.method(),new URL(r.url()).pathname]));
  p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await p.goto(origin);
  await expectText(p,"bootStage","账号登录");
  await openHelp(p);
  await fits(p);
  assert(await p.locator("#otherGate").isHidden());
  assert(!requests.some(([,s])=>s==="/api/health" || s.endsWith(".css") || s.includes("/main-")));
  assert.equal(await p.locator("#game canvas").count(),0);
  pass("访客不预载游戏，展开帮助不发检测请求");
  await p.context().addCookies([{name:"probe",value:"private",url:origin}]);
  let cookie, checks=0;
  await p.route("**/api/health",async r=>{
    checks++; cookie = (await r.request().allHeaders()).cookie;
    await r.continue();
  });
  await p.locator("#checkHealth").evaluate(b=>{ b.click(); b.click(); });
  await expectText(p,"healthResult","接口正常");
  assert.equal(checks,1); assert.equal(cookie,undefined);
  await p.unroute("**/api/health");
  pass("单击检测无 Cookie，连续点击仅一次 GET");
  for (const [response,expected] of [
    [{status:503,body:"secret"},"HTTP 503"],
    [{status:200,body:"<html>secret</html>"},"格式异常"],
    [{json:{ok:true,version:"1.2.3"}},"版本不同"],
    ["offline","无法访问"],
    ["timeout","6 秒"]
  ]) {
    await p.route("**/api/health",r=>response==="offline"?r.abort():response==="timeout"?undefined:r.fulfill(response));
    await p.locator("#checkHealth").click();
    await expectText(p,"healthResult",expected);
    await p.unroute("**/api/health");
    assert(await p.locator("#checkHealth").isEnabled());
  }
  pass("503、HTML、版本差异、断网、6 秒超时后恢复操作");
  const name = "boot"+Date.now().toString(36);
  await p.locator("#authUser").fill(name);
  await p.locator("#authPass").fill("local-password");
  await p.locator("#copyHealth").click();
  const report=await p.locator("#manualCopy").inputValue();
  assert(report.includes("6 秒") && ![name,"local-password","private","secret","http"].some(x=>report.includes(x)));
  for(const [width,height] of [[844,390],[390,844],[1280,720],[320,568]]) {
    await p.setViewportSize({width,height});
    await fits(p);
    if (process.env.CAPTURE_DIR) await p.screenshot({path:process.env.CAPTURE_DIR+"/"+width+".png"});
  }
  pass("剪贴板不可用可手动复制，不含账号、密码或响应正文，四种视口无横向溢出");
  await openHelp(p);
  await p.locator("#tabRegister").click();
  await p.route("**/assets/main-*.js",r=>r.abort());
  await p.locator("#authForm").evaluate(f=>{ f.requestSubmit(); f.requestSubmit(); });
  await expectText(p,"bootStage","游戏资源加载失败");
  assert(await p.locator("#hud").isHidden());
  await p.unroute("**/assets/main-*.js");
  let sockets=0;
  await p.routeWebSocket("**/ws?*",ws=>{
    sockets++;
    if (sockets===1) setTimeout(()=>ws.close({code:1011,reason:"fixture"}),350);
    else ws.connectToServer();
  });
  await p.locator("#bootRetry").click();
  await expectText(p,"bootStage","实时连接已断开");
  await p.locator("#game canvas").waitFor({state:"attached"});
  const canvas = await p.locator("#game canvas").elementHandle();
  const before=requests.length;
  await p.locator("#bootRetry").evaluate(b=>{ b.click(); b.click(); });
  await p.locator("#auth").waitFor({state:"hidden"});
  assert(await p.locator("#hud").isVisible());
  assert(await canvas.evaluate(c=>c===document.querySelector("#game canvas")));
  assert.equal(sockets,2);
  assert.equal(requests.filter(([m])=>m==="POST").length,1);
  assert(!requests.slice(before).some(([,s])=>s==="/"||/\.(js|css)$/.test(s)));
  assert.deepEqual(errors,[]);
  pass("资源失败后保留会话，首连中断重试后复用画布，无二次注册、刷新或 JS/CSS 重载");
  const session = await p.context().storageState();
  await p.close();

  // Get a genuine snapshot, lose the socket, then allow the delayed scene to finish.
  const scene = await browser.newPage({...mobile,storageState:session});
  await scene.addInitScript(()=>{
    window.WebSocket = class extends WebSocket {
      constructor(...args) { super(...args); window.testSocket = this; }
    };
  });
  let resume;
  const gate = new Promise(resolve=>{resume=resolve;});
  await scene.route("**/assets/ninja/ninja_blue.png",async r=>{ await gate; await r.continue(); });
  await scene.goto(origin,{waitUntil:"domcontentloaded"});
  await expectText(scene,"bootStage","准备画面");
  await scene.evaluate(()=>window.testSocket.close(4000,"fixture"));
  await expectText(scene,"bootStage","实时连接已断开");
  resume();
  await scene.waitForLoadState("networkidle");
  assert(await scene.locator("#hud").isHidden());
  await scene.locator("#bootRetry").click();
  await scene.locator("#hud").waitFor({timeout:10000});
  assert.equal(await scene.locator("#game canvas").count(),1);
  await scene.close();
  pass("先收到角色数据再断线，迟到的场景不会误入世界，重连后单画布正常进入");

  const q = await browser.newPage({...mobile,viewport:{width:844,height:390}});
  await q.goto(origin);
  await expectText(q,"bootStage","账号登录");
  for (const id of ["#authSubmit","#connectionHelp summary"])
    assert(await q.locator(id).evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  if (process.env.CAPTURE_DIR) await q.screenshot({path:process.env.CAPTURE_DIR+"/wide.png"});
  let posted=0;
  await q.route("**/api/register",r=>{posted++; return r.fulfill({status:503,json:{error:"fixture"}});});
  await q.locator("#tabRegister").click();
  await q.locator("#authUser").fill(name);
  await q.locator("#authPass").fill("local-password");
  await q.locator("#authSubmit").click();
  await expectText(q,"bootStage","等待核实登录状态");
  await q.locator("#bootRetry").click();
  await expectText(q,"bootStatus","不要重复注册");
  assert.equal(posted,1);
  await q.close();
  pass("横屏首屏可见提交与帮助，注册结果不确定时只复查会话");

  const late = await browser.newPage(mobile);
  await late.route("**/api/me",r=>r.fulfill({json:{ok:true,username:name}}));
  await late.routeWebSocket("**/ws?*",ws=>setTimeout(()=>ws.close({code:1011}),250));
  await late.goto(origin);
  await expectText(late,"bootStage","实时连接已断开");
  await late.route("**/api/me",r=>r.fulfill({status:401,json:{error:"expired"}}));
  await late.locator("#bootRetry").click();
  await expectText(late,"bootStatus","登录已过期");
  assert(await late.locator("#hud").isHidden());
  await late.close();
  pass("重连时会话过期，保持登录遮罩并提示重新加载");
} finally { await browser.close(); }
