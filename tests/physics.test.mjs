// Headless checks for the billiards simulation, rack, rules and AI helpers.
// Run with `npm test`.

import assert from 'node:assert/strict';
import {
  BALL_R, HL, HW, POCKETS, HEAD_STRING_X, powerToSpeed, ballType,
} from '../src/constants.js';
import { PoolPhysics, castCueRay, pathClear } from '../src/physics.js';
import {
  rackLayout, evaluateShot, CUE_START, remainingForGroup, isOnEight,
  findRespotSpot,
} from '../src/rules.js';
import {
  findBestShot, planAIShot, chooseAIPlacement, validPlayerPlacement,
  targetIdsFor, assistAim,
} from '../src/shots.js';

const DT = 1 / 480; // matches the game's fixed simulation step
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function newTable() {
  const p = new PoolPhysics();
  p.addBall(0, CUE_START.x, CUE_START.z);
  for (const b of rackLayout(seeded(20241224))) p.addBall(b.id, b.x, b.z);
  return p;
}

function advance(p, seconds, onEvent) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const evs = p.step(DT);
    if (onEvent) for (const e of evs) onEvent(e);
    p.eventsOut();
  }
}

function simulateUntilStopped(p, maxSeconds = 20, onEvent) {
  const steps = Math.round(maxSeconds / DT);
  let t = 0;
  for (let i = 0; i < steps; i++) {
    const evs = p.step(DT);
    if (onEvent) for (const e of evs) onEvent(e);
    p.eventsOut();
    t += DT;
    if (t > 0.25 && p.allStopped()) return t;
  }
  return t;
}

// ------------------------------------------------------------------ rack ---
test('rack has 15 unique balls, 8 in the centre, corners split solid/stripe', () => {
  const rack = rackLayout(seeded(7));
  assert.equal(rack.length, 15);
  assert.deepEqual(rack.map((b) => b.id).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
  assert.equal(rack[0].id, 1, 'apex should be the 1-ball');
  assert.equal(rack[4].id, 8, '8-ball should be the centre of row three');
  const corners = [rack[10].id, rack[14].id];
  assert.deepEqual(corners.map(ballType).sort(), ['solid', 'stripe']);

  for (let i = 0; i < rack.length; i++) {
    const a = rack[i];
    assert.ok(Math.abs(a.x) < HL - 0.1 && Math.abs(a.z) < HW - 0.1, 'ball inside playing surface');
    for (let j = i + 1; j < rack.length; j++) {
      const b = rack[j];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2 * BALL_R, 'rack balls must not overlap');
    }
  }
});

test('rack is deterministic with a supplied random source', () => {
  assert.deepEqual(rackLayout(seeded(99)), rackLayout(seeded(99)));
});

test('cue ball starts behind the head string', () => {
  assert.ok(CUE_START.x < HEAD_STRING_X);
  const p = newTable();
  assert.equal(p.balls.length, 16);
  assert.equal(p.getBall(0).x, CUE_START.x);
});

// --------------------------------------------------------------- physics ---
test('a rolling ball slows down and stops through cloth friction', () => {
  const p = new PoolPhysics();
  const b = p.addBall(5, 0, 0);
  b.vx = 1.0;
  b.wz = -1.0 / BALL_R;
  b.wx = 0; b.wy = 0;
  const t = simulateUntilStopped(p, 10);
  assert.ok(t < 6, `ball should stop within 6s (took ${t.toFixed(2)}s)`);
  assert.ok(Math.hypot(b.vx, b.vz) < 0.01);
  assert.ok(p.allStopped());
});

test('a straight stun shot transfers momentum to the object ball', () => {
  const p = new PoolPhysics();
  p.addBall(0, -0.55, 0);
  p.addBall(1, -0.15, 0);
  p.addBall(8, 0.8, 0.3);
  p.cueStrike(p.getBall(0), 1, 0, 2.4, 0, 0);
  let contact = null, oneVx = 0, oneVz = 0, cueVx = 0;
  advance(p, 1.0, (e) => {
    if (!contact && e.type === 'ball' && (e.a === 0 || e.b === 0)) {
      contact = e;
      oneVx = p.getBall(1).vx; oneVz = p.getBall(1).vz; cueVx = p.getBall(0).vx;
    }
  });
  assert.ok(contact, 'cue ball should contact the object ball');
  assert.ok(oneVx > 1.8, `object ball should carry most of the speed (got ${oneVx.toFixed(2)})`);
  assert.ok(Math.abs(oneVz) < 0.08, 'straight hit should not throw the object ball sideways');
  assert.ok(Math.abs(cueVx) < 0.35, 'stun cue ball should nearly stop');
  assert.ok(oneVx <= 2.4 * 1.12, 'collision must not create large excess energy');
  assert.ok(p.getBall(1).vx > 0, 'object ball continues toward the foot rail');
});

