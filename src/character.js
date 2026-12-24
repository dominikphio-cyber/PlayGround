import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCanvas, canvasTexture, nameTagTexture, woodTexture } from './textures.js';

function plastic(color) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.34, metalness: 0.0, clearcoat: 0.55, clearcoatRoughness: 0.28, envMapIntensity: 0.75,
  });
}

function rbox(w, h, d, r = 0.032) {
  return new RoundedBoxGeometry(w, h, d, 3, r);
}

function badgeTexture(text, color = '#111111', bg = '#f7f2e6') {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = bg;
  g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 10;
  g.beginPath(); g.arc(128, 128, 98, 0, Math.PI * 2); g.stroke();
  g.fillStyle = color;
  g.font = '900 150px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 138);
  const t = canvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * A classic blocky, Roblox-style R6 avatar built from rounded plastic parts,
 * with a simple rig (head, arms, legs) and poseful animations.
 */
export class BlockyAvatar {
  constructor(scene, opts) {
    this.id = opts.id;
    this.homeX = opts.x;
    this.homeZ = opts.z;
    this.homeRotY = opts.rotY ?? 0;
    this.phase = opts.phase ?? 0;
    this.accent = opts.accent || '#ffd24a';
    this.label = opts.label || '';

    this.active = 0; this.activeTarget = 0;
    this.charge = 0;
    this.strikeTimer = -1;
    this.celebrateTimer = 0; this.celebrateDuration = 1.3;
    this.sadTimer = 0; this.sadDuration = 1.2;
    this.lookTarget = new THREE.Vector3(0, 0.8, 0);
    this._look = new THREE.Vector2();

    const mSkin = plastic(opts.skin || '#f6c62f');
    const mTorso = plastic(opts.torso || '#1b6fd6');
    const mLegs = plastic(opts.legs || '#2f9e44');
    const mShoe = plastic(opts.shoes || '#25272b');
    const mBlack = plastic('#151517');
    const mWhite = plastic('#f8f6ef');

    this.materials = { skin: mSkin, torso: mTorso, legs: mLegs };

    const root = new THREE.Group();
    root.position.set(opts.x, 0, opts.z);
    root.rotation.y = this.homeRotY;
    scene.add(root);
    this.root = root;

    // Body group pivots at the hips so the avatar can lean from the waist.
    const body = new THREE.Group();
    body.position.y = 0.69;
    root.add(body);
    this.body = body;

    // Legs (pivot at hips, rooted in the main group so they stay planted).
    this.legs = [];
    for (const s of [-1, 1]) {
      const legPivot = new THREE.Group();
      legPivot.position.set(s * 0.148, 0.69, 0);
      const leg = new THREE.Mesh(rbox(0.275, 0.67, 0.3, 0.045), mLegs);
      leg.position.y = -0.335;
      leg.castShadow = true; leg.receiveShadow = true;
      legPivot.add(leg);
      // A subtle shoe cap makes the feet read better when visible.
      const shoe = new THREE.Mesh(rbox(0.285, 0.085, 0.34, 0.035), mShoe);
      shoe.position.set(0, -0.635, 0.02);
      shoe.castShadow = true;
      legPivot.add(shoe);
      root.add(legPivot);
      this.legs.push(legPivot);
    }

    // Torso
    const torso = new THREE.Mesh(rbox(0.58, 0.54, 0.3, 0.04), mTorso);
    torso.position.y = 0.27;
    torso.castShadow = true; torso.receiveShadow = true;
    body.add(torso);
    this.torso = torso;

    // Chest badge
    if (opts.badge) {
      const badge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.16),
        new THREE.MeshStandardMaterial({ map: badgeTexture(opts.badge), transparent: true, roughness: 0.6 }),
      );
      badge.position.set(0, 0.33, 0.154);
      body.add(badge);
    }

    // Head
    const headPivot = new THREE.Group();
    headPivot.position.y = 0.54;
    body.add(headPivot);
    this.headPivot = headPivot;

    const head = new THREE.Mesh(rbox(0.43, 0.43, 0.43, 0.055), mSkin);
    head.position.y = 0.215;
    head.castShadow = true; head.receiveShadow = true;
    headPivot.add(head);
    this.head = head;

    // Face (front is +Z)
    const eyeGeo = new THREE.SphereGeometry(0.036, 20, 14);
    this.eyes = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, mBlack);
      eye.position.set(s * 0.09, 0.25, 0.212);
      eye.scale.set(0.86, 1.32, 0.34);
      headPivot.add(eye);
      this.eyes.push(eye);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), mWhite);
      glint.position.set(s * 0.09 - 0.012, 0.272, 0.228);
      glint.scale.set(1, 1, 0.35);
      headPivot.add(glint);
    }
    // Classic curved smile
    const smileCurve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(-0.1, 0.155, 0.213),
      new THREE.Vector3(-0.06, 0.095, 0.222),
      new THREE.Vector3(0.06, 0.095, 0.222),
      new THREE.Vector3(0.1, 0.155, 0.213),
    );
    const smile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 22, 0.0125, 8, false), mBlack);
    headPivot.add(smile);
    this.smile = smile;

    // Rival's swept "bacon" hair
    if (opts.hair) {
      const hairMats = [plastic('#4a2a16'), plastic('#5b341c'), plastic('#3e2111')];
      const strips = 7;
      for (let i = 0; i < strips; i++) {
        const t = i / (strips - 1);
        const h = new THREE.Mesh(rbox(0.39 - Math.abs(t - 0.35) * 0.05, 0.085, 0.105, 0.04), hairMats[i % 3]);
        h.position.set((t - 0.5) * 0.035, 0.49 - t * 0.08 + Math.sin(t * 3.1) * 0.023, 0.12 - t * 0.29);
        h.rotation.x = -0.34 + t * 0.6;
        h.rotation.z = (t - 0.5) * 0.1;
        h.castShadow = true;
        headPivot.add(h);
      }
      const fringe = new THREE.Mesh(rbox(0.36, 0.08, 0.08, 0.038), hairMats[1]);
      fringe.position.set(-0.015, 0.455, 0.15);
      fringe.rotation.x = 0.25;
      fringe.rotation.z = -0.08;
      fringe.castShadow = true;
      headPivot.add(fringe);
      for (const s of [-1, 1]) {
        const side = new THREE.Mesh(rbox(0.07, 0.2, 0.24, 0.03), hairMats[0]);
        side.position.set(s * 0.2, 0.38, -0.04);
        side.castShadow = true;
        headPivot.add(side);
      }
    }

    // Left arm
    const armGeo = rbox(0.275, 0.63, 0.29, 0.04);
    const armL = new THREE.Group();
    armL.position.set(-0.432, 0.48, 0);
    const armLMesh = new THREE.Mesh(armGeo, mSkin);
    armLMesh.position.y = -0.31;
    armLMesh.castShadow = true; armLMesh.receiveShadow = true;
    armL.add(armLMesh);
    body.add(armL);
    this.armL = armL;

    // Right arm (holds the cue)
    const armR = new THREE.Group();
    armR.position.set(0.432, 0.48, 0);
    const armRMesh = new THREE.Mesh(armGeo, mSkin);
    armRMesh.position.y = -0.31;
    armRMesh.castShadow = true; armRMesh.receiveShadow = true;
    armR.add(armRMesh);
    body.add(armR);
    this.armR = armR;

    // Cue held in right hand
    const cuePivot = new THREE.Group();
    cuePivot.position.set(0, -0.53, 0.065);
    const cueLen = 1.18;
    const cueWood = new THREE.MeshPhysicalMaterial({
      map: canvasTexture(woodTexture({ base: '#b98545', dark: '#5e3a17', light: '#ecc486', seed: 51, streaks: 40 }), { repeatX: 0.4, repeatY: 2.4 }),
      roughness: 0.3, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.15,
    });
    const cueShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, cueLen, 14), cueWood);
    cueShaft.position.y = cueLen / 2;
    cueShaft.castShadow = true;
    cuePivot.add(cueShaft);
    const cueButt = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.02, 0.24, 14), plastic('#1a1210'));
    cueButt.position.y = 0.12; cuePivot.add(cueButt);
    const cueRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.014, 14), new THREE.MeshStandardMaterial({ color: '#d8b87a', metalness: 0.6, roughness: 0.3 }));
    cueRing.position.y = 0.247; cuePivot.add(cueRing);
    const cueFerrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0083, 0.0086, 0.032, 12), plastic('#f4efe4'));
    cueFerrule.position.y = cueLen + 0.012; cuePivot.add(cueFerrule);
    const cueTip = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 12), plastic('#2a76b8'));
    cueTip.position.y = cueLen + 0.034; cuePivot.add(cueTip);
    armR.add(cuePivot);
    this.cuePivot = cuePivot;

    // Soft glowing name tag sprite above the head
    if (opts.label) {
      const tagMat = new THREE.SpriteMaterial({
        map: nameTagTexture(opts.label, this.accent), transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
      });
      const tag = new THREE.Sprite(tagMat);
      tag.position.set(0, 2.09, 0.05);
      tag.scale.set(1.02, 0.32, 1);
      root.add(tag);
      this.tag = tag;
      this.tagBaseY = 2.09;
    }

    // A subtle rim light per avatar makes the plastic pop against the dark room.
    const rim = new THREE.PointLight(opts.rimColor || '#ffe0b0', 3.0, 2.6, 2);
    rim.position.set(opts.id === 0 ? 0.5 : -0.5, 1.75, 1.0);
    root.add(rim);
    this.rim = rim;

    this._euler = new THREE.Euler();
  }

  setActive(active) {
    this.activeTarget = active ? 1 : 0;
  }

  setCharge(v) {
    this.charge = v;
  }

  setLookTarget(x, y, z) {
    this.lookTarget.set(x, y, z);
  }

  triggerStrike() {
    this.strikeTimer = 0;
  }

  celebrate(duration = 1.35) {
    this.celebrateTimer = duration;
    this.celebrateDuration = duration;
    this.sadTimer = 0;
  }

  dejected(duration = 1.25) {
    this.sadTimer = duration;
    this.sadDuration = duration;
    this.celebrateTimer = 0;
  }

  update(dt, time) {
    const damp = (cur, target, rate) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
    this.active = damp(this.active, this.activeTarget, 5.5);
    const a = this.active;
    const t = time + this.phase;

    if (this.strikeTimer >= 0) {
      this.strikeTimer += dt;
      if (this.strikeTimer > 0.55) this.strikeTimer = -1;
    }
    let strike = 0;
    if (this.strikeTimer >= 0) {
      const st = this.strikeTimer;
      // quick back-swing then forward lunge and settle
      strike = Math.sin(Math.min(1, st / 0.34) * Math.PI) * (st < 0.34 ? 1 : 0.0);
      if (st > 0.34) strike = -Math.max(0, Math.sin(((st - 0.34) / 0.21) * Math.PI)) * 0.35;
    }

    let celebrate = 0, sad = 0;
    if (this.celebrateTimer > 0) {
      this.celebrateTimer -= dt;
      const k = Math.max(0, this.celebrateTimer / this.celebrateDuration);
      celebrate = Math.min(1, (1 - k) * 6) * Math.min(1, k * 4 + 0.3);
    }
    if (this.sadTimer > 0) {
      this.sadTimer -= dt;
      sad = Math.min(1, (this.sadDuration - this.sadTimer) * 5) * Math.min(1, this.sadTimer * 4);
    }

    // Idle bounce and breathing
    const idleBob = Math.abs(Math.sin(t * 2.15)) * 0.014;
    const jump = celebrate ? Math.abs(Math.sin(t * 7.2)) * 0.16 * celebrate : 0;
    this.root.position.set(this.homeX, idleBob + jump, this.homeZ - a * 0.035);
    this.root.rotation.y = this.homeRotY + Math.sin(t * 0.55) * 0.025;
    this.root.rotation.z = Math.sin(t * 1.05) * 0.006 + (celebrate ? Math.sin(t * 7.2) * 0.05 * celebrate : 0);
    this.root.rotation.x = 0;

    // Lean into the table when it is your turn, more while charging.
    const bodyLean = 0.025 + Math.sin(t * 2.15) * 0.007 + a * (0.14 + this.charge * 0.09) + strike * 0.12 + sad * 0.1 - celebrate * 0.04;
    this.body.rotation.x = bodyLean;
    this.body.rotation.y = -a * 0.07 * Math.sin(t * 0.9) + (celebrate ? Math.sin(t * 7.2) * 0.12 * celebrate : 0);
    this.body.position.y = 0.69 + Math.sin(t * 2.15 + 0.6) * 0.006;

    // Legs: relaxed stance with a little shifting while moving to the table.
    this.legs[0].rotation.x = 0.015 * Math.sin(t * 2.15) - a * 0.05;
    this.legs[1].rotation.x = -0.015 * Math.sin(t * 2.15) + a * 0.04;
    this.legs[0].rotation.z = 0.025 + a * 0.025;
    this.legs[1].rotation.z = -0.025 - a * 0.025;

    // Head tracks the cue ball / table.
    const dx = this.lookTarget.x - this.root.position.x;
    const dz = this.lookTarget.z - this.root.position.z;
    const worldYaw = Math.atan2(dx, dz);
    let localYaw = worldYaw - this.root.rotation.y;
    while (localYaw > Math.PI) localYaw -= Math.PI * 2;
    while (localYaw < -Math.PI) localYaw += Math.PI * 2;
    localYaw = THREE.MathUtils.clamp(localYaw, -0.62, 0.62);
    const lookDown = 0.1 + a * 0.08 + sad * 0.36 - celebrate * 0.25 + Math.max(0, Math.min(0.15, (1.0 - this.lookTarget.y) * 0.2));
    this.headPivot.rotation.y = damp(this.headPivot.rotation.y, localYaw, 5);
    this.headPivot.rotation.x = damp(this.headPivot.rotation.x, lookDown + Math.sin(t * 1.6) * 0.025 + strike * 0.08, 5);
    this.headPivot.rotation.z = damp(this.headPivot.rotation.z, a * 0.04 + sad * 0.1 + (celebrate ? Math.sin(t * 7.2) * 0.1 * celebrate : 0), 5);

    // Blink
    const blinkPhase = (time + this.phase * 1.7) % 4.4;
    const blink = blinkPhase > 4.22 ? 0.08 : 1;
    for (const eye of this.eyes) eye.scale.y = 1.32 * blink;

    // Arms
    const sway = Math.sin(t * 2.15) * 0.035;
    const sadArm = sad * 0.18;
    // Left arm
    let lz = -0.075 - a * 0.04 - sway * 0.5;
    let lx = 0.04 + Math.sin(t * 2.15 + 0.7) * 0.035 - a * 0.2 - strike * 0.55 + sadArm;
    if (celebrate > 0) {
      lz = THREE.MathUtils.lerp(lz, -2.52, celebrate);
      lx = THREE.MathUtils.lerp(lx, -0.25, celebrate);
    }
    this.armL.rotation.z = damp(this.armL.rotation.z, lz, 12);
    this.armL.rotation.x = damp(this.armL.rotation.x, lx, 12);

    // Right arm holds the cue
    let rx = -0.46 - a * 0.1 + Math.sin(t * 2.15 + 1.2) * 0.025 + strike * 0.72 + this.charge * 0.16 + sadArm * 0.5;
    let rz = 0.085 + a * 0.06;
    if (celebrate > 0) {
      rx = THREE.MathUtils.lerp(rx, -0.25, celebrate);
      rz = THREE.MathUtils.lerp(rz, 2.45, celebrate);
    }
    this.armR.rotation.x = damp(this.armR.rotation.x, rx, 14);
    this.armR.rotation.z = damp(this.armR.rotation.z, rz, 10);

    // Keep the carried cue roughly upright at rest, tilting it forward on the shot.
    const cueTilt = -0.1 - a * 0.12 + this.charge * 0.3 - strike * 0.6 + sad * 0.22 - celebrate * 0.5;
    // cuePivot's world tilt = bodyLean + armR.x + cuePivot.x; compensate so it reads clearly.
    this.cuePivot.rotation.x = -bodyLean - this.armR.rotation.x + cueTilt;
    this.cuePivot.rotation.z = damp(this.cuePivot.rotation.z, -this.armR.rotation.z * 0.35 + 0.05, 10);

    // Name tag floats and pulses on the active turn.
    if (this.tag) {
      this.tag.position.y = this.tagBaseY + Math.sin(t * 2.15) * 0.025 + a * 0.035;
      const sc = 1 + a * 0.08;
      this.tag.scale.set(1.02 * sc, 0.32 * sc, 1);
      this.tag.material.opacity = 0.62 + a * 0.38;
    }
    if (this.rim) this.rim.intensity = 2.4 + a * 1.8;
  }
}
