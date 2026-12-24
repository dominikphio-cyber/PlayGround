import {
  BALL_R, HL, HW, POCKETS, ballType, isOwnGroup, clamp, speedToPower, HEAD_STRING_X,
} from './constants.js';
import { pathClear, castCueRay } from './physics.js';

export function targetIdsFor(physics, groups, player, isBreak = false) {
  if (isBreak) return physics.balls.filter((b) => b.active && b.id !== 0).map((b) => b.id);
  const g = groups[player];
  if (!g) return physics.balls.filter((b) => b.active && b.type !== 'cue' && b.type !== 'eight').map((b) => b.id);
  const remaining = physics.balls.filter((b) => b.active && isOwnGroup(b.type, g)).length;
  if (remaining === 0) return physics.balls.some((b) => b.active && b.id === 8) ? [8] : [];
  return physics.balls.filter((b) => b.active && isOwnGroup(b.type, g)).map((b) => b.id);
}

function gaussian() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Evaluate all direct pot candidates for a cue ball placed at (cueX, cueZ).
// Returns the best one or null. Result angle is the cue travel direction.
export function findBestShot(physics, cueX, cueZ, targetIds) {
  const R = BALL_R;
  const twoR = 2 * R;
  const balls = physics.balls;
  let best = null;
  for (const id of targetIds) {
    const b = physics.getBall(id);
    if (!b || !b.active) continue;
    for (const p of POCKETS) {
      const pdx = p.x - b.x, pdz = p.z - b.z;
      const dTP = Math.hypot(pdx, pdz);
      if (dTP < 0.1) continue;
      const gx = pdx / dTP, gz = pdz / dTP;
      // Ghost ball centre at impact.
      const Gx = b.x - gx * twoR, Gz = b.z - gz * twoR;
      if (Math.abs(Gx) > HL - R + 0.004 || Math.abs(Gz) > HW - R + 0.004) continue;
      const cdx = Gx - cueX, cdz = Gz - cueZ;
      const dCG = Math.hypot(cdx, cdz);
      if (dCG < 0.045) continue;
      const dx = cdx / dCG, dz = cdz / dCG;
      const cosCut = dx * gx + dz * gz;
      if (cosCut < 0.3) continue;
      // Cue path must be clear.
      if (!pathClear(cueX, cueZ, Gx, Gz, balls, [0, id], 0.97)) continue;
      // Object ball path to the pocket must be clear.
      if (!pathClear(b.x, b.z, p.x, p.z, balls, [id, 0], 0.9)) continue;
      // Reject shots that would obviously scratch the cue ball first into a pocket.
      const score = (Math.pow(cosCut, 2.2) * (p.kind === 'corner' ? 1.0 : 0.85)) /
        (0.55 + 0.72 * dTP + 0.62 * dCG);
      if (!best || score > best.score) {
        best = {
          targetId: id, pocketId: p.id, score, angle: Math.atan2(dz, dx),
          cosCut, dTP, dCG, Gx, Gz, nx: gx, nz: gz, kind: p.kind,
        };
      }
    }
  }
  return best;
}

// Choose a sensible practice/assist target for a human player.
export function assistAim(physics, cueX, cueZ, targetIds) {
  const best = findBestShot(physics, cueX, cueZ, targetIds);
  if (best) return { angle: best.angle, pot: true, best };
  // Fallback: hit the nearest legal ball straight on.
  let near = null, nearD = Infinity;
  for (const id of targetIds) {
    const b = physics.getBall(id);
    if (!b || !b.active) continue;
    const d = Math.hypot(b.x - cueX, b.z - cueZ);
    if (d < nearD) { nearD = d; near = b; }
  }
  if (!near) return { angle: 0, pot: false, best: null };
  return { angle: Math.atan2(near.z - cueZ, near.x - cueX), pot: false, best: null };
}

