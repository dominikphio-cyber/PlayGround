// A purpose-built billiards simulation.
// Models sliding vs. rolling friction, 3D angular velocity (draw / follow / English),
// friction during ball-ball and cushion impacts, rounded pocket jaws and pocket capture.

import {
  BALL_R, BALL_M, G, HL, HW, POCKETS, CUSHIONS, JAWS, JAW_R,
  ballType, clamp,
} from './constants.js';

export const PHYS = {
  muSlide: 0.2, // ball / cloth sliding friction
  rollingDecel: 0.24, // m/s^2 while rolling
  spinDecay: 0.55, // 1/s decay of vertical-axis spin on cloth
  cushionE: 0.79, // cushion restitution
  muCushion: 0.22, // cushion friction (makes English bend rebounds)
  ballE: 0.95, // ball-ball restitution
  muBall: 0.07, // ball-ball friction (throw / spin transfer)
  jawE: 0.62,
  muJaw: 0.16,
  slipEps: 0.012,
  rollEps: 0.004,
  stopSpeed: 0.006,
};

const I_BALL = 0.4 * BALL_M * BALL_R * BALL_R;

function cross(ax, ay, az, bx, by, bz) {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

export class PoolPhysics {
  constructor() {
    this.balls = [];
    this.byId = new Map();
    this.events = [];
  }

  addBall(id, x, z) {
    const ball = {
      id,
      type: ballType(id),
      x, z,
      vx: 0, vz: 0,
      wx: 0, wy: 0, wz: 0, // angular velocity, rad/s (world axes)
      active: true,
      potted: false,
      pocketId: -1,
      dropX: 0, dropZ: 0, dropT: 0,
    };
    this.balls.push(ball);
    this.byId.set(id, ball);
    return ball;
  }

  getBall(id) {
    return this.byId.get(id);
  }

  eventsOut() {
    const e = this.events;
    this.events = [];
    return e;
  }

  placeBall(id, x, z) {
    const b = this.byId.get(id);
    b.x = x; b.z = z;
    b.vx = 0; b.vz = 0;
    b.wx = 0; b.wy = 0; b.wz = 0;
    b.active = true;
    b.potted = false;
    b.pocketId = -1;
  }

  removeBall(id) {
    const b = this.byId.get(id);
    b.active = false;
    b.potted = true;
    b.vx = 0; b.vz = 0;
    b.wx = 0; b.wy = 0; b.wz = 0;
  }

  // Apply a cue strike to a ball. dir must be normalised. follow: +1 top, -1 draw.
  // side: +1 right English, -1 left English.
  cueStrike(ball, dx, dz, speed, side = 0, follow = 0) {
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    ball.vx = dx * speed;
    ball.vz = dz * speed;
    // Rolling angular velocity is proportional to (vz, 0, -vx) / R.
    // A tip offset of half a ball radius produces (5/2)*(v/R)*(1/2) = 1.25 v/R.
    const spinFactor = 1.25 / BALL_R;
    ball.wx = dz * speed * spinFactor * follow;
    ball.wz = -dx * speed * spinFactor * follow;
    ball.wy = side * speed * spinFactor;
    ball.active = true;
    ball.potted = false;
    ball.pocketId = -1;
  }

  // Integrate a fixed physics step. Returns events produced during the step.
  step(dt) {
    for (const b of this.balls) {
      if (!b.active) continue;
      this._clothStep(b, dt);
    }

    for (const b of this.balls) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
    }

    // Pockets are checked before cushions so a ball crossing a mouth drops cleanly.
    for (const b of this.balls) {
      if (b.active) this._pocketCheck(b);
    }

    for (const b of this.balls) {
      if (!b.active) continue;
      this._cushionCollisions(b);
      for (const jaw of JAWS) this._jawCollision(b, jaw);
    }

    // Relax overlapping ball pairs a few times so packed racks resolve cleanly.
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let i = 0; i < this.balls.length; i++) {
        const a = this.balls[i];
        if (!a.active) continue;
        for (let j = i + 1; j < this.balls.length; j++) {
          const b = this.balls[j];
          if (!b.active) continue;
          if (this._pairCollision(a, b, pass)) any = true;
        }
      }
      if (!any) break;
    }
    return this.events;
  }

  allStopped() {
    for (const b of this.balls) {
      if (!b.active) continue;
      if (Math.hypot(b.vx, b.vz) > PHYS.stopSpeed) return false;
      const slip = Math.hypot(b.vx + BALL_R * b.wz, b.vz - BALL_R * b.wx);
      if (slip > 0.02) return false;
    }
    return true;
  }

  settle() {
    for (const b of this.balls) {
      if (!b.active) continue;
      b.vx = 0; b.vz = 0;
      b.wx = 0; b.wy = 0; b.wz = 0;
    }
  }

  _clothStep(b, dt) {
    const R = BALL_R;
    let ux = b.vx + R * b.wz;
    let uz = b.vz - R * b.wx;
    const us = Math.hypot(ux, uz);

    if (us > PHYS.slipEps) {
      // Sliding: friction acts opposite the contact-patch velocity.
      const nx = ux / us, nz = uz / us;
      const a = PHYS.muSlide * G;
      b.vx -= a * dt * nx;
      b.vz -= a * dt * nz;

      // Torque from friction spins the ball towards rolling.
      const k = (PHYS.muSlide * G) / (0.4 * R);
      b.wx += k * nz * dt;
      b.wz -= k * nx * dt;

      const ux2 = b.vx + R * b.wz;
      const uz2 = b.vz - R * b.wx;
      const us2 = Math.hypot(ux2, uz2);
      if (us2 < 0.016 || ux2 * ux + uz2 * uz <= 0) {
        // Rolling constraint reached.
        b.wx = b.vz / R;
        b.wz = -b.vx / R;
      }
      b.wy *= Math.exp(-PHYS.spinDecay * dt);
      return;
    }

    // Pure rolling.
    const speed = Math.hypot(b.vx, b.vz);
    if (speed > 0) {
      const ns = Math.max(0, speed - PHYS.rollingDecel * dt);
      if (ns <= PHYS.rollEps) {
        b.vx = 0; b.vz = 0;
      } else {
        const f = ns / speed;
        b.vx *= f; b.vz *= f;
      }
    }
    b.wx = b.vz / R;
    b.wz = -b.vx / R;
    b.wy *= Math.exp(-PHYS.spinDecay * dt);
    if (Math.abs(b.wy) < 0.25) b.wy = 0;
  }

  _pocketCheck(b) {
    for (const p of POCKETS) {
      const dx = b.x - p.x, dz = b.z - p.z;
      if (dx * dx + dz * dz < p.r * p.r) {
        this._pot(b, p);
        return true;
      }
    }
    // Safety net: a ball that escaped past the pocket mouths falls into the nearest one.
    if (Math.abs(b.x) > HL + 0.055 || Math.abs(b.z) > HW + 0.058) {
      let best = POCKETS[0], bestD = Infinity;
      for (const p of POCKETS) {
        const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      this._pot(b, best);
      return true;
    }
    return false;
  }

  _pot(b, p) {
    const speed = Math.hypot(b.vx, b.vz);
    b.active = false;
    b.potted = true;
    b.pocketId = p.id;
    b.dropX = b.x; b.dropZ = b.z; b.dropT = 0;
    b.dropVx = b.vx; b.dropVz = b.vz;
    b.vx = 0; b.vz = 0;
    b.wx = 0; b.wy = 0; b.wz = 0;
    this.events.push({ type: 'pocket', id: b.id, pocketId: p.id, x: b.x, z: b.z, speed });
  }

  _cushionCollisions(b) {
    const R = BALL_R;
    for (const c of CUSHIONS) {
      if (c.axis === 'z') {
        if (b.x < c.min || b.x > c.max) continue;
        const sign = Math.sign(c.pos);
        const limit = c.pos - sign * R; // centre limit
        const pen = sign > 0 ? b.z - limit : limit - b.z;
        if (pen <= 0) continue;
        // Contain position first.
        b.z -= sign * pen;
        const vn = b.vx * c.nx + b.vz * c.nz;
        if (vn >= 0) continue;
        this._applyCushionImpulse(b, c.nx, c.nz, PHYS.cushionE, PHYS.muCushion, -vn, 'cushion');
      } else {
        if (b.z < c.min || b.z > c.max) continue;
        const sign = Math.sign(c.pos);
        const limit = c.pos - sign * R;
        const pen = sign > 0 ? b.x - limit : limit - b.x;
        if (pen <= 0) continue;
        b.x -= sign * pen;
        const vn = b.vx * c.nx + b.vz * c.nz;
        if (vn >= 0) continue;
        this._applyCushionImpulse(b, c.nx, c.nz, PHYS.cushionE, PHYS.muCushion, -vn, 'cushion');
      }
    }
  }

  _jawCollision(b, jaw) {
    const R = BALL_R;
    const dx = b.x - jaw.x, dz = b.z - jaw.z;
    const minD = R + JAW_R;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minD * minD || d2 < 1e-12) return;
    const d = Math.sqrt(d2);
    const nx = dx / d, nz = dz / d;
    b.x += nx * (minD - d);
    b.z += nz * (minD - d);
    const vn = b.vx * nx + b.vz * nz;
    if (vn >= 0) return;
    this._applyCushionImpulse(b, nx, nz, PHYS.jawE, PHYS.muJaw, -vn, 'jaw');
  }

  // Impulse response at a cushion / jaw contact.
  _applyCushionImpulse(b, nx, nz, e, mu, inwardSpeed, eventType) {
    const R = BALL_R, m = BALL_M;
    // Contact point on the ball surface (horizontal radial vector, height = centre).
    const rcx = -nx * R, rcz = -nz * R;
    const jn = (1 + e) * m * inwardSpeed; // impulse magnitude along inward normal

    // Tangential slip at the cushion contact, including vertical-axis spin.
    // omega x r has horizontal components (wy*rc.z, -wy*rc.x).
    const tx = -nz, tz = nx;
    const vcx = b.vx + b.wy * rcz;
    const vcz = b.vz - b.wy * rcx;
    const vt = vcx * tx + vcz * tz;

    // Normal impulse through the centre.
    b.vx += (jn * nx) / m;
    b.vz += (jn * nz) / m;

    // Friction impulse: effective tangential mass is m / 3.5.
    let jt = -vt * m / 3.5;
    const cap = mu * jn;
    if (jt > cap) jt = cap;
    else if (jt < -cap) jt = -cap;
    if (jt !== 0) {
      const jtx = jt * tx, jtz = jt * tz;
      b.vx += jtx / m;
      b.vz += jtz / m;
      // Torque is vertical: (rc x Jt)_y = rc.z * Jtx - rc.x * Jtz
      b.wy += (rcz * jtx - rcx * jtz) / I_BALL;
      b.wx += 0; // horizontal spin is untouched by a level rail contact
    }
    this.events.push({
      type: eventType, id: b.id, x: b.x, z: b.z, speed: inwardSpeed,
      nx, nz,
    });
  }

  _pairCollision(a, b, pass) {
    const R = BALL_R, m = BALL_M;
    let dx = b.x - a.x, dz = b.z - a.z;
    let d2 = dx * dx + dz * dz;
    const diam = 2 * R;
    if (d2 >= diam * diam) return false;
    let d = Math.sqrt(d2);
    if (d < 1e-9) { dx = 1; dz = 0; d = 1e-9; }
    const nx = dx / d, nz = dz / d;
    const overlap = diam - d;
    a.x -= nx * overlap * 0.5; a.z -= nz * overlap * 0.5;
    b.x += nx * overlap * 0.5; b.z += nz * overlap * 0.5;

    // Contact radii from centres to contact point.
    const rax = nx * R, raz = nz * R;
    const rbx = -rax, rbz = -raz;

    // Contact-point velocities (3D) for each ball.
    const ca = cross(a.wx, a.wy, a.wz, rax, 0, raz);
    const cb = cross(b.wx, b.wy, b.wz, rbx, 0, rbz);
    const vrx = (a.vx + ca[0]) - (b.vx + cb[0]);
    const vry = ca[1] - cb[1];
    const vrz = (a.vz + ca[2]) - (b.vz + cb[2]);
    const vn = vrx * nx + vrz * nz; // > 0 while approaching (A moves toward B)
    if (vn <= 0) return false;

    const jn = (1 + PHYS.ballE) * vn / (2 / m);
    // Tangential component of relative contact velocity.
    let vtx = vrx - vn * nx, vty = vry, vtz = vrz - vn * nz;
    const vtLen = Math.hypot(vtx, vty, vtz);
    let jtx = 0, jty = 0, jtz = 0;
    if (vtLen > 1e-9) {
      // Effective tangential mass for equal spheres: m / 7.
      const needed = (m / 7) * vtLen;
      const mag = Math.min(needed, PHYS.muBall * jn);
      const s = mag / vtLen;
      jtx = -vtx * s; jty = -vty * s; jtz = -vtz * s;
    }

    // Impulse on A (negative normal direction), opposite on B.
    const JAx = -jn * nx + jtx;
    const JAy = jty;
    const JAz = -jn * nz + jtz;
    a.vx += JAx / m; a.vz += JAz / m;
    b.vx -= JAx / m; b.vz -= JAz / m;

    const ta = cross(rax, 0, raz, JAx, JAy, JAz);
    const tb = cross(rbx, 0, rbz, -JAx, -JAy, -JAz);
    a.wx += ta[0] / I_BALL; a.wy += ta[1] / I_BALL; a.wz += ta[2] / I_BALL;
    b.wx += tb[0] / I_BALL; b.wy += tb[1] / I_BALL; b.wz += tb[2] / I_BALL;

    this.events.push({
      type: 'ball', a: a.id, b: b.id, speed: vn,
      x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5, nx, nz,
    });
    return true;
  }
}

