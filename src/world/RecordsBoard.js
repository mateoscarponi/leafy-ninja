import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mat4 } from './StaticBuilder.js';
import { makeCanvas, canvasTexture, roundRect, FONT_DISPLAY, FONT_MONO } from './textures.js';

// ─────────────────────────────────────────────────────────────────────────────
//  CARTEL DE RÉCORDS — entre la torre de la zona 1 y el farol, de frente al
//  puente por donde se llega. Por zona: quién tiene el récord y en cuánto.
//  Los números de zona son "de vóxel": cada píxel de un dígito 5×7 se pinta
//  como un cubito con luz arriba y sombra abajo, como el resto del mundo.
// ─────────────────────────────────────────────────────────────────────────────
// Justo entre el farol (x 2.0) y la base de la torre (borde en x ≈ -1.6),
// a la altura del farol.
export const RECORDS_BOARD = { x: 0.2, z: -35.9, ring: 3.3 };

const TAU = Math.PI * 2;
const rbox = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

// Dígitos 5×7 (una fila por string).
const DIGITS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};
// Iconos chiquitos en píxeles: corona (récord), trofeo y cronómetro (título).
const CROWN = ['1010101', '1111111', '1111111', '0111110'];
const TROPHY = ['1111111', '1111111', '0111110', '0011100', '0001000', '0011100', '0111110'];
const WATCH = ['0011100', '0001000', '0111110', '1100011', '1101001', '1100111', '0111110'];

// Paletas de vóxel: cara, luz de arriba, sombra de abajo, canto (extrusión).
const GOLD = { face: '#F0C674', hi: '#FFE7B0', lo: '#C9922F', side: '#6B4224' };
const GOLD_HOT = { face: '#FFD98C', hi: '#FFF4D6', lo: '#E0A63C', side: '#7A4D2A' };

// Pinta un bitmap como bloques con volumen.
function voxels(ctx, rows, x, y, s, pal) {
  const d = Math.max(2, Math.round(s * 0.32));
  // Canto: todo el dibujo corrido hacia abajo a la derecha.
  ctx.fillStyle = pal.side;
  rows.forEach((r, j) => {
    for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(x + i * s + d, y + j * s + d, s, s);
  });
  rows.forEach((r, j) => {
    for (let i = 0; i < r.length; i++) {
      if (r[i] !== '1') continue;
      const px = x + i * s;
      const py = y + j * s;
      ctx.fillStyle = pal.face;
      ctx.fillRect(px, py, s, s);
      const b = Math.max(1, Math.round(s * 0.22));
      // Luz solo en los bordes de arriba/izquierda que no tocan otro bloque.
      ctx.fillStyle = pal.hi;
      if (j === 0 || rows[j - 1][i] !== '1') ctx.fillRect(px, py, s, b);
      if (i === 0 || r[i - 1] !== '1') ctx.fillRect(px, py, b, s);
      ctx.fillStyle = pal.lo;
      if (j === rows.length - 1 || rows[j + 1][i] !== '1') ctx.fillRect(px, py + s - b, s, b);
      if (i === r.length - 1 || r[i + 1] !== '1') ctx.fillRect(px + s - b, py, b, s);
    }
  });
}

function voxelNumber(ctx, n, cx, cy, s, pal) {
  const str = String(n).padStart(2, '0');
  const gap = s;
  const w = str.length * 5 * s + (str.length - 1) * gap;
  let x = Math.round(cx - w / 2);
  const y = Math.round(cy - (7 * s) / 2);
  for (const ch of str) {
    voxels(ctx, DIGITS[ch], x, y, s, pal);
    x += 5 * s + gap;
  }
}

// "19.340" (ms → s con milésimas).
export const fmtTime = (ms) => (ms / 1000).toFixed(3);

