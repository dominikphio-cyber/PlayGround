// Pure 8-ball rules and rack generation, kept free of rendering code so the
// table logic can be exercised in tests and reused by the AI.

import {
  BALL_R, HL, HW, POCKETS, FOOT_SPOT_X, ballType, isOwnGroup,
} from './constants.js';

export const CUE_START = { x: -0.68, z: 0 };

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Standard triangle: 1 at the apex, 8 in the middle of row three and one solid
// plus one stripe on the back corners. `rng` can be supplied for repeatable racks.
export function rackLayout(rng = Math.random) {
  const spacing = 2 * BALL_R + 0.0009;
  const rowDx = spacing * Math.sqrt(3) / 2;

  const slots = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      slots.push({
        x: FOOT_SPOT_X + row * rowDx,
        z: (col - row / 2) * spacing,
        row, col,
      });
    }
  }

  const ids = new Array(15).fill(0);
  ids[0] = 1; // apex
  ids[4] = 8; // centre of the third row

  const solids = shuffle([2, 3, 4, 5, 6, 7], rng);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rng);

  const solidCorner = solids.pop();
  const stripeCorner = stripes.pop();
  if (rng() < 0.5) {
    ids[10] = solidCorner;
    ids[14] = stripeCorner;
  } else {
    ids[10] = stripeCorner;
    ids[14] = solidCorner;
  }

  const rest = shuffle([...solids, ...stripes], rng);
  const openSlots = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].filter((i) => ids[i] === 0);
  openSlots.forEach((slot, i) => { ids[slot] = rest[i]; });

  return slots.map((slot, i) => ({ id: ids[i], x: slot.x, z: slot.z }));
}

export function remainingForGroup(physics, group) {
  if (!group) return 14;
  return physics.balls.filter((b) => b.active && isOwnGroup(b.type, group)).length;
}

export function isOnEight(physics, player, groups) {
  const g = groups[player];
  return !!g && remainingForGroup(physics, g) === 0;
}

export function targetLabel(groups, player) {
  const g = groups[player];
  if (!g) return 'OPEN';
  return g === 'solid' ? 'SOLIDS' : 'STRIPES';
}

/**
 * Evaluate a completed shot.
 *
 * ctx: {
 *   shooter, isBreak, groupAtStart, startedOpen, onEightAtStart, openOnlyEight,
 *   firstHit, potted, railAfterContact
 * }
 */
export function evaluateShot(ctx) {
  const {
    shooter, isBreak, groupAtStart = null, startedOpen = false,
    firstHit = null, potted = [], railAfterContact = false,
  } = ctx;
  const opponent = 1 - shooter;
  const onEightAtStart = !!ctx.onEightAtStart;
  const allowEightFirst = onEightAtStart || (startedOpen && !!ctx.openOnlyEight);

  const scratch = potted.includes(0);
  const eightPotted = potted.includes(8);
  const objectPotted = potted.filter((id) => id !== 0 && id !== 8);

  const result = {
    shooter,
    opponent,
    isBreak,
    foul: false,
    foulReason: '',
    scratch,
    eightPotted,
    respotEight: false,
    assignment: null,
    continueTurn: false,
    over: false,
    winner: null,
    reason: '',
    kitchenOnly: false,
    onEightAtStart,
    objectPotted,
  };

  // --- Break ---------------------------------------------------------------
  if (isBreak) {
    if (eightPotted) result.respotEight = true; // the 8 never decides a break
    if (scratch) {
      result.foul = true;
      result.foulReason = 'Scratched on the break.';
      result.kitchenOnly = true;
    } else if (firstHit === null) {
      result.foul = true;
      result.foulReason = 'Missed the rack.';
    } else if (objectPotted.length === 0 && !eightPotted && !railAfterContact) {
      result.foul = true;
      result.foulReason = 'No rail after contact.';
    }
    result.continueTurn = !result.foul && objectPotted.length > 0;
    return result;
  }

  // --- The 8-ball decides the game ----------------------------------------
  if (eightPotted) {
    result.foul = true;
    if (onEightAtStart && !scratch && firstHit === 8) {
      result.over = true;
      result.winner = shooter;
      result.foul = false;
      result.reason = '8-ball pocketed cleanly.';
      return result;
    }
    result.over = true;
    result.winner = opponent;
    if (scratch) result.foulReason = 'Scratched while potting the 8-ball.';
    else if (!onEightAtStart) result.foulReason = 'The 8-ball went down too early.';
    else if (firstHit !== 8) result.foulReason = 'Illegal first contact on the 8-ball.';
    else result.foulReason = 'Illegal 8-ball finish.';
    result.reason = result.foulReason;
    return result;
  }

  // --- Fouls ---------------------------------------------------------------
  let contactFoul = '';
  if (firstHit === null) {
    contactFoul = 'No ball contacted.';
  } else if (onEightAtStart) {
    if (firstHit !== 8) contactFoul = 'Must hit the 8-ball first.';
  } else if (startedOpen || !groupAtStart) {
    if (firstHit === 8 && !allowEightFirst) contactFoul = 'Cannot hit the 8-ball first on an open table.';
  } else if (!isOwnGroup(ballType(firstHit), groupAtStart)) {
    contactFoul = 'Hit the wrong group first.';
  }

  if (scratch) {
    result.foul = true;
    result.foulReason = 'Cue ball scratched.';
  } else if (contactFoul) {
    result.foul = true;
    result.foulReason = contactFoul;
  } else if (objectPotted.length === 0 && !railAfterContact) {
    result.foul = true;
    result.foulReason = 'No rail after contact.';
  }

  // --- Open table assignment ----------------------------------------------
  if (startedOpen && !result.foul && objectPotted.length > 0) {
    const firstObject = potted.find((id) => id !== 0 && id !== 8);
    const group = ballType(firstObject);
    result.assignment = {
      player: shooter,
      group,
      otherGroup: group === 'solid' ? 'stripe' : 'solid',
    };
  }

  // --- Does the shooter stay at the table? --------------------------------
  if (result.foul) {
    result.continueTurn = false;
  } else if (startedOpen) {
    result.continueTurn = objectPotted.length > 0;
  } else if (groupAtStart) {
    result.continueTurn = objectPotted.some((id) => isOwnGroup(ballType(id), groupAtStart));
  } else {
    result.continueTurn = objectPotted.length > 0;
  }
  return result;
}

// Find a legal spot for a re-spotted ball (used when the 8 drops on the break).
export function findRespotSpot(physics, id, balls, preferX = FOOT_SPOT_X, preferZ = 0) {
  const R = BALL_R;
  const valid = (x, z) => {
    if (Math.abs(x) > HL - R - 0.012 || Math.abs(z) > HW - R - 0.012) return false;
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < p.r + R + 0.02) return false;
    }
    for (const b of balls) {
      if (!b.active || b.id === id) continue;
      if (Math.hypot(x - b.x, z - b.z) < 2 * R + 0.008) return false;
    }
    return true;
  };
  if (valid(preferX, preferZ)) return { x: preferX, z: preferZ };
  for (let ring = 1; ring <= 24; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = preferX + dx * 0.045;
        const z = preferZ + dz * 0.045;
        if (valid(x, z)) return { x, z };
      }
    }
  }
  return { x: preferX, z: preferZ };
}
