// Local workerd only: two public origins share just one disposable SQLite world.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions as options } from "miniflare";
const code = (await build({entryPoints:["src/server/index.ts"], bundle:true, format:"esm", target:"es2022", external:["cloudflare:workers"], write:false})).outputFiles[0].text;
const script = await readFile(new URL("_worker.js", import.meta.url), "utf8");
const config = JSON.parse(await readFile(new URL("wrangler.jsonc", import.meta.url), "utf8"));
assert.deepEqual(config.services, []);
assert.deepEqual(config.env.preview.services, []);
assert.deepEqual(config.env.production.services, [{ binding:"GAME", service:"sword-and-magic" }]);
const origin = "https://" + config.env.production.vars.PUBLIC_HOST, direct = "https://primary.test", preview = "https://preview.test";
const common = {modules:true, compatibilityDate:config.compatibility_date};
const mf = new Miniflare(options({host:"127.0.0.1",port:0,cf:false,workers:[
  {...common, name:"pages", script, routes:[new URL(origin).host+"/*","hash.test/*"], bindings:config.env.production.vars, serviceBindings:{GAME:"world-local"}},
  {...common, name:"no-bindings", script, routes:["preview.test/*"], bindings:config.env.preview.vars},
  {...common, name:"world-local", script:code, routes:["primary.test/*"], durableObjects:{WORLD:{className:"World",useSQLite:true}}}
]}));
const request=(host,path,opts)=>mf.dispatchFetch(host+path,opts);
async function account(h,user,action) {
  const r=await request(h, "/api/"+action, {method:"POST", headers:{"content-type":"application/json",origin:h},body:JSON.stringify({username:user,password:"local-fixture-only"})});
  assert.equal(r.status,200);
  const c=r.headers.get("set-cookie");
  assert.ok(c.includes("HttpOnly") && c.includes("SameSite=Lax") && c.includes("Secure") && !c.toLowerCase().includes("domain="));
  return c.split(";")[0];
}
const peers=[];
async function connect(h,cookie) {
  const r=await request(h,"/ws",{headers:{upgrade:"websocket",origin:h,cookie}});
  assert.equal(r.status,101); const s=r.webSocket, messages=[];
  s.addEventListener("message",m=>messages.push(JSON.parse(m.data))); s.accept();peers.push(s); return [s,messages];
}
async function until(events,f) { for(let i=0;i<160;i++){if(events.some(f))return;await new Promise(r=>setTimeout(r,25));}throw Error("Timed out waiting for authoritative event"); }
try {
  await mf.ready;
  assert.equal((await request(origin,"/api/health")).status,200);
  for(const host of [preview,"https://hash.test"]) {
    for(const path of ["/api/health","/api/me","/ws"]) assert.equal((await request(host,path)).status,404);
  }
  for(const path of ["/api/admin/reset-password","/api/unknown","/ws/extra"]) assert.equal((await request(origin,path,{method:"POST"})).status,404);
  assert.equal((await request(origin,"/api/register")).status,405);
  assert.equal((await request(origin,"/api/me")).status,401);
  assert.equal((await request(origin,"/ws",{headers:{upgrade:"websocket",origin}})).status,401);
  const a=await account(origin,"LocalA","register"),b=await account(direct,"LocalB","register");
  await account(direct,"LocalA","login"); // same account from the direct origin
  assert.equal((await request(origin,"/ws",{headers:{upgrade:"websocket",origin:direct,cookie:a}})).status,403);
  const [sa,ma]=await connect(origin,a),[sb,mb]=await connect(direct,b);
  for(const m of [ma,mb]) await until(m,e=>e.t==="s" && e.players.length===2);
  sa.send(JSON.stringify({t:"chat",text:"fixture-only"}));await until(mb,e=>e.t==="chat" && e.text==="fixture-only");
  sb.send(JSON.stringify({t:"attack",aim:0}));await until(ma,e=>e.t==="fx" && e.kind==="swing");
  assert.equal((await request(origin,"/api/logout",{method:"POST",headers:{cookie:a,origin}})).status,200);
  assert.equal((await request(origin,"/api/me",{headers:{cookie:a}})).status,401);
  console.log("PASS production allowlist, preview and alias fail closed, sessions, redirects not required, two WebSockets, one shared world");
} finally {for(const s of peers)try{s.close(1000)}catch{};await mf.dispose();}