test('draw, stun and follow produce different cue-ball paths', () => {
  const run = (follow) => {
    const p = new PoolPhysics();
    p.addBall(0, -0.46, 0);
    p.addBall(1, -0.1, 0);
    p.cueStrike(p.getBall(0), 1, 0, 3.0, 0, follow);
    let hitAt = -1, elapsed = 0;
    const result = { hit: false, vx: 0, x: 0, obj: 0 };
    for (let i = 0; i < Math.round(2.5 / DT) && elapsed < (hitAt >= 0 ? hitAt + 0.3 : 2.5); i++) {
      p.step(DT); p.eventsOut();
      elapsed += DT;
      if (hitAt < 0 && p.getBall(0).vx < 2.7 && p.getBall(1).vx > 1) hitAt = elapsed;
    }
    result.hit = hitAt >= 0;
    result.vx = p.getBall(0).vx;
    result.x = p.getBall(0).x;
    result.obj = p.getBall(1).vx;
    return result;
  };
  const draw = run(-1), stun = run(0), follow = run(1);
  assert.ok(draw.hit && stun.hit && follow.hit);
  assert.ok(draw.vx < -0.15, `draw should bring the cue ball back (vx ${draw.vx.toFixed(2)})`);
  assert.ok(follow.vx > 0.15, `follow should send the cue ball forward (vx ${follow.vx.toFixed(2)})`);
  assert.ok(Math.abs(stun.vx) < 0.25, `stun should leave the cue ball nearly still (vx ${stun.vx.toFixed(2)})`);
  assert.ok(draw.x < -0.15 && follow.x > -0.2, 'paths should separate clearly');
});

test('cushion rebounds lose speed and stay in bounds', () => {
  const p = new PoolPhysics();
  const b = p.addBall(4, 1.15, 0.1);
  p.cueStrike(b, 1, 0, 2.0, 0, 0);
  let event = null;
  advance(p, 1.0, (e) => { if (!event && e.type === 'cushion') event = e; });
  assert.ok(event, 'ball should hit the right cushion');
  assert.ok(b.vx < -0.8, 'velocity normal should reverse');
  assert.ok(Math.abs(b.vx) < 1.8, 'cushion should absorb some energy');
  assert.ok(b.x <= HL - BALL_R + 1e-6, 'ball must not pass through the cushion');
});

test('side spin bends the cushion rebound', () => {
  const bounce = (side) => {
    const p = new PoolPhysics();
    const b = p.addBall(4, 1.15, 0);
    p.cueStrike(b, 1, 0, 2.0, side, 0);
    let hit = false;
    advance(p, 0.8, (e) => { if (e.type === 'cushion') hit = true; });
    return { hit, vx: b.vx, vz: b.vz, x: b.x };
  };
  const left = bounce(-1), none = bounce(0), right = bounce(1);
  assert.ok(left.hit && none.hit && right.hit);
  assert.ok(Math.abs(none.vz) < 0.03, 'no English means no sideways rebound');
  assert.ok(Math.abs(right.vz) > 0.25 && Math.abs(left.vz) > 0.25, 'English should deflect the rebound');
  assert.ok(left.vz * right.vz < 0, 'left and right English should deflect in opposite directions');
  assert.ok(right.vz > 0, 'right English deflects the ball toward +z on this rail');
});

