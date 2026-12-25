// Deterministic other-player presentation checks: per-actor buffer, bounded
// extrapolation with settle-back, independent playheads, and PvP rewind hint.
import assert from "node:assert/strict";
import { ServerTimeline, RemoteTrack, RemotePlayback } from "../src/client/combat-timeline.ts";
const near = (a, b, eps = 1e-6) => assert(Math.abs(a - b) <= eps, `${a} != ${b}`);

// 1. Pure extrapolation: bounded glide then settle on the last authoritative point.
{
  const tr = new RemoteTrack(), out = { x: 0, y: 0 };
  tr.add(0, 0, 0); tr.add(50, 10, 0);
  assert.equal(tr.moving, true);
  tr.draw(out, 200); near(out.x, 10); // default remains no-extrapolation
  tr.draw(out, 170, 120, 220); near(out.x, 34); // 10 + 0.2 px/ms * 120ms
  tr.draw(out, 290, 120, 220); near(out.x, 10 + 24 * (1 - 120 / 220), 1e-6);
  tr.draw(out, 390, 120, 220); near(out.x, 10);
  const quiet = new RemoteTrack();
  quiet.add(0, 0, 0); quiet.add(50, 0, 0);
  assert.equal(quiet.moving, false);
  quiet.draw(out, 300, 120, 220); near(out.x, 0);
}

// 2. Steady + bursty snapshot streams, 20 Hz source / 60 Hz draw.
for (const [label, block, period] of [["steady", 0, 1], ["burst", 320, 850]]) {
  const FPS = 60, speed = 150, base = 160, duration = 12_000;
  const clock = new ServerTimeline(); clock.roundTrip(0);
  const pb = new RemotePlayback(), out = { x: 0, y: 0 };
  const samples = []; let tail = 0;
  for (let t = 0; t < duration; t += 50) {
    let due = t + base; if (block && t % period < block) due += block - t % period;
    samples.push({ t, due: tail = Math.max(tail, due), x: t * speed / 1000 });
  }
  let i = 0, tx = 0, lastX = 0, maxStep = 0, extrapolated = 0, lagging = 0, buffers = new Set();
  for (let k = 0; k < FPS * duration / 1000; k++) {
    const now = k * 1000 / FPS;
    while (i < samples.length && samples[i].due <= now) {
      const p = samples[i++]; clock.observe(p.t, p.due); pb.add(p.t, p.x, 0, false, p.due); tx = p.x;
    }
    pb.draw(out, now, clock);
    buffers.add(pb.state.bufferMs);
    if (now > 1800) {
      assert(pb.state.bufferMs >= 150 && pb.state.bufferMs <= 250, `buffer ${pb.state.bufferMs}`);
      assert(out.x <= tx + speed * 0.12 + 1e-6, `predicted more than 120ms past authority: ${out.x} > ${tx}`);
      maxStep = Math.max(maxStep, out.x - lastX);
      if (pb.state.extrapolating) extrapolated++;
      if (pb.state.lagging) lagging++;
      if (block === 0) assert.equal(pb.state.extrapolating, false, "steady stream should interpolate only");
    }
    lastX = out.x;
  }
  if (block === 0) { assert.equal(lagging, 0); assert.equal(extrapolated, 0); }
  else { assert(extrapolated > 0 && lagging > 0, "burst should briefly extrapolate and flag lag"); assert(Math.max(...buffers) > 150); }
  console.log(label, { maxStep: +maxStep.toFixed(2), extrapolated, lagging, buffers: [...buffers] });
  assert(maxStep < 12, `stutter too large: ${maxStep}`);
}

// 3. Stall: glide forward briefly, show lag, then settle to the last known point.
{
  const clock = new ServerTimeline(); clock.roundTrip(0);
  clock.observe(950, 450); clock.observe(1000, 500);
  const pb = new RemotePlayback(), out = { x: 0, y: 0 };
  pb.add(950, 92.5, 0, false, 450); pb.add(1000, 100, 0, false, 500);
  let maxX = -Infinity, sawExtrap = false, sawLag = false, lagMs = 0;
  for (let now = 500; now <= 1100; now += 16) {
    pb.draw(out, now, clock);
    maxX = Math.max(maxX, out.x);
    if (pb.state.extrapolating) sawExtrap = true;
    if (pb.state.lagging) { sawLag = true; lagMs = Math.max(lagMs, pb.state.lagMs); }
  }
  assert(sawExtrap && sawLag, "stall must show bounded prediction and lag mark");
  assert(maxX > 100.5 && maxX <= 100 + 0.15 * 120 + 1e-6, `bounded extrapolation, got ${maxX}`);
  assert(lagMs >= 200);
  near(out.x, 100, 1e-6); // back on last authority once the brief window ends
  assert.equal(pb.state.extrapolating, false);
  assert.equal(pb.state.lagging, false);
  console.log("stall", { maxX: +maxX.toFixed(2), settled: +out.x.toFixed(2), lagMs });
}

// 4. Two actors keep independent buffers/playheads when only one stream is hit.
{
  const clock = new ServerTimeline(); clock.roundTrip(0);
  const a = new RemotePlayback(), b = new RemotePlayback(), oa = { x: 0, y: 0 }, ob = { x: 0, y: 0 };
  let t = 0, due = 0;
  for (let i = 0; i < 60; i++, t += 50) {
    due = t + 160 + (i >= 25 && i < 31 ? 320 : 0); // A's six samples burst late
    clock.observe(t, due);
    a.add(t, i * 7.5, 0, false, due);
    const normalDue = t + 160;
    b.add(t, 500 - i * 5, 0, false, normalDue < due ? normalDue : due); // same clock/arrival ceiling
  }
  // Replay B at its own cadence without A's burst delay.
  const b2 = new RemotePlayback(); const clock2 = new ServerTimeline(); clock2.roundTrip(0);
  for (let i = 0, tt = 0; i < 60; i++, tt += 50) {
    clock2.observe(tt, tt + 160); b2.add(tt, 500 - i * 5, 0, false, tt + 160);
  }
  for (let now = 160; now <= 3000; now += 16) { a.draw(oa, now, clock); b2.draw(ob, now, clock2); b.draw(ob, now, clock); }
  assert(a.bufferMs > 150, `A should grow its buffer, got ${a.bufferMs}`);
  assert(b2.bufferMs === 150, `B should stay at base buffer, got ${b2.bufferMs}`);
  assert(Number.isFinite(oa.x) && Number.isFinite(ob.x));
  console.log("independent", { aBuffer: a.bufferMs, bBuffer: b2.bufferMs });
}

// 5. Rewind hint follows the remote-player presentation delay and stays capped.
{
  const c = new ServerTimeline(); c.roundTrip(100); c.observe(5000, 1000);
  near(c.baseTime(1200), 5200);
  assert.equal(c.rewindMs(), Math.round(c.transit * 2 + c.delay));
  assert.equal(c.rewindMs(150), Math.round(c.transit * 2 + 150));
  assert.equal(c.rewindMs(250), Math.round(c.transit * 2 + 250));
  const capped = new ServerTimeline(); capped.observe(5000, 1000); for (let i = 0; i < 12; i++) capped.roundTrip(400);
  assert.equal(capped.rewindMs(250), 300);
  c.reset(); assert.equal(c.rewindMs(250), 0); assert.equal(c.baseTime(10), -Infinity);
}
console.log("PASS remote playback: steady/burst interpolation, bounded extrapolation + settle, lag mark, independent buffers, rewind cap");