// Full AI shot plan. Returns { angle, power, side, follow, targetId, pot, quality }.
export function planAIShot(physics, { isBreak, targetIds, cueX, cueZ }) {
  if (isBreak) {
    return {
      angle: (Math.random() - 0.5) * 0.022,
      power: 0.93 + Math.random() * 0.07,
      side: 0,
      follow: 0.3,
      targetId: null,
      pot: false,
      quality: 0,
    };
  }
  const best = findBestShot(physics, cueX, cueZ, targetIds);
  if (best && best.score > 0.16) {
    // Human-like aim error: tiny on easy shots, bigger on long / thin cuts.
    const sigma = 0.0030 + 0.0075 * (1 - best.cosCut) + 0.0012 * best.dCG + 0.0008 * best.dTP;
    let err = gaussian() * sigma;
    if (Math.random() < 0.06) err *= 2.2; // the occasional loose stroke
    const angle = best.angle + err;

    const vObj = Math.sqrt(Math.max(0.1, best.dTP) * 0.9) + 0.36;
    let speed = vObj / (0.94 * Math.max(best.cosCut, 0.35)) + 0.48 * best.dCG;
    speed *= 1 + (Math.random() - 0.5) * 0.1;
    speed = clamp(speed, 1.15, 6.8);
    const follow = clamp(0.12 + 0.25 * Math.random() + (best.dCG > 0.9 ? 0.15 : 0), -0.5, 0.6);
    return {
      angle,
      power: speedToPower(speed),
      side: 0,
      follow,
      targetId: best.targetId,
      pocketId: best.pocketId,
      pot: true,
      quality: best.score,
    };
  }
  // Safety: roll into a legal ball at medium pace, with a little spread to stay unpredictable.
  let bestBall = null, bestD = Infinity;
  for (const id of targetIds) {
    const b = physics.getBall(id);
    if (!b || !b.active) continue;
    const d = Math.hypot(b.x - cueX, b.z - cueZ);
    if (d < bestD) { bestD = d; bestBall = b; }
  }
  if (!bestBall) return { angle: 0, power: 0.4, side: 0, follow: 0.1, targetId: null, pot: false, quality: 0 };
  const off = Math.atan2(bestD > 1 ? 0.2 : 0.1, 1) * (Math.random() > 0.5 ? 1 : -1);
  const baseAngle = Math.atan2(bestBall.z - cueZ, bestBall.x - cueX);
  // Check whether the straight path is blocked; if so, still aim through the blocker and let physics decide.
  const aim = baseAngle + off * 0.8;
  const hit = castCueRay(cueX, cueZ, Math.cos(aim), Math.sin(aim), physics.balls);
  const power = clamp(0.3 + bestD * 0.12 + Math.random() * 0.08, 0.3, 0.62);
  return {
    angle: aim,
    power,
    side: (Math.random() - 0.5) * 0.25,
    follow: (Math.random() - 0.5) * 0.4,
    targetId: hit && hit.kind === 'ball' ? hit.ball.id : bestBall.id,
    pot: false,
    quality: 0,
  };
}

function validCuePlacement(physics, x, z, kitchenOnly) {
  const R = BALL_R;
  if (Math.abs(x) > HL - R - 0.012 || Math.abs(z) > HW - R - 0.012) return false;
  if (kitchenOnly && x > HEAD_STRING_X - R + 0.002) return false;
  for (const p of POCKETS) {
    if (Math.hypot(x - p.x, z - p.z) < p.r + R + 0.02) return false;
  }
  for (const b of physics.balls) {
    if (!b.active || b.id === 0) continue;
    if (Math.hypot(x - b.x, z - b.z) < 2 * R + 0.012) return false;
  }
  return true;
}

// Pick a strong spot for the AI when it has ball in hand.
export function chooseAIPlacement(physics, { targetIds, kitchenOnly }) {
  const R = BALL_R;
  const xs = [], zs = [];
  const xMin = -HL + R + 0.07, xMax = HL - R - 0.07;
  const zMin = -HW + R + 0.07, zMax = HW - R - 0.07;
  const xTop = kitchenOnly ? Math.min(xMax, HEAD_STRING_X - R - 0.01) : xMax;
  for (let i = 0; i < 11; i++) xs.push(xMin + (xTop - xMin) * (i / 10));
  for (let i = 0; i < 7; i++) zs.push(zMin + (zMax - zMin) * (i / 6));
  let bestPos = null, bestScore = -1;
  for (const x of xs) {
    for (const z of zs) {
      if (!validCuePlacement(physics, x, z, kitchenOnly)) continue;
      const shot = findBestShot(physics, x, z, targetIds);
      const score = shot ? shot.score : 0;
      if (score > bestScore) { bestScore = score; bestPos = { x, z }; }
    }
  }
  if (bestPos) {
    // small jitter for variety, then re-validate
    const jx = bestPos.x + (Math.random() - 0.5) * 0.03;
    const jz = bestPos.z + (Math.random() - 0.5) * 0.03;
    if (validCuePlacement(physics, jx, jz, kitchenOnly)) return { x: jx, z: jz };
    return bestPos;
  }
  // Fallback scan until a legal spot is found.
  for (let i = 0; i < 200; i++) {
    const x = xMin + Math.random() * (xTop - xMin);
    const z = zMin + Math.random() * (zMax - zMin);
    if (validCuePlacement(physics, x, z, kitchenOnly)) return { x, z };
  }
  return { x: kitchenOnly ? -0.78 : -0.3, z: 0 };
}

export function validPlayerPlacement(physics, x, z, kitchenOnly) {
  return validCuePlacement(physics, x, z, kitchenOnly);
}
