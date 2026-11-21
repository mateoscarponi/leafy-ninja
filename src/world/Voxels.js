import * as THREE from 'three';
import { rng } from './StaticBuilder.js';
import { treeSets } from '../theme.js';

const _c = new THREE.Color();

// Cada cara: normal, sombra horneada y sus 4 esquinas (en unidades de vóxel).
const FACES = [
  { n: [0, 1, 0], shade: 1.0, c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.58, c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [1, 0, 0], shade: 0.86, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.86, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 0, 1], shade: 0.76, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.76, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

// Grilla de vóxeles que genera solo las caras expuestas: una copa entera de
// árbol cuesta lo mismo que unas pocas primitivas.
export class VoxelGrid {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }

  key(i, j, k) {
    return (i + 1024) * 4194304 + (j + 1024) * 2048 + (k + 1024);
  }

  set(i, j, k, hex, brightness = 1) {
    const ck = this.key(i, j, k);
    _c.set(hex).multiplyScalar(brightness);
    this.cells.set(ck, { i, j, k, r: _c.r, g: _c.g, b: _c.b });
  }

  has(i, j, k) {
    return this.cells.has(this.key(i, j, k));
  }

  delete(i, j, k) {
    this.cells.delete(this.key(i, j, k));
  }

  build() {
    const pos = [];
    const nor = [];
    const col = [];
    const s = this.size;
    for (const cell of this.cells.values()) {
      const { i, j, k } = cell;
      const covered = this.has(i, j + 1, k);
      for (const f of FACES) {
        if (this.has(i + f.n[0], j + f.n[1], k + f.n[2])) continue;
        const shade = f.shade * (covered && f.n[1] === 0 ? 0.88 : 1);
        const r = cell.r * shade;
        const g = cell.g * shade;
        const b = cell.b * shade;
        for (const v of [0, 1, 2, 0, 2, 3]) {
          const c = f.c[v];
          pos.push((i + c[0]) * s, (j + c[1]) * s, (k + c[2]) * s);
          nor.push(f.n[0], f.n[1], f.n[2]);
          col.push(r, g, b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    return g;
  }
}

export function pick(list, r) {
  return list[Math.floor(r() * list.length) % list.length];
}

export function fillLobe(grid, r, set, { cx, cy, cz, rx, ry, rz, flatTop = null, gy0, gy1 }) {
  const x0 = Math.floor(cx - rx - 1);
  const x1 = Math.ceil(cx + rx + 1);
  const y0 = Math.floor(cy - ry - 1);
  const y1 = Math.ceil(cy + ry + 1);
  const z0 = Math.floor(cz - rz - 1);
  const z1 = Math.ceil(cz + rz + 1);
  for (let i = x0; i <= x1; i++) {
    for (let j = y0; j <= y1; j++) {
      if (flatTop !== null && j >= flatTop) continue;
      for (let k = z0; k <= z1; k++) {
        const dx = (i + 0.5 - cx) / rx;
        const dy = (j + 0.5 - cy) / ry;
        const dz = (k + 0.5 - cz) / rz;
        const d = dx * dx + dy * dy + dz * dz;
        const noise = r() * 0.2;
        if (d + noise >= 1) continue;
        if (d > 0.62 && r() < 0.1) continue; // huecos en el borde
        if (grid.has(i, j, k)) continue;
        const h = (j - gy0) / Math.max(1, gy1 - gy0); // 0 abajo, 1 arriba
        const roll = r();
        let hex;
        if (roll < 0.07) hex = pick(set.spark, r);
        else if (h < 0.34 || roll < 0.2) hex = pick(set.deep, r);
        else hex = pick(set.base, r);
        grid.set(i, j, k, hex, 0.93 + r() * 0.14);
      }
    }
  }
}

export function stepLine(grid, r, set, from, to) {
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]), Math.abs(to[2] - from[2]), 1);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const i = Math.round(from[0] + (to[0] - from[0]) * t);
    const j = Math.round(from[1] + (to[1] - from[1]) * t);
    const k = Math.round(from[2] + (to[2] - from[2]) * t);
    grid.set(i, j, k, pick(set.trunk, r));
  }
}

