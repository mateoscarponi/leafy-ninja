import * as THREE from 'three';
import { VoxelGrid } from './Voxels.js';
import { rng, mat4 } from './StaticBuilder.js';
import { treeSets } from '../theme.js';

// ─────────────────────────────────────────────────────────────────────────────
//  EL GRAN ROBLE — el árbol gigante de la zona 5.
//  El tronco sube desde las nubes y se ve desde toda la isla (es el hito que
//  llama al jugador). Las ramas tienen plataformas de tope plano, de unas
//  ramas cuelgan hamacas y la copa termina en una cima plana caminable.
//  Ángulos en grados, medidos desde +x hacia +z alrededor del tronco.
// ─────────────────────────────────────────────────────────────────────────────
export const OAK = {
  x: -27.5,
  z: -98.5,
  bark: 0.6, // vóxel del tronco y las ramas
  leaf: 0.8, // vóxel de la copa
  trunkR: 3.35, // radio del tronco a la altura de la escalada
  canopyY: 90, // centro de la copa
  plateau: 92.8, // cima plana de la copa (capa 116 × 0.8)
  // Plataformas planas sobre ramas: alturas múltiplos de 0.6 (tope de vóxel).
  decks: {
    lantern: { phi: 30, r0: 3.0, r1: 9.6, width: 3.6, top: 72.6 },
    landing: { phi: 58, r0: 7.9, r1: 10.9, width: 2.6, top: 72.6 },
    swings: { phi: 135, r0: 7.6, r1: 11.2, width: 2.8, top: 77.4 },
    wind: { phi: 199, r0: 7.8, r1: 11.4, width: 2.8, top: 78.6 },
  },
  // Hamacas: cada una cuelga de su propia rama.
  swings: [
    { phi: 152, r: 9.6, pivotY: 82.8, len: 4.6, phase: 0 },
    { phi: 167, r: 9.6, pivotY: 82.8, len: 4.6, phase: Math.PI },
    { phi: 182, r: 9.6, pivotY: 82.8, len: 4.6, phase: 0 },
  ],
  // Columna de viento que sube por afuera de la copa hasta la cima.
  column: { phi: 212, r: 13.6, radius: 1.5 },
};

const D2R = Math.PI / 180;
// Punto alrededor del tronco: [x, z] en el mundo.
export function polar(phi, r) {
  return [OAK.x + Math.cos(phi * D2R) * r, OAK.z + Math.sin(phi * D2R) * r];
}

// Corteza más clara que la de los árboles chicos: el tronco ocupa media
// pantalla y con tonos oscuros se veía como una grilla plana.
const BARK = ['#7A4E2C', '#86552F', '#6D4526', '#8F5A32', '#7F5130'];
const BARK_DARK = ['#4D2F19', '#57361C', '#5E3A1F'];
const BARK_LIGHT = ['#A06A3A', '#9B6A3C', '#AD7643'];
const MOSS = ['#7B7A33', '#8A8838', '#6E6E2D'];
const DECK = ['#B9742D', '#C27A30', '#A8682A'];
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Ruido de valor 3D (manchas suaves en vez de colores al azar por vóxel).
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

