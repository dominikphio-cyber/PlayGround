import * as THREE from 'three';
import {
  BED_Y, HL, HW, POCKETS, CUSHIONS,
} from './constants.js';
import {
  makeCanvas, canvasTexture, woodTexture, floorTexture, feltTexture, feltBumpTexture,
  rugTexture, feltDecalTexture, neonSignTexture, posterTexture,
} from './textures.js';

const FRAME_INNER = 0.076;
const FRAME_OUTER = 0.195;
const RAIL_BASE = BED_Y + 0.001;
const RAIL_DEPTH = 0.046;
const RAIL_TOP = RAIL_BASE + RAIL_DEPTH + 0.003;
const CUSHION_W = 0.084;
const CUSHION_H = 0.038;

function setShadow(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; }
  });
  return obj;
}

function woodMat(canvas, opts = {}) {
  const map = canvasTexture(canvas, { repeatX: opts.rx ?? 0.65, repeatY: opts.ry ?? 0.65 });
  return new THREE.MeshPhysicalMaterial({
    map,
    color: opts.color ?? '#ffffff',
    roughness: opts.roughness ?? 0.28,
    metalness: 0,
    clearcoat: opts.clearcoat ?? 0.9,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.85,
  });
}

export function buildTable(scene) {
  const table = new THREE.Group();
  table.name = 'pool-table';

  // --- Materials -----------------------------------------------------------
  const mahogany = woodTexture({ base: '#57200f', dark: '#260b05', light: '#8f431c', seed: 5, streaks: 110 });
  const mahoganyDark = woodTexture({ base: '#3a140a', dark: '#190603', light: '#6d2f15', seed: 9, streaks: 100 });
  const railMat = woodMat(mahogany, { rx: 0.72, ry: 0.72, roughness: 0.24, clearcoat: 1.0 });
  const bodyMat = woodMat(mahoganyDark, { rx: 0.9, ry: 0.16, roughness: 0.34, clearcoat: 0.7 });
  const legMat = woodMat(mahoganyDark, { rx: 0.9, ry: 1.6, roughness: 0.35, clearcoat: 0.65 });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a35b', metalness: 0.9, roughness: 0.28, envMapIntensity: 1.0 });

  // --- Felt bed ------------------------------------------------------------
  const feltCanvas = feltTexture();
  const feltMap = canvasTexture(feltCanvas);
  feltMap.wrapS = feltMap.wrapT = THREE.ClampToEdgeWrapping;
  const feltBump = canvasTexture(feltBumpTexture(), { srgb: false, repeatX: 16, repeatY: 8 });
  const feltMat = new THREE.MeshStandardMaterial({
    map: feltMap,
    bumpMap: feltBump,
    bumpScale: 0.35,
    roughness: 0.93,
    metalness: 0.0,
    color: '#ffffff',
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    map: feltMap,
    color: '#d7eee0',
    roughness: 0.9,
    metalness: 0.0,
  });

  const bed = new THREE.Mesh(new THREE.PlaneGeometry(HL * 2, HW * 2, 1, 1), feltMat);
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = BED_Y;
  bed.receiveShadow = true;
  table.add(bed);

  // Slate bed slab under the cloth
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(HL * 2 + 0.08, 0.05, HW * 2 + 0.08),
    new THREE.MeshStandardMaterial({ color: '#151312', roughness: 0.85 }),
  );
  slab.position.y = BED_Y - 0.026;
  slab.receiveShadow = true;
  table.add(slab);

  // Subtle gold felt crest near the head of the table
  const decalMat = new THREE.MeshBasicMaterial({
    map: feltDecalTexture(), transparent: true, opacity: 0.6, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.16), decalMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(-0.63, BED_Y + 0.0015, 0);
  table.add(decal);

  // --- Cushions ------------------------------------------------------------
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(0, 0.025);
  profile.lineTo(0.016, CUSHION_H);
  profile.lineTo(CUSHION_W, CUSHION_H);
  profile.lineTo(CUSHION_W, 0);
  profile.closePath();

  for (const c of CUSHIONS) {
    const len = c.max - c.min;
    const geo = new THREE.ExtrudeGeometry(profile, { depth: len, bevelEnabled: false, steps: 1, curveSegments: 1 });
    const mesh = new THREE.Mesh(geo, cushionMat);
    mesh.position.y = BED_Y;
    if (c.axis === 'z') {
      // local +x -> outward z, local +z -> along x
      const s = Math.sign(c.pos);
      mesh.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      mesh.position.x = s > 0 ? c.max : c.min;
      mesh.position.z = c.pos;
    } else {
      const s = Math.sign(c.pos);
      mesh.rotation.y = s > 0 ? 0 : Math.PI;
      mesh.position.x = c.pos;
      mesh.position.z = s > 0 ? c.min : c.max;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    table.add(mesh);
  }

  // --- Wooden rail ring ----------------------------------------------------
  const ix = HL + FRAME_INNER, iz = HW + FRAME_INNER;
  const ox = HL + FRAME_OUTER, oz = HW + FRAME_OUTER;
  const ringShape = new THREE.Shape();
  ringShape.moveTo(-ox, -oz); ringShape.lineTo(ox, -oz); ringShape.lineTo(ox, oz); ringShape.lineTo(-ox, oz); ringShape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-ix, -iz); hole.lineTo(-ix, iz); hole.lineTo(ix, iz); hole.lineTo(ix, -iz); hole.closePath();
  ringShape.holes.push(hole);
  const railGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: RAIL_DEPTH, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 2,
  });
  railGeo.rotateX(-Math.PI / 2);
  const rail = new THREE.Mesh(railGeo, railMat);
  rail.position.y = RAIL_BASE;
  rail.castShadow = true; rail.receiveShadow = true;
  table.add(rail);

  // Fine brass inlay lines on the rail top
  const inlayShape = new THREE.Shape();
  const o1 = FRAME_OUTER - 0.016, i1 = FRAME_INNER + 0.012;
  inlayShape.moveTo(-(HL + o1), -(HW + o1)); inlayShape.lineTo(HL + o1, -(HW + o1)); inlayShape.lineTo(HL + o1, HW + o1); inlayShape.lineTo(-(HL + o1), HW + o1); inlayShape.closePath();
  const inlayHole = new THREE.Path();
  inlayHole.moveTo(-(HL + i1), -(HW + i1)); inlayHole.lineTo(-(HL + i1), HW + i1); inlayHole.lineTo(HL + i1, HW + i1); inlayHole.lineTo(HL + i1, -(HW + i1)); inlayHole.closePath();
  inlayShape.holes.push(inlayHole);
  const inlayGeo = new THREE.ShapeGeometry(inlayShape);
  inlayGeo.rotateX(-Math.PI / 2);
  const inlay = new THREE.Mesh(inlayGeo, new THREE.MeshStandardMaterial({ color: '#a98445', metalness: 0.65, roughness: 0.35 }));
  inlay.scale.z = -1;
  // ShapeGeometry flip: build manually with a thin line loop instead, avoiding mirrored geometry.
  table.remove(inlay);
  void inlay;

  // Use four brass strips for a crisp inlay line around the rail top.
  const stripMat = new THREE.MeshStandardMaterial({ color: '#b28b4c', metalness: 0.75, roughness: 0.32 });
  const stripW = 0.004, lineOff = FRAME_OUTER - 0.017;
  const inlayY = RAIL_TOP + 0.0004;
  for (const s of [1, -1]) {
    const lx = new THREE.Mesh(new THREE.BoxGeometry((HL + lineOff) * 2, 0.0008, stripW), stripMat);
    lx.position.set(0, inlayY, s * (HW + lineOff)); table.add(lx);
    const lz = new THREE.Mesh(new THREE.BoxGeometry(stripW, 0.0008, (HW + lineOff) * 2), stripMat);
    lz.position.set(s * (HL + lineOff), inlayY, 0); table.add(lz);
  }

  // --- Diamond sights ------------------------------------------------------
  const sightMat = new THREE.MeshPhysicalMaterial({
    color: '#f4ead2', roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, emissive: '#3a2e18', emissiveIntensity: 0.15,
  });
  const sightGeo = new THREE.BoxGeometry(0.016, 0.0024, 0.016);
  const sightMid = (FRAME_INNER + FRAME_OUTER) / 2;
  const addSight = (x, z) => {
    const m = new THREE.Mesh(sightGeo, sightMat);
    m.position.set(x, RAIL_TOP + 0.0008, z);
    m.rotation.y = Math.PI / 4;
    table.add(m);
  };
  for (const s of [1, -1]) {
    for (const k of [-3, -2, -1, 1, 2, 3]) addSight((k * HL) / 4, s * (HW + sightMid));
    for (const k of [-1, 0, 1]) addSight(s * (HL + sightMid), (k * HW) / 2);
  }

  // --- Pockets -------------------------------------------------------------
  const wellMat = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.95, metalness: 0.0, side: THREE.BackSide });
  const holeMat = new THREE.MeshBasicMaterial({ color: '#030404' });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: '#1b130f', roughness: 0.38, metalness: 0.15, clearcoat: 0.5 });
  const rimGoldMat = brassMat;
  for (const p of POCKETS) {
    // Dark hole lid at rail height (balls sink behind it).
    const hole = new THREE.Mesh(new THREE.CircleGeometry(p.holeR, 56), holeMat);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(p.x, RAIL_TOP + 0.0012, p.z);
    table.add(hole);

    // Black inner well visible at grazing angles.
    const well = new THREE.Mesh(new THREE.CylinderGeometry(p.holeR * 0.985, p.holeR * 0.8, 0.30, 40, 1, true), wellMat);
    well.position.set(p.x, RAIL_TOP - 0.15, p.z);
    table.add(well);

    // Leather-look rim with a thin brass ring.
    const rim = new THREE.Mesh(new THREE.TorusGeometry(p.holeR + 0.006, 0.0095, 14, 56), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(p.x, RAIL_TOP + 0.004, p.z);
    rim.castShadow = true; rim.receiveShadow = true;
    table.add(rim);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(p.holeR + 0.0165, 0.0022, 8, 56), rimGoldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(p.x, RAIL_TOP + 0.0055, p.z);
    table.add(ring);
  }

  // --- Apron / frame -------------------------------------------------------
  const apronH = 0.13, apronT = 0.075;
  const apronY = BED_Y + 0.001 - apronH / 2; // top meets underside of rail
  const addApron = (w, d, x, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, apronH, d), bodyMat);
    m.position.set(x, apronY, z);
    m.castShadow = true; m.receiveShadow = true;
    table.add(m);
  };
  addApron(ox * 2 - 0.012, apronT, 0, oz - apronT / 2);
  addApron(ox * 2 - 0.012, apronT, 0, -(oz - apronT / 2));
  addApron(apronT, (oz - apronT) * 2, ox - apronT / 2, 0);
  addApron(apronT, (oz - apronT) * 2, -(ox - apronT / 2), 0);

  // Lower bead trim on apron
  const beadMat = woodMat(mahogany, { rx: 1.2, ry: 0.1, roughness: 0.3 });
  const addBead = (w, d, x, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.018, d), beadMat);
    m.position.set(x, apronY - apronH / 2 + 0.02, z);
    table.add(m);
  };
  addBead(ox * 2 + 0.012, apronT + 0.018, 0, oz - apronT / 2);
  addBead(ox * 2 + 0.012, apronT + 0.018, 0, -(oz - apronT / 2));
  addBead(apronT + 0.018, (oz - apronT) * 2, ox - apronT / 2, 0);
  addBead(apronT + 0.018, (oz - apronT) * 2, -(ox - apronT / 2), 0);

  // Brass plaque on the player-facing apron
  {
    const c = makeCanvas(768, 128);
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#d9b873'); gr.addColorStop(0.5, '#b28b4c'); gr.addColorStop(1, '#8d6a31');
    g.fillStyle = gr; g.fillRect(0, 0, 768, 128);
    g.strokeStyle = 'rgba(40,25,8,0.75)'; g.lineWidth = 5; g.strokeRect(7, 7, 754, 114);
    g.fillStyle = '#2b1c0a';
    g.font = '400 72px "Bebas Neue", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('M I D N I G H T   E I G H T', 384, 68);
    const map = canvasTexture(c);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.008), new THREE.MeshStandardMaterial({ map, metalness: 0.8, roughness: 0.32 }));
    plaque.position.set(0, apronY + 0.008, oz + 0.004);
    table.add(plaque);
  }

  // --- Legs ----------------------------------------------------------------
  const legX = ox - 0.135, legZ = oz - 0.135;
  const legFootMat = new THREE.MeshStandardMaterial({ color: '#b08a4c', metalness: 0.85, roughness: 0.3 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * legX, z = sz * legZ;
    const leg = new THREE.Group();
    leg.position.set(x, 0, z);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.48, 0.118), legMat);
    shaft.position.y = 0.08 + 0.24; shaft.castShadow = true; shaft.receiveShadow = true; leg.add(shaft);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.105, 0.152), legMat);
    upper.position.y = 0.615; upper.castShadow = true; upper.receiveShadow = true; leg.add(upper);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.136, 0.024, 0.136), legFootMat);
    collar.position.y = 0.556; collar.castShadow = true; leg.add(collar);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.062, 0.148), legMat);
    foot.position.y = 0.031; foot.castShadow = true; foot.receiveShadow = true; leg.add(foot);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.012, 0.152), legFootMat);
    cap.position.y = 0.006; cap.castShadow = true; leg.add(cap);
    // slim brass inlay on the front of each leg shaft
    for (const fz of [1, -1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.36, 0.003), legFootMat);
      strip.position.set(0, 0.31, fz * 0.0595);
      leg.add(strip);
    }
    table.add(leg);
  }

  // Stretchers connecting the legs
  const beamMat = woodMat(mahoganyDark, { rx: 1.8, ry: 0.2, roughness: 0.42, clearcoat: 0.4 });
  for (const sz of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(legX * 2 - 0.1, 0.065, 0.058), beamMat);
    beam.position.set(0, 0.175, sz * legZ); beam.castShadow = true; beam.receiveShadow = true; table.add(beam);
  }
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.055, legZ * 2 - 0.1), beamMat);
  cross.position.set(0, 0.16, 0); cross.castShadow = true; cross.receiveShadow = true; table.add(cross);
  const centerLeg = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.47, 0.095), legMat);
  centerLeg.position.set(0, 0.395, 0); centerLeg.castShadow = true; centerLeg.receiveShadow = true; table.add(centerLeg);

  scene.add(table);
  return { group: table, railTop: RAIL_TOP, feltMat };
}

