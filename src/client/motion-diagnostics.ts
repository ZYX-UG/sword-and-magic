// Opt-in memory-only counters. No timer, samples, DOM writes or network sends
// while disabled. Values describe this screen and arrival of world updates,
// not end-to-end ping. An idle world need not send any updates.
type Samp = [number, number];
let frameTimes: Samp[] = [], arrivals: Samp[] = [], frameAt=0, snapAt=0, publishAt=0;
export const motionDiag = {
  enabled: false,
  set(on: boolean) {
    this.enabled=on; frameTimes=[]; arrivals=[]; frameAt=snapAt=publishAt=0;
    const el=document.getElementById("motionDiag");
    if (el) { el.hidden=!on; el.textContent=on ? "正在采样…" : ""; }
  },
  snapshot() {
    if (!this.enabled || document.hidden) return;
    const now=performance.now();
    if (snapAt) arrivals.push([now,now-snapAt]);
    if (arrivals.length > 256) arrivals.shift();
    snapAt=now;
  },
  frame(now: number) {
    if (!this.enabled || document.hidden) return;
    if (frameAt) frameTimes.push([now,now-frameAt]);
    if (frameTimes.length > 2048) frameTimes.shift();
    frameAt=now;
    if (now-publishAt<1000) return;
    publishAt=now;
    frameTimes=frameTimes.filter(x=>now-x[0]<5000);
    arrivals=arrivals.filter(x=>now-x[0]<5000);
    const frames=frameTimes.map(x=>x[1]).sort((a,b)=>a-b);
    if (!frames.length) return;
    const fps=Math.round(1000*frames.length/frames.reduce((a,b)=>a+b,0));
    const p95=Math.round(frames[Math.floor((frames.length-1)*.95)]);
    const gap=Math.round(Math.max(0,...arrivals.map(x=>x[1]),snapAt?now-snapAt:0));
    const el=document.getElementById("motionDiag");
    if(el) el.textContent=`${fps} FPS · 帧 P95 ${p95}ms\n世界更新最长间隔 ${gap}ms`;
  }
};
