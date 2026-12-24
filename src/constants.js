// Shared table geometry, ball data and rule constants.
// Units are metres and seconds. X runs along the long axis, Z across, Y is up.

export const BALL_R = 0.028575; // 57.15 mm diameter
export const BALL_M = 0.17; // kg
export const BED_Y = 0.78;
export const G = 9.81;

export const HL = 1.27; // half length of the playing surface
export const HW = 0.635; // half width of the playing surface

// Pocket mouth geometry (distance from corners / half width of side mouth)
export const CORNER_MOUTH_LONG = 0.092;
export const CORNER_MOUTH_SHORT = 0.084;
export const SIDE_MOUTH = 0.07;

// Pocket centres sit just outside the playing rectangle.
export const POCKETS = [
  { id: 0, kind: 'corner', x: -(HL + 0.018), z: -(HW + 0.018), r: 0.073, holeR: 0.078 },
  { id: 1, kind: 'corner', x: HL + 0.018, z: -(HW + 0.018), r: 0.073, holeR: 0.078 },
  { id: 2, kind: 'corner', x: HL + 0.018, z: HW + 0.018, r: 0.073, holeR: 0.078 },
  { id: 3, kind: 'corner', x: -(HL + 0.018), z: HW + 0.018, r: 0.073, holeR: 0.078 },
  { id: 4, kind: 'side', x: 0, z: HW + 0.024, r: 0.065, holeR: 0.068 },
  { id: 5, kind: 'side', x: 0, z: -(HW + 0.024), r: 0.065, holeR: 0.068 },
];

// Cushion faces. `axis` is the axis along which the face lies.
export const CUSHIONS = [
  // top long rail (z = +HW)
  { id: 0, axis: 'z', pos: HW, min: -(HL - CORNER_MOUTH_LONG), max: -SIDE_MOUTH, nx: 0, nz: -1 },
  { id: 1, axis: 'z', pos: HW, min: SIDE_MOUTH, max: HL - CORNER_MOUTH_LONG, nx: 0, nz: -1 },
  // bottom long rail (z = -HW)
  { id: 2, axis: 'z', pos: -HW, min: -(HL - CORNER_MOUTH_LONG), max: -SIDE_MOUTH, nx: 0, nz: 1 },
  { id: 3, axis: 'z', pos: -HW, min: SIDE_MOUTH, max: HL - CORNER_MOUTH_LONG, nx: 0, nz: 1 },
  // right short rail (x = +HL)
  { id: 4, axis: 'x', pos: HL, min: -(HW - CORNER_MOUTH_SHORT), max: HW - CORNER_MOUTH_SHORT, nx: -1, nz: 0 },
  // left short rail (x = -HL)
  { id: 5, axis: 'x', pos: -HL, min: -(HW - CORNER_MOUTH_SHORT), max: HW - CORNER_MOUTH_SHORT, nx: 1, nz: 0 },
];

// Rounded pocket jaws (small circular bumpers at each cushion end).
export const JAW_R = 0.007;
export const JAWS = [];
for (const sign of [1, -1]) {
  const z = sign * HW;
  for (const x of [-(HL - CORNER_MOUTH_LONG), -SIDE_MOUTH, SIDE_MOUTH, HL - CORNER_MOUTH_LONG]) {
    JAWS.push({ x, z });
  }
}
for (const sign of [1, -1]) {
  const x = sign * HL;
  for (const z of [-(HW - CORNER_MOUTH_SHORT), HW - CORNER_MOUTH_SHORT]) {
    JAWS.push({ x, z });
  }
}

export const BALL_COLORS = {
  1: '#f5c400',
  2: '#1c56c9',
  3: '#d5232d',
  4: '#6d2fa5',
  5: '#f27b17',
  6: '#198b4d',
  7: '#8e1d2c',
  8: '#18181a',
  9: '#f5c400',
  10: '#1c56c9',
  11: '#d5232d',
  12: '#6d2fa5',
  13: '#f27b17',
  14: '#198b4d',
  15: '#8e1d2c',
};

export const CUE_COLOR = '#f6f1e4';

export function ballType(id) {
  if (id === 0) return 'cue';
  if (id === 8) return 'eight';
  if (id < 8) return 'solid';
  return 'stripe';
}

export function isOwnGroup(type, group) {
  return (type === 'solid' && group === 'solid') || (type === 'stripe' && group === 'stripe');
}

export function powerToSpeed(power) {
  const p = Math.max(0, Math.min(1, power));
  return 0.55 + 10.65 * Math.pow(p, 1.25);
}

export function speedToPower(speed) {
  const s = Math.max(0.56, Math.min(11.2, speed));
  return Math.pow((s - 0.55) / 10.65, 1 / 1.25);
}

export const POWER_CHARGE_TIME = 1.05; // seconds from 0 to full power

export const HEAD_STRING_X = -HL / 2; // kitchen boundary (x <= this)
export const FOOT_SPOT_X = HL / 2;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