test('a ball rolling into a pocket is captured and reported', () => {
  const p = new PoolPhysics();
  const pocket = POCKETS[2];
  const b = p.addBall(3, pocket.x - 0.035, pocket.z - 0.035 * 0.25);
  const dx = pocket.x - b.x, dz = pocket.z - b.z, l = Math.hypot(dx, dz);
  p.cueStrike(b, dx / l, dz / l, 1.2, 0, 0);
  let pocketEvent = null;
  advance(p, 0.5, (e) => { if (e.type === 'pocket' && e.id === 3) pocketEvent = e; });
  assert.ok(pocketEvent, 'pocket event should fire');
  assert.equal(pocketEvent.pocketId, 2);
  assert.equal(b.active, false);
  assert.equal(b.potted, true);
  assert.equal(b.pocketId, 2);
  assert.equal(p.getBall(3).vx, 0);
});

test('a full-power break spreads the rack cleanly and comes to rest', () => {
  const p = newTable();
  const cue = p.getBall(0);
  p.cueStrike(cue, 1, 0.004, powerToSpeed(0.98), 0, 0.1);
  let ballEvents = 0, cushionEvents = 0;
  const potted = [];
  const t = simulateUntilStopped(p, 20, (e) => {
    if (e.type === 'ball') ballEvents++;
    if (e.type === 'cushion' || e.type === 'jaw') {
      cushionEvents++;
      assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z));
    }
    if (e.type === 'pocket') potted.push(e.id);
  });
  assert.ok(t < 12, `break should settle in under 12s (took ${t.toFixed(2)}s)`);
  assert.ok(ballEvents > 10, `break should cause many ball collisions (got ${ballEvents})`);
  assert.ok(cushionEvents > 2, `break should drive balls to the cushions (got ${cushionEvents})`);
  const spread = p.balls.filter((b) => b.active && b.x > 0.2).length;
  assert.ok(spread >= 6, 'rack should spread across the table');

  for (const b of p.balls) {
    if (!b.active) continue;
    assert.ok(Math.abs(b.x) <= HL - BALL_R + 1e-3, `active ball ${b.id} escaped in x`);
    assert.ok(Math.abs(b.z) <= HW - BALL_R + 1e-3, `active ball ${b.id} escaped in z`);
    assert.ok(potted.includes(b.id) === false);
    assert.ok(Math.hypot(b.vx, b.vz) < 0.05, `ball ${b.id} should be at rest`);
  }
});

test('accelerated overlapping balls resolve instead of passing through each other', () => {
  // Start slightly interpenetrating (as a rack can be) while closing fast.
  const p = new PoolPhysics();
  const a = p.addBall(0, 0, 0), b = p.addBall(1, 3 * BALL_R, 0);
  a.vx = 3; b.vx = -3;
  a.wz = -3 / BALL_R; b.wz = 3 / BALL_R;
  advance(p, 0.25);
  assert.ok(a.x < b.x, 'balls must bounce apart rather than swap sides');
  assert.ok(a.vx <= 0.1 && b.vx >= -0.1, 'balls should separate after the collision');
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2 * BALL_R - 1e-4, 'balls must stay separated');
});

// --------------------------------------------------------------- helpers ---
test('castCueRay finds the first ball and then the cushion', () => {
  const p = new PoolPhysics();
  p.addBall(0, -0.6, 0);
  p.addBall(1, -0.1, 0);
  const hitBall = castCueRay(-0.6, 0, 1, 0, p.balls, 0);
  assert.equal(hitBall.kind, 'ball');
  assert.equal(hitBall.ball.id, 1);
  assert.ok(Math.abs(hitBall.x - (-0.1 - 2 * BALL_R)) < 1e-6);
  const miss = castCueRay(-0.6, 0.3, 1, 0, p.balls, 0);
  assert.equal(miss.kind, 'cushion');
  assert.ok(Math.abs(miss.x - (HL - BALL_R)) < 1e-6);
});

test('pathClear detects blockers', () => {
  const p = new PoolPhysics();
  p.addBall(0, -0.5, 0);
  p.addBall(1, 0.5, 0);
  p.addBall(2, 0.1, 0.02);
  const balls = p.balls;
  assert.equal(pathClear(-0.5, 0, 0.5, 0, balls, [0, 1]), false);
  assert.equal(pathClear(-0.5, 0, 0.5, 0, balls, [0, 1, 2]), true);
  assert.equal(pathClear(-0.5, 0.25, 0.5, 0.25, balls, [0, 1]), true);
});

// ----------------------------------------------------------------- rules ---
const base = { shooter: 0, isBreak: false, groupAtStart: null, startedOpen: true, firstHit: 1, potted: [], railAfterContact: true };

