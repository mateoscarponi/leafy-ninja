import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { VoxelGrid, fillLobe, stepLine, pick } from './Voxels.js';
import { rng, mat4 } from './StaticBuilder.js';
import { addPaperLantern } from './LanternParts.js';
import { makeCanvas, canvasTexture, roundRect, FONT_DISPLAY, FONT_MONO } from './textures.js';
import { treeSets } from '../theme.js';
import { Cloud } from '../fx/Cloud.js';

const TAU = Math.PI * 2;
const easeBack = (x) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};
const rbox = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

// ─────────────────────────────────────────────────────────────────────────────
//  EL ÁRBOL DE LAS NUBES — el árbol de viajes de la isla de juego.
//  Entre el roble cobrizo y la torre de la zona 1, el doble de alto que el
//  roble. En el tronco tiene un cartel con el mapa de las zonas y en la copa
//  anidan tres nubecitas: al elegir una zona, una baja, se infla al lado del
//  personaje y lo lleva volando hasta el checkpoint.
//  La copa choca como una cúpula lisa (sin escalones de vóxel) y empieza a
//  ~5 m: desde el piso no se trepa, así no es un atajo a la torre de la zona 1.
//  `yaw` gira el árbol para que el cartel mire al puente por donde se llega.
// ─────────────────────────────────────────────────────────────────────────────
export const TRAVEL_TREE = { x: -7.2, z: -31.8, yaw: 0.63, voxel: 0.34, ring: 3.0 };

// Dónde anidan las nubecitas: enganchadas en el borde de la copa, a la vista
// desde el piso (ángulo en el marco del árbol: 0 = hacia el cartel), a una
// altura dada; `top` = arriba de todo. Tamaño relativo a la nube de viaje.
const NEST = [
  { a: -0.75, y: 6.5, size: 0.5 },
  { a: 0.95, y: 7.3, size: 0.44 },
  { a: 2.7, top: true, size: 0.48 },
];

