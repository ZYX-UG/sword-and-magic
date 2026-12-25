// Deterministic client-side PvE prediction and shared assist rules (no network).
import assert from "node:assert/strict";
import { build } from "esbuild";
async function load(entry) {
  const out = await build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}
const assist = await load("src/shared/combat-assist.ts");
const predict = await load("src/client/pve-predict.ts");

// ---- shared assist rules ----
const near = { x: 50, y: 0, radius: 14 };
assert.equal(assist.assistMeleeAim(0, 0, 0, [near], 40, 1.9), 0, "already facing target");
const off = Math.atan2(12, 50);
assert.ok(Math.abs(assist.assistMeleeAim(0, 0, 0.4, [{ x: 50, y: 12 }], 40, 1.9) - off) < 1e-9, "snaps to a nearby target in reach");
assert.equal(assist.assistMeleeAim(0, 0, 0.5, [{ x: -50, y: 0 }], 40, 1.9), 0.5, "never snaps behind");
assert.equal(assist.assistMeleeAim(0, 0, 0, [{ x: 80, y: 0 }], 40, 1.9), 0, "reach is bounded (40*1.15+14)");
assert.equal(assist.assistMeleeAim(0, 0, 0, [{ ...near, dead: true }], 40, 1.9), 0, "ignores dead targets");
const tieA = { x: 30, y: -5 }, tieB = { x: 30, y: 5 };
const picked = assist.assistMeleeAim(0, 0, 0, [tieA, tieB], 40, 1.9);
assert.equal(picked, Math.atan2(-5, 30), "keeps the first target on an exact tie");
const nearer = assist.assistMeleeAim(0, 0, 0, [{ x: 50, y: 5 }, { x: 30, y: 2 }], 40, 1.9);
assert.equal(nearer, Math.atan2(2, 30), "picks the more aligned target");

// Strict PvP (assist=false) vs assisted PvE at the same geometry.
const ang = 1.1; // inside 1.3*arc/2 ~ 1.235 but outside arc/2=0.95
const px = Math.cos(ang) * 40, py = Math.sin(ang) * 40;
assert.equal(assist.meleeHitTest(0, 0, 0, 40, 1.9, px, py, 14, false), false, "PvP strict arc");
assert.equal(assist.meleeHitTest(0, 0, 0, 40, 1.9, px, py, 14, true), true, "PvE assisted arc");
const far = 40 * 1.15 + 14;
assert.equal(assist.meleeHitTest(0, 0, 0, 40, 1.9, far + 1, 0, 14, true), false, "PvE assisted reach bounded");
assert.equal(assist.meleeHitTest(0, 0, 0, 40, 1.9, 15, 0, 14, false), true, "point blank always hits");
assert.equal(Math.abs(assist.wrapAngle(3 * Math.PI)), Math.PI);
assert.equal(assist.knockbackImpulse(40, 14, true), 0, "bosses hold ground");
assert.ok(assist.knockbackImpulse(40, 14, false) > assist.knockbackImpulse(40, 30, false), "smaller bodies fly further");
assert.equal(assist.knockbackImpulse(1000, 12, false), 170, "knockback impulse capped");

// ---- prediction hits ----
const local = { x: 0, y: 0, hp: 100, maxHp: 100 };
const stats = { dmg: 20, lowHpBonus: 0.25, range: 40, arc: 1.9, knockback: 40 };
const target = { id: "e1", x: 35, y: 0, hp: 60, maxHp: 60, shield: 12, radius: 14 };
const hits = predict.predictMeleeHits(1, local, stats, 0, [target]);
assert.equal(hits.length, 1);
assert.equal(hits[0].total, 20, "non-crit base damage");
assert.equal(hits[0].absorbed, 12, "shield absorbs first");
assert.equal(hits[0].hpDmg, 8);
assert.equal(hits[0].hpAfter, 52);
assert.ok(hits[0].kvx > 0 && hits[0].kvy === 0, "knockback along hit direction");
// Low HP bonus applies below 40%, not at/above.
const low = predict.predictMeleeHits(1, { ...local, hp: 39 }, stats, 0, [target]);
assert.equal(low[0].total, 25, "low HP bonus 20 * 1.25");
assert.equal(predict.predictMeleeHits(1, { ...local, hp: 40 }, stats, 0, [target])[0].total, 20);
// Lethal hit: hp floors at zero and no visual knockback.
const lethal = predict.predictMeleeHits(1, local, stats, 0, [{ ...target, shield: 0, hp: 5 }]);
assert.equal(lethal[0].hpAfter, 0);
assert.equal(lethal[0].kvx, 0);
assert.equal(predict.predictMeleeHits(1, local, stats, 0, [{ ...target, dead: true }]).length, 0);
assert.equal(predict.predictMeleeHits(1, local, stats, 0, [{ ...target, x: -35 }]).length, 0, "behind is missed");