test('open table: first legal pot assigns a group and keeps the turn', () => {
  const r = evaluateShot({ ...base, potted: [11] });
  assert.equal(r.foul, false);
  assert.deepEqual(r.assignment, { player: 0, group: 'stripe', otherGroup: 'solid' });
  assert.equal(r.continueTurn, true);
  assert.equal(r.over, false);
});

test('open table: the first potted ball in order decides the group', () => {
  const r = evaluateShot({ ...base, potted: [3, 12] });
  assert.equal(r.assignment.group, 'solid');
  assert.equal(r.continueTurn, true);
});

test('open table: a foul does not assign groups', () => {
  const r = evaluateShot({ ...base, potted: [0, 3] });
  assert.equal(r.foul, true);
  assert.equal(r.assignment, null);
  assert.equal(r.continueTurn, false);
  assert.match(r.foulReason, /scratch/i);
});

test('open table: hitting the 8 first is a foul', () => {
  const r = evaluateShot({ ...base, firstHit: 8, railAfterContact: true });
  assert.equal(r.foul, true);
  assert.match(r.foulReason, /8-ball first/i);
});

test('a dry legal hit with a rail passes the turn without a foul', () => {
  const r = evaluateShot({ ...base, potted: [] });
  assert.equal(r.foul, false);
  assert.equal(r.continueTurn, false);
});

test('a dry hit with no rail contact is a foul', () => {
  const r = evaluateShot({ ...base, railAfterContact: false });
  assert.equal(r.foul, true);
  assert.match(r.foulReason, /rail/i);
});

test('no contact is a foul', () => {
  const r = evaluateShot({ ...base, firstHit: null });
  assert.equal(r.foul, true);
  assert.match(r.foulReason, /No ball/i);
});

test('assigned group: hitting the wrong group first is a foul', () => {
  const assigned = { ...base, startedOpen: false, groupAtStart: 'solid', firstHit: 9 };
  const r = evaluateShot(assigned);
  assert.equal(r.foul, true);
  assert.match(r.foulReason, /wrong group/i);
  const ok = evaluateShot({ ...assigned, firstHit: 3, potted: [3] });
  assert.equal(ok.foul, false);
  assert.equal(ok.continueTurn, true);
});

test('assigned group: potting only an opponent ball passes the turn', () => {
  const r = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', firstHit: 2, potted: [10] });
  assert.equal(r.foul, false);
  assert.equal(r.continueTurn, false);
});

test('assigned group: hitting own ball first then sinking an opponent ball is legal', () => {
  const r = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', firstHit: 2, potted: [2, 10] });
  assert.equal(r.foul, false);
  assert.equal(r.continueTurn, true);
});

test('on the 8: a clean pot wins the game', () => {
  const r = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', onEightAtStart: true, firstHit: 8, potted: [8] });
  assert.equal(r.over, true);
  assert.equal(r.winner, 0);
  assert.equal(r.foul, false);
  assert.equal(r.eightPotted, true);
});

test('on the 8: scratching or hitting the wrong ball first loses', () => {
  const scratch = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', onEightAtStart: true, firstHit: 8, potted: [0, 8] });
  assert.equal(scratch.over, true);
  assert.equal(scratch.winner, 1);
  assert.match(scratch.foulReason, /Scratched/i);
  const wrong = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', onEightAtStart: true, firstHit: 2, potted: [8] });
  assert.equal(wrong.over, true);
  assert.equal(wrong.winner, 1);
});

test('on the 8: missing the pot passes the turn (no foul when legal)', () => {
  const r = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'solid', onEightAtStart: true, firstHit: 8, potted: [], railAfterContact: true });
  assert.equal(r.foul, false);
  assert.equal(r.over, false);
  assert.equal(r.continueTurn, false);
});

test('potting the 8 early loses the game', () => {
  const open = evaluateShot({ ...base, firstHit: 1, potted: [1, 8] });
  assert.equal(open.over, true);
  assert.equal(open.winner, 1);
  assert.match(open.foulReason, /too early/i);
  const group = evaluateShot({ ...base, startedOpen: false, groupAtStart: 'stripe', firstHit: 9, potted: [8] });
  assert.equal(group.over, true);
  assert.equal(group.winner, 1);
});

