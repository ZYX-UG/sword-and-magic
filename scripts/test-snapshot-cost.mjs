// Identical local 5-account workloads; instrumentation exists only in this in-memory build.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {setTimeout as sleep} from "node:timers/promises";
import WebSocket from "ws";
const source=await readFile("src/server/world.ts","utf8");
const metered=source.replaceAll("this.ctx.storage.sql","this.qaSql")
 .replaceAll("this.ctx.storage.setAlarm(","this.qaAlarm(")
 .replace("  constructor(ctx:",`
  private qa = { sql:0, reads:0, writes:0, alarms:0, inbound:0 };
  qaCounts(){ return {...this.qa}; }
  private get qaSql() { const sql=this.ctx.storage.sql; return { exec:(...args:any[])=>{
    this.qa.sql++; const cursor=sql.exec(...args);
    queueMicrotask(()=>{this.qa.reads+=cursor.rowsRead;this.qa.writes+=cursor.rowsWritten;});
    return cursor;
  }};}
  private qaAlarm(t:number){this.qa.alarms++;return this.ctx.storage.setAlarm(t);}
  constructor(ctx:`)
 .replace("async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {",
          "async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> { this.qa.inbound++;");
assert(metered.includes("this.qa.inbound++"));
const js=(await build({entryPoints:["src/server/index.ts"],bundle:true,platform:"browser",format:"esm",write:false,external:["cloudflare:workers"],plugins:[{name:"disposable-counters",setup(b){b.onLoad({filter:/[\\/]server[\\/]world\.ts$/},args=>({contents:metered,loader:"ts",resolveDir:args.path.slice(0,-8)}));}}]})).outputFiles[0].text;
async function run(delta){
 const name="cost",mf=new Miniflare(convertV4MiniflareOptions({name,port:0,host:"127.0.0.1",cf:false,modules:true,script:js,compatibilityDate:"2026-12-01",durableObjects:{WORLD:{className:"World",useSQLite:true}}})),peers=[];
 try{
  const base=(await mf.ready).origin;assert.equal(new URL(base).hostname,"127.0.0.1");
  for(let i=0;i<5;i++){
   const username="Cost"+i,r=await fetch(base+"/api/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({username,password:"local-test-only"})});assert.equal(r.status,200);
   const ws=new WebSocket(base.replace("http:","ws:")+"/ws"+(delta?"?snap=1":""),{headers:{Origin:base,Cookie:r.headers.get("set-cookie").split(";")[0]}});peers.push(ws);ws.on("error",()=>{});
   await new Promise(resolve=>ws.on("message",raw=>{if(JSON.parse(raw).t==="s")resolve()}));
  }
  await sleep(450);
  const ns=await mf.getDurableObjectNamespace("WORLD",name),world=ns.get(ns.idFromName("world"));
  const before=await world.qaCounts();let input=0,pings=0;
  for(const [bits,delay] of [[{right:true},470],[{left:true},430],[{},150]]){
   for(const ws of peers){input++;ws.send(JSON.stringify({t:"input",keys:bits,aim:0}));}
   await sleep(delay);
  }
  for(const ws of peers){pings++;ws.send('{"t":"ping"}');}
  await sleep(120);
  const after=await world.qaCounts();
  const out=Object.fromEntries(Object.keys(before).map(k=>[k,after[k]-before[k]]));
  assert.equal(out.inbound,input);assert.equal(pings,5);
  return {...out,input,pings};
 }finally{for(const ws of peers)ws.terminate();await mf.dispose();}
}
const legacy=await run(false), modern=await run(true);assert.deepEqual(modern,legacy);
assert.equal(modern.writes,0);assert.equal(modern.alarms,0);
console.log("PASS controlled 5-player active window: identical SQL/cursor rows, inbound, alarm schedules and auto-heartbeats",JSON.stringify({legacy,modern}));