// ---- spells ----
const spStats = { lowHpBonus: 0.25, spellPower: 2 };
const mobs = [
  { id: "a", x: 50, y: 0, hp: 500, shield: 0, radius: 14 },
  { id: "b", x: 110, y: 0, hp: 500, shield: 0, radius: 14 },
  { id: "c", x: 600, y: 0, hp: 500, shield: 0, radius: 14 },
];
const chain = predict.predictSpellHits(local, spStats, { type: "chain", power: 30, range: 300, bounces: 3 }, 0, mobs);
assert.deepEqual(chain.map(h => h.targetId), ["a", "b"], "chain picks nearest then bounces, capped by bounce range");
assert.equal(chain[0].total, 60);
assert.equal(chain[1].total, 45, "each bounce loses 25%");
const nova = predict.predictSpellHits(local, spStats, { type: "nova", power: 18, radius: 120 }, 0, mobs);
assert.deepEqual(nova.map(h => h.targetId), ["a", "b"], "nova hits within radius and ignores far target");
const meteor = predict.predictSpellHits(local, spStats, { type: "meteor", power: 60, range: 200, radius: 90 }, 0, [{ id: "m", x: 200, y: 0, hp: 100, shield: 0, radius: 14 }, { id: "n", x: 0, y: 0, hp: 100, shield: 0, radius: 14 }]);
assert.deepEqual(meteor.map(h => h.targetId), ["m"], "meteor lands at aim distance up to range");
assert.equal(predict.predictSpellHits(local, spStats, { type: "heal", power: 80 }, 0, mobs).length, 0, "non-damage spells never predict");

// ---- predictor lifecycle: ack, partial ack, timeout, reconcile ----
const pve = new predict.PvePredictor();
const b = pve.predictAttack(7, 1000, local, stats, 0, [target]);
assert.ok(b && b.active.length === 1);
assert.equal(pve.predictAttack(8, 1000, local, stats, 0, []), null, "empty predictions store no batch");
assert.equal(pve.pendingHit(7, "e1").hpDmg, 8);
assert.equal(pve.pendingHit(7, "zz"), undefined);
assert.equal(pve.ack(7, "cast", ["e1"]), null, "kind mismatch never confirms");
const ack = pve.ack(7, "attack", ["e1"]);
assert.deepEqual(ack, { confirmed: ["e1"], rolledBack: [] });
assert.equal(pve.ack(7, "attack", ["e1"]), null, "duplicate ack ignored");
assert.deepEqual(pve.overlayFor("e1"), { hpDmg: 8, absorbed: 12 });
pve.reconcile(new Map([["e1", { hp: 60, shield: 12 }]]));
assert.deepEqual(pve.overlayFor("e1"), { hpDmg: 8, absorbed: 12 }, "stale pre-hit snapshot keeps optimistic bar");
pve.reconcile(new Map([["e1", { hp: 52, shield: 0 }]]));
assert.deepEqual(pve.overlayFor("e1"), { hpDmg: 0, absorbed: 0 }, "snapshot reflecting the hit clears overlay");
assert.equal(pve.batches.size, 0);

// Missing id in ack rolls back at once.
pve.predictAttack(9, 2000, local, stats, 0, [target]);
const miss = pve.ack(9, "attack", []);
assert.deepEqual(miss, { confirmed: [], rolledBack: ["e1"] });
assert.equal(pve.batches.size, 0);

// Unacknowledged batch expires at 800ms, not before.
pve.predictAttack(10, 3000, local, stats, 0, [target, { ...target, id: "e2", x: 260, y: 260 }]);
assert.equal(pve.batches.size, 1);
assert.deepEqual(pve.prune(3800), []);
assert.deepEqual(pve.prune(3801), ["e1"]);
assert.equal(pve.batches.size, 0);

// Lethal predicted hit: overlay never drives displayed HP below zero.
pve.predictAttack(11, 0, local, stats, 0, [{ ...target, shield: 0, hp: 5 }]);
const deadAck = pve.ack(11, "attack", ["e1"]);
assert.deepEqual(deadAck?.confirmed, ["e1"]);
pve.reconcile(new Map([["e1", { hp: 5, shield: 0 }]]));
assert.deepEqual(pve.overlayFor("e1"), { hpDmg: 20, absorbed: 0 }, "overlay carries raw predicted damage; HUD clamps at zero");
pve.reconcile(new Map([["e1", { hp: 0, shield: 0, dead: true }]]));
assert.equal(pve.batches.size, 0);
console.log("PASS combat assist shared rules, PvE prediction math, ack/rollback/timeout/reconcile lifecycle");
