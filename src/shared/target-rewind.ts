import { LAG_REWIND_MAX_MS } from "./lag-comp";
// Sparse exceptions to the baseline: normal equal-buffer rooms add zero entries.
// Bounded per attack, transient, and never persisted or used to choose legal targets.
export const MAX_REWIND_PEERS=8;
export function parseTargetRewinds(raw:unknown):Map<string,number>|undefined{
  if(!Array.isArray(raw)||!raw.length||raw.length>MAX_REWIND_PEERS)return;
  const out=new Map<string,number>();
  for(const row of raw){
    if(!Array.isArray(row)||row.length!==2)return;
    const [name,ms]=row;
    if(typeof name!=="string"||!/^[A-Za-z0-9_\u4e00-\u9fff]{2,16}$/.test(name)||
      !Number.isSafeInteger(ms)||ms<0||ms>LAG_REWIND_MAX_MS||out.has(name)) return;
    out.set(name,ms);
  }
  return out;
}
