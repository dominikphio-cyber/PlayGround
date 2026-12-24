import * as THREE from 'three';
import { BALL_R, BED_Y, POCKETS } from './constants.js';
import { ballTexture, makeCanvas, canvasTexture } from './textures.js';

function contactShadowTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.62)');
  gr.addColorStop(0.45, 'rgba(0,0,0,0.36)');
  gr.addColorStop(0.8, 'rgba(0,0,0,0.08)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = canvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export class BallView {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'billiard-balls';
    scene.add(this.group);
    this.meshes = new Map();
    this.shadows = new Map();
    this.drops = new Map();
    this.shadowTex = contactShadowTexture();
    this.geo = new THREE.SphereGeometry(BALL_R, 48, 32);
    this.shadowGeo = new THREE.CircleGeometry(BALL_R * 1.32, 24);
    this._q = new THREE.Quaternion();
    this._w = new THREE.Quaternion();

    for (let id = 0; id <= 15; id++) {
      const map = ballTexture(id);
      const mat = new THREE.MeshPhysicalMaterial({
        map,
        roughness: 0.15,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        envMapIntensity: 1.15,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `ball-${id}`;
      mesh.visible = false;
      this.group.add(mesh);
      this.meshes.set(id, mesh);

      const sh = new THREE.Mesh(this.shadowGeo, new THREE.MeshBasicMaterial({
        map: this.shadowTex, transparent: true, opacity: 0.62, depthWrite: false,
      }));
      sh.rotation.x = -Math.PI / 2;
      sh.visible = false;
      sh.renderOrder = 1;
      this.group.add(sh);
      this.shadows.set(id, sh);
    }
  }

  resetPose(id, yaw = 0) {
    const mesh = this.meshes.get(id);
    mesh.quaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
  }

  // Sync render meshes with physics state and integrate orientation.
  update(physics, dt) {
    const R = BALL_R;
    const y0 = BED_Y + R;
    for (const b of physics.balls) {
      const mesh = this.meshes.get(b.id);
      const sh = this.shadows.get(b.id);
      let drop = this.drops.get(b.id);

      if (b.active) {
        if (drop) { this.drops.delete(b.id); drop = null; }
        mesh.visible = true;
        sh.visible = true;
        mesh.position.set(b.x, y0, b.z);
        sh.position.set(b.x, BED_Y + 0.0011, b.z);

        // q' = 0.5 * (omega quat) * q * dt
        const wx = b.wx, wy = b.wy, wz = b.wz;
        if (wx * wx + wy * wy + wz * wz > 1e-6) {
          const w = this._w.set(wx, wy, wz, 0);
          w.multiply(mesh.quaternion);
          mesh.quaternion.x += 0.5 * w.x * dt;
          mesh.quaternion.y += 0.5 * w.y * dt;
          mesh.quaternion.z += 0.5 * w.z * dt;
          mesh.quaternion.w += 0.5 * w.w * dt;
          mesh.quaternion.normalize();
        }
      } else if (b.potted) {
        // Start / continue the pocket drop animation.
        if (!drop) {
          drop = {
            t: 0,
            fromX: b.dropX ?? b.x,
            fromZ: b.dropZ ?? b.z,
            vx: b.dropVx ?? 0,
            vz: b.dropVz ?? 0,
            pocket: POCKETS[b.pocketId] || POCKETS[0],
            done: false,
          };
          this.drops.set(b.id, drop);
        }
        if (!drop.done) {
          drop.t += dt;
          const t = drop.t;
          const p = drop.pocket;
          const ease = 1 - Math.exp(-t * 7);
          const px = THREE.MathUtils.lerp(drop.fromX, p.x, Math.min(1, ease * 0.8));
          const pz = THREE.MathUtils.lerp(drop.fromZ, p.z, Math.min(1, ease * 0.8));
          const y = y0 - 4.9 * 3.4 * t * t;
          mesh.visible = t < 0.42;
          sh.visible = false;
          mesh.position.set(px + drop.vx * t * 0.06, y, pz + drop.vz * t * 0.06);
          mesh.rotateX(dt * 7);
          mesh.rotateZ(dt * 5);
          if (t >= 0.42) drop.done = true;
        } else {
          mesh.visible = false;
          sh.visible = false;
        }
      } else {
        mesh.visible = false;
        sh.visible = false;
      }
    }
  }

  // Instantly hide potted balls (used when resetting a game).
  clearDrops() {
    this.drops.clear();
    for (const m of this.meshes.values()) m.visible = false;
    for (const s of this.shadows.values()) s.visible = false;
  }
}
