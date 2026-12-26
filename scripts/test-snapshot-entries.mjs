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
// Serve the same Vite build used by both entries, including the nested art.
// The former JS/CSS-only stub returned 404 for every sprite sheet, making
// browser tests exercise a fallback instead of the production visuals.
const assetTypes={js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",png:"image/png",webp:"image/webp",svg:"image/svg+xml",woff2:"font/woff2"};
async function staticAssets(req) {
  const p=new URL(req.url).pathname;
  if(p==="/")return new Response(await readFile("dist/client/index.html"),{headers:{"content-type":"text/html; charset=utf-8"}});
  const match=/^\/assets\/(?:ninja\/)?[\w.-]+\.(js|css|png|webp|svg|woff2)$/.exec(p);
  if(!match || p.includes(".."))return new Response(null,{status:404});
  try{return new Response(await readFile("dist/client"+p),{headers:{"content-type":assetTypes[match[1]]}});}
  catch(e){if(e.code==="ENOENT")return new Response(null,{status:404});throw e;}
}
const common={modules:true,compatibilityDate:"2026-12-01"};
const mf=new Miniflare(convertV4MiniflareOptions({host:"127.0.0.1",port,cf:false,workers:[
  {...common,name:"front",script:front,serviceBindings:{GAME:"game",ALT:"pages",ASSETS:staticAssets}},
  {...common,name:"game",script,durableObjects:{WORLD:{className:"World",useSQLite:true}},serviceBindings:{ASSETS:staticAssets}},
  {...common,name:"pages",script:alt,bindings:{PUBLIC_HOST:"localhost:"+port},serviceBindings:{GAME:"game"}}
]}));
try {
  await mf.ready;
  const sample="/assets/ninja/ninja_blue.png";
  const ref=await readFile("dist/client"+sample);
  for(const host of ["127.0.0.1","localhost"]){
    const art=await fetch("http://"+host+":"+port+sample);
    if(art.status!==200 || art.headers.get("content-type")!=="image/png" || !Buffer.from(await art.arrayBuffer()).equals(ref))
      throw Error("Nested sprite asset differs on local "+host);
  }
  console.log("PASS both local entries deliver the exact built ninja sprite");
  const child=spawn("python3",["scripts/test-snapshot-browser.py"],{stdio:"inherit",env:{...process.env,GAME_URL:"http://127.0.0.1:"+port,ALT_URL:"http://localhost:"+port}});
  if(await new Promise((res,rej)=>{child.on("exit",res);child.on("error",rej)})!==0)throw Error("local entry test failed");
}finally{await mf.dispose();}