// Mapa del cartel del tronco: las zonas como un sendero que sube, con la
// bandera de cada zona conquistada. Se redibuja cuando cambia el progreso.
function drawBoard(canvas, { title = 'TRAVEL', zones = [] }) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const paper = ctx.createLinearGradient(0, 0, 0, h);
  paper.addColorStop(0, '#F3E9D7');
  paper.addColorStop(1, '#E2CFAB');
  ctx.fillStyle = paper;
  roundRect(ctx, 0, 0, w, h, 26);
  ctx.fill();
  // Vetas suaves.
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = '#8F5624';
  ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const y = 40 + i * 40;
    ctx.beginPath();
    ctx.moveTo(18, y);
    ctx.bezierCurveTo(w * 0.3, y - 10, w * 0.6, y + 12, w - 18, y - 4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Título.
  ctx.fillStyle = '#2C211A';
  roundRect(ctx, 18, 16, w - 36, 70, 18);
  ctx.fill();
  ctx.fillStyle = '#F0C674';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let s = 40;
  ctx.font = `700 ${s}px ${FONT_DISPLAY}`;
  while (ctx.measureText(title).width > w - 150 && s > 20) {
    s -= 2;
    ctx.font = `700 ${s}px ${FONT_DISPLAY}`;
  }
  ctx.fillText(title, w / 2 + 18, 53);
  // Nubecita junto al título.
  ctx.fillStyle = '#FBF7EC';
  for (const [cx, cy, r] of [[58, 58, 13], [74, 50, 16], [92, 58, 12], [75, 62, 11]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
  }

  // Sendero de abajo a arriba.
  const n = Math.max(1, zones.length);
  const pts = zones.map((_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    return [64 + t * (w - 128), h - 58 - t * (h - 200) + (i % 2 ? -16 : 16)];
  });
  ctx.setLineDash([12, 12]);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(94, 58, 31, 0.55)';
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.setLineDash([]);

  zones.forEach((z, i) => {
    const [x, y] = pts[i];
    const R = 27;
    if (z.status === 'current') {
      const g = ctx.createRadialGradient(x, y, R * 0.6, x, y, R * 2);
      g.addColorStop(0, 'rgba(240, 198, 116, 0.75)');
      g.addColorStop(1, 'rgba(240, 198, 116, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, R * 2, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fillStyle = z.status === 'done' ? z.flag[0] : z.status === 'current' ? '#F0C674' : '#5E3A1F';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = z.status === 'locked' ? '#3D2614' : '#2C211A';
    ctx.stroke();
    ctx.fillStyle = z.status === 'done' ? z.flag[1] : z.status === 'current' ? '#2C211A' : 'rgba(243, 233, 215, 0.45)';
    ctx.font = `700 26px ${FONT_MONO}`;
    ctx.fillText(String(i + 1), x, y + 1);
    // Banderita en las conquistadas.
    if (z.status === 'done') {
      ctx.fillStyle = '#2C211A';
      ctx.fillRect(x + R * 0.55, y - R - 26, 4, 30);
      ctx.fillStyle = z.flag[0];
      ctx.beginPath();
      ctx.moveTo(x + R * 0.55 + 4, y - R - 26);
      ctx.lineTo(x + R * 0.55 + 26, y - R - 19);
      ctx.lineTo(x + R * 0.55 + 4, y - R - 12);
      ctx.closePath();
      ctx.fill();
    }
  });
}

// Arma el árbol dentro del StaticBuilder del mundo y devuelve el que lo anima.
export function buildTravelTree(world) {
  const { x, z, yaw, voxel: V, ring } = TRAVEL_TREE;
  const b = world.b;
  const p = world.p;
  const set = treeSets.honey;
  const r = rng(9157);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // Del marco del árbol (+z mira al puente) al mundo.
  const W = (lx, ly, lz) => [x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos];
  const M = mat4([x, 0, z], [0, yaw, 0]);
  // Matriz en el marco del árbol: primero el giro del árbol y después la
  // inclinación propia de la pieza (orden YXZ).
  const _q = new THREE.Quaternion();
  const at = (lx, ly, lz, rot = [0, 0, 0]) =>
    new THREE.Matrix4().compose(new THREE.Vector3(...W(lx, ly, lz)), _q.setFromEuler(new THREE.Euler(rot[0], yaw + rot[1], rot[2], 'YXZ')), new THREE.Vector3(1, 1, 1));

  // ── Tronco: grueso abajo (4×4, con raíces), 2×2 arriba con una curva suave ──
  // Corteza más clara que la de los árboles chicos: este tronco se ve de cerca.
  const bark = { trunk: ['#6D4526', '#7A4E2C', '#86552F', '#5E3A1F', '#7F5130'] };
  const trunk = new VoxelGrid(V);
  const canopy = new VoxelGrid(V);
  const H = 17;
  const lean = (j) => (j < 12 ? [1, 0] : [1, 1]);
  const layer = (j, lo, hi, corner, keep = 1) => {
    for (let i = lo; i <= hi; i++) {
      for (let k = lo; k <= hi; k++) {
        const ci = i === lo || i === hi;
        const ck = k === lo || k === hi;
        if (corner && ci && ck) continue;
        if ((ci || ck) && r() > keep) continue;
        trunk.set(i, j, k, pick(bark.trunk, r));
      }
    }
  };
  layer(0, -3, 2, true, 0.8); // raíces
  layer(1, -3, 2, true, 0.45);
  for (let j = 0; j < 7; j++) layer(j, -2, 1, false); // detrás del cartel, cara plana
  layer(7, -2, 1, true);
  for (let j = 8; j < H; j++) {
    const [ox, oz] = lean(j);
    for (const [i, k] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) trunk.set(i + ox, j, k + oz, pick(bark.trunk, r));
  }
  // Rama corta de donde cuelga el farol (adelante, a la derecha del cartel).
  stepLine(trunk, r, bark, [1, 8, 1], [4, 10, 3]);

  // ── Copa: lóbulo central, copete y cuatro laterales ──
  const lobes = [
    { cx: 1, cy: 20, cz: 1, rx: 6.2, ry: 4.0, rz: 5.9 },
    { cx: 1.4, cy: 23.6, cz: 0.6, rx: 4.0, ry: 2.6, rz: 3.8 },
  ];
  const a0 = r() * TAU;
  for (let n = 0; n < 4; n++) {
    const a = a0 + (n / 4) * TAU + (r() - 0.5) * 0.5;
    const d = 5.0 + r() * 0.8;
    lobes.push({ cx: 1 + Math.cos(a) * d, cy: 17.4 + r() * 1.2, cz: 1 + Math.sin(a) * d, rx: 3.2 + r() * 0.6, ry: 2.4 + r() * 0.5, rz: 3.2 + r() * 0.6 });
  }
  for (const l of lobes) {
    fillLobe(canopy, r, set, { ...l, gy0: 14, gy1: 26 });
    if (l.cy < 19) stepLine(trunk, r, bark, [1, 13, 1], [Math.round(1 + (l.cx - 1) * 0.72), Math.round(l.cy - 1), Math.round(1 + (l.cz - 1) * 0.72)]);
  }
  for (const cell of trunk.cells.values()) if (canopy.has(cell.i, cell.j, cell.k)) canopy.delete(cell.i, cell.j, cell.k);

  // Dónde apoyar cada nubecita: se busca el borde de la copa desde afuera
  // (en la dirección `a`, a la altura `y`) o la cima, y se la hunde un poco.
  const cx = V;
  const cz = V;
  const nestAt = (n) => {
    const dx = Math.sin(n.a);
    const dz = Math.cos(n.a);
    if (n.top) {
      const lx = cx + dx * 0.9;
      const lz = cz + dz * 0.9;
      const i = Math.floor(lx / V);
      const k = Math.floor(lz / V);
      for (let j = 40; j >= 0; j--) if (canopy.has(i, j, k)) return [lx, (j + 1) * V + 0.12, lz];
      return [lx, 8.6, lz];
    }
    const j = Math.floor(n.y / V);
    for (let d = 4.5; d > 0; d -= V * 0.5) {
      const lx = cx + dx * d;
      const lz = cz + dz * d;
      if (canopy.has(Math.floor(lx / V), j, Math.floor(lz / V))) return [cx + dx * (d + 0.25), n.y, cz + dz * (d + 0.25)];
    }
    return [cx + dx * 2.6, n.y, cz + dz * 2.6];
  };

  const canopyGeo = canopy.build();
  const trunkGeo = trunk.build();
  b.addRaw(canopyGeo, { layer: 'canopy', matrix: M });
  b.addRaw(trunkGeo, { layer: 'std', matrix: M });
  canopyGeo.dispose();
  trunkGeo.dispose();

  // Colisión: el tronco es un cono liso (sin escalones donde pararse) y la
  // copa una cúpula. Lo más alto que se pisa desde el piso son las raíces
  // (~0,7 m): el triple salto llega a ~6,8 m, por debajo del ecuador de la
  // cúpula (7,15 m), así que no se puede pasar por encima del borde y la copa
  // no es un atajo a la torre de la zona 1. Desde la torre sí se salta arriba.
  b.addCollider(new THREE.CylinderGeometry(0.5, 1.02, 5.6, 14), at(V * 0.3, 2.8, V * 0.15), { ghost: true });
  b.addCollider(new THREE.SphereGeometry(1, 20, 14).scale(2.75, 1.82, 2.75), at(V, 7.15, V));

  for (const l of lobes) {
    const [wx, wy, wz] = W(l.cx * V, l.cy * V, l.cz * V);
    world.leafSources.push({ x: wx, y: wy, z: wz, rx: l.rx * V, ry: l.ry * V, rz: l.rz * V });
  }
  world.litter.push({ x, z, r: 3.2, weight: 3.2 * 3.2 * 5.5, inner: 0.9 });
  world.avoid.push({ x, z, r: 1.4 });

  // ── Cartel con el mapa de zonas, un techito y el farol ──
  const front = 2 * V + 0.04;
  b.add(rbox(1.22, 0.92, 0.08, 0.04), { color: p.walnut, matrix: at(0, 1.78, front) });
  b.add(rbox(1.42, 0.08, 0.3, 0.03), { color: p.woodDark, matrix: at(0, 2.29, front + 0.08, [0.18, 0, 0]) });
  for (const sx of [-0.5, 0.5]) {
    b.add(new THREE.SphereGeometry(0.03, 8, 6), { color: p.metal, matrix: at(sx, 2.15, front + 0.05) });
    b.add(new THREE.SphereGeometry(0.03, 8, 6), { color: p.metal, matrix: at(sx, 1.41, front + 0.05) });
  }
  // Farol colgado de la rama, con su soga.
  const [hx, hy, hz] = W(4.5 * V, 10.5 * V, 3.5 * V);
  b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 5), { color: '#CDB48A', matrix: mat4([hx, hy - 0.21, hz]) });
  addPaperLantern(b, { x: hx, y: hy - 0.58, z: hz, r: 0.17, h: 0.27, glow: 1.4, ribs: 6 });
  b.add(new THREE.PlaneGeometry(3.6, 3.6), { color: p.lampWarm, intensity: 0.3, layer: 'pool', matrix: mat4([hx, 0.035, hz], [-Math.PI / 2, 0, 0]) });

  // Zona de interacción (anillo en el piso) frente al cartel.
  const [rx, , rz] = W(0, 0, ring);
  world.zones.push({ id: 'travel', action: 'travel', x: rx, z: rz, radius: 2.0, color: '#E9B866' });
  world.avoid.push({ x: rx, z: rz, r: 2.2 });

  // Cara del cartel: textura dinámica (se pinta con el progreso).
  const canvas = makeCanvas(512, 384);
  drawBoard(canvas, {});
  const tex = canvasTexture(canvas, { anisotropy: 4 });
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.8),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.2 }),
  );
  face.position.set(...W(0, 1.78, front + 0.045));
  face.rotation.y = yaw;
  face.castShadow = false;
  face.receiveShadow = true;
  world.group.add(face);

  return new TravelTree(world, { W, canvas, tex, nestAt });
}