// ---------------------------------------------------------------------------
// Room: floor, rug, walls, pendants, neon and props.
// ---------------------------------------------------------------------------

export function buildRoom(scene, renderer) {
  const room = new THREE.Group();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // --- Floor ---------------------------------------------------------------
  const floorCanvas = floorTexture();
  const floorMap = canvasTexture(floorCanvas, { repeatX: 4, repeatY: 4 });
  floorMap.anisotropy = Math.min(8, maxAniso);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorMap, roughness: 0.46, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.35,
    color: '#b7a28f', envMapIntensity: 0.45,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 11), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0.4);
  floor.receiveShadow = true;
  room.add(floor);

  // --- Rug -----------------------------------------------------------------
  const rugMap = rugTexture();
  rugMap.anisotropy = Math.min(8, maxAniso);
  const rugMat = new THREE.MeshStandardMaterial({ map: rugMap, roughness: 0.96, metalness: 0.0, color: '#ede4d8' });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(5.25, 3.6), rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.008, 0.0);
  rug.receiveShadow = true;
  room.add(rug);
  // Rug fringe strips at short ends
  const fringeMat = new THREE.MeshStandardMaterial({ color: '#d9c9a8', roughness: 0.9 });
  for (const s of [-1, 1]) {
    const fringe = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 3.5), fringeMat);
    fringe.rotation.x = -Math.PI / 2;
    fringe.position.set(s * 2.68, 0.0075, 0);
    room.add(fringe);
  }

  // --- Back wall -----------------------------------------------------------
  const backZ = -3.35;
  const wallGreen = new THREE.MeshStandardMaterial({ color: '#12261f', roughness: 0.9, metalness: 0.0 });
  const woodPanelCanvas = woodTexture({ base: '#3c170d', dark: '#1c0804', light: '#6b2d13', seed: 15, streaks: 80 });
  const panelMat = woodMat(woodPanelCanvas, { rx: 2.2, ry: 0.5, roughness: 0.42, clearcoat: 0.35 });
  const trimMat = woodMat(woodTexture({ base: '#2a0f08', dark: '#120503', light: '#4f200e', seed: 21, streaks: 70 }), { rx: 1.0, ry: 0.2, roughness: 0.38, clearcoat: 0.5 });

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.2), wallGreen);
  backWall.position.set(0, 2.6, backZ);
  backWall.receiveShadow = true;
  room.add(backWall);

  // Wainscoting
  const wainH = 1.12;
  const wain = new THREE.Mesh(new THREE.BoxGeometry(11, wainH, 0.05), panelMat);
  wain.position.set(0, wainH / 2, backZ + 0.03);
  wain.receiveShadow = true;
  room.add(wain);
  // Vertical raised panels
  for (let i = -8; i <= 8; i++) {
    const stile = new THREE.Mesh(new THREE.BoxGeometry(0.045, wainH - 0.08, 0.022), trimMat);
    stile.position.set(i * 0.62, wainH / 2, backZ + 0.062);
    room.add(stile);
  }
  const chairRail = new THREE.Mesh(new THREE.BoxGeometry(11, 0.085, 0.09), trimMat);
  chairRail.position.set(0, wainH + 0.03, backZ + 0.07);
  chairRail.receiveShadow = true; room.add(chairRail);
  const baseboard = new THREE.Mesh(new THREE.BoxGeometry(11, 0.16, 0.08), trimMat);
  baseboard.position.set(0, 0.08, backZ + 0.06); room.add(baseboard);
  const crown = new THREE.Mesh(new THREE.BoxGeometry(11, 0.12, 0.11), trimMat);
  crown.position.set(0, 4.25, backZ + 0.06); room.add(crown);

  // --- Side walls ----------------------------------------------------------
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 5.2), wallGreen);
    wall.position.set(s * 4.6, 2.6, depthCenter(backZ, 5.2));
    wall.rotation.y = -s * Math.PI / 2;
    room.add(wall);
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.06, wainH, 9.5), panelMat);
    sw.position.set(s * 4.57, wainH / 2, depthCenter(backZ, 5.2));
    room.add(sw);
    const sr = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 9.5), trimMat);
    sr.position.set(s * 4.54, wainH + 0.03, depthCenter(backZ, 5.2));
    room.add(sr);
  }

  // --- Neon sign -----------------------------------------------------------
  const neonMap = neonSignTexture();
  neonMap.anisotropy = Math.min(8, maxAniso);
  const neonMat = new THREE.MeshBasicMaterial({
    map: neonMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.95,
  });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.125), neonMat);
  neon.position.set(0, 2.86, backZ + 0.085);
  room.add(neon);
  // Backing board
  const board = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.98, 0.035), new THREE.MeshStandardMaterial({ color: '#0b1210', roughness: 0.75 }));
  board.position.set(0, 2.86, backZ + 0.065);
  room.add(board);
  // Subtle neon glow on wall using additive planes
  const glowCanvas = makeCanvas(256, 128);
  {
    const g = glowCanvas.getContext('2d');
    const gr = g.createRadialGradient(128, 64, 8, 128, 64, 128);
    gr.addColorStop(0, 'rgba(255,180,90,0.55)'); gr.addColorStop(0.4, 'rgba(255,140,60,0.16)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  }
  const glowTex = canvasTexture(glowCanvas);
  const wallGlow = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  wallGlow.position.set(0, 2.9, backZ + 0.04);
  room.add(wallGlow);
  const neonLight = new THREE.PointLight('#ffb25e', 7, 6, 2);
  neonLight.position.set(0, 2.8, backZ + 0.6);
  room.add(neonLight);

  // --- Framed posters ------------------------------------------------------
  const addPoster = (x, y, w, h, kind) => {
    const grp = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.09, h + 0.09, 0.05), new THREE.MeshStandardMaterial({ color: '#1c120b', roughness: 0.42, metalness: 0.25 }));
    grp.add(frame);
    const gold = new THREE.Mesh(new THREE.BoxGeometry(w + 0.032, h + 0.032, 0.058), new THREE.MeshStandardMaterial({ color: '#b18a4c', roughness: 0.34, metalness: 0.8 }));
    grp.add(gold);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: posterTexture(kind), roughness: 0.55 }));
    art.position.z = 0.031;
    grp.add(art);
    grp.position.set(x, y, backZ + 0.075);
    room.add(grp);
  };
  addPoster(-3.25, 2.78, 0.92, 1.27, 0);
  addPoster(3.25, 2.78, 0.92, 1.27, 1);

  // --- Bar shelf & bottles (left side of back wall) -------------------------
  const shelfMat = woodMat(woodTexture({ base: '#40200f', dark: '#1a0a04', light: '#6d371b', seed: 33, streaks: 70 }), { rx: 1.4, ry: 0.2, roughness: 0.35, clearcoat: 0.6 });
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.055, 0.26), shelfMat);
  shelf.position.set(-2.0, 1.36, backZ + 0.17); shelf.castShadow = true; shelf.receiveShadow = true; room.add(shelf);
  const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.52, 0.035), new THREE.MeshStandardMaterial({ color: '#0d1714', roughness: 0.7 }));
  shelfBack.position.set(-2.0, 1.62, backZ + 0.065); room.add(shelfBack);
  // small warm strip light under shelf top
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.012, 0.02), new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }));
  strip.position.set(-2.0, 1.565, backZ + 0.3); room.add(strip);

  const bottleColors = ['#2e6f3f', '#6a3212', '#1d4a6e', '#8a6a22', '#4e1e2a', '#2f5f5a'];
  let seed = 13;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 9; i++) {
    const col = bottleColors[i % bottleColors.length];
    const glass = new THREE.MeshPhysicalMaterial({
      color: col, roughness: 0.12, metalness: 0.0, transmission: 0.0, clearcoat: 1, clearcoatRoughness: 0.05,
      transparent: true, opacity: 0.86, emissive: col, emissiveIntensity: 0.12, envMapIntensity: 1.2,
    });
    const h = 0.23 + rnd() * 0.08;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, h, 16), glass);
    const bx = -2.72 + i * 0.18 + (rnd() - 0.5) * 0.03;
    body.position.set(bx, 1.39 + h / 2, backZ + 0.2 + (rnd() - 0.5) * 0.05);
    room.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.018, 0.09, 12), glass);
    neck.position.set(bx, 1.39 + h + 0.04, body.position.z);
    room.add(neck);
    const labelMat = new THREE.MeshStandardMaterial({ color: '#e7d8b2', roughness: 0.8 });
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0435, 0.0435, 0.07, 16, 1, true), labelMat);
    label.position.set(bx, 1.39 + h * 0.52, body.position.z);
    room.add(label);
  }

  // --- Cue rack on the right side of the back wall --------------------------
  const cueWood1 = woodMat(woodTexture({ base: '#b07a3a', dark: '#5c3a14', light: '#e0b271', seed: 41, streaks: 50 }), { rx: 0.3, ry: 2.2, roughness: 0.3, clearcoat: 0.9 });
  const cueWood2 = woodMat(woodTexture({ base: '#3d1b10', dark: '#160805', light: '#74371d', seed: 45, streaks: 40 }), { rx: 0.3, ry: 2.2, roughness: 0.25, clearcoat: 1 });
  const rackBoard = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 0.035), new THREE.MeshStandardMaterial({ color: '#101b17', roughness: 0.72 }));
  rackBoard.position.set(2.05, 2.05, backZ + 0.065); room.add(rackBoard);
  const rackFrame = new THREE.Mesh(new THREE.BoxGeometry(1.33, 0.8, 0.028), trimMat);
  rackFrame.position.set(2.05, 2.05, backZ + 0.055); room.add(rackFrame);
  for (let i = 0; i < 4; i++) {
    const cue = new THREE.Group();
    const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.021, 0.52, 14), i % 2 ? cueWood2 : cueWood1);
    butt.position.y = 0.26; cue.add(butt);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.014, 0.78, 14), new THREE.MeshPhysicalMaterial({ color: '#d8b98b', roughness: 0.35, clearcoat: 0.7 }));
    shaft.position.y = 0.52 + 0.39; cue.add(shaft);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.024, 12), new THREE.MeshStandardMaterial({ color: '#2d6da8', roughness: 0.7 }));
    tip.position.y = 0.52 + 0.78 + 0.012; cue.add(tip);
    cue.position.set(1.62 + i * 0.28, 1.7, backZ + 0.11);
    cue.rotation.z = (i - 1.5) * 0.012;
    room.add(cue);
  }
  const hookMat = new THREE.MeshStandardMaterial({ color: '#b08a4c', metalness: 0.8, roughness: 0.35 });
  for (const yy of [1.68, 2.32]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.13, 0.03, 0.05), hookMat);
    bar.position.set(2.05, yy, backZ + 0.11); room.add(bar);
  }

  // --- Pendant lamps & lights ------------------------------------------------
  const lamps = [];
  const shadeMat = new THREE.MeshPhysicalMaterial({ color: '#123f31', roughness: 0.32, metalness: 0.35, clearcoat: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  const innerShadeMat = new THREE.MeshStandardMaterial({ color: '#f6e5bd', roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide, emissive: '#e7b46a', emissiveIntensity: 0.25 });
  const brassLampMat = new THREE.MeshStandardMaterial({ color: '#c7a15a', metalness: 0.9, roughness: 0.24, envMapIntensity: 1.1 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff1cf', toneMapped: false });

  const glowTex2 = (() => {
    const c = makeCanvas(256, 256);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,232,180,0.95)');
    gr.addColorStop(0.18, 'rgba(255,205,120,0.55)');
    gr.addColorStop(0.5, 'rgba(255,170,70,0.12)');
    gr.addColorStop(1, 'rgba(255,150,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    return canvasTexture(c);
  })();

  const lampPositions = [-0.82, 0, 0.82];
  for (let i = 0; i < 3; i++) {
    const x = lampPositions[i];
    const g = new THREE.Group();
    g.position.set(x, 0, 0.0);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 8), new THREE.MeshStandardMaterial({ color: '#151312', roughness: 0.6 }));
    cord.position.y = 2.53; g.add(cord);
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.04, 20), brassLampMat);
    canopy.position.y = 2.985; g.add(canopy);

    // Dome shade: outer dark green, inner warm reflective
    const domeGeo = new THREE.SphereGeometry(0.24, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const dome = new THREE.Mesh(domeGeo, shadeMat);
    dome.scale.y = 0.85;
    dome.position.y = 1.93; g.add(dome);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.232, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), innerShadeMat);
    inner.scale.y = 0.85; inner.position.y = 1.93; g.add(inner);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.219, 0.012, 12, 48), brassLampMat);
    rim.rotation.x = Math.PI / 2; rim.position.y = 1.93 + Math.cos(Math.PI * 0.56) * 0.204; g.add(rim);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.08, 20), brassLampMat);
    cap.position.y = 2.12; g.add(cap);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), bulbMat);
    bulb.position.y = 1.87; g.add(bulb);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex2, color: '#ffd9a0', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85, toneMapped: false }));
    halo.position.y = 1.86; halo.scale.set(0.95, 0.95, 1); g.add(halo);

    const spot = new THREE.SpotLight('#ffd7a3', 46, 7.5, 0.82, 0.62, 1.7);
    spot.position.set(0, 1.83, 0);
    spot.target.position.set(x * 0.15, BED_Y, 0);
    g.add(spot); g.add(spot.target);

    // tiny bright core through the shade
    const core = new THREE.PointLight('#ffcf95', 2.2, 1.4, 2);
    core.position.set(0, 1.86, 0);
    g.add(core);

    // Visual shade meshes are hidden from overhead camera so they never block the felt.
    g.traverse((o) => { if (o.isMesh || o.isSprite) o.userData.overheadOccluder = true; });
    room.add(g);
    lamps.push(g);
  }

  // Fill light from the camera side so the characters and table front read well.
  const fill = new THREE.PointLight('#ffd9b0', 10, 9, 1.8);
  fill.position.set(1.8, 2.9, 3.2);
  room.add(fill);
  const fill2 = new THREE.PointLight('#7fb6d8', 7, 8, 1.8);
  fill2.position.set(-2.6, 2.6, 1.8);
  room.add(fill2);

  // --- Sconces on back wall --------------------------------------------------
  for (const s of [-1, 1]) {
    const sx = s * 2.35;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.025, 16), brassLampMat);
    base.rotation.x = Math.PI / 2; base.position.set(sx, 1.78, backZ + 0.08); room.add(base);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.12), brassLampMat);
    arm.position.set(sx, 1.78, backZ + 0.14); room.add(arm);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.13, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#f1dcb4', roughness: 0.6, side: THREE.DoubleSide, emissive: '#ffbf73', emissiveIntensity: 0.6 }));
    shade.position.set(sx, 1.83, backZ + 0.2); room.add(shade);
    const scGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex2, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, color: '#ffc27b', toneMapped: false }));
    scGlow.position.set(sx, 1.84, backZ + 0.22); scGlow.scale.set(0.65, 0.65, 1); room.add(scGlow);
    const pl = new THREE.PointLight('#ffbd78', 3.5, 3.2, 2);
    pl.position.set(sx, 1.84, backZ + 0.34); room.add(pl);
  }

  scene.add(room);
  return room;
}

function depthCenter(zBack, length) {
  return zBack + length / 2;
}
