// Midnight Eight — scene, game loop, 8-ball rules integration and UI.

import '@fontsource/bebas-neue/latin-400.css';
import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-700.css';
import './style.css';

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import {
  BED_Y, BALL_R, HL, HW, BALL_COLORS, POWER_CHARGE_TIME,
  powerToSpeed, clamp, ballType, HEAD_STRING_X, FOOT_SPOT_X,
} from './constants.js';
import { PoolPhysics } from './physics.js';
import { buildTable, buildRoom } from './table.js';
import { BallView } from './balls.js';
import { BlockyAvatar } from './character.js';
import { AimGuide, PlacementHelper, StrikeCue } from './guide.js';
import { AudioEngine } from './audio.js';
import {
  targetIdsFor, planAIShot, chooseAIPlacement, assistAim, validPlayerPlacement,
} from './shots.js';
import {
  rackLayout, CUE_START, evaluateShot, remainingForGroup, isOnEight,
  findRespotSpot,
} from './rules.js';

const $ = (id) => document.getElementById(id);
const STEP = 1 / 480; // fixed physics tick

// ---------------------------------------------------------------------------
// DOM references and tiny UI helpers
// ---------------------------------------------------------------------------
const canvas = $('scene');
const loader = $('loader');
const loaderSub = document.querySelector('.loader-sub');
const soundBtn = $('soundBtn');
const viewBtn = $('viewBtn');
const viewLabel = $('viewLabel');
const helpBtn = $('helpBtn');
const turnPill = $('turnPill');
const turnGroup = $('turnGroup');
const turnTitle = $('turnTitle');
const turnSub = $('turnSub');
const cardEls = [$('card0'), $('card1')];
const statusEls = [$('p0status'), $('p1status')];
const groupEls = [$('p0group'), $('p1group')];
const ballsEls = [$('p0balls'), $('p1balls')];
const hintBar = $('hintBar');
const hintText = $('hintText');
const toastEl = $('toast');
const dock = $('dock');
const spinPad = $('spinPad');
const spinDot = $('spinDot');
const spinDesc = $('spinDesc');
const shootBtn = $('shootBtn');
const shootLabel = $('shootLabel');
const shootSub = $('shootSub');
const powerPct = $('powerPct');
const powerFill = $('powerFill');
const powerHint = $('powerHint');
const assistBtn = $('assistBtn');
const resultModal = $('resultModal');
const resultCard = resultModal.querySelector('.result-card');
const resultEyebrow = $('resultEyebrow');
const resultTitle = $('resultTitle');
const resultReason = $('resultReason');
const resultBalls = $('resultBalls');
const statShots = $('statShots');
const statPots = $('statPots');
const statFouls = $('statFouls');
const rematchBtn = $('rematchBtn');
const helpModal = $('helpModal');
const helpClose = $('helpClose');
const helpGotIt = $('helpGotIt');