// Lo que se mueve: las nubecitas del nido y el cartel con el progreso.
export class TravelTree {
  constructor(world, { W, canvas, tex, nestAt }) {
    this.world = world;
    this.W = W;
    this.canvas = canvas;
    this.tex = tex;
    const { x, z, yaw } = TRAVEL_TREE;
    this.center = new THREE.Vector3(x, 0, z);
    // Hacia dónde mira el cartel (y por dónde se llega).
    this.face = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    this.spot = new THREE.Vector3(...W(0, 0, TRAVEL_TREE.ring));
    this.group = new THREE.Group();
    this.group.name = 'travel-tree';
    world.group.add(this.group);
    this.nest = NEST.map((n, i) => {
      const cloud = new Cloud(world.p, { seed: 11 + i * 7 });
      const [lx, ly, lz] = nestAt(n);
      const anchor = new THREE.Vector3(...W(lx, ly, lz));
      cloud.size = n.size;
      cloud.root.position.copy(anchor);
      cloud.root.rotation.y = i * 2.1;
      this.group.add(cloud.root);
      return { cloud, anchor, size: n.size, state: 'nest', t: 0, phase: i * 1.9 };
    });
  }

  // Redibuja el cartel: zones = [{ status, flag }].
  setProgress(info) {
    drawBoard(this.canvas, info);
    this.tex.needsUpdate = true;
  }

