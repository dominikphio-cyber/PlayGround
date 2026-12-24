import * as THREE from 'three';
import { BED_Y, BALL_R, HL, HW, HEAD_STRING_X, POCKETS, CUSHIONS } from './constants.js';
import { castCueRay } from './physics.js';
import { woodTexture, canvasTexture } from './textures.js';

const GUIDE_Y = BED_Y + 0.0038;

function makeRibbon(color, width, opacity = 0.85) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(12);
  const uv = new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.width = width;
  mesh.visible = false;
  return mesh;
}

function setRibbon(mesh, ax, az, bx, bz, y = GUIDE_Y) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.004) { mesh.visible = false; return; }
  mesh.visible = true;
  const w = mesh.userData.width * 0.5;
  const nx = (-dz / len) * w, nz = (dx / len) * w;
  const p = mesh.geometry.attributes.position.array;
  p[0] = ax + nx; p[1] = y; p[2] = az + nz;
  p[3] = ax - nx; p[4] = y; p[5] = az - nz;
  p[6] = bx - nx; p[7] = y; p[8] = bz - nz;
  p[9] = bx + nx; p[10] = y; p[11] = bz + nz;
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function distToRails(x, z, dx, dz) {
  let t = Infinity;
  const mx = HL - BALL_R, mz = HW - BALL_R;
  if (dx > 1e-6) t = Math.min(t, (mx - x) / dx);
  else if (dx < -1e-6) t = Math.min(t, (-mx - x) / dx);
  if (dz > 1e-6) t = Math.min(t, (mz - z) / dz);
  else if (dz < -1e-6) t = Math.min(t, (-mz - z) / dz);
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}

/**
 * Aiming overlay drawn just above the cloth: cue path, ghost ball, object-ball
 * line, tangent cue-ball deflection and a pocket highlight.
 */
export class AimGuide {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'aim-guide';
    scene.add(this.group);

    this.main = makeRibbon('#fff1c9', 0.008, 0.9);
    this.bounce = makeRibbon('#8fe4ff', 0.0065, 0.62);
    this.object = makeRibbon('#ffc94f', 0.0075, 0.9);
    this.deflect = makeRibbon('#a7e8bd', 0.0055, 0.48);

