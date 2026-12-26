// Presentation clock independent of gameplay, including the short recover pose.
import assert from 'node:assert/strict';import {build} from 'esbuild';
const o=await build({entryPoints:['src/client/tumble-art.ts'],bundle:true,format:'esm',write:false,platform:'node'});
const {tumbleCel,TUMBLE_END}=await import('data:text/javascript;base64,'+Buffer.from(o.outputFiles[0].text).toString('base64'));
assert.equal(tumbleCel(-1),-1);assert.equal(tumbleCel(NaN),-1);assert.equal(tumbleCel(TUMBLE_END),-1);
assert.equal(tumbleCel(0),0);assert.equal(tumbleCel(170),7);assert.equal(tumbleCel(200),8);
const xs=Array.from({length:TUMBLE_END},(_,i)=>tumbleCel(i));assert.equal(new Set(xs).size,9);
assert(xs.every((n,i)=>i===0||n>=xs[i-1]&&n<=xs[i-1]+1));
console.log('PASS 9 roll-only poses; stale events and late frames bounded; recover pose separate from 170ms movement.');
