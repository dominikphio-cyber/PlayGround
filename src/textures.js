import * as THREE from 'three';
import { BALL_COLORS, CUE_COLOR } from './constants.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(canvas, { srgb = true, repeatX = 1, repeatY = 1 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  return t;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Polished mahogany / walnut with flowing grain.
export function woodTexture({
  base = '#5a2412', dark = '#2a0e07', light = '#8a4520', seed = 3, size = 512, streaks = 90,
} = {}) {
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(seed);
  const grad = g.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, base);
  grad.addColorStop(0.5, light);
  grad.addColorStop(1, base);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);

  // Broad tonal bands
  for (let i = 0; i < 14; i++) {
    const y = rnd() * size;
    const h = 20 + rnd() * 90;
    const gr = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    const col = rnd() > 0.5 ? light : dark;
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, col + (rnd() > 0.5 ? '33' : '44'));
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, y - h / 2, size, h);
  }

  // Flowing grain lines
  for (let i = 0; i < streaks; i++) {
    const y0 = rnd() * size;
    const amp = 1 + rnd() * 9;
    const freq = 0.006 + rnd() * 0.025;
    const phase = rnd() * Math.PI * 2;
    const isDark = rnd() > 0.35;
    g.strokeStyle = isDark ? dark : light;
    g.globalAlpha = 0.08 + rnd() * 0.28;
    g.lineWidth = 0.5 + rnd() * 2.2;
    g.beginPath();
    for (let x = -5; x <= size + 5; x += 6) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * 0.021 + phase * 2) * amp * 0.3;
      if (x === -5) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;

  // A few subtle knots
  for (let k = 0; k < 3; k++) {
    const cx = rnd() * size, cy = rnd() * size;
    for (let r = 4; r < 24; r += 4) {
      g.strokeStyle = dark;
      g.globalAlpha = 0.12 - r * 0.003;
      g.lineWidth = 1.5;
      g.beginPath();
      g.ellipse(cx, cy, r * 1.9, r * 0.8, 0.2, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  // Fine noise
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 16;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export function makeWoodTexture(opts = {}) {
  return canvasTexture(woodTexture(opts));
}

// Parquet floor: staggered planks running along X.
export function floorTexture() {
  const size = 1024;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(42);
  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 0.5 + rnd() * 0.15;
    for (let p = -1; p < 4; p++) {
      const x = (p + offset) * (size / 3);
      const w = size / 3;
      const tone = 0.72 + rnd() * 0.5;
      const baseR = 92 * tone, baseG = 54 * tone, baseB = 28 * tone;
      const gr = g.createLinearGradient(x, r * rowH, x + w, r * rowH + rowH);
      gr.addColorStop(0, `rgb(${baseR * 0.82 | 0},${baseG * 0.82 | 0},${baseB * 0.82 | 0})`);
      gr.addColorStop(0.5, `rgb(${baseR | 0},${baseG | 0},${baseB | 0})`);
      gr.addColorStop(1, `rgb(${baseR * 0.86 | 0},${baseG * 0.86 | 0},${baseB * 0.86 | 0})`);
      g.fillStyle = gr;
      g.fillRect(x, r * rowH, w, rowH);
      // grain
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(${20 + rnd() * 40 | 0},${10 + rnd() * 20 | 0},4,${0.06 + rnd() * 0.12})`;
        g.lineWidth = 0.6 + rnd() * 1.6;
        const y = r * rowH + rnd() * rowH;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + w * 0.3, y + (rnd() - 0.5) * 14, x + w * 0.6, y + (rnd() - 0.5) * 14, x + w, y + (rnd() - 0.5) * 8);
        g.stroke();
      }
      // plank seams
      g.strokeStyle = 'rgba(10,5,2,0.75)';
      g.lineWidth = 3;
      g.strokeRect(x, r * rowH, w, rowH);
    }
  }
  return c;
}

// Subtle woven green baize for the bed (1024x512 matches 2:1 playing surface).
export function feltTexture() {
  const W = 1024, H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = mulberry32(7);
  const gr = g.createRadialGradient(W * 0.5, H * 0.48, H * 0.1, W * 0.5, H * 0.5, W * 0.62);
  gr.addColorStop(0, '#147952');
  gr.addColorStop(0.55, '#0d6a47');
  gr.addColorStop(1, '#084c34');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);

  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 17;
    d[i] = Math.max(0, d[i] + n * 0.5);
    d[i + 1] = Math.max(0, d[i + 1] + n);
    d[i + 2] = Math.max(0, d[i + 2] + n * 0.8);
  }
  g.putImageData(img, 0, 0);

  // Fine fibres
  for (let i = 0; i < 2200; i++) {
    const x = rnd() * W, y = rnd() * H;
    const light = rnd() > 0.45;
    g.strokeStyle = light ? `rgba(150,230,190,${0.025 + rnd() * 0.04})` : `rgba(0,25,15,${0.03 + rnd() * 0.05})`;
    g.lineWidth = 0.5 + rnd() * 0.8;
    const a = rnd() * Math.PI, l = 2 + rnd() * 7;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return c;
}

export function feltBumpTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const rnd = mulberry32(19);
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + rnd() * 60;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Ball skin: solid or striped, with two white number discs on opposite sides.
export function ballTexture(id) {
  const W = 1024, H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = mulberry32(100 + id * 13);

  if (id === 0) {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#fffdf5');
    gr.addColorStop(0.5, CUE_COLOR);
    gr.addColorStop(1, '#e6dfd0');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // "Measle" cue ball dots make spin and roll visible.
    const dots = [
      [W * 0.125, H * 0.5], [W * 0.375, H * 0.5], [W * 0.625, H * 0.5], [W * 0.875, H * 0.5],
      [W * 0.25, H * 0.25], [W * 0.75, H * 0.75],
    ];
    for (const [x, y] of dots) {
      const rg = g.createRadialGradient(x - 8, y - 8, 2, x, y, 26);
      rg.addColorStop(0, '#e0483f');
      rg.addColorStop(1, '#a81e1e');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x, y, 23, 0, Math.PI * 2); g.fill();
    }
  } else {
    const color = BALL_COLORS[id];
    const stripe = id > 8;
    // Base
    g.fillStyle = stripe ? '#f5f1e6' : color;
    g.fillRect(0, 0, W, H);

    if (stripe) {
      const bandTop = H * 0.265, bandBot = H * 0.735;
      const gr = g.createLinearGradient(0, bandTop - 8, 0, bandTop + 8);
      gr.addColorStop(0, 'rgba(245,241,230,1)');
      gr.addColorStop(1, color);
      g.fillStyle = color;
      g.fillRect(0, bandTop, W, bandBot - bandTop);
      g.fillStyle = gr; g.fillRect(0, bandTop - 8, W, 16);
      const gr2 = g.createLinearGradient(0, bandBot - 8, 0, bandBot + 8);
      gr2.addColorStop(0, color);
      gr2.addColorStop(1, 'rgba(245,241,230,1)');
      g.fillStyle = gr2; g.fillRect(0, bandBot - 8, W, 16);
      // Soft edge highlight on band
      const sheen = g.createLinearGradient(0, bandTop, 0, bandBot);
      sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
      sheen.addColorStop(0.25, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.8, 'rgba(0,0,0,0)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.2)');
      g.fillStyle = sheen;
      g.fillRect(0, bandTop, W, bandBot - bandTop);
    } else {
      // Subtle equator shading so solid balls read as glossy spheres
      const sheen = g.createLinearGradient(0, 0, 0, H);
      sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
      g.fillStyle = sheen;
      g.fillRect(0, 0, W, H);
    }

    // Number discs
    for (const u of [0.25, 0.75]) {
      const cx = W * u, cy = H * 0.5, r = 61;
      const disc = g.createRadialGradient(cx - 14, cy - 16, 5, cx, cy, r);
      disc.addColorStop(0, '#fffdf7');
      disc.addColorStop(0.82, '#f3eee2');
      disc.addColorStop(1, '#d9d2c2');
      g.fillStyle = disc;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.16)';
      g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, cy, r - 1, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#131313';
      g.font = '900 68px Georgia, "Times New Roman", serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(id), cx, cy + 4);
    }
  }

  // Subtle phenolic speckle so the surface never looks like flat vector art.
  for (let i = 0; i < 1700; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  return canvasTexture(c, { repeatX: 1, repeatY: 1 });
}

export function rugTexture() {
  const W = 1024, H = 704;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = mulberry32(77);
  // Field
  const gr = g.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, W * 0.62);
  gr.addColorStop(0, '#5c1a27');
  gr.addColorStop(0.65, '#3f111c');
  gr.addColorStop(1, '#260a12');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);

  // Borders
  const border = (inset, width, color) => {
    g.strokeStyle = color; g.lineWidth = width;
    g.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
  };
  border(30, 42, '#101d31');
  border(58, 5, '#c9a35b');
  border(72, 2, '#c9a35b');
  border(102, 4, '#101d31');
  border(96, 2, '#c9a35b');

  // Border repeating diamonds
  const gold = '#c9a35b', cream = '#e7d3a4', navy = '#13233c', red = '#7a2231';
  const diamond = (x, y, s, fill, stroke) => {
    g.beginPath();
    g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y);
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 3; g.stroke(); }
  };
  for (let x = 150; x < W - 120; x += 78) {
    diamond(x, 51, 17, navy, gold);
    diamond(x + 39, 51, 6, red, null);
    diamond(x, H - 51, 17, navy, gold);
    diamond(x + 39, H - 51, 6, red, null);
  }
  for (let y = 120; y < H - 100; y += 78) {
    diamond(51, y, 17, navy, gold);
    diamond(51, y + 39, 6, red, null);
    diamond(W - 51, y, 17, navy, gold);
    diamond(W - 51, y + 39, 6, red, null);
  }

  // Corner rosettes
  const rosettes = [[51, 51], [W - 51, 51], [51, H - 51], [W - 51, H - 51]];
  for (const [x, y] of rosettes) {
    diamond(x, y, 26, red, gold);
    diamond(x, y, 12, cream, null);
    diamond(x, y, 5, navy, null);
  }

  // Central medallion
  const cx = W / 2, cy = H / 2;
  const petal = (s, fill, stroke) => {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 === 0 ? s : s * 0.72;
      const px = cx + Math.cos(a) * rr * 1.22, py = cy + Math.sin(a) * rr;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fillStyle = fill; g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 4; g.stroke(); }
  };
  petal(210, navy, gold);
  petal(186, red, null);
  petal(154, '#23385a', gold);
  petal(120, cream, null);
  petal(92, red, gold);
  g.beginPath(); g.ellipse(cx, cy, 66, 54, 0, 0, Math.PI * 2);
  g.fillStyle = navy; g.fill(); g.strokeStyle = gold; g.lineWidth = 4; g.stroke();
  g.beginPath(); g.arc(cx, cy, 34, 0, Math.PI * 2);
  g.fillStyle = '#f1e4c2'; g.fill();
  g.fillStyle = '#15171a'; g.font = '900 44px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('8', cx, cy + 3);

  // Corner spandrels
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const px = cx + sx * 300, py = cy + sy * 158;
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = k % 2 ? gold : '#23385a';
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(px, py, 58 - k * 15, 90 - k * 22, 0, 0, Math.PI * 2);
      g.stroke();
    }
    diamond(px, py, 16, red, gold);
  }

  // Aged weave noise + fringe on short ends is implied by edge stripes.
  for (let i = 0; i < 16000; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,240,210,0.035)' : 'rgba(0,0,0,0.06)';
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1);
  }
  const t = canvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Transparent decal printed on the baize near the head of the table.
export function feltDecalTexture() {
  const W = 1024, H = 192;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.strokeStyle = 'rgba(224,190,112,0.8)';
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(120, 56); g.lineTo(904, 56); g.stroke();
  g.beginPath(); g.moveTo(120, 136); g.lineTo(904, 136); g.stroke();
  // small diamond finials
  for (const x of [84, 940]) {
    g.save(); g.translate(x, 96); g.rotate(Math.PI / 4);
    g.fillStyle = 'rgba(224,190,112,0.85)'; g.fillRect(-13, -13, 26, 26);
    g.restore();
  }
  g.fillStyle = 'rgba(238,213,155,0.95)';
  g.font = '600 88px "Bebas Neue", "Arial Narrow", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('M I D N I G H T   E I G H T', W / 2, 100);
  return canvasTexture(c);
}

// Neon sign for the back wall: returns { map, emissiveMap } sharing one drawing.
export function neonSignTexture() {
  const W = 1280, H = 360;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);

  // Outer frame tube
  g.save();
  g.strokeStyle = '#ffcf6a';
  g.shadowColor = '#ffae2e';
  g.shadowBlur = 28;
  g.lineWidth = 10;
  g.lineJoin = 'round';
  g.beginPath();
  g.roundRect(34, 40, W - 68, H - 112, 42);
  g.stroke();
  g.stroke();
  g.restore();

  // Main lettering
  g.save();
  g.font = '400 150px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#ff8a2a';
  g.shadowBlur = 42;
  g.fillStyle = '#ffe7b0';
  g.fillText('MIDNIGHT EIGHT', W / 2, 150);
  g.shadowBlur = 12;
  g.fillStyle = '#fff8e8';
  g.fillText('MIDNIGHT EIGHT', W / 2, 150);
  g.restore();

  // Subtitle
  g.save();
  g.font = '500 52px Outfit, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = '#27d4ff';
  g.shadowBlur = 26;
  g.fillStyle = '#b8f2ff';
  g.fillText('B I L L I A R D S   ·   B A R   ·   C L U B', W / 2, 252);
  g.shadowBlur = 8;
  g.fillStyle = '#f2fcff';
  g.fillText('B I L L I A R D S   ·   B A R   ·   C L U B', W / 2, 252);
  g.restore();

  return canvasTexture(c);
}

// Framed vintage-style poster art.
export function posterTexture(kind = 0) {
  const W = 640, H = 880;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = mulberry32(31 + kind * 7);
  if (kind === 0) {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#0c3a34'); gr.addColorStop(1, '#071c1d');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // big 8-ball
    const cx = W / 2, cy = 360, R = 178;
    const ball = g.createRadialGradient(cx - 60, cy - 70, 20, cx, cy, R + 30);
    ball.addColorStop(0, '#4a4a52'); ball.addColorStop(0.35, '#1b1b20'); ball.addColorStop(1, '#050506');
    g.fillStyle = ball; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f3eedf'; g.beginPath(); g.arc(cx, cy - 10, 72, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#151515'; g.font = '900 104px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('8', cx, cy + 2);
    // ball shadow
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.ellipse(cx, cy + R + 28, 165, 28, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#d7b46b'; g.lineWidth = 4; g.strokeRect(28, 28, W - 56, H - 56);
    g.fillStyle = '#e7c47e'; g.font = '400 108px "Bebas Neue", Impact, sans-serif';
    g.fillText('RACK \'EM UP', cx, 690);
    g.font = '500 34px Outfit, Arial, sans-serif'; g.fillStyle = 'rgba(235,225,205,0.75)';
    g.fillText('EVERY NIGHT · 8 PM · TABLE 1', cx, 762);
  } else {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#3a1518'); gr.addColorStop(1, '#15090b');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    const colors = ['#e2b23a', '#f1eadb', '#c7343a', '#2f65c8', '#6c3ca6', '#e17a25', '#2e8a55'];
    // triangle of balls
    const startX = W / 2, startY = 220, gap = 74;
    let k = 0;
    for (let row = 0; row < 5; row++) for (let j = 0; j <= row; j++) {
      const x = startX + (j - row / 2) * gap * 0.95;
      const y = startY + row * gap * 0.84;
      const col = colors[(k++ * 3) % colors.length];
      const rg = g.createRadialGradient(x - 15, y - 16, 4, x, y, 38);
      rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.22, col); rg.addColorStop(1, '#1a0c0c');
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, 34, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = '#d7b46b'; g.lineWidth = 4; g.strokeRect(28, 28, W - 56, H - 56);
    g.fillStyle = '#eed8a8'; g.font = '400 112px "Bebas Neue", Impact, sans-serif'; g.textAlign = 'center';
    g.fillText('STAY SHARP', W / 2, 690);
    g.font = '500 34px Outfit, Arial, sans-serif'; g.fillStyle = 'rgba(235,225,205,0.75)';
    g.fillText('MIDNIGHT EIGHT BILLIARDS CLUB', W / 2, 762);
  }
  return canvasTexture(c);
}

// Round name badge sprite above each blocky avatar.
export function nameTagTexture(text, accent = '#ffd24a') {
  const W = 512, H = 160;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
  g.fillStyle = 'rgba(10,13,15,0.86)';
  g.beginPath(); g.roundRect(34, 34, W - 68, 86, 43); g.fill();
  g.restore();
  g.strokeStyle = accent; g.lineWidth = 4;
  g.beginPath(); g.roundRect(34, 34, W - 68, 86, 43); g.stroke();
  g.fillStyle = accent;
  g.beginPath(); g.arc(82, 77, 12, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f8f4e8';
  g.font = '700 52px Outfit, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, W / 2 + 18, 79);
  const t = canvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Soft round halo sprite for lamps.
export function glowTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,236,190,1)');
  gr.addColorStop(0.22, 'rgba(255,205,120,0.55)');
  gr.addColorStop(0.55, 'rgba(255,160,60,0.13)');
  gr.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return canvasTexture(c);
}

// Tiny chalk block label.
export function labelCanvas(text, { w = 512, h = 128, bg = '#0b1a17', fg = '#f7ecd4', font = '700 54px Outfit, Arial, sans-serif' } = {}) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 3);
  return c;
}