function fit(ctx, text, max, size, weight, family) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > max && s > 12) {
    s -= 1;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

/**
 * Dibuja el cartel completo.
 * zones: [{ name, flag: [fondo, tinta] }], board: [{ name, ms } | null],
 * pb: [ms | null] (solo en el panel), flash: { z, k } (récord nuevo, k 1→0),
 * t: tiempo para las chispas.
 */
export function drawRecords(canvas, { title = 'RECORDS', foot = 'FASTEST FROM START TO FLAG', zones = [], board = [], pb = null, flash = null, t = 0, emptyText = 'Be the first', zoneLabel = 'ZONE' }) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const S = w / 1024; // todo está pensado a 1024 de ancho
  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Papel con vetas, como el cartel de viajes.
  const paper = ctx.createLinearGradient(0, 0, 0, h);
  paper.addColorStop(0, '#F3E9D7');
  paper.addColorStop(1, '#E2CFAB');
  ctx.fillStyle = paper;
  roundRect(ctx, 0, 0, w, h, 40 * S);
  ctx.fill();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = '#8F5624';
  ctx.lineWidth = 3 * S;
  for (let i = 0; i < 16; i++) {
    const y = (40 + i * 50) * S;
    ctx.beginPath();
    ctx.moveTo(24 * S, y);
    ctx.bezierCurveTo(w * 0.3, y - 14 * S, w * 0.62, y + 16 * S, w - 24 * S, y - 6 * S);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Título: franja oscura con trofeo y cronómetro de vóxel.
  const hx = 26 * S;
  const hy = 22 * S;
  const hw = w - 52 * S;
  const hh = 104 * S;
  ctx.fillStyle = '#2C211A';
  roundRect(ctx, hx, hy, hw, hh, 26 * S);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 220, 170, 0.08)';
  roundRect(ctx, hx + 6 * S, hy + 6 * S, hw - 12 * S, hh * 0.42, 20 * S);
  ctx.fill();
  voxels(ctx, TROPHY, hx + 40 * S, hy + hh / 2 - 3.5 * 8 * S, 8 * S, GOLD);
  voxels(ctx, WATCH, hx + hw - 40 * S - 7 * 8 * S, hy + hh / 2 - 3.5 * 8 * S, 8 * S, GOLD);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fit(ctx, title, hw - 260 * S, 62 * S, 800, FONT_DISPLAY);
  ctx.fillStyle = '#6B4224';
  ctx.fillText(title, w / 2 + 3 * S, hy + hh / 2 + 5 * S);
  ctx.fillStyle = '#F0C674';
  ctx.fillText(title, w / 2, hy + hh / 2 + 1 * S);

  // Filas: una por zona.
  const top = hy + hh + 18 * S;
  const bottom = h - 56 * S;
  const n = Math.max(1, zones.length);
  const gap = 10 * S;
  const rh = (bottom - top - gap * (n - 1)) / n;
  zones.forEach((z, i) => {
    const level = i + 1;
    const rec = board[i] || null;
    const y = top + i * (rh + gap);
    const rx = 26 * S;
    const rw = w - 52 * S;
    const hot = flash && flash.z === level ? flash.k : 0;

    // Fondo de la fila (dorado que late si es un récord recién hecho).
    ctx.fillStyle = 'rgba(94, 58, 31, 0.09)';
    roundRect(ctx, rx, y, rw, rh, 20 * S);
    ctx.fill();
    if (hot > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(t * 9);
      ctx.globalAlpha = Math.min(1, hot * 1.6) * (0.55 + 0.35 * pulse);
      ctx.fillStyle = '#F0C674';
      roundRect(ctx, rx, y, rw, rh, 20 * S);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Placa oscura con el número de vóxel.
    const pw = 150 * S;
    const ph = rh - 12 * S;
    const px = rx + 8 * S;
    const py = y + 6 * S;
    ctx.fillStyle = '#3D2614';
    roundRect(ctx, px, py, pw, ph, 16 * S);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 220, 170, 0.10)';
    roundRect(ctx, px + 4 * S, py + 4 * S, pw - 8 * S, ph * 0.38, 12 * S);
    ctx.fill();
    // Clavitos en las esquinas de la placa.
    ctx.fillStyle = '#A88A62';
    for (const [ax, ay] of [[px + 12 * S, py + 12 * S], [px + pw - 12 * S, py + 12 * S], [px + 12 * S, py + ph - 12 * S], [px + pw - 12 * S, py + ph - 12 * S]]) {
      ctx.beginPath();
      ctx.arc(ax, ay, 3.2 * S, 0, TAU);
      ctx.fill();
    }
    // "ZONE" arriba del número (misma letra que el título), así se entiende
    // qué es cada número.
    const labelH = 22 * S;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${14 * S}px ${FONT_DISPLAY}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${3 * S}px`;
    ctx.fillStyle = '#1E140D';
    ctx.fillText(zoneLabel, px + pw / 2 + 1.5 * S + 1.5 * S, py + 13 * S + 1.5 * S);
    ctx.fillStyle = hot > 0 ? '#FFE7B0' : '#E9C98E';
    ctx.fillText(zoneLabel, px + pw / 2 + 1.5 * S, py + 13 * S);
    ctx.restore();
    const vs = Math.max(3, Math.floor(Math.min(9 * S, (ph - labelH - 10 * S) / 7.3)));
    voxelNumber(ctx, level, px + pw / 2 - vs * 0.15, py + labelH + (ph - labelH) / 2 - vs * 0.35, vs, hot > 0 ? GOLD_HOT : GOLD);

    // Banderín de la zona + nombre de la zona.
    const tx = px + pw + 26 * S;
    const nameY = y + rh * 0.33;
    const fx = tx;
    const fy = nameY - 11 * S;
    ctx.fillStyle = '#2C211A';
    ctx.fillRect(fx, fy - 2 * S, 3 * S, 24 * S);
    ctx.fillStyle = z.flag?.[0] || '#DBAB52';
    ctx.beginPath();
    ctx.moveTo(fx + 3 * S, fy - 2 * S);
    ctx.lineTo(fx + 25 * S, fy + 5 * S);
    ctx.lineTo(fx + 3 * S, fy + 12 * S);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(44, 33, 26, 0.55)';
    ctx.lineWidth = 1.5 * S;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8F5624';
    ctx.font = `700 ${19 * S}px ${FONT_MONO}`;
    ctx.fillText(String(z.name || `Zone ${level}`).toUpperCase(), tx + 34 * S, nameY + 1 * S);

    // Quién tiene el récord (con corona) o "Be the first".
    const timeW = 230 * S;
    const nameMax = rx + rw - timeW - tx - 20 * S;
    const holderY = y + rh * 0.7;
    if (rec) {
      const cs = 5 * S;
      voxels(ctx, CROWN, tx, holderY - 2 * cs - 3 * S, cs, GOLD);
      const size = fit(ctx, rec.name, nameMax - 50 * S, 36 * S, 700, FONT_DISPLAY);
      ctx.fillStyle = '#2C211A';
      ctx.font = `700 ${size}px ${FONT_DISPLAY}`;
      ctx.fillText(rec.name, tx + 50 * S, holderY + 1 * S);
    } else {
      ctx.fillStyle = 'rgba(94, 58, 31, 0.5)';
      ctx.font = `600 ${30 * S}px ${FONT_DISPLAY}`;
      ctx.fillText(emptyText, tx, holderY + 1 * S);
    }

    // Tiempo.
    ctx.textAlign = 'right';
    const tr = rx + rw - 26 * S;
    const timeY = pb ? y + rh * 0.42 : y + rh * 0.52;
    if (rec) {
      ctx.fillStyle = 'rgba(94, 58, 31, 0.75)';
      ctx.font = `700 ${22 * S}px ${FONT_MONO}`;
      ctx.fillText('s', tr, timeY + 6 * S);
      const sw = ctx.measureText('s').width + 4 * S;
      ctx.fillStyle = '#5E3A1F';
      ctx.font = `800 ${44 * S}px ${FONT_MONO}`;
      ctx.fillText(fmtTime(rec.ms), tr - sw, timeY + 1 * S);
    } else {
      ctx.fillStyle = 'rgba(94, 58, 31, 0.35)';
      ctx.font = `800 ${44 * S}px ${FONT_MONO}`;
      ctx.fillText('--.---', tr, timeY + 1 * S);
    }
    if (pb) {
      ctx.fillStyle = pb[i] != null ? '#8F5624' : 'rgba(94, 58, 31, 0.4)';
      ctx.font = `700 ${18 * S}px ${FONT_MONO}`;
      ctx.fillText(pb[i] != null ? `YOUR BEST ${fmtTime(pb[i])}s` : 'YOUR BEST --', tr, y + rh * 0.8);
    }

    // Chispas alrededor de la fila del récord nuevo.
    if (hot > 0) {
      ctx.fillStyle = '#FFF4D6';
      for (let k = 0; k < 7; k++) {
        const a = k * 2.399 + t * 1.6;
        const sx = rx + ((k * 0.137 + t * 0.21) % 1) * rw;
        const sy = y + rh * (0.15 + 0.7 * (0.5 + 0.5 * Math.sin(a)));
        const r = (5 + 4 * Math.sin(t * 7 + k)) * S * hot;
        if (r <= 0) continue;
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 2);
        ctx.lineTo(sx + r * 0.5, sy - r * 0.5);
        ctx.lineTo(sx + r * 2, sy);
        ctx.lineTo(sx + r * 0.5, sy + r * 0.5);
        ctx.lineTo(sx, sy + r * 2);
        ctx.lineTo(sx - r * 0.5, sy + r * 0.5);
        ctx.lineTo(sx - r * 2, sy);
        ctx.lineTo(sx - r * 0.5, sy - r * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  });

  // Pie.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8F5624';
  ctx.font = `700 ${18 * S}px ${FONT_MONO}`;
  ctx.fillText(foot, w / 2, h - 28 * S);
  ctx.restore();
}

// Arma el cartel en el StaticBuilder del mundo y devuelve el que lo actualiza.
export function buildRecordsBoard(world) {
  const { x, z, ring } = RECORDS_BOARD;
  const b = world.b;
  const p = world.p;
  // Mira hacia +z (al puente).
  const at = (lx, ly, lz, rot = [0, 0, 0]) => mat4([x + lx, ly, z + lz], rot);

  // Postes, tabla, techito y clavos.
  for (const sx of [-1.2, 1.2]) {
    b.add(rbox(0.18, 3.05, 0.18, 0.04), { color: p.woodDark, matrix: at(sx, 1.52, -0.02), collide: true });
    b.add(rbox(0.28, 0.16, 0.28, 0.04), { color: p.walnut, matrix: at(sx, 0.08, -0.02) });
  }
  b.add(rbox(2.3, 1.84, 0.1, 0.05), { color: p.walnut, matrix: at(0, 1.96, 0) });
  b.add(rbox(2.62, 0.09, 0.46, 0.03), { color: p.woodDark, matrix: at(0, 3.0, 0.06, [0.16, 0, 0]) });
  b.add(rbox(2.5, 0.07, 0.12, 0.02), { color: p.walnut, matrix: at(0, 3.08, -0.1) });
  for (const sx of [-1.06, 1.06]) {
    for (const sy of [1.14, 2.78]) b.add(new THREE.SphereGeometry(0.035, 8, 6), { color: p.metal, matrix: at(sx, sy, 0.06) });
  }
  // Trofeo dorado arriba del techo.
  const gold = '#DBAB52';
  b.add(new THREE.CylinderGeometry(0.11, 0.14, 0.06, 12), { color: p.woodDark, matrix: at(0, 3.16, -0.06) });
  b.add(new THREE.CylinderGeometry(0.035, 0.05, 0.12, 10), { color: gold, matrix: at(0, 3.25, -0.06) });
  b.add(new THREE.CylinderGeometry(0.15, 0.07, 0.2, 14), { color: gold, matrix: at(0, 3.41, -0.06) });
  for (const sx of [-1, 1]) b.add(new THREE.TorusGeometry(0.06, 0.016, 6, 14), { color: gold, matrix: at(sx * 0.16, 3.43, -0.06, [0, 0, 0]) });
  b.add(new THREE.SphereGeometry(0.12, 12, 8), { color: p.lampWarm, intensity: 0.9, layer: 'glow', matrix: at(0, 3.62, -0.06) });

  // Luz cálida en el pasto de adelante (el farol de al lado ilumina el cartel).
  b.add(new THREE.PlaneGeometry(3.4, 3.4), { color: p.lampWarm, intensity: 0.22, layer: 'pool', matrix: mat4([x, 0.035, z + 1.4], [-Math.PI / 2, 0, 0]) });

  world.avoid.push({ x, z, r: 1.8 });
  // Anillo para mirar el cartel de cerca.
  // El cartelito "E Records" va abajo (a la altura del anillo): así no tapa el cartel.
  world.zones.push({ id: 'records', action: 'records', x, z: z + ring, radius: 1.7, color: '#F0C674', promptY: 0.35 });
  world.avoid.push({ x, z: z + ring, r: 2.0 });

  // Cara: textura dinámica.
  const canvas = makeCanvas(1024, 800);
  const tex = canvasTexture(canvas, { anisotropy: 8 });
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(2.14, 2.14 * (800 / 1024)),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.22 }),
  );
  face.position.set(x, 1.96, z + 0.056);
  face.receiveShadow = true;
  world.group.add(face);
  return new RecordsBoard({ canvas, tex, center: new THREE.Vector3(x, 1.96, z) });
}

export class RecordsBoard {
  constructor({ canvas, tex, center }) {
    this.canvas = canvas;
    this.tex = tex;
    this.center = center;
    this.info = { zones: [], board: [] };
    this.flash = null; // { z, k }
    this.t = 0;
  }

  set(info) {
    Object.assign(this.info, info);
    this._draw();
  }

  // Récord nuevo en la zona z: la fila late en dorado unos segundos.
  celebrate(z) {
    this.flash = { z, k: 1 };
  }

  _draw() {
    drawRecords(this.canvas, { ...this.info, flash: this.flash, t: this.t });
    this.tex.needsUpdate = true;
  }

  update(dt) {
    this.t += dt;
    if (!this.flash) return;
    this.flash.k -= dt / 4;
    if (this.flash.k <= 0) this.flash = null;
    this._draw();
  }
}
