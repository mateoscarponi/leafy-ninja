import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mat4 } from './StaticBuilder.js';

// Piezas de la zona 6 (Festival de Faroles): farol de papel con costillas,
// balsas, muelles con guirnaldas y el Gran Farol. Todo se suma a un
// StaticBuilder; el papel va en la capa 'glow' (brilla con el bloom).
export const LANTERN = {
  paper: '#FFC877',
  warm: '#FFB45E',
  rose: '#F7A35C',
  pale: '#FFE2A8',
  wood: '#8F5624',
  woodLight: '#B9742D',
  woodDark: '#5E3A1F',
  rope: '#CDB48A',
  metal: '#3A2A20',
  tassel: '#BC5B2C',
};

const rbox = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

// Perfil de farol: redondeado, más angosto arriba y abajo.
export function lanternProfile(r, h, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2(r * (0.34 + 0.66 * Math.sin(Math.PI * t)), (t - 0.5) * h));
  }
  return pts;
}

// Farol de papel centrado en (x, y, z).
export function addPaperLantern(sb, { x = 0, y = 0, z = 0, r = 0.8, h = 1.1, tone = LANTERN.paper, glow = 1.3, ribs = 8, seq = null, tassel = true, rot = 0 }) {
  const prof = lanternProfile(r, h);
  sb.add(new THREE.LatheGeometry(prof, 24), { color: tone, intensity: glow, layer: 'glow', matrix: mat4([x, y, z]), seq });
  // Costillas de bambú que siguen la curva del papel.
  for (let k = 0; k < ribs; k++) {
    const a = rot + (k / ribs) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3(prof.map((p) => new THREE.Vector3(Math.cos(a) * p.x * 1.012, p.y, Math.sin(a) * p.x * 1.012)));
    sb.add(new THREE.TubeGeometry(curve, 14, Math.max(0.012, r * 0.022), 4), { color: LANTERN.woodDark, matrix: mat4([x, y, z]), seq });
  }
  // Aros de arriba y de abajo.
  for (const s of [-1, 1]) {
    sb.add(new THREE.CylinderGeometry(r * 0.38, r * 0.38, h * 0.07, 16), { color: LANTERN.woodDark, matrix: mat4([x, y + (s * h) / 2, z]), seq });
  }
  if (tassel) {
    sb.add(new THREE.CylinderGeometry(0.02, 0.02, h * 0.3, 5), { color: LANTERN.tassel, matrix: mat4([x, y - h / 2 - h * 0.17, z]), seq });
    sb.add(new THREE.ConeGeometry(r * 0.12, h * 0.22, 8), { color: LANTERN.tassel, matrix: mat4([x, y - h / 2 - h * 0.4, z], [Math.PI, 0, 0]), seq });
  }
}

// Balsa: tablero redondo de madera (se camina arriba) apoyado sobre un farol.
// El tope queda en y = 0 local.
export function addRaft(sb, { r = 1.1, tone = LANTERN.paper, seq = null }) {
  sb.add(new THREE.CylinderGeometry(r, r * 0.95, 0.16, 32), { color: LANTERN.woodLight, matrix: mat4([0, -0.08, 0]), seq });
  for (let i = -2; i <= 2; i++) {
    const w = Math.sqrt(Math.max(0.01, r * r - (i * r * 0.36) ** 2)) * 1.9;
    sb.add(new THREE.BoxGeometry(0.03, 0.012, w), { color: LANTERN.woodDark, matrix: mat4([i * r * 0.36, 0.002, 0]), seq });
  }
  sb.add(new THREE.TorusGeometry(r * 0.99, 0.045, 6, 40), { color: LANTERN.metal, matrix: mat4([0, -0.05, 0], [Math.PI / 2, 0, 0]), seq });
  addPaperLantern(sb, { y: -0.16 - r * 0.55, r: r * 0.72, h: r * 1.0, tone, glow: 1.35, ribs: 8, seq });
}