test('break: potting a ball continues the turn and leaves the table open', () => {
  const r = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [3] });
  assert.equal(r.foul, false);
  assert.equal(r.continueTurn, true);
  assert.equal(r.assignment, null);
});

test('break: scratching is a foul with kitchen-only ball in hand', () => {
  const r = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [0, 2] });
  assert.equal(r.foul, true);
  assert.equal(r.kitchenOnly, true);
  assert.equal(r.continueTurn, false);
  assert.equal(r.assignment, null);
});

test('break: the 8-ball is re-spotted and never decides the game', () => {
  const r = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [8, 2] });
  assert.equal(r.over, false);
  assert.equal(r.respotEight, true);
  assert.equal(r.foul, false);
  const withScratch = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [0, 8] });
  assert.equal(withScratch.respotEight, true);
  assert.equal(withScratch.foul, true);
  assert.equal(withScratch.over, false);
});

test('break: a dry break with no rail is a foul, a legal dry break passes', () => {
  const noRail = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [], railAfterContact: false });
  assert.equal(noRail.foul, true);
  assert.equal(noRail.kitchenOnly, false);
  const dry = evaluateShot({ ...base, isBreak: true, firstHit: 1, potted: [], railAfterContact: true });
  assert.equal(dry.foul, false);
  assert.equal(dry.continueTurn, false);
});

test('respot search finds a clear spot near the foot spot', () => {
  const p = new PoolPhysics();
  p.addBall(8, 0, 0);
  for (const id of [1, 2, 3, 4]) p.addBall(id, 0, 0);
  p.removeBall(8);
  for (const id of [1, 2, 3, 4]) {
    const b = p.getBall(id);
    b.x = 0; b.z = 0;
  }
  const spot = findRespotSpot(p, 8, p.balls, 0.635, 0);
  assert.ok(Math.abs(spot.x) < HL && Math.abs(spot.z) < HW);
  for (const b of p.balls) {
    if (b.id === 8) continue;
    assert.ok(Math.hypot(spot.x - b.x, spot.z - b.z) > 2 * BALL_R);
  }
});

// -------------------------------------------------------------- AI/helpers ---
test('findBestShot finds a clear pot line', () => {
  const p = new PoolPhysics();
  p.addBall(0, 0.3, 0.0);
  p.addBall(1, 0.95, 0.35);
  p.addBall(8, -0.8, 0.0);
  const best = findBestShot(p, 0.3, 0.0, [1]);
  assert.ok(best, 'a pot should be available');
  assert.equal(best.targetId, 1);
  assert.ok(best.cosCut > 0.9);
});

test('findBestShot rejects a pot line walled off by blockers', () => {
  const p = new PoolPhysics();
  p.addBall(0, -0.5, 0);
  p.addBall(1, 0.4, 0);
  p.addBall(8, -0.9, 0.4);
  // Ring of eight blockers around the object ball: every ghost-ball approach
  // and every exit line toward a pocket crosses the ring.
  const ringR = 2 * BALL_R + 0.012;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    p.addBall(2 + i, 0.4 + Math.cos(a) * ringR, Math.sin(a) * ringR);
  }
  const best = findBestShot(p, -0.5, 0, [1]);
  assert.equal(best, null);
});

test('chooseAIPlacement returns a legal kitchen spot after a break scratch', () => {
  const p = newTable();
  p.removeBall(0);
  const targets = targetIdsFor(p, [null, null], 1, false);
  for (let i = 0; i < 5; i++) {
    const spot = chooseAIPlacement(p, { targetIds: targets, kitchenOnly: true });
    assert.ok(spot.x <= HEAD_STRING_X - BALL_R + 0.004, `kitchen placement x=${spot.x}`);
    assert.equal(validPlayerPlacement(p, spot.x, spot.z, true), true);
  }
});

test('chooseAIPlacement returns a legal open-table spot for the player', () => {
  const p = newTable();
  p.removeBall(0);
  const spot = chooseAIPlacement(p, { targetIds: targetIdsFor(p, [null, null], 0, false), kitchenOnly: false });
  assert.equal(validPlayerPlacement(p, spot.x, spot.z, false), true);
});

