// Both origins and their service binding belong to this local Miniflare only.
// Run npm run build first; Python Playwright and Chromium are optional QA dependencies.
import {createServer} from "node:net";
import {readFile} from "node:fs/promises";
import {spawn} from "node:child_process";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
const temp=createServer();await new Promise(r=>temp.listen(0,"127.0.0.1",r));
const {port}=temp.address();await new Promise(r=>temp.close(r));
const script=(await build({entryPoints:["src/server/index.ts"],bundle:true,platform:"browser",format:"esm",write:false,external:["cloudflare:workers"]})).outputFiles[0].text;
const alt=await readFile("ops/pages-alternate/_worker.js","utf8");
const routes=JSON.parse(await readFile("ops/pages-alternate/_routes.json","utf8")).include;
const front=`const paths=${JSON.stringify(routes)};export default {fetch(r,e){
  const u=new URL(r.url);
  if(u.hostname!=="localhost") return e.GAME.fetch(r);
  return paths.some(p=>p.endsWith("*")?u.pathname.startsWith(p.slice(0,-1)):p===u.pathname)?e.ALT.fetch(r):e.ASSETS.fetch(r);
}}`;
async function staticAssets(req) {
  const p=new URL(req.url).pathname;
  if(p!=="/" && !/^\/assets\/[\w.-]+\.(?:js|css)$/.test(p))return new Response(null,{status:404});
  const type=p==="/"?"text/html":p.endsWith(".js")?"text/javascript":"text/css";
  return new Response(await readFile("dist/client"+(p==="/"?"/index.html":p)),{headers:{"content-type":type+"; charset=utf-8"}});
}
const common={modules:true,compatibilityDate:"2026-12-01"};
const mf=new Miniflare(convertV4MiniflareOptions({host:"127.0.0.1",port,cf:false,workers:[
  {...common,name:"front",script:front,serviceBindings:{GAME:"game",ALT:"pages",ASSETS:staticAssets}},
  {...common,name:"game",script,durableObjects:{WORLD:{className:"World",useSQLite:true}},serviceBindings:{ASSETS:staticAssets}},
  {...common,name:"pages",script:alt,bindings:{PUBLIC_HOST:"localhost:"+port},serviceBindings:{GAME:"game"}}
]}));
try {
  await mf.ready;
  const child=spawn("python3",["scripts/test-snapshot-browser.py"],{stdio:"inherit",env:{...process.env,GAME_URL:"http://127.0.0.1:"+port,ALT_URL:"http://localhost:"+port}});
  if(await new Promise((res,rej)=>{child.on("exit",res);child.on("error",rej)})!==0)throw Error("local entry test failed");
}finally{await mf.dispose();}