let toastTimer = 0;
function showToast(text, kind = '', ms = 1600) {
  window.clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastEl.className = `toast is-visible ${kind}`.trim();
  if (ms > 0) toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), ms);
}
function hideToast() {
  window.clearTimeout(toastTimer);
  toastEl.classList.remove('is-visible');
}
function nudge(el) {
  if (!el) return;
  el.classList.remove('is-nudge');
  // Restart the CSS animation.
  void el.offsetWidth;
  el.classList.add('is-nudge');
  window.setTimeout(() => el.classList.remove('is-nudge'), 380);
}
function isModalOpen() {
  return !helpModal.classList.contains('hidden') || !resultModal.classList.contains('hidden');
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------
async function boot() {
  // Make sure the display fonts are ready before canvas textures bake their labels.
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1800))]);
  } catch { /* fonts fall back gracefully */ }

  // ---------------------------------------------------------------- renderer
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040a08');
  scene.fog = new THREE.FogExp2('#040a08', 0.028);

  // Image-based lighting for the lacquered wood, clear-coated balls and brass.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  envScene.traverse?.((o) => {
    if (o.isMesh) {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
      else o.material?.dispose?.();
    }
  });

  const camera = new THREE.PerspectiveCamera(34, 1, 0.08, 70);
  const ro = new RoomEnvironment(); // placeholder avoided below
  ro.dispose?.();

  // ------------------------------------------------------------- world build
  const { group: tableGroup } = buildTable(scene);
  tableGroup.updateMatrixWorld(true);
  const room = buildRoom(scene, renderer);
  const overheadOccluders = [];
  room.traverse((o) => { if (o.userData.overheadOccluder) overheadOccluders.push(o); });

  // One soft-shadowing key pendant keeps the table crisp without tripling shadow passes.
  const pendantSpots = [];
  room.traverse((o) => {
    if (o.isSpotLight) pendantSpots.push(o);
  });
  for (const s of pendantSpots) {
    const centered = s.parent && Math.abs(s.parent.position.x) < 0.05;
    if (!centered) continue;
    s.castShadow = true;
    s.shadow.mapSize.set(1536, 1536);
    s.shadow.camera.near = 0.35;
    s.shadow.camera.far = 5.2;
    s.shadow.bias = -0.00035;
    s.shadow.normalBias = 0.018;
    s.shadow.radius = 3.2;
  }

  // -------------------------------------------------------------- game actors
  const physics = new PoolPhysics();
  const rack = rackLayout();
  physics.addBall(0, CUE_START.x, CUE_START.z);
  for (const b of rack) physics.addBall(b.id, b.x, b.z);

  const ballView = new BallView(scene);
  const guide = new AimGuide(scene);
  const placement = new PlacementHelper(scene);
  const cueStick = new StrikeCue(scene);
  const audio = new AudioEngine();

  const human = new BlockyAvatar(scene, {
    id: 0, x: -1.72, z: 0.38, rotY: Math.PI * 0.56, phase: 0.5,
    skin: '#f5c22d', torso: '#1b6fd6', legs: '#2f9e44', shoes: '#25272b',
    badge: '8', label: 'YOU', accent: '#ffd24a', rimColor: '#ffe0b0',
  });
  const rival = new BlockyAvatar(scene, {
    id: 1, x: 1.85, z: -1.05, rotY: -1.05, phase: 2.2,
    skin: '#f1c12c', torso: '#6a3fa0', legs: '#2c7a4b', shoes: '#1d1e22',
    hair: true, badge: 'R', label: 'RIVAL', accent: '#ff9778', rimColor: '#ffd2c0',
  });

  // ------------------------------------------------------------------- state
  const game = {
    state: 'aim', // aim | charge | placing | aiThink | aiCharge | sim | over
    turn: 0,
    groups: [null, null],
    isBreak: true,
    aimAngle: 0,
    power: 0,
    targetPower: 0,
    side: 0,
    follow: 0,
    chargeSource: null,
    chargePointerId: null,
    chargeStartMs: 0,
    chargeMaxed: false,
    shot: null,
    simTime: 0,
    simAcc: 0,
    aiTimer: 0,
    aiDelay: 1,
    aiChargeDuration: 1,
    aiPlan: null,
    aiPlaced: false,
    ballInHand: false,
    kitchenOnly: false,
    cursorPlace: null,
    defaultPlace: null,
    pendingResult: null,
    modalDelay: 0,
    resultShown: false,
    over: false,
    winner: null,
    humanPotted: [],
  };
  const stats = [
    { shots: 0, pots: 0, fouls: 0 },
    { shots: 0, pots: 0, fouls: 0 },
  ];
  let worldTime = 0;
  let coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const keys = new Set();

  // ------------------------------------------------------------------- camera
  const view = {
    mode: 'angle',
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    fov: 34,
    shake: 0,
    initialised: false,
  };
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const pointerWorld = new THREE.Vector3();
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(BED_Y + BALL_R));

  function computeCameraPose() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = clamp(w / h, 0.3, 4);
    const narrow = aspect < 0.82;
    if (view.mode === 'overhead') {
      const fov = 36;
      const tv = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const target = new THREE.Vector3(0.02, 0.74, 0.02);
      const dist = Math.max(1.76 / (tv * aspect), 1.5 / tv, 4.7);
      const dir = new THREE.Vector3(0, 1, 0.19).normalize();
      return { pos: target.clone().addScaledVector(dir, dist), target, fov };
    }
    const fov = narrow ? 38 : 34;
    const tv = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const target = narrow ? new THREE.Vector3(0, 0.72, 0.02) : new THREE.Vector3(0.05, 0.76, 0.04);
    const dir = new THREE.Vector3(-0.56, 0.42, 0.715).normalize();
    const dist = Math.max(4.45, 1.78 / (tv * aspect), 1.22 / tv);
    return { pos: target.clone().addScaledVector(dir, dist), target, fov };
  }

  function updateCamera(dt, immediate = false) {
    const pose = computeCameraPose();
    if (immediate || !view.initialised) {
      view.pos.copy(pose.pos);
      view.target.copy(pose.target);
      view.fov = pose.fov;
      view.initialised = true;
    } else {
      const k = 1 - Math.exp(-4.6 * dt);
      view.pos.lerp(pose.pos, k);
      view.target.lerp(pose.target, k);
      view.fov += (pose.fov - view.fov) * (1 - Math.exp(-5 * dt));
    }
    camera.position.copy(view.pos);
    camera.lookAt(view.target);
    if (view.shake > 0.0002) {
      camera.position.x += (Math.random() * 2 - 1) * view.shake;
      camera.position.y += (Math.random() * 2 - 1) * view.shake * 0.6;
      camera.position.z += (Math.random() * 2 - 1) * view.shake;
    }
    if (Math.abs(camera.fov - view.fov) > 0.001) {
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
    }
  }

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, w < 720 ? 1.6 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? coarsePointer;
  }
  resize();
  updateCamera(0, true);
  window.addEventListener('resize', resize);

  // -------------------------------------------------------------- HUD helpers
  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  function statusText(p, isTurn) {
    if (game.over) return game.winner === p ? 'WINNER' : 'RUNNER-UP';
    if (!isTurn) return 'WAITING';
    if (p === 0) {
      if (game.state === 'placing') return 'BALL IN HAND';
      if (game.state === 'charge') return 'LINING UP';
      if (game.state === 'sim') return 'SHOOTING';
      return 'AT THE TABLE';
    }
    if (game.state === 'aiThink') return 'THINKING…';
    if (game.state === 'aiCharge') return 'LINING UP';
    if (game.state === 'sim') return 'SHOOTING';
    return 'AT THE TABLE';
  }

  function refreshBallsRow(el, p) {
    const group = game.groups[p];
    const frag = document.createDocumentFragment();
    if (!group) {
      const note = document.createElement('span');
      note.className = 'open-note';
      note.textContent = 'OPEN TABLE';
      frag.appendChild(note);
      el.replaceChildren(frag);
      return;
    }
    const ids = group === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
    const remaining = ids.filter((id) => physics.getBall(id).active);
    if (remaining.length === 0) {
      const eight = physics.getBall(8);
      const dot = document.createElement('span');
      dot.className = 'ball-dot eight' + (!eight.active ? ' potted' : ' on-eight');
      dot.textContent = '8';
      frag.appendChild(dot);
    } else {
      for (const id of ids) {
        const b = physics.getBall(id);
        const dot = document.createElement('span');
        dot.className = 'ball-dot' + (ballType(id) === 'stripe' ? ' stripe' : '') + (b.active ? '' : ' potted');
        dot.style.setProperty('--bc', BALL_COLORS[id]);
        dot.textContent = String(id);
        frag.appendChild(dot);
      }
    }
    el.replaceChildren(frag);
  }

  function refreshHint() {
    const s = game.state;
    let cls = 'hint-bar';
    let text = '';
    if (s === 'placing') {
      cls += ' is-place';
      text = game.kitchenOnly
        ? 'BALL IN HAND · TAP A SPOT BEHIND THE GOLD HEAD STRING'
        : 'BALL IN HAND · TAP OR CLICK ANY OPEN SPOT ON THE TABLE';
    } else if (s === 'charge') {
      cls += ' is-live';
      text = `RELEASE TO STRIKE · ${Math.round(game.power * 100)}% POWER`;
    } else if (s === 'aim') {
      text = coarsePointer
        ? 'DRAG ON THE TABLE TO AIM · HOLD SHOOT TO CHARGE'
        : 'MOVE TO AIM · HOLD SPACE OR SHOOT TO CHARGE';
    } else if (s === 'aiThink') {
      cls += ' is-ai';
      text = 'RIVAL IS LINING UP THE SHOT…';
    } else if (s === 'aiCharge') {
      cls += ' is-ai';
      text = 'RIVAL IS CHARGING THE CUE…';
    } else if (s === 'sim') {
      cls += ' is-live';
      text = 'BALLS IN MOTION…';
    } else if (s === 'over') {
      cls += ' is-ai';
      text = 'GAME OVER · REMATCH TO RACK AGAIN';
    }
    if (hintBar.className !== cls) hintBar.className = cls;
    setText(hintText, text);
  }

  function refreshLiveHud() {
    const s = game.state;
    const p = clamp(s === 'placing' || s === 'aiThink' || s === 'over' ? 0 : game.power, 0, 1);
    const pct = Math.round(p * 100);
    setText(powerPct, `${pct}%`);
    powerFill.style.width = `${(p * 100).toFixed(1)}%`;
    powerFill.classList.toggle('is-max', s === 'charge' && p >= 0.995);

    const humanCanShoot = game.turn === 0 && s === 'aim' && !game.over;
    shootBtn.classList.toggle('is-disabled', !(game.turn === 0 && (s === 'aim' || s === 'charge') && !game.over));
    shootBtn.classList.toggle('is-charging', s === 'charge');
    assistBtn.classList.toggle('is-disabled', !humanCanShoot);
    dock.classList.toggle('is-waiting', !(game.turn === 0 && (s === 'aim' || s === 'charge' || s === 'placing') && !game.over));

    let label = 'GAME OVER', sub = 'hit rematch';
    if (s === 'charge') { label = 'RELEASE TO SHOOT'; sub = 'let go to strike'; }
    else if (s === 'aim') { label = 'HOLD TO SHOOT'; sub = 'release to strike'; }
    else if (s === 'placing') { label = 'PLACE CUE BALL'; sub = 'tap the table first'; }
    else if (s === 'aiThink') { label = 'RIVAL THINKING'; sub = 'wait for your turn'; }
    else if (s === 'aiCharge') { label = 'RIVAL SHOOTING'; sub = 'wait for your turn'; }
    else if (s === 'sim') { label = 'BALLS ROLLING'; sub = 'hold tight'; }
    setText(shootLabel, label);
    setText(shootSub, sub);

    let ph = 'Rival at the table';
    if (s === 'charge' || s === 'aiCharge') {
      ph = p < 0.35 ? 'Soft touch' : p < 0.68 ? 'Medium pace' : p < 0.92 ? 'Firm stroke' : 'Full power!';
    } else if (s === 'aim') {
      ph = game.isBreak ? 'Hold to charge, release to break' : 'Hold to charge, release to strike';
    } else if (s === 'placing') {
      ph = game.kitchenOnly ? 'Behind the gold head string' : 'Pick any open spot';
    } else if (s === 'over') {
      ph = 'Rematch to rack again';
    }
    setText(powerHint, ph);
    refreshHint();
  }

  function refreshHud() {
    const active = game.turn;
    for (let p = 0; p < 2; p++) {
      const isTurn = active === p;
      cardEls[p].classList.toggle('is-active', isTurn);
      setText(statusEls[p], statusText(p, isTurn));
      const group = game.groups[p];
      const tag = groupEls[p];
      if (!group) {
        tag.textContent = 'OPEN';
        tag.className = 'group-tag';
      } else if (isOnEight(physics, p, game.groups)) {
        tag.textContent = '8-BALL';
        tag.className = 'group-tag tag-eight';
      } else if (group === 'solid') {
        tag.textContent = 'SOLIDS';
        tag.className = 'group-tag tag-solid';
      } else {
        tag.textContent = 'STRIPES';
        tag.className = 'group-tag tag-stripe';
      }
      refreshBallsRow(ballsEls[p], p);
    }

    // Turn pill
    turnPill.dataset.player = String(active);
    const g = game.groups[active];
    let gClass = 'g-open', gText = '?', gColor = null;
    if (g && isOnEight(physics, active, game.groups)) {
      gClass = 'g-eight'; gText = '8';
    } else if (g === 'solid') {
      gClass = 'g-solid'; gText = 'SOL';
    } else if (g === 'stripe') {
      gClass = 'g-stripe'; gText = 'STR';
      const rep = physics.balls.find((b) => b.active && b.type === 'stripe');
      gColor = rep ? BALL_COLORS[rep.id] : '#f5c400';
    }
    turnGroup.className = `turn-group ${gClass}`;
    if (gColor) turnGroup.style.setProperty('--gcolor', gColor);
    else turnGroup.style.removeProperty('--gcolor');
    turnGroup.textContent = gText;

    let title;
    if (game.over) title = game.winner === 0 ? 'YOU WIN' : 'RIVAL WINS';
    else if (active === 0) {
      if (game.state === 'placing') title = 'BALL IN HAND';
      else if (game.state === 'sim') title = 'IN PLAY';
      else title = 'YOUR TURN';
    } else if (game.state === 'sim' || game.state === 'aiCharge') title = 'RIVAL SHOOTING';
    else title = "RIVAL'S TURN";
    setText(turnTitle, title);

    let sub;
    if (game.over) sub = game.winner === 0 ? 'WELL PLAYED' : 'BETTER LUCK NEXT RACK';
    else if (g && isOnEight(physics, active, game.groups)) sub = 'ON THE 8-BALL';
    else if (g === 'solid') sub = game.state === 'sim' ? 'SOLIDS · IN PLAY' : 'SOLIDS';
    else if (g === 'stripe') sub = game.state === 'sim' ? 'STRIPES · IN PLAY' : 'STRIPES';
    else sub = game.isBreak ? 'BREAK · TABLE OPEN' : 'OPEN TABLE';
    setText(turnSub, sub);

    refreshLiveHud();
  }

  const spinBall = spinPad.querySelector('.spin-ball');
  function setSpin(side, follow) {
    let x = clamp(side, -1, 1), y = clamp(follow, -1, 1);
    const len = Math.hypot(x, y);
    if (len > 0.94) { x *= 0.94 / len; y *= 0.94 / len; }
    game.side = x; game.follow = y;
    refreshSpinUI();
  }
  function refreshSpinUI() {
    const rect = spinBall.getBoundingClientRect();
    const radius = Math.max(8, rect.width / 2 - 8);
    spinDot.style.transform = `translate(${(game.side * radius).toFixed(1)}px, ${(-game.follow * radius).toFixed(1)}px)`;
    const v = game.follow > 0.18 ? 'FOLLOW' : game.follow < -0.18 ? 'DRAW' : 'STUN';
    const h = game.side > 0.18 ? 'RIGHT' : game.side < -0.18 ? 'LEFT' : 'CENTER';
    setText(spinDesc, `${v} · ${h}`);
    spinPad.setAttribute('aria-valuenow', game.follow.toFixed(2));
    spinPad.setAttribute('aria-valuetext', `${v.toLowerCase()}, ${h.toLowerCase()}`);
  }

  // ------------------------------------------------------------ board resets
  function clearCueForPlacement() {
    const cue = physics.getBall(0);
    cue.active = false;
    cue.potted = false;
    cue.pocketId = -1;
    cue.vx = 0; cue.vz = 0; cue.wx = 0; cue.wy = 0; cue.wz = 0;
    physics.eventsOut();
  }

  function resetGame() {
    // Clear any pending timers / modals.
    game.resultShown = false;
    game.pendingResult = null;
    game.modalDelay = 0;
    resultModal.classList.add('hidden');
    helpModal.classList.add('hidden');
    hideToast();
    cancelCharge();

    // Re-rack every ball.
    const fresh = rackLayout();
    for (let id = 0; id <= 15; id++) physics.removeBall(id);
    physics.placeBall(0, CUE_START.x, CUE_START.z);
    for (const b of fresh) physics.placeBall(b.id, b.x, b.z);
    physics.eventsOut();
    ballView.clearDrops();
    const yaws = [0.6, 1.1, 2.4, 0.2, 3.1, 4.4, 0.9, 2.0, 5.1, 3.7, 1.8, 0.5, 2.9, 4.9, 1.3, 0.3];
    for (let id = 0; id <= 15; id++) ballView.resetPose(id, yaws[id]);
    game.over = false;
    game.winner = null;
    game.groups = [null, null];
    game.isBreak = true;
    game.turn = 0;
    game.power = 0; game.targetPower = 0;
    game.side = 0; game.follow = 0;
    game.ballInHand = false; game.kitchenOnly = false;
    game.aiPlan = null; game.aiTimer = 0; game.aiPlaced = false;
    game.shot = null; game.simTime = 0; game.simAcc = 0;
    game.cursorPlace = null; game.defaultPlace = null;
    game.humanPotted.length = 0;
    stats[0] = { shots: 0, pots: 0, fouls: 0 };
    stats[1] = { shots: 0, pots: 0, fouls: 0 };
    keys.clear();

    human.celebrateTimer = 0; human.sadTimer = 0;
    rival.celebrateTimer = 0; rival.sadTimer = 0;
    placement.hide();
    guide.hide();
    canvas.classList.remove('is-placing');
    shootBtn.classList.remove('is-charging');

    const cue = physics.getBall(0), apex = physics.getBall(1);
    game.aimAngle = Math.atan2(apex.z - cue.z, apex.x - cue.x);
    game.state = 'aim';
    refreshSpinUI();
    refreshHud();
  }

  // ---------------------------------------------------------- aiming / placing
  function pointerToWorld(clientX, clientY) {
    if (!pointerToWorld.rect) pointerToWorld.rect = 1;
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    return raycaster.ray.intersectPlane(aimPlane, pointerWorld);
  }

  function pointerOnTable(point) {
    return Math.abs(point.x) <= HL + 0.03 && Math.abs(point.z) <= HW + 0.03;
  }

  function updateAimFromWorld(point) {
    const cue = physics.getBall(0);
    if (!cue || !cue.active) return;
    const dx = point.x - cue.x, dz = point.z - cue.z;
    if (dx * dx + dz * dz < 0.03 * 0.03) return;
    if (dx * dx + dz * dz > 36) return;
    game.aimAngle = Math.atan2(dz, dx);
  }

  function clampPlacementPoint(point) {
    const edge = 0.045;
    return {
      x: clamp(point.x, -HL + edge, HL - edge),
      z: clamp(point.z, -HW + edge, HW - edge),
    };
  }

  function findDefaultPlacement(kitchenOnly) {
    const R = BALL_R;
    const xMin = -HL + R + 0.07;
    const xMax = (kitchenOnly ? HEAD_STRING_X - R - 0.03 : HL - R - 0.07);
    const zs = [0, 0.14, -0.14, 0.28, -0.28, 0.42, -0.42, 0.52, -0.52];
    for (const z of zs) {
      for (let x = xMax; x >= xMin; x -= 0.06) {
        if (validPlayerPlacement(physics, x, z, kitchenOnly)) return { x, z };
      }
    }
    for (let i = 0; i < 400; i++) {
      const x = xMin + Math.random() * (xMax - xMin);
      const z = (Math.random() * 2 - 1) * (HW - R - 0.06);
      if (validPlayerPlacement(physics, x, z, kitchenOnly)) return { x, z };
    }
    return { x: kitchenOnly ? -0.8 : -0.4, z: 0 };
  }

  let lastDenyAt = 0;
  function denyPlacement(message) {
    const now = performance.now();
    if (now - lastDenyAt < 1100) return;
    lastDenyAt = now;
    audio.uiClick();
    showToast(message, 'is-foul', 1000);
  }

  function tryPlaceCueAt(x, z) {
    if (game.state !== 'placing') return;
    if (!validPlayerPlacement(physics, x, z, game.kitchenOnly)) {
      denyPlacement(game.kitchenOnly ? 'BEHIND THE GOLD LINE' : 'NOT A LEGAL SPOT');
      return;
    }
    physics.placeBall(0, x, z);
    physics.eventsOut();
    ballView.resetPose(0, 0.4);
    game.ballInHand = false;
    game.kitchenOnly = false;
    game.cursorPlace = null;
    game.defaultPlace = null;
    placement.hide();
    canvas.classList.remove('is-placing');
    audio.uiClick();
    enterHumanAim();
  }

  function enterHumanAim() {
    game.state = 'aim';
    game.power = 0;
    game.cursorPlace = null;
    game.defaultPlace = null;
    game.ballInHand = false;
    game.kitchenOnly = false;
    placement.hide();
    canvas.classList.remove('is-placing');
    const cue = physics.getBall(0);
    if (cue && cue.active) {
      const targets = targetIdsFor(physics, game.groups, 0, game.isBreak);
      let near = null, nearD = Infinity;
      for (const id of targets) {
        const b = physics.getBall(id);
        if (!b || !b.active) continue;
        const d = Math.hypot(b.x - cue.x, b.z - cue.z);
        if (d < nearD) { nearD = d; near = b; }
      }
      if (near) game.aimAngle = Math.atan2(near.z - cue.z, near.x - cue.x);
    }
    refreshHud();
  }

  function enterHumanPlacement() {
    game.state = 'placing';
    game.power = 0;
    game.ballInHand = true;
    clearCueForPlacement();
    const spot = findDefaultPlacement(game.kitchenOnly);
    game.defaultPlace = { ...spot, valid: true };
    game.cursorPlace = null;
    canvas.classList.add('is-placing');
    guide.hide();
    placement.update(spot.x, spot.z, true, game.kitchenOnly, worldTime);
    refreshHud();
  }

  // ------------------------------------------------------------- shot charging
  function currentChargePower() {
    if (game.state !== 'charge') return 0;
    const t = (performance.now() - game.chargeStartMs) / 1000;
    return clamp(t / POWER_CHARGE_TIME, 0.06, 1);
  }

  function beginCharge(source, pointerId = null) {
    if (game.state !== 'aim' || game.turn !== 0 || game.over || isModalOpen()) {
      nudge(shootBtn);
      return false;
    }
    audio.unlock();
    game.state = 'charge';
    game.chargeSource = source;
    game.chargePointerId = pointerId;
    game.chargeStartMs = performance.now();
    game.chargeMaxed = false;
    game.power = 0.06;
    game.cursorPlace = null;
    shootBtn.classList.add('is-charging');
    refreshHud();
    return true;
  }

  function cancelCharge() {
    if (game.state !== 'charge') return;
    game.state = 'aim';
    game.power = 0;
    game.chargeSource = null;
    game.chargePointerId = null;
    shootBtn.classList.remove('is-charging');
    refreshHud();
  }

  function releaseCharge() {
    if (game.state !== 'charge') return;
    const power = currentChargePower();
    game.chargeSource = null;
    game.chargePointerId = null;
    shootBtn.classList.remove('is-charging');
    audio.unlock();
    beginShot({ player: 0, angle: game.aimAngle, power, side: game.side, follow: game.follow });
  }

  // ------------------------------------------------------------------ shooting
  function beginShot({ player, angle, power, side, follow }) {
    const cue = physics.getBall(0);
    if (!cue || !cue.active) return;
    const groupAtStart = game.groups[player];
    const startedOpen = !groupAtStart;
    const onEightAtStart = !startedOpen && remainingForGroup(physics, groupAtStart) === 0;
    const openOnlyEight = startedOpen
      && !physics.balls.some((b) => b.active && b.id !== 0 && b.id !== 8);

    game.shot = {
      shooter: player,
      isBreak: game.isBreak,
      groupAtStart,
      startedOpen,
      onEightAtStart,
      openOnlyEight,
      firstHit: null,
      potted: [],
      railAfterContact: false,
    };
    game.state = 'sim';
    game.simTime = 0;
    game.simAcc = 0;
    game.power = 0;
    game.targetPower = 0;
    game.aiPlan = null;
    game.chargeSource = null;
    game.chargePointerId = null;
    game.cursorPlace = null;
    game.defaultPlace = null;
    stats[player].shots++;

    physics.cueStrike(cue, Math.cos(angle), Math.sin(angle), powerToSpeed(power), clamp(side, -1, 1), clamp(follow, -1, 1));
    physics.eventsOut();
    if (player === 0) human.triggerStrike();
    else rival.triggerStrike();
    guide.hide();
    placement.hide();
    canvas.classList.remove('is-placing');
    shootBtn.classList.remove('is-charging');
    audio.cueStrike(power);
    refreshHud();
  }

  function handleEvents(events) {
    const shot = game.shot;
    if (!shot) return;
    for (const e of events) {
      if (e.type === 'ball') {
        audio.ballClick(e.speed);
        if (shot.firstHit === null && (e.a === 0 || e.b === 0)) {
          shot.firstHit = e.a === 0 ? e.b : e.a;
        }
        if (e.speed > 1.0) view.shake = Math.max(view.shake, clamp((e.speed - 1.0) * 0.0017, 0, 0.017));
      } else if (e.type === 'cushion' || e.type === 'jaw') {
        audio.cushion(e.speed, e.type === 'jaw');
        if (shot.firstHit !== null) shot.railAfterContact = true;
        if (e.speed > 1.6) view.shake = Math.max(view.shake, clamp((e.speed - 1.6) * 0.00055, 0, 0.005));
      } else if (e.type === 'pocket') {
        audio.pocket();
        shot.potted.push(e.id);
        if (e.id !== 0) stats[shot.shooter].pots++;
        if (e.id === 8) view.shake = Math.max(view.shake, 0.006);
        if (shot.shooter === 0 && e.id !== 0) game.humanPotted.push(e.id);
      }
    }
  }

  function stepSimulation(dt) {
    if (!game.shot) return;
    game.simTime += dt;
    game.simAcc += dt;
    let guard = 0;
    while (game.simAcc >= STEP && guard < 64) {
      game.simAcc -= STEP;
      guard++;
      const evs = physics.step(STEP);
      if (evs.length) handleEvents(evs);
      physics.eventsOut();
    }
    const finished = (game.simTime > 0.42 && physics.allStopped()) || game.simTime > 18;
    if (finished) {
      if (game.simTime > 18) physics.settle();
      game.simAcc = 0;
      finishShot();
    }
  }

  // -------------------------------------------------------------- shot scoring
  function foulLabel(result) {
    if (result.kitchenOnly) return 'FOUL · BREAK SCRATCH';
    if (result.scratch) return 'FOUL · SCRATCH';
    const r = result.foulReason;
    if (/wrong group/i.test(r)) return 'FOUL · WRONG GROUP FIRST';
    if (/8-ball first/i.test(r)) return 'FOUL · HIT THE 8 FIRST';
    if (/Must hit the 8/i.test(r)) return 'FOUL · MUST HIT THE 8';
    if (/rail/i.test(r)) return 'FOUL · NO RAIL CONTACT';
    if (/No ball/i.test(r)) return 'FOUL · NO CONTACT';
    if (/Missed the rack/i.test(r)) return 'FOUL · MISSED THE RACK';
    return 'FOUL';
  }

  function announceResult(result, shot) {
    const humanShot = shot.shooter === 0;
    if (result.over) return;
    if (result.foul) {
      if (humanShot) {
        showToast(foulLabel(result), 'is-foul', 2000);
      } else if (result.kitchenOnly) {
        showToast('RIVAL BREAK SCRATCH · KITCHEN', 'is-good', 2000);
      } else {
        showToast('RIVAL FOUL · YOU HAVE BALL IN HAND', 'is-good', 2200);
      }
      return;
    }
    if (result.assignment) {
      const who = result.assignment.player === 0 ? 'YOU ARE' : 'RIVAL IS';
      const grp = result.assignment.group === 'solid' ? 'SOLIDS' : 'STRIPES';
      showToast(`${who} ${grp}`, result.assignment.player === 0 ? 'is-good' : 'is-ai', 2000);
      return;
    }
    if (result.continueTurn) {
      if (shot.isBreak) {
        showToast(result.objectPotted.length > 1 ? 'BREAK · MULTIPLE POTS' : 'BREAK POT · STAYING UP', humanShot ? 'is-good' : 'is-ai', 1800);
      } else if (humanShot) {
        showToast(result.objectPotted.length > 1 ? 'DOUBLE POT!' : 'NICE POT!', 'is-good', 1500);
      } else {
        showToast('RIVAL POTS · SHOOTS AGAIN', 'is-ai', 1400);
      }
    }
  }

  function finishShot() {
    const shot = game.shot;
    game.shot = null;
    if (!shot) return;
    const result = evaluateShot(shot);

    if (result.assignment) {
      game.groups[result.assignment.player] = result.assignment.group;
      game.groups[1 - result.assignment.player] = result.assignment.otherGroup;
    }
    if (result.respotEight) {
      const spot = findRespotSpot(physics, 8, physics.balls, FOOT_SPOT_X, 0);
      physics.placeBall(8, spot.x, spot.z);
      physics.eventsOut();
      ballView.resetPose(8, 0.9);
    }
    if (result.foul) stats[shot.shooter].fouls++;
    game.isBreak = false;
    game.power = 0;
    game.targetPower = 0;

    if (result.over) {
      finishGame(result);
      return;
    }

    announceResult(result, shot);
    const next = result.continueTurn ? shot.shooter : 1 - shot.shooter;
    game.turn = next;
    game.ballInHand = result.foul;
    game.kitchenOnly = result.foul && result.kitchenOnly;

    if (next === 0) {
      if (game.ballInHand) enterHumanPlacement();
      else enterHumanAim();
    } else {
      game.state = 'aiThink';
      game.aiTimer = 0;
      game.aiDelay = 0.85 + Math.random() * 0.6;
      game.aiPlan = null;
      game.aiPlaced = !game.ballInHand;
      guide.hide();
      placement.hide();
      canvas.classList.remove('is-placing');
      refreshHud();
    }
  }

  function describeResult(result) {
    const who = result.shooter === 0 ? 'You' : 'The rival';
    switch (result.reason) {
      case '8-ball pocketed cleanly.': return `${who} sank the 8-ball cleanly.`;
      case 'Scratched while potting the 8-ball.': return `${who} scratched on the 8-ball.`;
      case 'The 8-ball went down too early.': return `${who} pocketed the 8-ball too early.`;
      case 'Illegal first contact on the 8-ball.': return `${who} hit the wrong ball first on the 8-ball.`;
      case 'Illegal 8-ball finish.': return `${who} finished the frame illegally.`;
      default: return result.reason || `${who} finished the frame.`;
    }
  }

  function showResultModal(result) {
    game.resultShown = true;
    const win = result.winner === 0;
    resultCard.classList.toggle('is-lose', !win);
    resultEyebrow.textContent = win ? 'VICTORY' : 'DEFEAT';
    resultTitle.textContent = win ? 'YOU WIN' : 'RIVAL WINS';
    resultReason.textContent = describeResult(result);
    statShots.textContent = String(stats[0].shots);
    statPots.textContent = String(stats[0].pots);
    statFouls.textContent = String(stats[0].fouls);
    resultBalls.replaceChildren();
    for (const id of game.humanPotted) {
      const dot = document.createElement('span');
      dot.className = 'ball-dot' + (id === 8 ? ' eight' : ballType(id) === 'stripe' ? ' stripe' : '');
      if (id !== 8) dot.style.setProperty('--bc', BALL_COLORS[id]);
      dot.textContent = String(id);
      resultBalls.appendChild(dot);
    }
    resultModal.classList.remove('hidden');
    window.setTimeout(() => rematchBtn.focus({ preventScroll: true }), 80);
  }

  function finishGame(result) {
    game.state = 'over';
    game.over = true;
    game.winner = result.winner;
    game.turn = result.winner;
    game.ballInHand = false;
    game.kitchenOnly = false;
    game.shake = 0;
    game.pendingResult = result;
    game.modalDelay = 1.05;
    game.resultShown = false;
    guide.hide();
    placement.hide();
    cueStick.group.visible = false;
    canvas.classList.remove('is-placing');
    shootBtn.classList.remove('is-charging');
    const humanWon = result.winner === 0;
    if (humanWon) {
      human.celebrate(2.4);
      rival.dejected(2.2);
      audio.cheer();
    } else {
      rival.celebrate(2.4);
      human.dejected(2.2);
      audio.oooh();
    }
    audio.fanfare(humanWon);
    showToast(humanWon ? '8-BALL · YOU WIN!' : '8-BALL · RIVAL WINS', humanWon ? 'is-big is-good' : 'is-big is-ai', 1500);
    refreshHud();
  }

  // ------------------------------------------------------------------- rival
  function placeAICue() {
    const targets = targetIdsFor(physics, game.groups, game.turn, game.isBreak);
    let spot = null;
    for (let attempt = 0; attempt < 4 && !spot; attempt++) {
      const s = chooseAIPlacement(physics, { targetIds: targets, kitchenOnly: game.kitchenOnly });
      if (validPlayerPlacement(physics, s.x, s.z, game.kitchenOnly)) spot = s;
    }
    if (!spot) spot = findDefaultPlacement(game.kitchenOnly);
    physics.placeBall(0, spot.x, spot.z);
    physics.eventsOut();
    ballView.resetPose(0, 0.3);
    game.ballInHand = false;
    game.kitchenOnly = false;
    game.aiPlaced = true;
    placement.hide();
    canvas.classList.remove('is-placing');
  }

  function updateAI(dt) {
    if (game.state === 'aiThink') {
      game.aiTimer += dt;
      if (game.ballInHand && !game.aiPlaced && game.aiTimer >= game.aiDelay * 0.42) placeAICue();
      if (game.aiTimer >= game.aiDelay) {
        if (game.ballInHand) placeAICue();
        const cue = physics.getBall(0);
        const targets = targetIdsFor(physics, game.groups, game.turn, game.isBreak);
        const plan = planAIShot(physics, {
          isBreak: game.isBreak, targetIds: targets, cueX: cue.x, cueZ: cue.z,
        });
        game.aiPlan = plan;
        game.aimAngle = plan.angle;
        game.power = 0;
        game.targetPower = clamp(plan.power, 0.05, 1);
        game.aiChargeDuration = 0.62 + 0.5 * plan.power;
        game.aiTimer = 0;
        game.state = 'aiCharge';
        refreshHud();
      }
    } else if (game.state === 'aiCharge') {
      game.aiTimer += dt;
      const t = clamp(game.aiTimer / game.aiChargeDuration, 0, 1);
      const eased = t * t * (3 - 2 * t);
      game.power = game.targetPower * eased;
      if (game.aiTimer >= game.aiChargeDuration) {
        const plan = game.aiPlan || { power: game.targetPower, side: 0, follow: 0 };
        beginShot({
          player: game.turn, angle: game.aimAngle, power: plan.power,
          side: plan.side, follow: plan.follow,
        });
      }
    }
  }

  // ------------------------------------------------------------------ input
  let canvasDragId = null;
  let spinDragId = null;

  function spinFromPointer(e) {
    const rect = spinPad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const r = Math.max(8, rect.width / 2 - 8);
    let nx = (e.clientX - cx) / r;
    let ny = (e.clientY - cy) / r;
    const len = Math.hypot(nx, ny);
    if (len > 0.94) { nx *= 0.94 / len; ny *= 0.94 / len; }
    setSpin(nx, -ny);
  }
  function endSpinDrag() {
    spinDragId = null;
    spinPad.classList.remove('is-dragging');
  }

  spinPad.style.touchAction = 'none';
  spinPad.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (game.over || isModalOpen()) return;
    e.preventDefault();
    audio.unlock();
    spinDragId = e.pointerId;
    spinPad.classList.add('is-dragging');
    try { spinPad.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    spinFromPointer(e);
  });
  spinPad.addEventListener('pointermove', (e) => {
    if (spinDragId !== e.pointerId) return;
    e.preventDefault();
    spinFromPointer(e);
  });
  spinPad.addEventListener('pointerup', (e) => { if (spinDragId === e.pointerId) endSpinDrag(); });
  spinPad.addEventListener('pointercancel', (e) => { if (spinDragId === e.pointerId) endSpinDrag(); });
  spinPad.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.04 : 0.1;
    let dx = 0, dy = 0;
    if (e.code === 'ArrowLeft') dx = -step;
    else if (e.code === 'ArrowRight') dx = step;
    else if (e.code === 'ArrowUp') dy = step;
    else if (e.code === 'ArrowDown') dy = -step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    audio.uiClick();
    setSpin(game.side + dx, game.follow + dy);
  });

  // Cue strike: press and hold the button (or SPACE) to charge.
  shootBtn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (game.state !== 'aim' || game.turn !== 0 || game.over) {
      nudge(shootBtn);
      audio.uiClick();
      return;
    }
    if (!beginCharge('pointer', e.pointerId)) return;
    try { shootBtn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  shootBtn.addEventListener('lostpointercapture', (e) => {
    if (game.state === 'charge' && game.chargeSource === 'pointer' && e.pointerId === game.chargePointerId) {
      releaseCharge();
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isModalOpen()) return;
    audio.unlock();
    const point = pointerToWorld(e.clientX, e.clientY);

    if ((game.state === 'aim' || game.state === 'placing') && game.turn === 0 && e.pointerType !== 'mouse') {
      canvasDragId = e.pointerId;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }

    if (game.state === 'aim' && game.turn === 0) {
      if (point) updateAimFromWorld(point);
    } else if (game.state === 'placing' && game.turn === 0 && point) {
      const c = clampPlacementPoint(point);
      const onTable = pointerOnTable(point);
      const valid = onTable && validPlayerPlacement(physics, c.x, c.z, game.kitchenOnly);
      game.cursorPlace = { x: c.x, z: c.z, valid };
      if (valid) tryPlaceCueAt(c.x, c.z);
      else if (!onTable) denyPlacement('PLACE IT ON THE TABLE');
      else denyPlacement(game.kitchenOnly ? 'BEHIND THE GOLD LINE' : 'NOT A LEGAL SPOT');
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (isModalOpen()) return;
    if (game.turn !== 0) return;
    if (game.state === 'aim' && (e.pointerType === 'mouse' || canvasDragId === e.pointerId)) {
      const point = pointerToWorld(e.clientX, e.clientY);
      if (point) updateAimFromWorld(point);
    } else if (game.state === 'placing' && (e.pointerType === 'mouse' || canvasDragId === e.pointerId)) {
      const point = pointerToWorld(e.clientX, e.clientY);
      if (point) {
        const c = clampPlacementPoint(point);
        game.cursorPlace = {
          x: c.x, z: c.z,
          valid: pointerOnTable(point) && validPlayerPlacement(physics, c.x, c.z, game.kitchenOnly),
        };
      }
    }
  });
  const releaseCanvasDrag = (e) => { if (canvasDragId === e.pointerId) canvasDragId = null; };
  canvas.addEventListener('pointerup', releaseCanvasDrag);
  canvas.addEventListener('pointercancel', releaseCanvasDrag);

  function doAutoAim() {
    if (game.state !== 'aim' || game.turn !== 0 || game.over || isModalOpen()) {
      nudge(assistBtn);
      return;
    }
    const cue = physics.getBall(0);
    if (!cue || !cue.active) return;
    let angle;
    let pot = false;
    if (game.isBreak) {
      const apex = physics.getBall(1);
      angle = Math.atan2(apex.z - cue.z, apex.x - cue.x);
    } else {
      const targets = targetIdsFor(physics, game.groups, 0, false);
      const res = assistAim(physics, cue.x, cue.z, targets);
      angle = res.angle;
      pot = res.pot;
    }
    game.aimAngle = angle;
    audio.uiClick();
    nudge(assistBtn);
    showToast(pot ? 'AUTO-AIM · POT LINE LOCKED' : 'AUTO-AIM · NEAREST LEGAL BALL', 'is-info', 1150);
  }

  function toggleView() {
    view.mode = view.mode === 'angle' ? 'overhead' : 'angle';
    for (const o of overheadOccluders) o.visible = view.mode !== 'overhead';
    setText(viewLabel, view.mode === 'angle' ? 'ANGLE' : 'TOP');
    audio.uiClick();
    showToast(view.mode === 'overhead' ? 'OVERHEAD VIEW' : 'ANGLED VIEW', 'is-info', 900);
  }

  function openHelp() {
    if (game.state === 'charge') cancelCharge();
    keys.clear();
    helpModal.classList.remove('hidden');
    window.setTimeout(() => helpClose.focus({ preventScroll: true }), 60);
  }
  function closeHelp() {
    helpModal.classList.add('hidden');
    audio.uiClick();
  }

  function setMuted(muted) {
    audio.setMuted(muted);
    soundBtn.classList.toggle('muted', muted);
    soundBtn.setAttribute('aria-pressed', String(muted));
    try { localStorage.setItem('midnight-eight-muted', muted ? '1' : '0'); } catch { /* ignore */ }
  }

  // Buttons
  viewBtn.addEventListener('click', () => { toggleView(); viewBtn.blur(); });
  soundBtn.addEventListener('click', () => {
    audio.unlock();
    const next = !audio.muted;
    setMuted(next);
    if (!next) audio.uiClick();
    soundBtn.blur();
  });
  helpBtn.addEventListener('click', () => { openHelp(); helpBtn.blur(); });
  helpClose.addEventListener('click', closeHelp);
  helpGotIt.addEventListener('click', closeHelp);
  helpModal.addEventListener('pointerdown', (e) => { if (e.target === helpModal) closeHelp(); });
  assistBtn.addEventListener('click', () => { doAutoAim(); assistBtn.blur(); });
  rematchBtn.addEventListener('click', () => {
    if (audio.ctx) { audio.setMuted(audio.muted); audio.uiClick(); }
    resetGame();
    rematchBtn.blur();
    showToast('NEW RACK · YOUR BREAK', 'is-good', 1500);
  });

  // Keyboard
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!helpModal.classList.contains('hidden')) { closeHelp(); e.preventDefault(); }
      else if (game.state === 'charge') { cancelCharge(); e.preventDefault(); }
      return;
    }
    if (isModalOpen()) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (e.repeat) return;
      beginCharge('key');
      return;
    }
    if (e.repeat) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      return;
    }
    if (e.code === 'KeyV') { toggleView(); return; }
    if (e.code === 'KeyF') { doAutoAim(); return; }
    if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      keys.add(e.code);
      if (game.state === 'aim' && game.turn === 0) e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      if (game.state === 'charge' && game.chargeSource === 'key') {
        e.preventDefault();
        releaseCharge();
      }
    } else if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      keys.delete(e.code);
    }
  });

  // Global pointer cleanup
  window.addEventListener('pointerup', (e) => {
    if (game.state === 'charge' && game.chargeSource === 'pointer'
      && (game.chargePointerId === null || e.pointerId === game.chargePointerId)) {
      releaseCharge();
    }
    if (canvasDragId === e.pointerId) canvasDragId = null;
    if (spinDragId === e.pointerId) endSpinDrag();
  });
  window.addEventListener('pointercancel', (e) => {
    if (game.state === 'charge' && game.chargeSource === 'pointer'
      && (game.chargePointerId === null || e.pointerId === game.chargePointerId)) {
      cancelCharge();
    }
    if (canvasDragId === e.pointerId) canvasDragId = null;
    if (spinDragId === e.pointerId) endSpinDrag();
  });
  window.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
  window.addEventListener('keydown', () => audio.unlock(), { passive: true });
  window.addEventListener('blur', () => {
    keys.clear();
    canvasDragId = null;
    endSpinDrag();
    if (game.state === 'charge') cancelCharge();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      keys.clear();
      if (game.state === 'charge') cancelCharge();
    }
  });

  // Restore the sound preference.
  let savedMuted = false;
  try { savedMuted = localStorage.getItem('midnight-eight-muted') === '1'; } catch { /* ignore */ }
  setMuted(savedMuted);

  // ------------------------------------------------------------------- frame
  function updateFrame(dt) {
    // Human charge timer
    if (game.state === 'charge') {
      game.power = currentChargePower();
      if (game.power >= 0.999 && !game.chargeMaxed) {
        game.chargeMaxed = true;
        audio.uiHold();
      }
    }

    // Fine aim with A/D or the arrow keys
    if (game.state === 'aim' && game.turn === 0 && !isModalOpen()) {
      let dir = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) dir -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) dir += 1;
      if (dir) game.aimAngle += dir * 0.78 * dt;
    }

    updateAI(dt);
    if (game.state === 'sim') stepSimulation(dt);

    // Reveal the result card after a short beat so the winning pot can breathe.
    if (game.state === 'over' && game.pendingResult && !game.resultShown) {
      game.modalDelay -= dt;
      if (game.modalDelay <= 0) showResultModal(game.pendingResult);
    }

    // Camera shake decay
    view.shake *= Math.exp(-dt * 6.2);
    if (view.shake < 0.00015) view.shake = 0;

    const cue = physics.getBall(0);
    const s = game.state;

    // Aiming guide & cue stick
    if ((s === 'aim' || s === 'charge' || s === 'aiCharge') && cue && cue.active && !game.over) {
      guide.update(physics, game.aimAngle, worldTime);
    } else {
      guide.hide();
    }

    if (cue && cue.active && (s === 'aim' || s === 'charge' || s === 'aiCharge') && !game.over) {
      let pull = 0.004;
      if (s === 'charge' || s === 'aiCharge') pull = 0.006 + game.power * 0.17;
      else pull += Math.sin(worldTime * 2.2) * 0.0015;
      cueStick.update(cue, game.aimAngle, pull, true);
    } else {
      cueStick.group.visible = false;
    }

    // Ball-in-hand ghost
    if (s === 'placing' && !game.over) {
      const spot = game.cursorPlace || game.defaultPlace || { x: 0, z: 0, valid: false };
      placement.update(spot.x, spot.z, spot.valid, game.kitchenOnly, worldTime);
    } else {
      placement.hide();
    }

    // Avatars
    const humanTurn = game.turn === 0 && !game.over;
    const rivalTurn = game.turn === 1 && !game.over;
    human.setActive(humanTurn);
    rival.setActive(rivalTurn);
    human.setCharge(s === 'charge' ? game.power : 0);
    rival.setCharge(s === 'aiCharge' ? game.power : 0);
    let lx = 0, lz = 0;
    if (cue && cue.active) { lx = cue.x; lz = cue.z; }
    else if (game.cursorPlace) { lx = game.cursorPlace.x; lz = game.cursorPlace.z; }
    else if (game.defaultPlace) { lx = game.defaultPlace.x; lz = game.defaultPlace.z; }
    human.setLookTarget(lx, BED_Y + BALL_R, lz);
    rival.setLookTarget(lx, BED_Y + BALL_R, lz);
    human.update(dt, worldTime);
    rival.update(dt, worldTime);

    ballView.update(physics, dt);
    updateCamera(dt);
    refreshLiveHud();
  }

  // Wire up the loop, restore default help state and begin.
  helpModal.classList.add('hidden');
  resultModal.classList.add('hidden');
  resetGame();
  setText(viewLabel, 'ANGLE');

  window.__midnightEight = {
    game, physics, stats, view, resetGame, toggleView, doAutoAim, beginCharge, releaseCharge,
    cancelCharge, tryPlaceCueAt, setSpin, beginShot,
    get canShoot() { return game.state === 'aim' && game.turn === 0 && !game.over; },
    debugShoot(angle, power, side = 0, follow = 0) {
      if (game.state !== 'aim' || game.turn !== 0 || game.over) return false;
      game.aimAngle = angle;
      beginShot({ player: 0, angle, power: clamp(power, 0, 1), side: clamp(side, -1, 1), follow: clamp(follow, -1, 1) });
      return true;
    },
    debugAdvance(seconds) {
      const steps = Math.max(1, Math.ceil(seconds * 60));
      for (let i = 0; i < steps; i++) updateFrame(1 / 60);
      refreshHud();
    },
  };

  let lastNow = performance.now();
  let renderedFrames = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.0005, (now - lastNow) / 1000));
    lastNow = now;
    worldTime += dt;
    updateFrame(dt);
    renderer.render(scene, camera);
    renderedFrames++;
    if (renderedFrames === 2) window.setTimeout(() => loader.classList.add('is-done'), 160);
  }
  requestAnimationFrame(frame);
  showToast('YOUR BREAK · GOOD LUCK', 'is-good', 2300);
}

boot().catch((err) => {
  console.error('Midnight Eight failed to start:', err);
  if (loaderSub) loaderSub.textContent = 'WEBGL COULD NOT START — TRY A DESKTOP BROWSER';
});