test('planAIShot returns sane break and safety plans', () => {
  const p = newTable();
  const breakPlan = planAIShot(p, { isBreak: true, targetIds: targetIdsFor(p, [null, null], 1, true), cueX: CUE_START.x, cueZ: CUE_START.z });
  assert.ok(Number.isFinite(breakPlan.angle) && breakPlan.power > 0.9);
  assert.ok(Math.abs(breakPlan.angle) < 0.03, 'AI break aims at the rack');
  assert.equal(breakPlan.pot, false);

  const safetyTable = new PoolPhysics();
  safetyTable.addBall(0, -0.4, 0);
  safetyTable.addBall(1, 0.0, 0.15);
  safetyTable.addBall(8, 0.9, 0.4);
  const ids = targetIdsFor(safetyTable, [null, null], 1, false);
  for (let i = 0; i < 20; i++) {
    const plan = planAIShot(safetyTable, { isBreak: false, targetIds: ids, cueX: -0.4, cueZ: 0 });
    assert.ok(Number.isFinite(plan.angle));
    assert.ok(plan.power > 0.05 && plan.power <= 1);
    assert.ok(Math.abs(plan.side) <= 1 && Math.abs(plan.follow) <= 1);
  }
});

test('targetIdsFor follows group ownership and the 8-ball', () => {
  const p = new PoolPhysics();
  for (let id = 0; id <= 15; id++) p.addBall(id, -1 + id * 0.01, 0);
  p.removeBall(7);
  let ids = targetIdsFor(p, ['solid', 'stripe'], 0, false);
  assert.deepEqual(ids.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
  ids = targetIdsFor(p, ['solid', 'stripe'], 1, false);
  assert.deepEqual(ids.sort((a, b) => a - b), [9, 10, 11, 12, 13, 14, 15]);

  for (const id of [1, 2, 3, 4, 5, 6]) p.removeBall(id);
  ids = targetIdsFor(p, ['solid', 'stripe'], 0, false);
  assert.deepEqual(ids, [8], 'once a group is cleared the 8 is the target');
  assert.equal(isOnEight(p, 0, ['solid', 'stripe']), true);
  assert.equal(remainingForGroup(p, 'solid'), 0);

  ids = targetIdsFor(p, [null, null], 0, true);
  assert.equal(ids.length, 8, 'break may hit any object ball still on the table');
  const fresh = newTable();
  assert.equal(targetIdsFor(fresh, [null, null], 0, true).length, 15);
});

test('assistAim falls back to the nearest legal ball when no pot exists', () => {
  const p = new PoolPhysics();
  p.addBall(0, -0.5, 0.2);
  p.addBall(1, 0.3, -0.25);
  p.addBall(2, 0.5, -0.3);
  // Sanity check: there really is no pot from this layout.
  assert.equal(findBestShot(p, -0.5, 0.2, [1, 2]), null);
  const res = assistAim(p, -0.5, 0.2, [1, 2]);
  assert.ok(Number.isFinite(res.angle));
  assert.equal(res.pot, false);
  assert.ok(Math.abs(res.angle - Math.atan2(-0.45, 0.8)) < 1e-6);
});

test('validPlayerPlacement rejects overlaps, pockets and out-of-bounds', () => {
  const p = new PoolPhysics();
  p.addBall(0, 0, 0);
  p.addBall(1, 0.2, 0.1);
  p.removeBall(0);
  assert.equal(validPlayerPlacement(p, 0.2, 0.1, false), false, 'overlapping object ball');
  assert.equal(validPlayerPlacement(p, POCKETS[0].x, POCKETS[0].z, false), false, 'inside pocket');
  assert.equal(validPlayerPlacement(p, HL, 0, false), false, 'outside rail');
  assert.equal(validPlayerPlacement(p, -0.8, 0.2, true), true, 'kitchen spot');
  assert.equal(validPlayerPlacement(p, 0.2, 0.2, true), false, 'behind the head string only');
  assert.equal(validPlayerPlacement(p, -0.63, 0.2, true), false, 'level with the head string is not behind it');
});

// ----------------------------------------------------------------- runner ---
let failed = 0;
for (const t of tests) {
  try {
    await t.fn();
    console.log(`  ✓ ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${t.name}`);
    console.error(`    ${err && err.stack ? err.stack.split('\n').slice(0, 3).join('\n    ') : err}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
if (failed) process.exit(1);