  // Presta una nube del nido (la más cercana al personaje). La nube queda en
  // el mundo: la mueve el viaje y la devuelve con giveBack().
  takeCloud(near) {
    let best = null;
    let bestD = Infinity;
    for (const s of this.nest) {
      if (s.state !== 'nest') continue;
      const d = s.anchor.distanceToSquared(near);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (!best) {
      // Las tres están de viaje: se arma una al vuelo en el nido más cercano.
      best = this.nest.reduce((a, s) => (s.anchor.distanceToSquared(near) < a.anchor.distanceToSquared(near) ? s : a));
      best.cloud.reset();
      best.cloud.size = best.size;
      best.cloud.root.position.copy(best.anchor);
    }
    best.state = 'away';
    return { cloud: best.cloud, from: best.cloud.root.position.clone(), nestSize: best.size };
  }

  // La nube vuelve a crecer en su nido después del viaje.
  giveBack(cloud) {
    const s = this.nest.find((n) => n.cloud === cloud);
    if (!s) return;
    s.state = 'grow';
    s.t = -1.4;
    cloud.reset();
    cloud.size = 0.001;
    cloud.root.position.copy(s.anchor);
    cloud.root.visible = false;
  }

  update(dt, t) {
    for (const s of this.nest) {
      if (s.state === 'away') continue;
      const c = s.cloud;
      if (s.state === 'grow') {
        s.t += dt;
        if (s.t < 0) continue;
        c.root.visible = true;
        const k = Math.min(1, s.t / 0.9);
        c.size = Math.max(0.001, s.size * easeBack(k));
        if (k >= 1) s.state = 'nest';
      }
      c.root.position.set(s.anchor.x, s.anchor.y + Math.sin(t * 0.9 + s.phase) * 0.05, s.anchor.z);
      c.root.rotation.y += dt * 0.05;
      c.update(dt, t);
    }
  }
}