export function buildGreatOak(world) {
  const b = world.b;
  const r = rng(5150);
  const v = OAK.bark;
  const bark = new VoxelGrid(v);
  const pick = (list) => list[Math.floor(r() * list.length) % list.length];

  // ── Tronco ────────────────────────────────────────────────────────────────
  // Corteza en vetas (crestas que giran apenas con la altura), algún musgo y
  // un ensanche hacia abajo, donde se pierde en las nubes.
  const radiusAt = (y) => {
    if (y < 10) return 3.7 + smooth(10, -30, y) * 1.6;
    if (y < 64) return 3.7 - smooth(10, 64, y) * 0.35;
    return OAK.trunkR - smooth(64, 88, y) * 0.5;
  };
  const j0 = Math.floor(-30 / v);
  const j1 = Math.floor(87 / v);
  for (let j = j0; j <= j1; j++) {
    const y = (j + 0.5) * v;
    // El tronco se mece un poco abajo; en la escalada queda recto (los hongos
    // se apoyan a un radio fijo).
    const sway = smooth(55, 10, y);
    const ox = Math.sin(y * 0.031) * 0.9 * sway;
    const oz = Math.cos(y * 0.027) * 0.7 * sway;
    const R = radiusAt(y);
    const n = Math.ceil(R / v) + 2;
    for (let i = -n; i <= n; i++) {
      for (let k = -n; k <= n; k++) {
        const dx = (i + 0.5) * v - ox;
        const dz = (k + 0.5) * v - oz;
        const d = Math.hypot(dx, dz);
        const a = Math.atan2(dz, dx);
        const ridge = Math.sin(7 * a + y * 0.21);
        const rr = R * (1 + 0.045 * ridge + 0.025 * Math.sin(13 * a - y * 0.37));
        if (d > rr) continue;
        // Vetas: surcos oscuros, placas de corteza con manchas suaves y alguna
        // arista clara que agarra la luz.
        const nn = noise3(a * 2.2 + 11, y * 0.32, d * 0.5);
        let hex;
        if (ridge > 0.6) hex = pick(BARK_DARK);
        else if (ridge < -0.75 && nn > 0.45) hex = pick(BARK_LIGHT);
        else hex = BARK[Math.min(BARK.length - 1, Math.floor(nn * BARK.length))];
        // Musgo del lado sombreado, en manchas.
        if (d > rr - v * 1.2 && Math.sin(a + 0.6) < -0.55 && noise3(a * 3, y * 0.4, 7) > 0.62) hex = pick(MOSS);
        bark.set(i, j, k, hex, 0.88 + nn * 0.2 + r() * 0.06);
      }
    }
  }
  // Nudos: bultos oscuros sobre la corteza.
  for (let n = 0; n < 16; n++) {
    const a = r() * Math.PI * 2;
    const y = 20 + r() * 62;
    const R = radiusAt(y) + v * 0.6;
    const ci = Math.round((Math.cos(a) * R) / v);
    const ck = Math.round((Math.sin(a) * R) / v);
    const cj = Math.round(y / v);
    for (const [di, dj, dk] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]]) bark.set(ci + di, cj + dj, ck + dk, pick(BARK_DARK), 0.85);
  }

  // ── Ramas ─────────────────────────────────────────────────────────────────
  const fillSphere = (cx, cy, cz, rad, colors) => {
    const n = Math.ceil(rad / v) + 1;
    const ci = Math.round(cx / v);
    const cj = Math.round(cy / v);
    const ck = Math.round(cz / v);
    for (let i = ci - n; i <= ci + n; i++) {
      for (let j = cj - n; j <= cj + n; j++) {
        for (let k = ck - n; k <= ck + n; k++) {
          const dx = (i + 0.5) * v - cx;
          const dy = (j + 0.5) * v - cy;
          const dz = (k + 0.5) * v - cz;
          if (dx * dx + dy * dy + dz * dz <= rad * rad && !bark.has(i, j, k)) bark.set(i, j, k, pick(colors), 0.9 + r() * 0.15);
        }
      }
    }
  };
  // Rama de `from` a `to` (coordenadas locales, metros) que se afina y se curva hacia arriba.
  const limb = (from, to, r0, r1, lift = 0.6) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const steps = Math.ceil(len / (v * 0.5));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = from[0] + (to[0] - from[0]) * t;
      const y = from[1] + (to[1] - from[1]) * t + Math.sin(t * Math.PI) * lift;
      const z = from[2] + (to[2] - from[2]) * t;
      fillSphere(x, y, z, r0 + (r1 - r0) * t, BARK);
    }
  };
  const local = (phi, rad) => [Math.cos(phi * D2R) * rad, Math.sin(phi * D2R) * rad];

  // Plataforma plana sobre una rama (el tope cae justo en un borde de vóxel).
  const deck = ({ phi, r0, r1, width, top }) => {
    const dir = [Math.cos(phi * D2R), Math.sin(phi * D2R)];
    const tan = [-dir[1], dir[0]];
    const jt = Math.round(top / v) - 1; // capa de arriba
    const reach = Math.ceil((r1 + width) / v) + 1;
    for (let i = -reach; i <= reach; i++) {
      for (let k = -reach; k <= reach; k++) {
        const x = (i + 0.5) * v;
        const z = (k + 0.5) * v;
        const u = x * dir[0] + z * dir[1];
        const w = x * tan[0] + z * tan[1];
        if (u < r0 || u > r1 || Math.abs(w) > width / 2) continue;
        // Borde redondeado en la punta.
        const tip = u - (r1 - width / 2);
        if (tip > 0 && Math.hypot(tip, w) > width / 2) continue;
        bark.set(i, jt, k, pick(DECK), 0.95 + r() * 0.1);
        bark.set(i, jt - 1, k, pick(BARK), 0.9 + r() * 0.1);
      }
    }
    // Rama que la sostiene desde el tronco.
    const [ax, az] = local(phi, OAK.trunkR - 0.4);
    const [bx, bz] = local(phi, Math.max(r0 + 1.5, (r0 + r1) / 2));
    limb([ax, top - 2.6, az], [bx, top - 1.3, bz], 1.25, 0.8, 0.2);
  };
  for (const d of Object.values(OAK.decks)) deck(d);

  // Ramas de las hamacas: salen del tronco por debajo de la copa.
  for (const s of OAK.swings) {
    const [ax, az] = local(s.phi, OAK.trunkR - 0.3);
    const [bx, bz] = local(s.phi, s.r + 1.4);
    limb([ax, s.pivotY + 0.2, az], [bx, s.pivotY + 0.75, bz], 0.85, 0.5, 0.25);
  }
  // Ramas de adorno con matas de hojas en la punta: le dan silueta al árbol.
  const tufts = [];
  for (const [phi, y, len] of [[250, 73, 10.5], [300, 79, 11.5], [345, 76, 9.5], [232, 67, 8], [95, 81.5, 11], [20, 80.5, 11]]) {
    const [ax, az] = local(phi, OAK.trunkR - 0.3);
    const [bx, bz] = local(phi, len);
    limb([ax, y, az], [bx, y + 1.6, bz], 0.9, 0.4, 0.5);
    tufts.push({ x: bx, y: y + 2.2, z: bz, rx: 2.4, ry: 1.7, rz: 2.4 });
  }

  // ── Copa ──────────────────────────────────────────────────────────────────
  const L = OAK.leaf;
  const leaves = new VoxelGrid(L);
  const set = {
    base: ['#CC9140', '#C27A30', '#DBAB52', '#B9742D'],
    deep: [...treeSets.copper.deep, '#A8682A', '#9B4F24'],
    light: ['#E4B862', '#F0C674', '#DBAB52'],
    spark: ['#BC5B2C', '#E0873A', '#94933F', '#F3D48A'],
  };
  const flat = Math.round(OAK.plateau / L); // capa a partir de la cual no hay hojas
  const lobes = [{ cx: 0, cy: OAK.canopyY, cz: 0, rx: 12, ry: 7, rz: 12 }];
  // Lóbulos bajos alrededor (ninguno del lado de la columna de viento).
  for (const a of [20, 75, 128, 262, 308, 350]) {
    const [x, z] = local(a + (r() - 0.5) * 10, 8.6);
    lobes.push({ cx: x, cy: 87.6 + r() * 0.8, cz: z, rx: 5.4 + r(), ry: 4, rz: 5.4 + r() });
  }
  for (const t of tufts) lobes.push({ cx: t.x, cy: t.y, cz: t.z, rx: t.rx, ry: t.ry, rz: t.rz });
  const gy0 = Math.floor(80 / L);
  const gy1 = flat;
  for (const l of lobes) {
    const x0 = Math.floor((l.cx - l.rx) / L) - 1;
    const x1 = Math.ceil((l.cx + l.rx) / L) + 1;
    const y0 = Math.floor((l.cy - l.ry) / L) - 1;
    const y1 = Math.min(flat - 1, Math.ceil((l.cy + l.ry) / L) + 1);
    const z0 = Math.floor((l.cz - l.rz) / L) - 1;
    const z1 = Math.ceil((l.cz + l.rz) / L) + 1;
    for (let i = x0; i <= x1; i++) {
      for (let j = y0; j <= y1; j++) {
        for (let k = z0; k <= z1; k++) {
          const dx = ((i + 0.5) * L - l.cx) / l.rx;
          const dy = ((j + 0.5) * L - l.cy) / l.ry;
          const dz = ((k + 0.5) * L - l.cz) / l.rz;
          const d = dx * dx + dy * dy + dz * dz;
          if (d + r() * 0.16 >= 1) continue;
          if (d > 0.7 && j < flat - 1 && r() < 0.08) continue; // huecos en el borde
          if (leaves.has(i, j, k)) continue;
          // Manchas de color (cobre, miel, ámbar) en vez de un mosaico al azar.
          const h = (j - gy0) / Math.max(1, gy1 - gy0);
          const nn = noise3(i * 0.21, j * 0.28, k * 0.21);
          const roll = r();
          let hex;
          if (roll < 0.05) hex = pick(set.spark);
          else if (h < 0.3 || nn < 0.34) hex = pick(set.deep);
          else if (nn < 0.62) hex = pick(set.base);
          else hex = pick(set.light);
          leaves.set(i, j, k, hex, 0.9 + nn * 0.14 + r() * 0.06);
        }
      }
    }
  }
  // Labio de la cima donde termina la columna de viento (para bajarse flotando).
  const col = OAK.column;
  for (let i = -20; i <= 20; i++) {
    for (let k = -20; k <= 20; k++) {
      const x = (i + 0.5) * L;
      const z = (k + 0.5) * L;
      const d = Math.hypot(x, z);
      let a = Math.atan2(z, x) / D2R;
      if (a < 0) a += 360;
      if (d > 9.5 && d < 11.9 && a > col.phi - 9 && a < col.phi + 9) {
        leaves.set(i, flat - 1, k, pick(set.base), 1);
        leaves.set(i, flat - 2, k, pick(set.deep), 0.95);
      }
    }
  }
  // Hueco para la columna y para las ramas de las hamacas (no las tapan hojas).
  const [cx, cz] = local(col.phi, col.r);
  for (const cell of [...leaves.cells.values()]) {
    const x = (cell.i + 0.5) * L;
    const y = (cell.j + 0.5) * L;
    const z = (cell.k + 0.5) * L;
    if (Math.hypot(x - cx, z - cz) < col.radius + 0.35) leaves.delete(cell.i, cell.j, cell.k);
    else if (y < 84.2) {
      for (const s of OAK.swings) {
        const [sx, sz] = local(s.phi, s.r);
        if (Math.hypot(x - sx, z - sz) < 2.6) leaves.delete(cell.i, cell.j, cell.k);
      }
    }
  }
  // El tronco y las ramas no deben asomarse a través de la copa.
  for (const cell of bark.cells.values()) {
    const i = Math.floor(((cell.i + 0.5) * v) / L);
    const j = Math.floor(((cell.j + 0.5) * v) / L);
    const k = Math.floor(((cell.k + 0.5) * v) / L);
    if (leaves.has(i, j, k) && (cell.j + 0.5) * v > 84) bark.delete(cell.i, cell.j, cell.k);
  }

  // ── Al mundo ──────────────────────────────────────────────────────────────
  // Debajo de la escalada el tronco es solo visual: si alguien cae, no queda
  // varado en una raíz a mitad de camino (cae hasta reaparecer).
  const low = new VoxelGrid(v);
  for (const cell of [...bark.cells.values()]) {
    if ((cell.j + 0.5) * v >= 56) continue;
    low.cells.set(low.key(cell.i, cell.j, cell.k), cell);
    bark.delete(cell.i, cell.j, cell.k);
  }
  const m = mat4([OAK.x, 0, OAK.z]);
  const lowGeo = low.build();
  b.addRaw(lowGeo, { layer: 'std', matrix: m });
  lowGeo.dispose();
  const barkGeo = bark.build();
  const leafGeo = leaves.build();
  b.addRaw(barkGeo, { layer: 'std', matrix: m });
  b.addCollider(barkGeo, m);
  b.addRaw(leafGeo, { layer: 'canopy', matrix: m });
  b.addCollider(leafGeo, m);
  barkGeo.dispose();
  leafGeo.dispose();

  // ── Cima: faroles alrededor de la bandera y honguitos sobre las hojas ──────
  // (fuera del camino que va del borde, donde termina el viento, al centro).
  const p = world.p;
  const onPath = (x, z) => {
    const [ex, ez] = local(col.phi, 11);
    const t = Math.max(0, Math.min(1, (x * ex + z * ez) / (ex * ex + ez * ez)));
    return Math.hypot(x - ex * t, z - ez * t) < 1.8;
  };
  const top = OAK.plateau;
  for (const a of [40, 130, 300]) {
    const [x, z] = local(a, 4.4);
    const wx = OAK.x + x;
    const wz = OAK.z + z;
    b.add(new THREE.CylinderGeometry(0.07, 0.09, 1.6, 8), { color: p.woodDark, matrix: mat4([wx, top + 0.8, wz]), collide: true });
    b.add(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 10), { color: p.metal, matrix: mat4([wx, top + 1.62, wz]) });
    b.add(new THREE.SphereGeometry(0.15, 12, 8), { color: p.lampWarm, intensity: 3.2, layer: 'glow', matrix: mat4([wx, top + 1.5, wz]) });
    b.add(new THREE.PlaneGeometry(3.2, 3.2), { color: p.lampWarm, intensity: 0.4, layer: 'pool', matrix: mat4([wx, top + 0.03, wz], [-Math.PI / 2, 0, 0]) });
  }
  let placed = 0;
  for (let n = 0; n < 60 && placed < 14; n++) {
    const a = r() * Math.PI * 2;
    const d = 4.2 + r() * 5.6;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (onPath(x, z)) continue;
    const s = 0.55 + r() * 0.5;
    const wx = OAK.x + x;
    const wz = OAK.z + z;
    b.add(new THREE.CylinderGeometry(0.06 * s, 0.08 * s, 0.32 * s, 8), { color: p.ninjaWrap, matrix: mat4([wx, top + 0.16 * s, wz]) });
    const cap = new THREE.SphereGeometry(0.22 * s, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.62, 1);
    b.add(cap, { color: r() > 0.4 ? p.glowRust : p.accent, intensity: 1.05, matrix: mat4([wx, top + 0.3 * s, wz]) });
    placed++;
  }

  // Hojas que caen de la copa mientras se escala, y luciérnagas en la cima.
  for (const l of lobes.slice(0, 5)) world.leafSources.push({ x: OAK.x + l.cx, y: l.cy - l.ry * 0.5, z: OAK.z + l.cz, rx: l.rx * 0.8, ry: 1.2, rz: l.rz * 0.8 });
  world.fireflyAreas.push({ x: OAK.x, z: OAK.z, y: OAK.plateau, radius: 9, height: 3.5, count: 22 });
}