// ---------------------------------------------------------------------------
// Geometry helpers used by the aiming preview and the AI.
// ---------------------------------------------------------------------------

// Find first object hit by a cue-ball centre ray. Returns
// { t, kind:'ball'|'cushion', ball?, x, z, nx, nz } or null.
export function castCueRay(originX, originZ, dirX, dirZ, balls, ignoreId = 0) {
  const R = BALL_R;
  let best = null;
  // Balls: swept circle (radius 2R).
  for (const b of balls) {
    if (!b.active || b.id === ignoreId) continue;
    const ex = b.x - originX, ez = b.z - originZ;
    const proj = ex * dirX + ez * dirZ;
    if (proj <= 0) continue;
    const perp2 = ex * ex + ez * ez - proj * proj;
    const rad = 2 * R;
    if (perp2 > rad * rad) continue;
    const t = proj - Math.sqrt(Math.max(0, rad * rad - perp2));
    if (t < 0) continue;
    if (!best || t < best.t) {
      const gx = originX + dirX * t, gz = originZ + dirZ * t;
      const nx = (b.x - gx) / rad, nz = (b.z - gz) / rad;
      best = { t, kind: 'ball', ball: b, x: gx, z: gz, nx, nz };
    }
  }
  // Cushions: centre travels inside [min+R, max-R] etc.
  const limit = R;
  for (const c of CUSHIONS) {
    if (c.axis === 'z') {
      if (Math.abs(dirZ) < 1e-9) continue;
      const sign = Math.sign(c.pos);
      const boundary = c.pos - sign * limit;
      const t = (boundary - originZ) / dirZ;
      if (t <= 1e-5) continue;
      const hitX = originX + dirX * t;
      if (hitX < c.min || hitX > c.max) continue;
      if (!best || t < best.t) {
        best = { t, kind: 'cushion', x: hitX, z: boundary, nx: c.nx, nz: c.nz };
      }
    } else {
      if (Math.abs(dirX) < 1e-9) continue;
      const sign = Math.sign(c.pos);
      const boundary = c.pos - sign * limit;
      const t = (boundary - originX) / dirX;
      if (t <= 1e-5) continue;
      const hitZ = originZ + dirZ * t;
      if (hitZ < c.min || hitZ > c.max) continue;
      if (!best || t < best.t) {
        best = { t, kind: 'cushion', x: boundary, z: hitZ, nx: c.nx, nz: c.nz };
      }
    }
  }
  return best;
}

// Is the straight path from A to B clear of all active balls except the excluded ids?
export function pathClear(ax, az, bx, bz, balls, exclude = [], clearance = 0.94) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const minD = 2 * BALL_R * clearance;
  for (const b of balls) {
    if (!b.active || exclude.includes(b.id)) continue;
    let t = ((b.x - ax) * dx + (b.z - az) * dz) / len2;
    t = clamp(t, 0, 1);
    const px = ax + dx * t, pz = az + dz * t;
    const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2;
    if (d2 < minD * minD) return false;
  }
  return true;
}

// One cushion bounce preview: returns reflected direction and hit point.
export function previewCushion(dirX, dirZ, nx, nz) {
  const dot = dirX * nx + dirZ * nz;
  let rx = dirX - 2 * dot * nx;
  let rz = dirZ - 2 * dot * nz;
  const l = Math.hypot(rx, rz) || 1;
  return [rx / l, rz / l];
}

export function clampValue(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