// Muelle cuadrado de tablas con postes y una guirnalda de farolitos.
export function addDock(sb, { x, top, z, sx, sz, yaw = 0, seq = null }) {
  const R = [0, yaw, 0];
  const n = Math.max(3, Math.round(sx / 0.5));
  for (let i = 0; i < n; i++) {
    const lx = -sx / 2 + (i + 0.5) * (sx / n);
    const off = rotate(lx, 0, yaw);
    sb.add(rbox(sx / n - 0.03, 0.14, sz, 0.03), { color: i % 3 === 0 ? LANTERN.wood : LANTERN.woodLight, matrix: mat4([x + off[0], top - 0.07, z + off[1]], R), seq });
  }
  for (const s of [-1, 1]) {
    const off = rotate(0, (s * sz) / 2.6, yaw);
    sb.add(new THREE.BoxGeometry(sx, 0.16, 0.16), { color: LANTERN.woodDark, matrix: mat4([x + off[0], top - 0.24, z + off[1]], R), seq });
  }
  // Debajo: un farol grande que lo sostiene en el aire.
  addPaperLantern(sb, { x, y: top - 0.32 - Math.min(sx, sz) * 0.42, z, r: Math.min(sx, sz) * 0.36, h: Math.min(sx, sz) * 0.62, tone: LANTERN.warm, glow: 1.25, ribs: 10, seq });
  // Postes en las esquinas y guirnalda que cuelga entre ellos.
  const corners = [
    [-sx / 2 + 0.12, -sz / 2 + 0.12],
    [sx / 2 - 0.12, -sz / 2 + 0.12],
    [sx / 2 - 0.12, sz / 2 - 0.12],
    [-sx / 2 + 0.12, sz / 2 - 0.12],
  ].map(([a, b]) => {
    const o = rotate(a, b, yaw);
    return [x + o[0], z + o[1]];
  });
  for (const [cx, cz] of corners) {
    sb.add(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 8), { color: LANTERN.woodDark, matrix: mat4([cx, top + 0.85, cz]), seq });
    sb.add(new THREE.SphereGeometry(0.08, 10, 6), { color: LANTERN.metal, matrix: mat4([cx, top + 1.72, cz]), seq });
  }
  for (let c = 0; c < 4; c++) {
    if (c === 3) continue; // un lado abierto: por ahí se llega y se sale
    const [ax, az] = corners[c];
    const [bx, bz] = corners[(c + 1) % 4];
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      pts.push(new THREE.Vector3(ax + (bx - ax) * t, top + 1.62 - Math.sin(Math.PI * t) * 0.42, az + (bz - az) * t));
    }
    sb.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.012, 4), { color: LANTERN.rope, seq });
    for (const t of [0.25, 0.5, 0.75]) {
      const p = pts[Math.round(t * 10)];
      addPaperLantern(sb, { x: p.x, y: p.y - 0.2, z: p.z, r: 0.13, h: 0.2, tone: t === 0.5 ? LANTERN.rose : LANTERN.paper, glow: 1.6, ribs: 0, seq, tassel: false });
    }
  }
}

function rotate(x, z, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c + z * s, -x * s + z * c];
}