    this.ghostFill = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_R, 40),
      new THREE.MeshBasicMaterial({ color: '#fff4d4', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    this.ghostFill.rotation.x = -Math.PI / 2;
    this.ghostFill.position.y = GUIDE_Y + 0.0002;
    this.ghostFill.renderOrder = 2;
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R - 0.0032, BALL_R + 0.0028, 44),
      new THREE.MeshBasicMaterial({ color: '#fff3d2', transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = GUIDE_Y + 0.0006;
    this.ghostRing.renderOrder = 4;

    this.pocketRing = new THREE.Mesh(
      new THREE.RingGeometry(0.082, 0.094, 48),
      new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    this.pocketRing.rotation.x = -Math.PI / 2;
    this.pocketRing.position.y = BED_Y + 0.054;
    this.pocketRing.renderOrder = 5;

    this.group.add(this.main, this.bounce, this.object, this.deflect, this.ghostFill, this.ghostRing, this.pocketRing);
    this.hide();
  }

  hide() {
    for (const m of this.group.children) m.visible = false;
  }

  update(physics, aimAngle, time = 0) {
    const cue = physics.getBall(0);
    if (!cue || !cue.active) { this.hide(); return; }
    const dx = Math.cos(aimAngle), dz = Math.sin(aimAngle);
    const hit = castCueRay(cue.x, cue.z, dx, dz, physics.balls, 0);
    if (!hit) { this.hide(); return; }
    const pulse = 0.82 + 0.12 * Math.sin(time * 4.2);
    this.main.material.opacity = pulse;
    setRibbon(this.main, cue.x, cue.z, hit.x, hit.z, GUIDE_Y);
    this.bounce.visible = false;
    this.object.visible = false;
    this.deflect.visible = false;
    this.pocketRing.visible = false;
    this.ghostFill.visible = false;
    this.ghostRing.visible = false;

    if (hit.kind === 'ball') {
      const b = hit.ball;
      // Ghost ball outline sits exactly where the cue ball makes contact.
      this.ghostFill.visible = true;
      this.ghostFill.position.x = hit.x; this.ghostFill.position.z = hit.z;
      this.ghostRing.visible = true;
      this.ghostRing.position.x = hit.x; this.ghostRing.position.z = hit.z;

      // Object ball leaves along the line of centres.
      const nx = hit.nx, nz = hit.nz;
      const objLen = Math.min(0.72, Math.max(0.2, distToRails(b.x, b.z, nx, nz)));
      setRibbon(this.object, b.x, b.z, b.x + nx * objLen, b.z + nz * objLen, GUIDE_Y + 0.0004);
      this.object.material.opacity = 0.92;

      // Cue ball's tangential deflection after impact.
      const dot = dx * nx + dz * nz;
      let tx = dx - dot * nx, tz = dz - dot * nz;
      const tl = Math.hypot(tx, tz);
      if (tl > 0.1) {
        tx /= tl; tz /= tl;
        const defLen = Math.min(0.42, Math.max(0.12, (distToRails(hit.x, hit.z, tx, tz)) * 0.85));
        setRibbon(this.deflect, hit.x, hit.z, hit.x + tx * defLen, hit.z + tz * defLen, GUIDE_Y + 0.0002);
      }

      // Pocket highlight if the object-ball line runs into a pocket mouth.
      let bestPocket = null, bestMiss = Infinity;
      for (const p of POCKETS) {
        const pdx = p.x - b.x, pdz = p.z - b.z;
        const proj = pdx * nx + pdz * nz;
        if (proj <= 0.05) continue;
        const miss = Math.abs(pdx * nz - pdz * nx);
        if (miss < p.holeR * 0.82 && miss < bestMiss) { bestMiss = miss; bestPocket = p; }
      }
      if (bestPocket) {
        this.pocketRing.visible = true;
        this.pocketRing.position.x = bestPocket.x;
        this.pocketRing.position.z = bestPocket.z;
        this.pocketRing.material.opacity = 0.65 + 0.25 * Math.sin(time * 5.5);
      }
    } else if (hit.kind === 'cushion') {
      // Reflect once off the cushion face and show the bank path.
      const dot = dx * hit.nx + dz * hit.nz;
      let rx = dx - 2 * dot * hit.nx, rz = dz - 2 * dot * hit.nz;
      const rl = Math.hypot(rx, rz) || 1;
      rx /= rl; rz /= rl;
      // Start slightly off the rail to avoid z-fighting.
      const sx = hit.x + hit.nx * 0.002, sz = hit.z + hit.nz * 0.002;
      const len = Math.min(0.62, distToRails(sx, sz, rx, rz) + 0.01);
      if (len > 0.04) {
        // Clip the bank line against the cushion span: a short preview is enough.
        setRibbon(this.bounce, sx, sz, sx + rx * len, sz + rz * len, GUIDE_Y + 0.0004);
        this.bounce.material.opacity = 0.62 + 0.1 * Math.sin(time * 4.2 + 1);
      }
    }
  }
}

/**
 * Translucent ghost cue ball + kitchen marker used while placing the cue ball.
 */
export class PlacementHelper {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.ballMat = new THREE.MeshBasicMaterial({ color: '#fff2c8', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 28, 18), this.ballMat);
    this.ringMat = new THREE.MeshBasicMaterial({ color: '#fff2c8', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(BALL_R + 0.008, BALL_R + 0.014, 40), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(BALL_R * 1.15, 32),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.32, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;

    // Kitchen region overlay + head-string line (used for break scratches).
    this.kitchen = new THREE.Group();
    const width = HEAD_STRING_X + HL;
    const len = HW * 2;
    const mask = new THREE.Mesh(
      new THREE.PlaneGeometry(width, len),
      new THREE.MeshBasicMaterial({ color: '#ffd57a', transparent: true, opacity: 0.055, depthWrite: false, toneMapped: false }),
    );
    mask.rotation.x = -Math.PI / 2;
    mask.position.set(-HL + width / 2, GUIDE_Y - 0.001, 0);
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(0.009, len),
      new THREE.MeshBasicMaterial({ color: '#ffd57a', transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(HEAD_STRING_X, GUIDE_Y - 0.0005, 0);
    this.kitchen.add(mask, line);
    this.kitchen.visible = false;

    this.group.add(this.ball, this.ring, this.shadow);
    scene.add(this.kitchen);
    this.hide();
  }

  hide() {
    this.group.visible = false;
    this.kitchen.visible = false;
  }

  update(x, z, valid, kitchenOnly, time = 0) {
    this.group.visible = true;
    this.kitchen.visible = !!kitchenOnly;
    const color = valid ? '#fff2c8' : '#ff6b5e';
    this.ballMat.color.set(color);
    this.ringMat.color.set(color);
    this.ballMat.opacity = 0.5 + 0.1 * Math.sin(time * 6);
    this.ball.position.set(x, BED_Y + BALL_R, z);
    this.ring.position.set(x, GUIDE_Y + 0.001, z);
    this.ring.scale.setScalar(1 + 0.04 * Math.sin(time * 6));
    this.shadow.position.set(x, BED_Y + 0.0018, z);
  }
}

/**
 * The real cue the player / rival uses to strike. It slides back with power and
 * is aligned along the current aim direction.
 */
export class StrikeCue {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'strike-cue';
    const len = 1.45;
    const wood = canvasTexture(woodTexture({ base: '#c29254', dark: '#71502a', light: '#f0d29a', seed: 63, streaks: 34 }), { repeatX: 0.5, repeatY: 3.0 });
    const shaftMat = new THREE.MeshPhysicalMaterial({ map: wood, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 0.8 });
    const shaftGeo = new THREE.CylinderGeometry(0.0062, 0.0145, len, 18, 1, false);
    shaftGeo.translate(0, -len / 2, 0);
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.castShadow = true;
    this.group.add(shaft);

    const butt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0148, 0.0172, 0.34, 18),
      new THREE.MeshPhysicalMaterial({ color: '#17110f', roughness: 0.36, clearcoat: 0.7 }),
    );
    butt.position.y = -len + 0.17; butt.castShadow = true; this.group.add(butt);
    const wrapRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0156, 0.0156, 0.018, 18), new THREE.MeshStandardMaterial({ color: '#d6b271', metalness: 0.85, roughness: 0.25 }));
    wrapRing.position.y = -len + 0.35; this.group.add(wrapRing);
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.0128, 0.0135, 0.024, 18), new THREE.MeshStandardMaterial({ color: '#e4d5b2', metalness: 0.5, roughness: 0.25 }));
    joint.position.y = -len + 0.62; this.group.add(joint);
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0066, 0.028, 16), new THREE.MeshStandardMaterial({ color: '#f5f1e6', roughness: 0.32 }));
    ferrule.position.y = -0.014; this.group.add(ferrule);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0063, 0.0063, 0.014, 16), new THREE.MeshStandardMaterial({ color: '#2f75b5', roughness: 0.65 }));
    tip.position.y = -0.003; this.group.add(tip);

    // Chalk-blue tip cap exactly at local y = 0.
    this.group.visible = false;
    scene.add(this.group);
    this._up = new THREE.Vector3(0, 1, 0);
    this._dir = new THREE.Vector3();
  }

  update(cueBall, aimAngle, pullback, visible) {
    this.group.visible = visible && !!cueBall && cueBall.active;
    if (!this.group.visible) return;
    const dx = Math.cos(aimAngle), dz = Math.sin(aimAngle);
    const gap = BALL_R + 0.008 + pullback;
    this.group.position.set(
      cueBall.x - dx * gap,
      BED_Y + BALL_R + 0.03,
      cueBall.z - dz * gap,
    );
    this._dir.set(dx, 0, dz);
    this.group.quaternion.setFromUnitVectors(this._up, this._dir);
  }
}