// Árbol de vóxeles. kind: 'oak' (redondo), 'wide' (copa ancha), 'tall'
// (angosto), 'sapling' (chico). set: una clave de treeSets.
// Devuelve las dos geometrías (copa y tronco) y datos para las hojas.
export function voxelTree({ seed = 1, kind = 'oak', set = 'honey', voxel = 0.34, flatTop = null } = {}) {
  const r = rng(seed * 131 + 7);
  const colors = treeSets[set] || treeSets.honey;
  const trunk = new VoxelGrid(voxel);
  const canopy = new VoxelGrid(voxel);

  const shapes = {
    oak: { h: 7, rx: 5.2, ry: 4.0, side: 3.0, sideH: 2.8 },
    wide: { h: 7, rx: 6.6, ry: 3.2, side: 3.6, sideH: 2.4 },
    tall: { h: 9, rx: 3.3, ry: 6.4, side: 1.8, sideH: 3.0 },
    sapling: { h: 4, rx: 3.3, ry: 2.8, side: 1.7, sideH: 1.7 },
  };
  const S = shapes[kind] || shapes.oak;
  const wide = kind !== 'sapling' && kind !== 'tall';

  // Tronco: 2×2, con raíces en la base y algún escalón para que no sea un palo.
  const cells = wide ? [[-1, -1], [0, -1], [-1, 0], [0, 0]] : [[-1, -1], [0, -1], [-1, 0], [0, 0]];
  for (let j = 0; j < S.h; j++) for (const [i, k] of cells) trunk.set(i, j, k, pick(colors.trunk, r));
  if (wide) {
    for (const [i, k] of [[-2, -1], [1, 0], [-1, 1], [0, -2]]) {
      const hh = 1 + Math.floor(r() * 2);
      for (let j = 0; j < hh; j++) trunk.set(i, j, k, pick(colors.trunk, r));
    }
  }

  // Copa: un lóbulo central y varios laterales.
  const top = S.h - 1;
  const cy = top + S.ry * 0.6;
  const lobes = [{ cx: 0, cy, cz: 0, rx: S.rx, ry: S.ry, rz: S.rx * (0.9 + r() * 0.15) }];
  const nSides = kind === 'tall' ? 2 : kind === 'sapling' ? 2 : 4;
  const a0 = r() * Math.PI * 2;
  for (let n = 0; n < nSides; n++) {
    const a = a0 + (n / nSides) * Math.PI * 2 + (r() - 0.5) * 0.6;
    const dist = S.rx * (0.55 + r() * 0.2);
    lobes.push({
      cx: Math.cos(a) * dist,
      cy: cy - S.ry * (0.15 + r() * 0.35),
      cz: Math.sin(a) * dist,
      rx: S.side + r() * 0.9,
      ry: S.sideH + r() * 0.6,
      rz: S.side + r() * 0.9,
    });
  }
  const gy0 = Math.floor(cy - S.ry - 2);
  const gy1 = Math.ceil(cy + S.ry);
  for (const l of lobes) {
    fillLobe(canopy, r, colors, { ...l, gy0, gy1, flatTop });
    // Rama escalonada del tronco a cada lóbulo lateral (se asoma por debajo).
    if (l !== lobes[0]) stepLine(trunk, r, colors, [0, Math.max(2, top - 2), 0], [Math.round(l.cx * 0.75), Math.round(l.cy - 1), Math.round(l.cz * 0.75)]);
  }
  // Las ramas y el tronco no deben asomarse a través de la copa.
  for (const cell of trunk.cells.values()) if (canopy.has(cell.i, cell.j, cell.k)) canopy.delete(cell.i, cell.j, cell.k);

  return {
    canopy: canopy.build(),
    trunk: trunk.build(),
    height: S.h * voxel,
    trunkRadius: voxel * 1.1,
    canopyRadius: (S.rx + S.side * 0.5) * voxel,
    lobes: lobes.map((l) => ({ x: l.cx * voxel, y: l.cy * voxel, z: l.cz * voxel, rx: l.rx * voxel, ry: l.ry * voxel, rz: l.rz * voxel })),
  };
}

// Roca de vóxeles.
export function voxelRock({ seed = 1, scale = 1, voxel = 0.26 } = {}) {
  const r = rng(seed * 57 + 3);
  const grid = new VoxelGrid(voxel);
  const tones = ['#54402F', '#62503D', '#463426', '#75614A'];
  const rx = (2.6 + r() * 0.9) * scale;
  const ry = (1.7 + r() * 0.6) * scale;
  const rz = (2.2 + r() * 0.9) * scale;
  const R = Math.ceil(Math.max(rx, rz)) + 1;
  const H = Math.ceil(ry) + 1;
  for (let i = -R; i <= R; i++) {
    for (let k = -R; k <= R; k++) {
      for (let j = 0; j <= H; j++) {
        const dx = (i + 0.5) / rx;
        const dy = (j + 0.5) / ry;
        const dz = (k + 0.5) / rz;
        if (dx * dx + dy * dy + dz * dz + r() * 0.16 < 1) grid.set(i, j, k, tones[Math.floor(r() * tones.length) % tones.length], 0.94 + r() * 0.12);
      }
    }
  }
  return { geometry: grid.build(), radius: Math.max(rx, rz) * voxel, height: ry * voxel };
}