// Hoja de roble (silueta) para el frente del Gran Farol: la firma de Built by
// Oak. Contorno con lóbulos redondeados (el ancho ondula a lo largo de la
// hoja) y un tallito abajo.
function oakLeafShape(size) {
  const k = size;
  const N = 90;
  // Lóbulos: centros a lo largo de la hoja (0 abajo, 1 punta) y su tamaño.
  const lobes = [[0.14, 0.62], [0.32, 0.92], [0.5, 1.0], [0.68, 0.86], [0.85, 0.58]];
  const right = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.04)), 0.6);
    let lobe = 0;
    for (const [c, w] of lobes) lobe = Math.max(lobe, w * Math.exp(-(((t - c) / 0.07) ** 2)));
    right.push([0.42 * env * (0.32 + 0.68 * lobe) * k, (t - 0.5) * k]);
  }
  const s = new THREE.Shape();
  s.moveTo(0.025 * k, -0.64 * k); // tallo
  s.lineTo(0.025 * k, -0.5 * k);
  for (const [x, y] of right) s.lineTo(Math.max(0.025 * k, x), y);
  for (let i = right.length - 1; i >= 0; i--) {
    const [x, y] = right[i];
    s.lineTo(-Math.max(0.025 * k, x), y);
  }
  s.lineTo(-0.025 * k, -0.5 * k);
  s.lineTo(-0.025 * k, -0.64 * k);
  s.lineTo(0.025 * k, -0.64 * k);
  return s;
}

// Gran Farol: farol gigante con costillas, aros, borla y una hoja de roble.
// La meta (y su tablero) va arriba; acá va todo lo de abajo.
export function addGreatLantern(sb, { x, top, z, R = 4.2, H = 6.4, face = 0, seq = null }) {
  const cy = top - 0.35 - H / 2;
  const prof = lanternProfile(R, H, 16);
  sb.add(new THREE.LatheGeometry(prof, 40), { color: LANTERN.paper, intensity: 1.18, layer: 'glow', matrix: mat4([x, cy, z]), seq });
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3(prof.map((p) => new THREE.Vector3(Math.cos(a) * p.x * 1.006, p.y, Math.sin(a) * p.x * 1.006)));
    sb.add(new THREE.TubeGeometry(curve, 24, 0.05, 5), { color: LANTERN.woodDark, matrix: mat4([x, cy, z]), seq });
  }
  // Radio del papel a una altura (para que los aros abracen la superficie).
  const profR = (yy) => R * (0.34 + 0.66 * Math.sin(Math.PI * (yy / H + 0.5)));
  for (const yy of [H / 2, -H / 2, H * 0.2, -H * 0.2]) {
    const ring = new THREE.TorusGeometry(profR(yy) * 1.012 + (Math.abs(yy) > H * 0.4 ? 0.04 : 0), 0.06, 6, 56);
    sb.add(ring, { color: LANTERN.woodDark, matrix: mat4([x, cy + yy, z], [Math.PI / 2, 0, 0]), seq });
  }
  sb.add(new THREE.CylinderGeometry(R * 0.4, R * 0.36, 0.3, 32), { color: LANTERN.woodDark, matrix: mat4([x, cy + H / 2 + 0.05, z]), seq });
  sb.add(new THREE.CylinderGeometry(R * 0.38, R * 0.38, 0.22, 32), { color: LANTERN.woodDark, matrix: mat4([x, cy - H / 2, z]), seq });
  // Borla grande.
  sb.add(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), { color: LANTERN.tassel, matrix: mat4([x, cy - H / 2 - 0.8, z]), seq });
  sb.add(new THREE.ConeGeometry(0.42, 1.1, 10), { color: LANTERN.tassel, matrix: mat4([x, cy - H / 2 - 1.9, z], [Math.PI, 0, 0]), seq });
  // Hoja de roble oscura sobre el papel, del lado por donde se llega.
  const leaf = new THREE.ShapeGeometry(oakLeafShape(2.4), 2);
  const fx = Math.cos(face);
  const fz = Math.sin(face);
  const rFace = R * 1.012; // apenas por fuera del papel
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x + fx * rFace, cy, z + fz * rFace), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(fx, fz)), new THREE.Vector3(1, 1, 1));
  sb.add(leaf, { color: LANTERN.woodDark, matrix: m, seq });
  // Nervadura central, apenas más clara y por delante de la hoja.
  const vein = new THREE.PlaneGeometry(0.06, 2.4 * 0.95).translate(0, 0.02, 0.02);
  sb.add(vein, { color: LANTERN.wood, matrix: m, seq });
}
