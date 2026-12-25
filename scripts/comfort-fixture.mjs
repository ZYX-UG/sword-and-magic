// Only accepts a loopback port. The local SQLite state lasts for this run only.
import {readFile} from 'node:fs/promises';import {resolve,join} from 'node:path';import {build} from 'esbuild';import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const root=resolve(process.argv[2]||'.'),port=Number(process.argv[3]||18998);const code=(await build({entryPoints:[join(root,'src/server/index.ts')],write:false,target:'es2022',bundle:true,format:'esm',external:['cloudflare:workers']})).outputFiles[0].text;
const asset=async r=>{const u=new URL(r.url),n=u.pathname==='/'?'index.html':u.pathname.slice(1);if(n!=='index.html'&&!/^assets\/[\w.-]+\.(css|js)$/.test(n))return new Response(null,{status:404});return new Response(await readFile(join(root,'dist/client',n)),{headers:{'content-type':n.endsWith('js')?'text/javascript':n.endsWith('css')?'text/css':'text/html;charset=utf-8'}});};
const mf=new Miniflare({...convertV4MiniflareOptions({name:'comfort',script:code,modules:true,host:'127.0.0.1',port,compatibilityDate:'2026-12-01',cf:false,durableObjects:{WORLD:{className:'World',useSQLite:true}},serviceBindings:{ASSETS:asset}}),unsafeInspectDurableObjects:true});const base=(await mf.ready).origin;if(new URL(base).hostname!=='127.0.0.1')throw Error('loopback only');
for(const [username,x,y] of [['晨风',594,274],['青石',606,274],['遗迹旅人',42.5*32,13.5*32],['步行测试',336,244]]){
 const r=await fetch(base+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'体验'+username,password:'local-test-123'})});if(!r.ok)throw Error('local registration failed');
 const db=await mf.unsafeGetDurableObjectStorage('comfort','World',{name:'world'});const [p]=await db.exec('SELECT data FROM players WHERE username=?','体验'+username);const d=JSON.parse(p.data);
 Object.assign(d,{x,y,checkpoint:{x,y},firstFireball:username!=="遗迹旅人"});await db.exec('UPDATE players SET data=? WHERE username=?',JSON.stringify(d),'体验'+username);
}
console.log('READY',base);process.on('SIGTERM',async()=>{await mf.dispose();process.exit(0)});
