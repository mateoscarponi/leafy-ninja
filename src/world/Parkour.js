import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Emitter } from '../core/emitter.js';
import { StaticBuilder, mat4, jitter } from './StaticBuilder.js';
import { flagTexture, glowTexture } from './textures.js';
import { OAK, polar } from './GreatOak.js';
import { addRaft, addDock, addGreatLantern, addPaperLantern, lanternProfile, LANTERN } from './LanternParts.js';
import { VoxelGrid } from './Voxels.js';
import { treeSets } from '../theme.js';

const LS_ZONES = 'mateo.parkour';
const LS_COINS = 'mateo.coins';
const LS_LANTERNS = 'mateo.lanterns';
const TAU = Math.PI * 2;
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeBack = (x) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

// ─────────────────────────────────────────────────────────────────────────────
//  ZONAS DE PARKOUR — para sumar una, agregá otra entrada a esta lista.
//  Cada punto de `route` es una plataforma: x, top (altura de la cara de arriba),
//  z, sx y sz (tamaño). Extras: kind 'beam' (viga angosta), walls (vallas para
//  saltar), pad (hongo saltarín), move (plataforma móvil: { ax, az, speed }),
//  lantern ([dx, dz]: farol que guarda un checkpoint a mitad de zona) y
//  via: 'wind' (a esta plataforma se llega con el viento: sin moneda en el medio).
//  `winds`: corrientes de aire de la zona.
//    up     columna que eleva desde `from` y te deja flotando en `to` (pies).
//    gust   ráfagas que empujan hacia `dir`; soplan `on` s de cada `period` y
//           avisan `warn` s antes. len va a lo largo del viento, wide de costado.
//    stream corriente que lleva de `a` a `b` (radio r) a `speed` m/s.
//  `bonus`: rocas opcionales con monedas, fuera del camino principal.
//  `goal` es donde se clava la bandera y queda guardado el checkpoint
//  (spire: largo de la aguja de roca que cuelga debajo).
// ─────────────────────────────────────────────────────────────────────────────
const ZONES = [
  {
    trim: 'glow',
    flag: ['#DBAB52', '#2C211A'],
    start: { x: 3.8, y: 0.1, z: -24.6, yaw: 2.6 },
    route: [
      { x: 6.2, top: 1.3, z: -26.4, sx: 3.4, sz: 3.4 },
      { x: 10.6, top: 2.9, z: -31.6, sx: 2.9, sz: 2.9 },
      { x: 8.2, top: 4.6, z: -37.4, sx: 2.6, sz: 2.6 },
      { x: 2.6, top: 6.3, z: -40.6, sx: 2.5, sz: 2.5 },
    ],
    goal: { x: -4.2, top: 9.8, z: -36.4, r: 2.25, tower: true, flagAt: [1.0, 0.9], yaw: -1.57 },
  },
  {
    trim: 'glowRust',
    flag: ['#C9622B', '#FBF7EC'],
    route: [
      { x: -11.2, top: 10.6, z: -38.6, sx: 2.8, sz: 2.8 },
      { x: -17.8, top: 11.4, z: -38.6, sx: 6.4, sz: 1.1, kind: 'beam' },
      { x: -25.0, top: 12.6, z: -38.6, sx: 3.4, sz: 3.0, walls: [{ x: -25.0, z: -38.6, sx: 0.5, sz: 3.0, h: 1.3 }] },
      { x: -25.4, top: 14.4, z: -45.8, sx: 2.6, sz: 2.6 },
      { x: -20.0, top: 15.2, z: -50.4, sx: 3.0, sz: 3.0, pad: { height: 7.5 } },
      { x: -13.2, top: 20.4, z: -51.4, sx: 3.0, sz: 2.6 },
    ],
    goal: { x: -6.4, top: 22.6, z: -53.4, r: 2.4, flagAt: [-1.1, 1.0], yaw: 1.57 },
  },
  {
    trim: 'glowPaper',
    flag: ['#FBF7EC', '#BC5B2C'],
    route: [
      { x: 4.75, top: 23.4, z: -56.0, sx: 2.6, sz: 2.6, move: { ax: 3.75, az: 0, speed: 1.05, phase: -1.57 } },
      { x: 13.6, top: 24.4, z: -57.4, sx: 2.4, sz: 2.4 },
      { x: 20.6, top: 25.2, z: -57.4, sx: 7.0, sz: 0.95, kind: 'beam' },
      {
        x: 29.2,
        top: 26.4,
        z: -57.4,
        sx: 6.0,
        sz: 3.0,
        walls: [
          { x: 28.1, z: -57.4, sx: 0.5, sz: 3.0, h: 1.3 },
          { x: 30.3, z: -57.4, sx: 0.5, sz: 3.0, h: 1.3 },
        ],
      },
      { x: 31.2, top: 28.0, z: -48.0, sx: 2.6, sz: 2.6, move: { ax: 0, az: 3.0, speed: 0.95, phase: 1.57 } },
      { x: 31.2, top: 30.0, z: -34.2, sx: 3.0, sz: 3.0 },
      { x: 26.0, top: 30.2, z: -30.4, sx: 3.0, sz: 3.0, pad: { height: 8 } },
      { x: 18.2, top: 36.0, z: -30.4, sx: 3.0, sz: 2.6 },
    ],
    goal: { x: 10.4, top: 38.6, z: -32.0, r: 2.6, flagAt: [1.1, -1.0], yaw: 2.55 },
  },
  {
    // Zona 4 — Viento de otoño. Presentar (columna sobre una plataforma ancha:
    // si te salís, caés en la misma), desarrollar (columnas sobre el vacío),
    // girar (ráfagas en contra en una viga, después una corriente a favor que
    // cruza un hueco imposible) y cerrar (espiral de viento hasta la bandera).
    trim: 'glowWind',
    flag: ['#94933F', '#FBF7EC'],
    route: [
      { x: 14.6, top: 39.6, z: -38.2, sx: 3.4, sz: 3.4 },
      { x: 14.6, top: 40.0, z: -45.4, sx: 4.4, sz: 4.4 },
      { x: 14.6, top: 44.8, z: -49.4, sx: 3.6, sz: 3.6, via: 'wind' },
      { x: 2.0, top: 49.8, z: -57.6, sx: 4.0, sz: 4.0, via: 'wind', lantern: [1.35, 1.35] },
      // Viga larga con tres máquinas separadas que soplan en cascada, con calma
      // entre una y otra. Llega hasta la plataforma: el desafío es el viento.
      { x: -12.0, top: 49.8, z: -57.6, sx: 24.2, sz: 1.3, kind: 'beam' },
      { x: -25.8, top: 49.8, z: -57.6, sx: 3.4, sz: 3.4 },
      { x: -25.8, top: 52.6, z: -84.4, sx: 3.6, sz: 3.6, via: 'wind' },
    ],
    // Flotando en una columna el personaje arranca quieto: desde el centro el
    // salto alcanza ~4 m, así que lo que sigue queda a ≤ 3 m (75 %).
    winds: [
      { type: 'up', x: 14.6, z: -46.2, r: 1.35, from: 40.0, to: 45.4 },
      { type: 'up', x: 10.0, z: -52.6, r: 1.55, from: 41.5, to: 48.4 },
      { type: 'up', x: 6.0, z: -54.85, r: 1.55, from: 44.5, to: 51.0 },
      // Las ráfagas cubren hasta la altura del triple salto: saltar por encima
      // de una máquina que sopla no sirve, hay que leer el ritmo. La cascada
      // viene de frente (la más lejana sopla primero): si fuera para el mismo
      // lado que el jugador, caminar sin mirar coincidiría con las calmas.
      { type: 'gust', x: -5.0, z: -57.6, len: 6, wide: 3.6, from: 49.2, to: 57.5, dir: [0, -1], speed: 4.0, period: 3.6, on: 1.5, warn: 0.8, phase: -2.4 },
      { type: 'gust', x: -12.0, z: -57.6, len: 6, wide: 3.6, from: 49.2, to: 57.5, dir: [0, -1], speed: 4.0, period: 3.6, on: 1.5, warn: 0.8, phase: -1.2 },
      { type: 'gust', x: -19.0, z: -57.6, len: 6, wide: 3.6, from: 49.2, to: 57.5, dir: [0, -1], speed: 4.0, period: 3.6, on: 1.5, warn: 0.8, phase: 0 },
      { type: 'stream', a: [-25.8, 51.8, -58.3], b: [-25.8, 53.8, -82.4], r: 1.7, speed: 8.5 },
      { type: 'up', x: -24.4, z: -87.4, r: 1.6, from: 51.8, to: 65.0, spiral: true },
    ],
    bonus: [{ x: 12.6, top: 51.4, z: -57.2, sx: 1.6, sz: 1.6, coins: 3 }],
    // Flotando 1 m arriba y a 0,3 m del borde: se llega dejándose caer.
    // yaw: al reaparecer mira hacia el primer hongo del Gran Roble.
    goal: { x: -20.75, top: 64.0, z: -89.68, r: 2.4, flagAt: [0.9, 1.0], yaw: -2.49, spire: 9, via: 'wind' },
  },
];
ZONES.push(oakZone());
ZONES.push(lanternZone());

// Zona 5 — El Gran Roble (el final). Se escala el árbol gigante en espiral:
// presentar (escalera de hongos de repisa que abrazan el tronco, anchos y
// seguros), farol y mirador, elemento nuevo 1 (montones de hojas secas que se
// desarman: el primero tapa un hueco chico y se cae detrás tuyo; después una
// escalera de cuatro que obliga a no quedarse quieto), elemento nuevo 2
// (hamacas en contrafase: se salta cuando pasan juntas por el centro),
// repaso (la columna de viento de la zona 4 sube por afuera de la copa) y
// cierre (caminar por la cima de la copa hasta la bandera final).
function oakZone() {
  const fungus = (phi, span, depth, top, tone) => {
    const [x, z] = polar(phi, OAK.trunkR - 0.15 + depth * 0.5);
    return { kind: 'fungus', phi, span, depth, top, tone, x, z, sx: depth * 1.5, sz: depth * 1.5 };
  };
  const deck = (name, extra = {}) => {
    const d = OAK.decks[name];
    const [x, z] = polar(d.phi, (d.r0 + d.r1) / 2);
    const size = Math.max(d.r1 - d.r0, d.width);
    return { kind: 'marker', x, z, top: d.top, sx: size, sz: size, ...extra };
  };
  const pile = (phi, r, top, size = 1.5) => {
    const [x, z] = polar(phi, r);
    return { x, z, top, sx: size, sz: size, move: { kind: 'crumble', delay: 0.75 } };
  };
  const swing = (i) => {
    const s = OAK.swings[i];
    const [x, z] = polar(s.phi, s.r);
    // Contrafase: se cruzan en el centro. Recorrido y velocidad moderados
    // (±17°, 3,8 s, máx. ~2,3 m/s) para que el final no sea un pico de frustración.
    return { x, z, top: s.pivotY - s.len, sx: 1.6, sz: 1.6, move: { kind: 'swing', amp: 0.3, period: 3.8, ...s } };
  };
  // Farol en la punta de la rama del mirador, mirando hacia donde sigue el camino.
  const lanternDeck = deck('lantern');
  const [lx, lz] = polar(OAK.decks.lantern.phi, 8.7);
  const a = (OAK.decks.lantern.phi * Math.PI) / 180;
  lanternDeck.lantern = [lx - Math.sin(a) * 1.25 - lanternDeck.x, lz + Math.cos(a) * 1.25 - lanternDeck.z];
  lanternDeck.lanternYaw = Math.atan2(-Math.sin(a), Math.cos(a));
  const [cx, cz] = polar(OAK.column.phi, OAK.column.r);
  const [tx, tz] = polar(OAK.column.phi, 10.7);
  return {
    trim: 'glowFinal',
    flag: ['#5E3A1F', '#DBAB52'],
    route: [
      // Una vuelta al tronco: el primero, ancho y apenas 0,8 m más alto que la
      // meta 4; después escalones de 1,5 m con huecos de 15° (~1,1 m). Las
      // puntas de los hongos son romas: el camino de uno al otro queda por
      // fuera de la corteza (con puntas finas, la línea recta cruzaba el tronco).
      fungus(52.6, 60, 2.6, 64.8, 0),
      fungus(125.1, 55, 2.3, 66.3, 1),
      fungus(195.1, 55, 2.3, 67.8, 0),
      fungus(265.1, 55, 2.3, 69.3, 1),
      fungus(332.6, 50, 2.3, 70.8, 0),
      lanternDeck,
      pile(45.5, 9.4, 72.6, 1.3),
      deck('landing'),
      pile(73, 8.7, 73.6),
      pile(88, 10.1, 74.7),
      pile(103, 8.7, 75.8),
      pile(118, 10.1, 76.9),
      deck('swings'),
      swing(0),
      swing(1),
      swing(2),
      deck('wind'),
      { kind: 'marker', x: tx, z: tz, top: OAK.plateau, sx: 2.4, sz: 2.4, via: 'wind' },
    ],
    winds: [{ type: 'up', x: cx, z: cz, r: OAK.column.radius, from: 78.0, to: OAK.plateau + 0.8, spiral: true }],
    goal: { x: OAK.x, top: OAK.plateau + 0.8, z: OAK.z, r: 2.6, flagAt: [0.95, -0.95], yaw: 0.75, summit: true },
  };
}

// Zona 6 — Festival de Faroles (el final). Desde la cima del Gran Roble hacia
// el sol del atardecer, entre faroles de papel flotantes. Presentar (balsas que
// se hunden al pisarlas: las dos primeras sobre la copa, caerse no cuesta
// nada), desarrollar (cuatro balsas más sobre el vacío, subiendo: no hay que
// quedarse quieto), muelle con farol, ronda de faroles (dos anillos que giran
// en sentidos opuestos: se entra por un lado y se sale por el otro), puente de
// luz (un interruptor lo enciende y se borra desde atrás; primero uno corto y
// generoso, después una carrera de 22 m) y cierre: un hongo saltarín (zona 2)
// hasta el Gran Farol, donde al plantar la bandera se sueltan los faroles.
function lanternZone() {
  const ang = (240 * Math.PI) / 180; // hacia el sol del atardecer
  const D = [Math.cos(ang), Math.sin(ang)];
  const N = [-D[1], D[0]];
  const at = (s, l = 0) => [OAK.x + D[0] * s + N[0] * l, OAK.z + D[1] * s + N[1] * l];
  const yaw = Math.atan2(D[0], D[1]); // mirar hacia adelante
  const sink = (s, l, top) => {
    const [x, z] = at(s, l);
    return { x, z, top, sx: 2.2, sz: 2.2, move: { kind: 'sink', rate: 0.6, depth: 2.6 } };
  };
  const dock = (s, top, size, extra = {}) => {
    const [x, z] = at(s, 0);
    return { kind: 'dock', x, z, top, sx: size, sz: size, yaw, ...extra };
  };
  // Ronda: anillos bien separados (≈2.4 m de aire entre anillo y anillo).
  const HUB = 44.3;
  const [hx, hz] = at(HUB);
  const rides = [];
  for (let i = 0; i < 4; i++) rides.push({ x: hx, z: hz, top: 99.4, sx: 2.0, sz: 2.0, move: { kind: 'orbit', cx: hx, cz: hz, radius: 8.8, w: 0.27, phase: (i * Math.PI) / 2, tone: 0 } });
  for (let i = 0; i < 3; i++) rides.push({ x: hx, z: hz, top: 100.0, sx: 1.9, sz: 1.9, move: { kind: 'orbit', cx: hx, cz: hz, radius: 4.4, w: -0.42, phase: (i * 2 * Math.PI) / 3, tone: 1 } });
  // Farol de checkpoint en una esquina del muelle (en el marco del muelle).
  const local = (lx, lz) => [lx * Math.cos(yaw) + lz * Math.sin(yaw), -lx * Math.sin(yaw) + lz * Math.cos(yaw)];
  // Puente sinuoso: tramos de 12 m entre vueltas, así cortar una curva saltando
  // pide un salto triple arriesgado y conviene seguir el camino.
  const winding = [[74.35, 0], [79, 0], [79, 8], [91, 8], [91, -8], [103, -8], [103, 0], [107.65, 0]].map(([s, l]) => at(s, l));
  const [gx, gz] = at(114.8);
  return {
    trim: 'glowFinal',
    flag: ['#BC5B2C', '#FFE2A8'],
    route: [
      sink(7.0, 0, 94.7),
      sink(11.4, 1.3, 95.8),
      sink(15.8, -1.0, 96.6),
      sink(20.2, 1.2, 97.4),
      sink(24.6, -0.8, 98.2),
      dock(30.1, 98.8, 4.4, { lantern: local(1.25, 1.55), lanternYaw: yaw }),
      { kind: 'raft', x: hx, z: hz, top: 100.6, sx: 2.6, sz: 2.6, via: 'ride' },
      dock(57.8, 100.0, 3.0, { via: 'ride', switch: 0 }),
      dock(72.8, 100.0, 3.0, { via: 'bridge', switch: 1 }),
      dock(109.2, 100.0, 3.0, { via: 'bridge', path: winding, pad: { height: 8.0 } }),
    ],
    rides,
    bridges: [
      { path: [at(59.35), at(71.25)], top: 100.0, hold: 3.0, chase: 3.5, w: 1.2 },
      { path: winding, top: 100.0, hold: 1.2, chase: 6.5, w: 1.4 },
    ],
    goal: { x: gx, top: 106.4, z: gz, r: 2.6, flagAt: [0.95, 0.95], yaw, farol: { R: 3.4, H: 5.6, face: Math.atan2(-D[1], -D[0]) } },
  };
}

// Colores de los hongos de repisa: sombrero, borde del sombrero, ribete y laminillas.
const FUNGUS_TONES = [
  { cap: '#EFE3C8', capEdge: '#DBAB52', rim: '#BC5B2C', gill: '#8F5624' },
  { cap: '#E4B862', capEdge: '#CC9140', rim: '#7F3618', gill: '#5E3A1F' },
];
const D2R = Math.PI / 180;
const _pixColor = new THREE.Color();
const _sinkRay = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
const _pixZero = new THREE.Matrix4().makeScale(0, 0, 0);
const _pixM = new THREE.Matrix4();
const _pixQ = new THREE.Quaternion();
const _pixE = new THREE.Euler();
const _pixP = new THREE.Vector3();
const _pixS = new THREE.Vector3();
// Punto a `d` metros a lo largo de una polilínea [[x, z], ...] (y su rumbo).
function alongPath(path, d) {
  for (let j = 1; j < path.length; j++) {
    const [ax, az] = path[j - 1];
    const [bx, bz] = path[j];
    const l = Math.hypot(bx - ax, bz - az);
    if (d <= l || j === path.length - 1) {
      const f = l > 0 ? Math.min(1, d / l) : 0;
      return [ax + (bx - ax) * f, az + (bz - az) * f, Math.atan2(bx - ax, bz - az)];
    }
    d -= l;
  }
  return [path[0][0], path[0][1], 0];
}
const _fc = new THREE.Color();
const _fc2 = new THREE.Color();
const _swingQ = new THREE.Quaternion();
const X_AXIS = new THREE.Vector3(1, 0, 0);

// Hongo de repisa que abraza el tronco: media luna con el sombrero claro, el
// borde redondeado y laminillas debajo. Colores por vértice; uv.x = orden de
// aparición (como el resto de la zona).
function fungusGeometry({ ri, depth, span, thick, tone, seq = 0 }) {
  const T = FUNGUS_TONES[tone % FUNGUS_TONES.length];
  const U = 22;
  // [radial 0..1, altura relativa, banda: 0 sombrero, 1 borde, 2 ribete, 3 laminillas]
  const prof = [
    [0, 0.0, 0], [0.3, 0.05, 0], [0.62, 0.03, 0], [0.86, -0.07, 1], [0.98, -0.3, 2], [1.0, -0.5, 2], [0.93, -0.7, 3], [0.7, -0.86, 3], [0.38, -0.98, 3], [0, -1.35, 3],
  ];
  const rows = [];
  for (let u = 0; u <= U; u++) {
    const f = u / U;
    const ang = (-span / 2 + span * f) * D2R;
    const s = 0.55 + 0.45 * Math.pow(Math.sin(Math.PI * f), 0.5);
    const dep = depth * s;
    const th = thick * (0.55 + 0.45 * s);
    rows.push(
      prof.map(([t, yy, band]) => {
        const rr = ri + dep * t;
        if (band === 0) _fc.set(T.cap).lerp(_fc2.set(T.capEdge), t * t * 0.9);
        else if (band === 1) _fc.set(T.capEdge);
        else if (band === 2) _fc.set(T.rim);
        else _fc.set(T.gill).multiplyScalar(u % 2 ? 0.8 : 1);
        return [Math.cos(ang) * rr, yy * th, Math.sin(ang) * rr, _fc.r, _fc.g, _fc.b];
      }),
    );
  }
  const pos = [];
  const col = [];
  for (let u = 0; u < U; u++) {
    for (let k = 0; k < prof.length - 1; k++) {
      const a = rows[u][k];
      const b = rows[u + 1][k];
      const c = rows[u + 1][k + 1];
      const d = rows[u][k + 1];
      for (const v of [a, b, c, a, c, d]) {
        pos.push(v[0], v[1], v[2]);
        col.push(v[3], v[4], v[5]);
      }
    }
  }
  // Tapas de las puntas (el perfil cerrado como abanico desde su centro).
  for (const [u, flip] of [[0, true], [U, false]]) {
    const ring = rows[u];
    const c = ring.reduce((acc, v) => [acc[0] + v[0] / ring.length, acc[1] + v[1] / ring.length, acc[2] + v[2] / ring.length], [0, 0, 0]);
    // Color del costado (ribete), no del sombrero: si no, la punta se ve como un papel claro.
    const cc = rows[u][4];
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      const tri = flip ? [c, b, a] : [c, a, b];
      for (const v of tri) {
        pos.push(v[0], v[1], v[2]);
        col.push(cc[3] * 0.85, cc[4] * 0.85, cc[5] * 0.85);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < uv.length; i += 2) uv[i] = seq;
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Montón de hojas secas en vóxeles (para las plataformas que se desarman).
function leafPileGeometry(sx, sz, seed) {
  const v = 0.22;
  const grid = new VoxelGrid(v);
  const tones = [...treeSets.honey.base, ...treeSets.copper.base, ...treeSets.copper.deep, '#E0873A'];
  let s = seed * 9301 + 49297;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const nx = Math.round(sx / v / 2);
  const nz = Math.round(sz / v / 2);
  for (let i = -nx; i < nx; i++) {
    for (let k = -nz; k < nz; k++) {
      const ex = (i + 0.5) / nx;
      const ez = (k + 0.5) / nz;
      const d = Math.max(Math.abs(ex), Math.abs(ez)) * 0.6 + Math.hypot(ex, ez) * 0.4;
      if (d > 1.02) continue;
      const h = 1 + Math.round((1 - d) * 2.2 + rand() * 0.8);
      for (let j = 0; j < h; j++) grid.set(i, j - 3, k, tones[Math.floor(rand() * tones.length) % tones.length], 0.9 + rand() * 0.2);
    }
  }
  return grid.build();
}

const rbox = (w, h, d, radius = 0.12, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

// Materiales con entrada animada: cada plataforma sube desde abajo en orden
// (el orden viaja en la UV). Un solo uniform por zona.
function revealMaterial(base, key) {
  const m = base.clone();
  m.userData.uReveal = { value: 1000 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uReveal = m.userData.uReveal;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uReveal;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float rk = clamp(uReveal - uv.x, 0.0, 1.0);
      rk = 1.0 - pow(1.0 - rk, 3.0);
      transformed.y -= (1.0 - rk) * 20.0;`,
    );
  };
  m.customProgramCacheKey = () => `reveal-${key}`;
  return m;
}

class Flag {
  constructor(parent, texture, uTime, palette) {
    this.group = new THREE.Group();
    this.group.visible = false;
    parent.add(this.group);
    const wood = new THREE.MeshStandardMaterial({ color: palette.woodDark, roughness: 0.7 });
    const gold = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.3, metalness: 0.45, envMapIntensity: 1.2 });
    const H = 2.7;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, H, 10), wood);
    pole.position.y = H / 2 - 0.15;
    pole.castShadow = true;
    this.group.add(pole);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), gold);
    tip.position.y = H - 0.08;
    tip.castShadow = true;
    this.group.add(tip);

    const clothGeo = new THREE.PlaneGeometry(1.2, 0.76, 12, 4);
    clothGeo.translate(0.6, 0, 0);
    const clothMat = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.4 });
    clothMat.onBeforeCompile = (s) => {
      s.uniforms.uFlagT = uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uFlagT;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wv = uv.x;
        transformed.z += (sin(uv.x * 7.0 - uFlagT * 6.2) * 0.1 + sin(uv.x * 13.0 - uFlagT * 8.6 + uv.y * 3.0) * 0.03) * wv;
        transformed.y += sin(uv.x * 5.0 - uFlagT * 5.0) * 0.04 * wv;`,
      );
    };
    clothMat.customProgramCacheKey = () => 'flag-wave';
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(0.05, H - 0.56, 0);
    cloth.castShadow = true;
    this.group.add(cloth);

    this.flying = false;
    this.wobble = -1;
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.t = 0;
  }

  plantNow(pos) {
    this.group.visible = true;
    this.group.position.copy(pos);
    this.group.rotation.set(0, 0.5, 0);
    this.flying = false;
    this.wobble = -1;
  }

  launch(from, to, onImpact) {
    this.group.visible = true;
    this.from.copy(from);
    this.to.copy(to);
    this.t = 0;
    this.flying = true;
    this.onImpact = onImpact;
    this.group.position.copy(from);
  }

  update(dt) {
    const g = this.group;
    if (this.flying) {
      this.t = Math.min(1, this.t + dt / 0.85);
      const k = this.t;
      // Sube rápido, cuelga arriba un instante y baja de golpe a clavarse.
      const e = k < 0.62 ? (k / 0.62) * 0.55 : 0.55 + ((k - 0.62) / 0.38) ** 2 * 0.45;
      g.position.lerpVectors(this.from, this.to, e);
      g.position.y = THREE.MathUtils.lerp(this.from.y, this.to.y, e) + Math.sin(Math.min(1, k * 1.04) * Math.PI) * 4.6;
      g.rotation.set((1 - k) * TAU * 2, 0.5, (1 - k) * 1.2);
      if (k >= 1) {
        this.flying = false;
        this.wobble = 0;
        g.position.copy(this.to);
        g.rotation.set(0, 0.5, 0);
        this.onImpact?.();
      }
    } else if (this.wobble >= 0) {
      this.wobble += dt;
      const w = this.wobble;
      g.rotation.z = Math.sin(w * 26) * 0.2 * Math.exp(-w * 5);
      g.rotation.x = Math.cos(w * 21) * 0.09 * Math.exp(-w * 5);
      if (w > 1.4) {
        this.wobble = -1;
        g.rotation.set(0, 0.5, 0);
      }
    }
  }
}

// Recorrido de parkour por zonas: plataformas, bandera, checkpoints y monedas.
export class Parkour extends Emitter {
  constructor(engine, world, collision) {
    super();
    this.world = world;
    this.collision = collision;
    this.p = world.p;
    this.group = new THREE.Group();
    this.group.name = 'parkour';
    engine.scene.add(this.group);

    this.total = ZONES.length;
    this.completed = Math.min(this.total, this._loadInt(LS_ZONES));
    this.courseLevel = 0; // zona del último piso del recorrido (0 = fuera del recorrido)
    this.onGoalPad = false;
    this.movers = [];
    this.platforms = [];
    this.pads = [];
    this.winds = [];
    this.bridges = [];
    this.t = 0;
    this.uFlagT = { value: 0 };
    this.collected = this._loadSet(LS_COINS);
    this.lit = this._loadSet(LS_LANTERNS); // zonas con el farol encendido
    this.levels = ZONES.map((z, i) => this._buildLevel(z, i));
    this.coinsLeftHud = 0;
    this._buildCoins();

    // Estado inicial: lo ya conquistado queda abierto y con su bandera clavada.
    this.levels.forEach((L, i) => {
      if (i <= this.completed) this._unlock(L, true);
      if (i < this.completed) L.flag.plantNow(L.flagPos);
    });
    this._syncCoinVisibility();
  }

  _loadInt(key) {
    try {
      return parseInt(localStorage.getItem(key) || '0', 10) || 0;
    } catch {
      return 0;
    }
  }

  _loadSet(key) {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  }

  _save(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* noop */
    }
  }

  // ── Construcción ──────────────────────────────────────────────────────────
  _platform(b, plat, trim, seq) {
    const p = this.p;
    const { x, top, z, sx, sz, kind } = plat;
    if (kind === 'fungus') {
      this._fungus(b, plat, seq);
      return;
    }
    if (kind === 'raft') {
      const sb = new StaticBuilder();
      addRaft(sb, { r: sx / 2, tone: LANTERN.pale, seq });
      for (const g of sb.layers.std) g.applyMatrix4(mat4([x, top, z]));
      for (const g of sb.layers.glow) g.applyMatrix4(mat4([x, top, z]));
      b.layers.std.push(...sb.layers.std);
      b.layers.glow.push(...sb.layers.glow);
      b.addCollider(new THREE.CylinderGeometry(sx / 2, sx / 2 * 0.95, 0.3, 24), mat4([x, top - 0.15, z]));
      // El farol de abajo es sólido (misma curva que el papel).
      const r = sx / 2;
      b.addCollider(new THREE.LatheGeometry(lanternProfile(r * 0.72, r * 1.0), 16), mat4([x, top - 0.16 - r * 0.55, z]));
      // Poste que sostiene la balsa del centro de la ronda.
      b.add(new THREE.CylinderGeometry(0.18, 0.24, 6, 10), { color: LANTERN.woodDark, matrix: mat4([x, top - 4.2, z]), seq });
      return;
    }
    if (kind === 'dock') {
      addDock(b, { x, top, z, sx, sz, yaw: plat.yaw || 0, seq });
      b.addCollider(new THREE.BoxGeometry(sx, 0.3, sz), mat4([x, top - 0.15, z], [0, plat.yaw || 0, 0]));
      const ms = Math.min(sx, sz);
      b.addCollider(new THREE.LatheGeometry(lanternProfile(ms * 0.36, ms * 0.62), 16), mat4([x, top - 0.32 - ms * 0.42, z]));
      if (plat.switch !== undefined) this._switchLamp(b, plat, seq);
      if (plat.pad) this._mushroom(b, x, top, z, seq);
      if (plat.lantern) this._lanternPost(b, plat, seq);
      return;
    }
    if (kind === 'marker') {
      // La plataforma ya existe en el mundo (rama del Gran Roble): solo el farol.
      if (plat.lantern) this._lanternPost(b, plat, seq);
      return;
    }
    if (kind === 'beam') {
      // Viga angosta de tablones.
      const n = Math.max(4, Math.round(sx / 0.5));
      for (let i = 0; i < n; i++) {
        const lx = x - sx / 2 + ((i + 0.5) * sx) / n;
        b.add(new THREE.BoxGeometry(sx / n - 0.02, 0.16, sz), { color: i % 3 === 0 ? p.woodDark : p.wood, matrix: mat4([lx, top - 0.08, z]), seq });
      }
      b.addCollider(new THREE.BoxGeometry(sx, 0.3, sz), mat4([x, top - 0.15, z]));
      for (const s of [-1, 1]) {
        b.add(new THREE.BoxGeometry(sx, 0.14, 0.14), { color: p.walnut, matrix: mat4([x, top - 0.23, z + (s * sz) / 3]), seq });
        b.add(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8), { color: trim, intensity: 1.6, layer: 'glow', matrix: mat4([x + (s * sx) / 2, top + 0.02, z]), seq });
      }
      return;
    }
    const h = 0.7;
    b.add(rbox(sx, h, sz, 0.16, 3), { color: seq % 2 ? p.pathDark : p.path, matrix: mat4([x, top - h / 2, z]), collide: true, seq });
    b.add(rbox(sx + 0.06, 0.08, sz + 0.06, 0.04), { color: trim, intensity: plat.walls ? 1.0 : 1.5, layer: 'glow', matrix: mat4([x, top - h + 0.1, z]), seq });
    const cone = jitter(new THREE.ConeGeometry(Math.min(sx, sz) * 0.42, 1.4, 7, 2).translate(0, 0.7, 0).rotateX(Math.PI), 0.18, x + z, true);
    b.add(cone, { color: p.rock, matrix: mat4([x, top - h, z]), flat: true, seq });
    for (const w of plat.walls || []) {
      b.add(rbox(w.sx, w.h, w.sz, 0.08), { color: p.woodDark, matrix: mat4([w.x, top + w.h / 2, w.z]), collide: true, seq });
      // Línea de luz finita incrustada arriba de la valla (antes era toda la
      // tapa encendida y el bloom la volvía un bloque de luz).
      const along = w.sx > w.sz;
      b.add(rbox(along ? w.sx - 0.12 : w.sx * 0.3, 0.03, along ? w.sz * 0.3 : w.sz - 0.12, 0.012), { color: trim, intensity: 1.3, layer: 'glow', matrix: mat4([w.x, top + w.h + 0.012, w.z]), seq });
    }
    if (plat.pad) this._mushroom(b, x, top, z, seq);
    if (plat.lantern) this._lanternPost(b, plat, seq);
  }

  // Carcasa del botón del puente de luz: un zócalo de bronce con un hueco
  // oscuro. El botón que se hunde es una plataforma móvil (ver _buttonMover).
  _switchLamp(b, plat, seq) {
    const { x, top, z } = plat;
    b.add(new THREE.CylinderGeometry(0.66, 0.74, 0.12, 32), { color: LANTERN.metal, matrix: mat4([x, top + 0.06, z]), seq });
    b.add(new THREE.TorusGeometry(0.62, 0.035, 8, 40), { color: this.p.accent2, matrix: mat4([x, top + 0.12, z], [Math.PI / 2, 0, 0]), seq });
    b.add(new THREE.CylinderGeometry(0.53, 0.53, 0.02, 32), { color: '#2A1A12', matrix: mat4([x, top + 0.125, z]), seq });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), { color: this.p.accent2, matrix: mat4([x + Math.cos(a) * 0.62, top + 0.125, z + Math.sin(a) * 0.62]), seq });
    }
  }

  // Botón: sobresale del muelle y se hunde cuando lo pisás (y vos con él).
  _buttonMover(plat, br, level) {
    const r = 0.44;
    const g = new THREE.Group();
    const capMat = new THREE.MeshStandardMaterial({ color: '#C9622B', roughness: 0.42, metalness: 0.1, emissive: new THREE.Color(this.p.lampWarm), emissiveIntensity: 0 });
    // Cuerpo cilíndrico con una cúpula baja arriba y un aro de bronce en la unión.
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.3, 32), capMat);
    body.position.y = -0.1 - 0.15;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 12, 0, TAU, 0, Math.PI / 2), capMat);
    dome.scale.y = 0.22;
    dome.position.y = -0.1;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 8, 40), new THREE.MeshStandardMaterial({ color: this.p.accent2, roughness: 0.35, metalness: 0.6 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.1;
    for (const mesh of [body, dome, ring]) {
      mesh.castShadow = true;
      g.add(mesh);
    }
    const rest = 0.33;
    g.position.set(plat.x, plat.top + rest, plat.z);
    g.visible = false;
    this.group.add(g);
    const hy = 0.15;
    return { kind: 'button', level, x: plat.x, z: plat.z, base: plat.top + rest, travel: 0.105, press: 0, top: plat.top + rest, y: plat.top + rest - hy, hx: 0.42, hy, hz: 0.42, dx: 0, dy: 0, dz: 0, active: false, seq: plat._seq || 0, group: g, bridge: br, capMat };
  }

  _stepButton(m, dt) {
    const on = !!(this.controller && this.controller.riding === m);
    m.press = on ? Math.min(1, m.press + dt / 0.12) : Math.max(0, m.press - dt / 0.4);
    const k = m.press * m.press * (3 - 2 * m.press);
    const top = m.base - k * m.travel;
    m.dx = 0;
    m.dz = 0;
    m.dy = top - m.top;
    m.top = top;
    m.y = top - m.hy;
    m.group.position.y = top;
    if (on && m.press > 0.7) this._triggerBridge(m.bridge);
    const lit = m.bridge.state !== 'off' ? 1.1 : 0.12 * k;
    m.capMat.emissiveIntensity += (lit - m.capMat.emissiveIntensity) * Math.min(1, dt * 10);
  }

  // Poste del farol (la cabeza va aparte porque se enciende).
  _lanternPost(b, plat, seq) {
    const p = this.p;
    const { x, top, z } = plat;
    const [lx, lz] = plat.lantern;
    b.add(new THREE.CylinderGeometry(0.3, 0.36, 0.14, 12), { color: p.pathDark, matrix: mat4([x + lx, top + 0.07, z + lz]), seq });
    b.add(new THREE.CylinderGeometry(0.06, 0.075, 1.9, 8), { color: p.woodDark, matrix: mat4([x + lx, top + 0.95, z + lz]), collide: true, seq });
    b.add(new THREE.BoxGeometry(0.42, 0.06, 0.06), { color: p.woodDark, matrix: mat4([x + lx - 0.18, top + 1.86, z + lz]), seq });
  }

  // Hongo de repisa pegado al tronco del Gran Roble, con hongos chiquitos de
  // adorno arriba y abajo (esos no chocan).
  _fungus(b, plat, seq) {
    const m = mat4([OAK.x, plat.top, OAK.z], [0, -plat.phi * D2R, 0]);
    const ri = OAK.trunkR - 0.25;
    const geo = fungusGeometry({ ri, depth: plat.depth, span: plat.span, thick: 0.55, tone: plat.tone, seq });
    b.addRaw(geo, { layer: 'std', matrix: m });
    b.addCollider(geo, m);
    geo.dispose();
    for (const [dy, dphi, scale] of [[-1.1, plat.span * 0.32, 0.36], [-0.75, -plat.span * 0.38, 0.28], [2.1, plat.span * 0.18, 0.22]]) {
      const small = fungusGeometry({ ri, depth: plat.depth * scale, span: plat.span * scale * 1.2, thick: 0.55 * (0.5 + scale), tone: plat.tone + 1, seq });
      b.addRaw(small, { layer: 'std', matrix: mat4([OAK.x, plat.top + dy, OAK.z], [0, -(plat.phi + dphi) * D2R, 0]) });
      small.dispose();
    }
  }

  // Máquina de viento: tambor de madera con aro de bronce sobre una roca
  // flotante. El ventilador y el aro que brilla son aparte (los anima WindFX):
  // el ventilador acelera antes de soplar y ese es el aviso.
  _gustMachine(b, w, seq) {
    const p = this.p;
    const back = w.len / 2 + 0.9;
    const rot = Math.atan2(w.dx, w.dz);
    const R = [0, rot, 0];
    const mx = w.x - w.dx * back;
    const mz = w.z - w.dz * back;
    const my = w.y0 + 1.6; // eje del tambor
    const at = (fwd, up = 0) => [mx + w.dx * fwd, my + up, mz + w.dz * fwd];
    const along = (geo) => geo.rotateX(Math.PI / 2); // eje Y → eje del viento

    // Roca flotante y pedestal.
    const rock = jitter(new THREE.ConeGeometry(1.0, 1.9, 7, 3).translate(0, 0.95, 0).rotateX(Math.PI), 0.16, mx * 3 + mz, true);
    b.add(rock, { color: p.rockDark, matrix: mat4([mx, my - 1.05, mz], R), flat: true, seq });
    b.add(rbox(1.5, 0.42, 1.6, 0.14), { color: p.rock, matrix: mat4([mx, my - 0.86, mz], R), seq });
    for (const s of [-1, 1]) {
      b.add(rbox(0.14, 0.5, 0.5, 0.05), { color: p.woodDark, matrix: mat4([mx + Math.cos(rot) * s * 0.45, my - 0.5, mz - Math.sin(rot) * s * 0.45], R), seq });
    }
    // Tambor de madera con duelas, zunchos oscuros y tapa trasera cónica.
    b.add(along(new THREE.CylinderGeometry(0.66, 0.66, 1.15, 22)), { color: p.wood, matrix: mat4(at(0), R), seq });
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2;
      const stave = along(new THREE.BoxGeometry(0.035, 1.16, 0.02)).translate(Math.cos(a) * 0.665, Math.sin(a) * 0.665, 0);
      b.add(stave, { color: p.woodDark, matrix: mat4(at(0), R), seq });
    }
    for (const f of [-0.5, 0.5]) b.add(new THREE.TorusGeometry(0.68, 0.055, 6, 26), { color: p.walnut, matrix: mat4(at(f), R), seq });
    b.add(along(new THREE.CylinderGeometry(0.66, 0.3, 0.5, 22)).translate(0, 0, -0.82), { color: p.woodDark, matrix: mat4(at(0), R), seq });
    b.add(along(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 10)).translate(0, 0, -1.12), { color: p.metal, matrix: mat4(at(0), R), seq });
    // Boca: interior oscuro y aro de bronce.
    b.add(new THREE.CircleGeometry(0.6, 24).translate(0, 0, 0.36), { color: p.rockDark, matrix: mat4(at(0), R), seq });
    b.add(new THREE.TorusGeometry(0.64, 0.07, 8, 28).translate(0, 0, 0.6), { color: p.accent, matrix: mat4(at(0), R), seq });
    // Techito de tejas para que se lea como algo hecho a mano.
    for (const s of [-1, 1]) {
      b.add(rbox(0.62, 0.06, 1.35, 0.03), { color: p.roof, matrix: mat4(at(-0.05, 0.86), [0, rot, s * 0.55]).multiply(new THREE.Matrix4().makeTranslation(s * 0.27, 0, 0)), seq });
    }

    w.machine = { x: mx, y: my, z: mz, rot };
    w.emitters = [{ x: mx + w.dx * 0.75, y: my, z: mz + w.dz * 0.75, rot }];
  }

  _mushroom(b, x, top, z, seq) {
    const p = this.p;
    b.add(new THREE.CylinderGeometry(0.42, 0.55, 0.42, 14), { color: p.ninjaWrap, matrix: mat4([x, top + 0.21, z]), collide: true, seq });
    const cap = new THREE.SphereGeometry(1.0, 20, 8, 0, TAU, 0, Math.PI / 2);
    cap.scale(1, 0.38, 1);
    b.add(cap, { color: p.glowRust, intensity: 1.15, layer: 'glow', matrix: mat4([x, top + 0.4, z]), seq });
    b.addCollider(new THREE.CylinderGeometry(1.0, 1.0, 0.8, 16), mat4([x, top + 0.4, z]));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      b.add(new THREE.SphereGeometry(0.11, 8, 6), { color: p.ninjaWrap, intensity: 1.2, layer: 'glow', matrix: mat4([x + Math.cos(a) * 0.6, top + 0.66, z + Math.sin(a) * 0.6]), seq });
    }
  }

  _goal(b, goal, trim, seq) {
    const p = this.p;
    const { x, top, z, r } = goal;
    if (goal.tower) {
      const tower = new THREE.CylinderGeometry(r - 0.15, r + 0.35, top, 12, 4);
      jitter(tower, 0.12, 21);
      b.add(tower, { color: p.rock, matrix: mat4([x, top / 2, z]), collide: true, flat: true, seq });
    } else if (goal.farol) {
      addGreatLantern(b, { x, top, z, R: goal.farol.R, H: goal.farol.H, face: goal.farol.face, seq });
      // Colisión con la misma silueta de barril del farol.
      b.addCollider(new THREE.LatheGeometry(lanternProfile(goal.farol.R, goal.farol.H, 12), 20), mat4([x, top - 0.35 - goal.farol.H / 2, z]));
    } else if (!goal.summit) {
      const cone = jitter(new THREE.ConeGeometry(r * 0.85, 2.6, 9, 3).translate(0, 1.3, 0).rotateX(Math.PI), 0.25, x + z, true);
      b.add(cone, { color: p.rock, matrix: mat4([x, top - 0.6, z]), flat: true, seq });
      if (goal.spire) {
        // Aguja larga de roca: la meta se ve desde lejos.
        const spire = jitter(new THREE.CylinderGeometry(r * 0.62, 0.25, goal.spire, 8, 5).translate(0, -goal.spire / 2, 0), 0.22, x * 3 + z, true);
        b.add(spire, { color: p.rockDark, matrix: mat4([x, top - 1.2, z]), flat: true, seq });
      }
    }
    b.add(new THREE.CylinderGeometry(r, r, 0.6, 28), { color: p.path, matrix: mat4([x, top - 0.3, z]), collide: true, seq });
    b.add(new THREE.TorusGeometry(r, 0.06, 6, 48), { color: trim, intensity: 2, layer: 'glow', matrix: mat4([x, top + 0.03, z], [Math.PI / 2, 0, 0]), seq });
    // Cuadrito de piedra donde se clava la bandera.
    const [fx, fz] = goal.flagAt;
    b.add(new THREE.CylinderGeometry(0.34, 0.4, 0.12, 12), { color: p.pathDark, matrix: mat4([x + fx, top + 0.05, z + fz]), seq });
    b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.13, 10), { color: p.metal, matrix: mat4([x + fx, top + 0.06, z + fz]), seq });
  }

  _buildLevel(zone, index) {
    const p = this.p;
    const b = new StaticBuilder();
    const trim = p[zone.trim];
    const level = index + 1;
    let seq = 0;

    const statics = [];
    for (const plat of zone.route) {
      if (plat.move) {
        statics.push({ plat, seq: seq++ });
        continue;
      }
      plat._seq = seq;
      this._platform(b, plat, trim, seq);
      seq++;
    }
    for (const plat of zone.rides || []) statics.push({ plat, seq: seq++ });
    for (const plat of zone.bonus || []) this._platform(b, plat, trim, seq);
    const winds = (zone.winds || []).map((cfg) => this._makeWind(cfg, level));
    for (const w of winds) if (w.type === 'gust') this._gustMachine(b, w, seq);
    this._goal(b, zone.goal, trim, seq);
    const count = seq + 1;

    const stdBase = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, envMapIntensity: 0.55 });
    const glowBase = new THREE.MeshBasicMaterial({ vertexColors: true });
    const std = revealMaterial(stdBase, 'std');
    const glow = revealMaterial(glowBase, 'glow');
    const { meshes, collider, surface } = b.build({ std, glow });
    const group = new THREE.Group();
    group.visible = false;
    group.name = `zone-${level}`;
    this.group.add(group);
    for (const m of Object.values(meshes)) group.add(m);
    meshes.std.receiveShadow = true;

    const L = {
      level,
      zone,
      goal: zone.goal,
      group,
      meshes,
      std,
      glow,
      bvh: collider.geometry.boundsTree,
      surface,
      count,
      unlocked: false,
      revealing: false,
      revealT: 0,
      movers: [],
      pads: [],
      winds,
      lantern: null,
    };
    this.winds.push(...winds);

    // Farol de mitad de zona: apagado hasta que lo pisás.
    const lp = zone.route.find((r) => r.lantern);
    if (lp) {
      const [lx, lz] = lp.lantern;
      const head = new THREE.Mesh(rbox(0.26, 0.32, 0.26, 0.06), new THREE.MeshBasicMaterial({ color: p.walnut }));
      head.position.set(lp.x + lx - 0.36, lp.top + 1.68, lp.z + lz);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: p.lampWarm, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      halo.position.copy(head.position);
      halo.scale.setScalar(2.2);
      group.add(head, halo);
      L.lantern = {
        position: new THREE.Vector3(lp.x, lp.top + 0.1, lp.z),
        head,
        halo,
        yaw: lp.lanternYaw ?? -Math.PI / 2,
        lit: this.lit.has(level),
        glowT: 0,
      };
      if (L.lantern.lit) this._lightLantern(L, true);
    }

    // Plataformas móviles: cajas analíticas, cada una con su malla. Además de
    // las que se deslizan, hay montones de hojas que se desarman y hamacas.
    for (const { plat, seq: s } of statics) {
      const kind = plat.move.kind;
      if (kind === 'crumble' || kind === 'swing' || kind === 'sink' || kind === 'orbit') {
        const m = kind === 'crumble' ? this._crumbleMover(plat, s, level) : kind === 'swing' ? this._swingMover(plat, s, level) : this._raftMover(plat, s, level);
        L.movers.push(m);
        this.movers.push(m);
        if (m.body) this.movers.push(m.body);
        continue;
      }
      const mb = new StaticBuilder();
      const h = 0.7;
      mb.add(rbox(plat.sx, h, plat.sz, 0.16, 3), { color: p.wood, matrix: mat4([0, -h / 2, 0]) });
      mb.add(rbox(plat.sx + 0.06, 0.08, plat.sz + 0.06, 0.04), { color: trim, intensity: 1.7, layer: 'glow', matrix: mat4([0, -h + 0.1, 0]) });
      for (let i = 0; i < 4; i++) mb.add(new THREE.BoxGeometry(plat.sx * 0.94, 0.02, 0.02), { color: p.woodDark, matrix: mat4([0, 0.002, -plat.sz / 2 + ((i + 1) * plat.sz) / 5]) });
      const built = mb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
      const mg = new THREE.Group();
      for (const m of Object.values(built.meshes)) mg.add(m);
      built.meshes.std.castShadow = true;
      built.meshes.std.receiveShadow = true;
      mg.visible = false;
      this.group.add(mg);
      const m = {
        level,
        cx: plat.x,
        cz: plat.z,
        top: plat.top,
        ax: plat.move.ax,
        az: plat.move.az,
        speed: plat.move.speed,
        phase: plat.move.phase || 0,
        x: plat.x,
        y: plat.top - h / 2,
        z: plat.z,
        hx: plat.sx / 2,
        hy: h / 2,
        hz: plat.sz / 2,
        dx: 0,
        dy: 0,
        dz: 0,
        active: false,
        seq: s,
        group: mg,
      };
      L.movers.push(m);
      this.movers.push(m);
    }

    // Puentes de luz: baldosas que se encienden con un interruptor.
    L.bridges = (zone.bridges || []).map((cfg, i) => this._buildBridge(cfg, level, i));
    this.bridges.push(...L.bridges);
    for (const plat of zone.route) {
      if (plat.switch === undefined) continue;
      const br = L.bridges[plat.switch];
      const [lx, lz] = [Math.cos(plat.yaw || 0) * 1.05 + Math.sin(plat.yaw || 0) * -1.05, -Math.sin(plat.yaw || 0) * 1.05 + Math.cos(plat.yaw || 0) * -1.05];
      const sb = new StaticBuilder();
      sb.add(new THREE.CylinderGeometry(0.05, 0.06, 1.25, 8), { color: LANTERN.woodDark, matrix: mat4([plat.x + lx, plat.top + 0.62, plat.z + lz]) });
      const post = sb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
      for (const m of Object.values(post.meshes)) group.add(m);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), new THREE.MeshBasicMaterial({ color: LANTERN.woodDark }));
      head.position.set(plat.x + lx, plat.top + 1.38, plat.z + lz);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: this.p.lampWarm, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      halo.position.copy(head.position);
      halo.scale.setScalar(1.8);
      group.add(head, halo);
      br.lamp = { head, halo };
      const btn = this._buttonMover(plat, br, level);
      L.movers.push(btn);
      this.movers.push(btn);
    }

    // Rectángulos que dicen "esto es parte de la zona N".
    for (const plat of [...zone.route, ...(zone.bonus || [])]) {
      if (plat.move) continue;
      this.platforms.push({ level, x: plat.x, z: plat.z, hx: plat.sx / 2, hz: plat.sz / 2, top: plat.top, goal: false, lantern: !!plat.lantern, switch: plat.switch, first: plat === zone.route[0] });
      if (plat.pad) L.pads.push({ x: plat.x, z: plat.z, y: plat.top + 0.8, radius: 1.05, height: plat.pad.height });
    }
    // La meta de una zona es el comienzo de la siguiente.
    this.platforms.push({ level: level + 1, x: zone.goal.x, z: zone.goal.z, hx: zone.goal.r, hz: zone.goal.r, top: zone.goal.top, goal: true });

    const [fx, fz] = zone.goal.flagAt;
    L.flagPos = new THREE.Vector3(zone.goal.x + fx, zone.goal.top, zone.goal.z + fz);
    L.flag = new Flag(this.group, flagTexture(zone.flag[0], zone.flag[1]), this.uFlagT, p);
    return L;
  }

  // Montón de hojas secas: al pisarlo tiembla (aviso) y a los `delay` s se
  // desarma en una lluvia de hojas; vuelve a formarse un rato después.
  _crumbleMover(plat, s, level) {
    const geo = leafPileGeometry(plat.sx, plat.sz, s + level * 17);
    const mesh = new THREE.Mesh(geo, this.world.materials.std);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mg = new THREE.Group();
    mg.add(mesh);
    mg.position.set(plat.x, plat.top, plat.z);
    mg.visible = false;
    this.group.add(mg);
    const hy = 0.35;
    return {
      kind: 'crumble',
      level,
      top: plat.top,
      x: plat.x,
      y: plat.top - hy,
      z: plat.z,
      hx: plat.sx / 2,
      hy,
      hz: plat.sz / 2,
      dx: 0,
      dy: 0,
      dz: 0,
      active: false,
      seq: s,
      group: mg,
      state: 'idle',
      t: 0,
      delay: plat.move.delay ?? 0.75,
    };
  }

  // Hamaca: asiento de tablas colgado de una rama con dos sogas. Se balancea
  // hacia afuera y hacia adentro del tronco (de costado respecto del camino) y
  // el asiento queda siempre horizontal.
  _swingMover(plat, s, level) {
    const p = this.p;
    const mv = plat.move;
    const a = mv.phi * D2R;
    const dirX = Math.cos(a);
    const dirZ = Math.sin(a);
    const [px, pz] = polar(mv.phi, mv.r);
    const yaw = -(a + Math.PI / 2); // eje X local = tangente al tronco
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const sb = new StaticBuilder();
    const W = plat.sx;
    for (let i = -1; i <= 1; i++) sb.add(rbox(W, 0.12, W / 3 - 0.05, 0.04), { color: i === 0 ? p.wood : '#A8682A', matrix: mat4([0, -0.06, (i * W) / 3]) });
    for (const sx of [-W * 0.36, W * 0.36]) sb.add(new THREE.BoxGeometry(0.12, 0.09, W - 0.06), { color: p.woodDark, matrix: mat4([sx, -0.17, 0]) });
    for (const sx of [-0.62, 0.62]) sb.add(new THREE.TorusGeometry(0.06, 0.018, 6, 12), { color: p.metal, matrix: mat4([sx, 0.04, 0], [0, Math.PI / 2, 0]) });
    const seat = sb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
    const mg = new THREE.Group();
    for (const m of Object.values(seat.meshes)) mg.add(m);
    seat.meshes.std.castShadow = true;
    seat.meshes.std.receiveShadow = true;
    mg.quaternion.copy(qYaw);
    mg.visible = false;
    this.group.add(mg);

    // Sogas y travesaño en un grupo que gira en el punto de donde cuelga.
    const rb = new StaticBuilder();
    for (const sx of [-0.62, 0.62]) rb.add(new THREE.CylinderGeometry(0.032, 0.032, mv.len, 6), { color: '#CDB48A', matrix: mat4([sx, -mv.len / 2, 0]) });
    rb.add(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 10), { color: p.woodDark, matrix: mat4([0, 0, 0], [0, 0, Math.PI / 2]) });
    for (const sx of [-0.62, 0.62]) rb.add(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10), { color: p.metal, matrix: mat4([sx, 0, 0], [0, 0, Math.PI / 2]) });
    const ropes = rb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
    const pg = new THREE.Group();
    for (const m of Object.values(ropes.meshes)) pg.add(m);
    pg.position.set(px, mv.pivotY, pz);
    pg.quaternion.copy(qYaw);
    pg.visible = false;
    this.group.add(pg);

    const hy = 0.2;
    const top = mv.pivotY - mv.len;
    return {
      kind: 'swing',
      level,
      top,
      x: px,
      y: top - hy,
      z: pz,
      hx: plat.sx / 2,
      hy,
      hz: plat.sz / 2,
      dx: 0,
      dy: 0,
      dz: 0,
      active: false,
      seq: s,
      group: mg,
      pivotGroup: pg,
      px,
      py: mv.pivotY,
      pz,
      dirX,
      dirZ,
      len: mv.len,
      amp: mv.amp,
      w: (Math.PI * 2) / mv.period,
      phase: mv.phase || 0,
      qYaw,
    };
  }

  // Balsa con farol: 'sink' se hunde mientras la pisás y vuelve a subir al
  // soltarla; 'orbit' gira en un anillo alrededor de un centro.
  _raftMover(plat, s, level) {
    const mv = plat.move;
    const r = plat.sx / 2;
    const sb = new StaticBuilder();
    addRaft(sb, { r, tone: mv.kind === 'orbit' ? (mv.tone ? LANTERN.rose : LANTERN.warm) : LANTERN.paper });
    const built = sb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
    const mg = new THREE.Group();
    for (const m of Object.values(built.meshes)) mg.add(m);
    built.meshes.std.castShadow = true;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: LANTERN.paper, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    halo.position.y = -0.16 - r * 0.55;
    halo.scale.setScalar(r * 3.2);
    mg.add(halo);
    mg.position.set(plat.x, plat.top, plat.z);
    mg.visible = false;
    this.group.add(mg);
    const hy = 0.2;
    const m = { kind: mv.kind, level, top: plat.top, base: plat.top, x: plat.x, y: plat.top - hy, z: plat.z, hx: r * 0.9, hy, hz: r * 0.9, dx: 0, dy: 0, dz: 0, active: false, seq: s, group: mg };
    if (mv.kind === 'sink') Object.assign(m, { offset: 0, rate: mv.rate ?? 0.6, depth: mv.depth ?? 2.5, rise: mv.rise ?? 0.9, bob: Math.random() * 6 });
    else Object.assign(m, { cx: mv.cx, cz: mv.cz, radius: mv.radius, w: mv.w, phase: mv.phase || 0 });
    // El farol de abajo también es sólido: una caja que sigue a la balsa.
    const lr = r * 0.72;
    const lh = r * 1.0;
    m.body = { kind: 'body', parent: m, level, off: 0.16 + r * 0.55, x: m.x, y: 0, z: m.z, hx: lr * 0.82, hy: lh * 0.46, hz: lr * 0.82, dx: 0, dy: 0, dz: 0, active: false };
    // Alto del farol entero (con la borla) para que no se hunda en la copa.
    m.reach = 0.16 + r * 0.55 + lh * 0.5 + lh * 0.5;
    return m;
  }

  // La caja del farol copia a su balsa (después de moverla).
  _stepBody(b) {
    const m = b.parent;
    b.active = m.active && m.group.visible && m.group.scale.x > 0.5;
    b.x = m.x;
    b.z = m.z;
    b.y = m.top - b.off;
    b.dx = m.dx;
    b.dy = m.dy;
    b.dz = m.dz;
  }

  _stepSink(m, dt) {
    const riding = this.controller && this.controller.riding === m;
    // Si debajo hay piso (la copa del roble), la balsa se apoya ahí y no se
    // hunde más.
    if (m.floorDepth === undefined && this.controller && this.controller.bvh) {
      _sinkRay.origin.set(m.x, m.base - 0.3, m.z);
      const hit = this.controller.bvh.raycastFirst(_sinkRay, THREE.DoubleSide, 0, 40);
      m.floorDepth = hit ? Math.max(0.25, m.base - m.reach - hit.point.y) : Infinity;
    }
    const depth = Math.min(m.depth, m.floorDepth ?? Infinity);
    m.offset = riding ? Math.min(depth, m.offset + m.rate * dt) : Math.max(0, m.offset - m.rise * dt);
    m.bob += dt;
    // Sin peso flota meciéndose; cargada se hunde (y tiembla un poco al tocar fondo).
    const sway = riding ? 0 : Math.sin(m.bob * 1.6) * 0.07;
    const top = m.base - m.offset + sway;
    m.dx = 0;
    m.dz = 0;
    m.dy = top - m.top;
    m.top = top;
    m.y = top - m.hy;
    m.group.position.set(m.x, top, m.z);
    m.group.rotation.z = riding ? 0 : Math.sin(m.bob * 1.1) * 0.03;
  }

  // Puente de luz: baldosas de papel que se encienden en orden, se quedan
  // `hold` s y se borran desde el principio a `chase` m/s. Antes de borrarse
  // tiemblan y se descascaran, y al final se rompen en píxeles que caen.
  // `path` es una polilínea [[x, z], ...]: el puente puede doblar.
  _buildBridge(cfg, level, idx) {
    const path = cfg.path || [cfg.from, cfg.to];
    const w = cfg.w || 1;
    if (!this._tileTemplate) {
      const sb = new StaticBuilder();
      // Tapa apenas encendida (sin bloom) y un filete fino que sí brilla: se
      // lee como luz sin encandilar (la tapa entera a 1.3 era un bloque de luz).
      sb.add(rbox(0.86, 0.1, 0.86, 0.03), { color: LANTERN.pale, intensity: 1.0, layer: 'glow', matrix: mat4([0, -0.05, 0]) });
      for (const [px, pz, bw, d] of [[0, -0.36, 0.7, 0.03], [0, 0.36, 0.7, 0.03], [-0.36, 0, 0.03, 0.7], [0.36, 0, 0.03, 0.7]]) {
        sb.add(new THREE.BoxGeometry(bw, 0.012, d), { color: LANTERN.pale, intensity: 1.22, layer: 'glow', matrix: mat4([px, 0.004, pz]) });
      }
      for (const [px, pz, bw, d] of [[0, -0.45, 0.94, 0.06], [0, 0.45, 0.94, 0.06], [-0.45, 0, 0.06, 0.94], [0.45, 0, 0.06, 0.94]]) {
        sb.add(new THREE.BoxGeometry(bw, 0.12, d), { color: LANTERN.woodDark, matrix: mat4([px, -0.05, pz]) });
      }
      sb.add(new THREE.BoxGeometry(0.06, 0.13, 0.9), { color: LANTERN.wood, matrix: mat4([0, -0.05, 0]) });
      const built = sb.build({ std: this.world.materials.std, glow: this.world.materials.glow });
      this._tileTemplate = new THREE.Group();
      for (const mesh of Object.values(built.meshes)) this._tileTemplate.add(mesh);
    }
    this._ensurePixels();
    // Centros de baldosas: una en cada vuelta y las demás repartidas en los tramos.
    const spots = [];
    let dist = 0;
    for (let j = 1; j < path.length; j++) {
      const [ax, az] = path[j - 1];
      const [bx, bz] = path[j];
      const l = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      const s0 = j > 1 ? w / 2 : 0;
      const s1 = j < path.length - 1 ? l - w / 2 : l;
      const n = Math.max(1, Math.round((s1 - s0) / w));
      const step = (s1 - s0) / n;
      for (let i = 0; i < n; i++) {
        const f = (s0 + (i + 0.5) * step) / l;
        spots.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, yaw, d: dist + s0 + (i + 1) * step });
      }
      if (j < path.length - 1) spots.push({ x: bx, z: bz, yaw, d: dist + l + w / 2 });
      dist += l;
    }
    const br = { level, idx, state: 'off', t: 0, hold: cfg.hold, chase: cfg.chase, w, tiles: [], lamp: null };
    const h = (w / 2) * 0.95;
    spots.forEach((sp, i) => {
      const g = this._tileTemplate.clone();
      g.position.set(sp.x, cfg.top, sp.z);
      g.rotation.y = sp.yaw;
      g.visible = false;
      this.group.add(g);
      const m = { kind: 'tile', level, top: cfg.top, x: sp.x, y: cfg.top - 0.15, z: sp.z, hx: h, hy: 0.15, hz: h, dx: 0, dy: 0, dz: 0, active: false, seq: 0, group: g, bridge: br, i, on: false, grow: 0, yaw: sp.yaw, vanish: sp.d, shed: 0 };
      br.tiles.push(m);
      this.movers.push(m);
    });
    return br;
  }

  _triggerBridge(br) {
    if (br.state !== 'off') return;
    br.state = 'build';
    br.t = 0;
    this.emit('bridgeOn', br);
  }

  // Píxeles de las baldosas que se rompen: una sola malla instanciada.
  _ensurePixels() {
    if (this._pix) return;
    const N = 480;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), N);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = 'bridge-pixels';
    for (let i = 0; i < N; i++) {
      mesh.setMatrixAt(i, _pixZero);
      mesh.setColorAt(i, _pixColor.set('#ffffff'));
    }
    this.group.add(mesh);
    this._pix = { mesh, items: Array.from({ length: N }, () => ({ age: 1, life: 0 })), next: 0, dirty: false };
  }

  // Suelta un píxel desde la posición local (lx, lz) de una baldosa.
  _emitPixel(m, lx, lz, size, { vy = 0, spread = 0.6, bright = true } = {}) {
    const P = this._pix;
    const idx = P.next;
    const it = P.items[idx];
    P.next = (P.next + 1) % P.items.length;
    const c = Math.cos(m.yaw);
    const s = Math.sin(m.yaw);
    const ox = lx * c + lz * s;
    const oz = -lx * s + lz * c;
    it.x = m.x + ox;
    it.z = m.z + oz;
    it.y = m.top - 0.05;
    it.vx = (Math.random() - 0.5) * spread + ox * 0.6;
    it.vz = (Math.random() - 0.5) * spread + oz * 0.6;
    it.vy = vy + Math.random() * 0.8;
    it.rx = Math.random() * 3;
    it.rz = Math.random() * 3;
    it.sx = (Math.random() - 0.5) * 9;
    it.sz = (Math.random() - 0.5) * 9;
    it.yaw = m.yaw;
    it.size = size;
    it.age = 0;
    it.life = 1.1 + Math.random() * 0.6;
    _pixColor.set(bright ? (Math.random() < 0.5 ? LANTERN.pale : '#FFE2A8') : LANTERN.woodDark).multiplyScalar(bright ? 1.35 : 1);
    P.mesh.setColorAt(idx, _pixColor);
    P.mesh.instanceColor.needsUpdate = true;
    P.dirty = true;
  }

  // La baldosa se rompe en una grilla de 4 × 4 píxeles que caen al vacío.
  _shatterTile(m) {
    const w = m.bridge.w * 0.94;
    const k = 4;
    const cell = w / k;
    for (let a = 0; a < k; a++) {
      for (let b = 0; b < k; b++) {
        const edge = a === 0 || b === 0 || a === k - 1 || b === k - 1;
        this._emitPixel(m, -w / 2 + (a + 0.5) * cell, -w / 2 + (b + 0.5) * cell, cell * 0.92, { vy: 0.2, spread: 0.9, bright: !edge || Math.random() < 0.55 });
      }
    }
  }

  _stepPixels(dt) {
    const P = this._pix;
    if (!P || !P.dirty) return;
    const mesh = P.mesh;
    let alive = 0;
    P.items.forEach((it, i) => {
      if (it.age >= it.life) return;
      it.age += dt;
      if (it.age >= it.life) {
        mesh.setMatrixAt(i, _pixZero);
        return;
      }
      alive++;
      it.vy -= 13 * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      it.rx += it.sx * dt;
      it.rz += it.sz * dt;
      const f = it.age / it.life;
      const k = f < 0.55 ? 1 : 1 - (f - 0.55) / 0.45;
      _pixE.set(it.rx, it.yaw, it.rz);
      _pixQ.setFromEuler(_pixE);
      _pixP.set(it.x, it.y, it.z);
      _pixS.set(it.size * k, 0.1 * k, it.size * k);
      _pixM.compose(_pixP, _pixQ, _pixS);
      mesh.setMatrixAt(i, _pixM);
    });
    mesh.instanceMatrix.needsUpdate = true;
    P.dirty = alive > 0;
  }

  _stepBridges(dt) {
    for (const br of this.bridges) {
      if (br.lamp) {
        const on = br.state !== 'off';
        br.lamp.head.material.color.set(on ? this.p.lampWarm : LANTERN.woodDark);
        br.lamp.halo.material.opacity += ((on ? 0.85 : 0) - br.lamp.halo.material.opacity) * Math.min(1, dt * 8);
      }
      if (br.state === 'off') continue;
      br.t += dt;
      const n = br.tiles.length;
      if (br.state === 'build') {
        br.tiles.forEach((m, i) => {
          if (!m.on && br.t >= i * 0.045) {
            m.on = true;
            m.active = true;
            m.grow = 0;
            m.shed = 0;
            m.group.visible = true;
            m.group.position.set(m.x, m.top, m.z);
          }
        });
        if (br.t >= n * 0.045 + 0.2) {
          br.state = 'hold';
          br.t = 0;
        }
      } else if (br.state === 'hold') {
        if (br.t >= br.hold) {
          br.state = 'fade';
          br.t = 0;
          this.emit('bridgeFade', br);
        }
      } else if (br.state === 'fade') {
        let left = 0;
        const half = (br.w * 0.94) / 2;
        for (const m of br.tiles) {
          if (!m.on) continue;
          const vanish = m.vanish / br.chase;
          if (br.t >= vanish) {
            m.on = false;
            m.active = false;
            m.group.visible = false;
            this._shatterTile(m);
          } else {
            left++;
            // Aviso el último medio segundo: tiembla, se achica un poco y se
            // le desprenden píxeles de los bordes.
            const warn = br.t - (vanish - 0.5);
            if (warn > 0) {
              const k = warn / 0.5;
              const j = 0.025 + 0.035 * k;
              m.group.position.set(m.x + (Math.random() - 0.5) * j, m.top - k * 0.05, m.z + (Math.random() - 0.5) * j);
              const sc = 1 - 0.08 * k;
              m.group.scale.set(br.w * sc, 1, br.w * sc);
              m.shed += dt * (6 + 10 * k);
              while (m.shed >= 1) {
                m.shed -= 1;
                const side = Math.floor(Math.random() * 4);
                const u = (Math.random() * 2 - 1) * half;
                const lx = side < 2 ? u : side === 2 ? -half : half;
                const lz = side < 2 ? (side === 0 ? -half : half) : u;
                this._emitPixel(m, lx, lz, br.w * 0.12, { vy: -0.2, spread: 0.4, bright: Math.random() < 0.7 });
              }
            }
          }
        }
        if (!left) {
          br.state = 'off';
          br.t = 0;
        }
      }
      for (const m of br.tiles) {
        if (!m.on || m.grow >= 1) continue;
        m.grow = Math.min(1, m.grow + dt / 0.22);
        const e = Math.max(0.001, easeBack(m.grow));
        m.group.scale.set(br.w * e, e, br.w * e);
      }
    }
    this._stepPixels(dt);
  }

  _buildCoins() {
    const list = [];
    const add = (level, x, y, z) => list.push({ id: `z${level}-${list.length}`, level, x, y, z, phase: list.length * 1.3, state: 'locked', t: 0 });
    ZONES.forEach((zone, i) => {
      const level = i + 1;
      const prev = i === 0 ? { x: zone.start.x, z: zone.start.z, top: 0 } : ZONES[i - 1].goal;
      const pts = [prev, ...zone.route, zone.goal];
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        if (a.pad) {
          // Columna de monedas sobre el hongo: marca que hay que subir.
          const dx = (b.x - a.x) * 0.3;
          const dz = (b.z - a.z) * 0.3;
          for (const up of [3.2, 5.2, 7.2]) add(level, a.x + dx * (up / 7), a.top + up, a.z + dz * (up / 7));
        } else if (b.via === 'bridge') {
          // Monedas a lo largo del puente de luz (se juntan corriendo); si el
          // puente dobla, siguen sus curvas.
          const path = b.path || [[a.x, a.z], [b.x, b.z]];
          let len = 0;
          for (let j = 1; j < path.length; j++) len += Math.hypot(path[j][0] - path[j - 1][0], path[j][1] - path[j - 1][1]);
          const n = Math.max(2, Math.round(len / 3));
          for (let j = 1; j < n; j++) {
            const [cx, cz] = alongPath(path, (len * j) / n);
            add(level, cx, a.top + 1.0, cz);
          }
        } else if (!b.via) {
          add(level, (a.x + b.x) / 2, (a.top + b.top) / 2 + 2.1, (a.z + b.z) / 2);
        }
        if (b.kind === 'beam') {
          for (const f of [-0.3, 0, 0.3]) add(level, b.x + b.sx * f, b.top + 0.9, b.z);
        } else if (k + 1 < pts.length - 1 && !b.pad && !b.move && !b.walls) {
          add(level, b.x, b.top + 0.95, b.z);
        }
      }
      // Monedas dentro de las corrientes: marcan por dónde te lleva el viento.
      for (const w of zone.winds || []) {
        if (w.type === 'up' && w.spiral) {
          const n = 9;
          for (let j = 0; j < n; j++) {
            const a = j * 0.9;
            const y = w.from + 1.6 + (j / (n - 1)) * (w.to - w.from - 1.4);
            add(level, w.x + Math.cos(a) * w.r * 0.55, y, w.z + Math.sin(a) * w.r * 0.55);
          }
        } else if (w.type === 'up') {
          for (let y = w.from + 1.8; y < w.to - 0.2; y += 1.7) add(level, w.x, y, w.z);
        } else if (w.type === 'stream') {
          for (const f of [0.18, 0.36, 0.54, 0.72, 0.9]) add(level, w.a[0] + (w.b[0] - w.a[0]) * f, w.a[1] + (w.b[1] - w.a[1]) * f, w.a[2] + (w.b[2] - w.a[2]) * f);
        }
      }
      for (const bo of zone.bonus || []) {
        for (let j = 0; j < (bo.coins || 0); j++) {
          const a = (j / bo.coins) * TAU;
          add(level, bo.x + Math.cos(a) * 0.45, bo.top + 0.95, bo.z + Math.sin(a) * 0.45);
        }
      }
    });
    this.coins = list;
    this.coinsTotal = list.length;

    const p = this.p;
    const geo = new THREE.CylinderGeometry(0.3, 0.3, 0.075, 22);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: p.accent2, emissive: p.accent, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.4, envMapIntensity: 1.2 });
    this.coinMesh = new THREE.InstancedMesh(geo, mat, list.length);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.castShadow = true;
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinMesh.name = 'coins';
    this.group.add(this.coinMesh);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._pv = new THREE.Vector3();
    this._sv = new THREE.Vector3();
    void glowTexture;
  }

  get coinCount() {
    return this.coins.filter((c) => this.collected.has(c.id)).length;
  }

  _syncCoinVisibility() {
    for (const c of this.coins) {
      const open = this.levels[c.level - 1].unlocked;
      if (this.collected.has(c.id)) c.state = 'gone';
      else if (open && c.state === 'locked') c.state = 'idle';
    }
  }

  // ── Progreso ──────────────────────────────────────────────────────────────
  attach(controller) {
    this.controller = controller;
    controller.movers = this.movers;
    controller.winds = this.winds;
    for (const L of this.levels) if (L.unlocked) controller.pads.push(...L.pads);
  }

  _makeWind(cfg, level) {
    const base = { level, type: cfg.type, active: false, k: cfg.type === 'gust' ? 0 : 1, warnK: 0, spiral: !!cfg.spiral };
    if (cfg.type === 'up') {
      // y0/y1 se miden en el centro de la cápsula (pies + 0.62).
      return { ...base, x: cfg.x, z: cfg.z, r: cfg.r, y0: cfg.from + 0.32, y1: cfg.to + 0.89, lift: cfg.lift ?? 7, from: cfg.from, to: cfg.to };
    }
    if (cfg.type === 'gust') {
      const l = Math.hypot(cfg.dir[0], cfg.dir[1]) || 1;
      return {
        ...base,
        x: cfg.x,
        z: cfg.z,
        dx: cfg.dir[0] / l,
        dz: cfg.dir[1] / l,
        len: cfg.len,
        wide: cfg.wide,
        y0: cfg.from,
        y1: cfg.to,
        speed: cfg.speed,
        period: cfg.period,
        on: cfg.on,
        warn: cfg.warn ?? 0.8,
        phase: cfg.phase ?? 0,
        stage: 'calm',
      };
    }
    const [ax, ay, az] = cfg.a;
    const [bx, by, bz] = cfg.b;
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    return { ...base, ax, ay, az, bx, by, bz, ux: (bx - ax) / len, uy: (by - ay) / len, uz: (bz - az) / len, len, r: cfg.r, speed: cfg.speed };
  }

  _lightLantern(L, instant = false) {
    const lt = L.lantern;
    lt.lit = true;
    lt.head.material.color.set(this.p.lampWarm);
    lt.glowT = instant ? 1 : 0;
    lt.halo.material.opacity = instant ? 0.8 : 0;
    if (!instant) {
      this.lit.add(L.level);
      this._save(LS_LANTERNS, JSON.stringify([...this.lit]));
    }
  }

  _unlock(L, instant) {
    if (L.unlocked) return;
    L.unlocked = true;
    L.group.visible = true;
    this.collision.add(L.bvh);
    if (this.collision.surface.includes(L.bvh) && L.surface && L.surface !== L.bvh) {
      this.collision.surface[this.collision.surface.indexOf(L.bvh)] = L.surface;
    }
    for (const m of L.movers) {
      m.active = true;
      m.group.visible = true;
      if (m.pivotGroup) m.pivotGroup.visible = true;
    }
    for (const w of L.winds) w.active = true;
    if (this.controller) this.controller.pads.push(...L.pads);
    if (instant) {
      L.std.userData.uReveal.value = 1000;
      L.glow.userData.uReveal.value = 1000;
      L.meshes.std.castShadow = true;
      for (const m of L.movers) this._moverScale(m, 1);
    } else {
      L.revealing = true;
      L.revealT = 0;
      L.std.userData.uReveal.value = 0;
      L.glow.userData.uReveal.value = 0;
      L.meshes.std.castShadow = false;
      for (const m of L.movers) this._moverScale(m, 0.001);
    }
  }

  _moverScale(m, k) {
    m.group.scale.setScalar(k);
    if (m.pivotGroup) m.pivotGroup.scale.setScalar(k);
  }

  // Abre la zona n (1 = la primera) con su animación de entrada.
  reveal(n) {
    const L = this.levels[n - 1];
    if (!L || L.unlocked) return;
    this._unlock(L, false);
    this._syncCoinVisibility();
  }

  // Lanza la bandera de la zona n desde `from` hasta su base.
  plantFlag(n, from, onImpact) {
    const L = this.levels[n - 1];
    L.flag.launch(from, L.flagPos, onImpact);
  }

  levelData(n) {
    return this.levels[n - 1];
  }

  // Punto de reaparición de la zona `level` (la bandera anterior o el inicio).
  checkpointFor(level) {
    const lt = this.levels[level - 1]?.lantern;
    if (lt && lt.lit) return { position: lt.position.clone(), yaw: lt.yaw };
    if (level <= 1) {
      const s = ZONES[0].start;
      return { position: new THREE.Vector3(s.x, s.y, s.z), yaw: s.yaw };
    }
    const g = ZONES[Math.min(level - 1, ZONES.length) - 1].goal;
    return { position: new THREE.Vector3(g.x, g.top + 0.1, g.z), yaw: g.yaw };
  }

  // Estado de cada zona para el árbol de viajes: conquistada, en curso o bloqueada.
  zoneStatus(level) {
    if (level <= this.completed) return 'done';
    return level === this.completed + 1 ? 'current' : 'locked';
  }

  // Adónde lleva la nube del árbol de viajes: al comienzo de la zona (la
  // bandera anterior). En la zona en curso, al farol si ya está encendido.
  travelTarget(level) {
    const L = this.levels[level - 1];
    if (!L) return null;
    const lt = L.lantern;
    if (this.zoneStatus(level) === 'current' && lt && lt.lit) return { position: lt.position.clone(), yaw: lt.yaw, lantern: true, flag: null };
    if (level <= 1) {
      const s = ZONES[0].start;
      return { position: new THREE.Vector3(s.x, s.y, s.z), yaw: s.yaw, lantern: false, flag: null };
    }
    const g = ZONES[level - 2].goal;
    const prev = this.levels[level - 2];
    return { position: new THREE.Vector3(g.x, g.top + 0.1, g.z), yaw: g.yaw, lantern: false, flag: prev.flagPos.clone() };
  }

  // Colores de la bandera de la zona (para el tablero de viajes).
  zoneFlag(level) {
    return ZONES[level - 1]?.flag || ['#DBAB52', '#2C211A'];
  }

  // Altura de la zona `level`: si caés muy por debajo, volvés al checkpoint.
  floorFor(level) {
    if (level <= 1) return -Infinity;
    return ZONES[Math.min(level - 1, ZONES.length) - 1].goal.top;
  }

  resetProgress() {
    this._save(LS_ZONES, '0');
    this._save(LS_COINS, '[]');
    this._save(LS_LANTERNS, '[]');
  }

  // ── Por frame ─────────────────────────────────────────────────────────────
  // Antes de la física: mueve las plataformas.
  stepMovers(dt) {
    this.t += dt;
    for (const m of this.movers) {
      if (m.kind === 'swing') {
        this._stepSwing(m);
        continue;
      }
      if (m.kind === 'crumble') {
        this._stepCrumble(m, dt);
        continue;
      }
      if (m.kind === 'sink') {
        this._stepSink(m, dt);
        continue;
      }
      if (m.kind === 'body') {
        this._stepBody(m);
        continue;
      }
      if (m.kind === 'button') {
        this._stepButton(m, dt);
        continue;
      }
      if (m.kind === 'orbit') {
        const a = this.t * m.w + m.phase;
        const nx = m.cx + Math.cos(a) * m.radius;
        const nz = m.cz + Math.sin(a) * m.radius;
        const top = m.base + Math.sin(this.t * 1.7 + m.phase * 3) * 0.06;
        m.dx = nx - m.x;
        m.dy = top - m.top;
        m.dz = nz - m.z;
        m.x = nx;
        m.z = nz;
        m.top = top;
        m.y = top - m.hy;
        m.group.position.set(nx, top, nz);
        continue;
      }
      if (m.kind === 'tile') continue; // las mueve el puente
      const s = Math.sin(this.t * m.speed + m.phase);
      const nx = m.cx + m.ax * s;
      const nz = m.cz + m.az * s;
      m.dx = nx - m.x;
      m.dz = nz - m.z;
      m.x = nx;
      m.z = nz;
      m.group.position.set(nx, m.top, nz);
    }
    this._stepWinds();
    this._stepBridges(dt);
  }

  // Péndulo: el asiento sigue un arco y queda horizontal; las sogas giran.
  _stepSwing(m) {
    const th = m.amp * Math.sin(this.t * m.w + m.phase);
    const nx = m.px + m.dirX * m.len * Math.sin(th);
    const top = m.py - m.len * Math.cos(th);
    const nz = m.pz + m.dirZ * m.len * Math.sin(th);
    m.dx = nx - m.x;
    m.dy = top - m.top;
    m.dz = nz - m.z;
    m.x = nx;
    m.z = nz;
    m.top = top;
    m.y = top - m.hy;
    m.group.position.set(nx, top, nz);
    _swingQ.setFromAxisAngle(X_AXIS, th);
    m.pivotGroup.quaternion.copy(m.qYaw).multiply(_swingQ);
  }

  // Montón de hojas: quieto → tiembla al pisarlo → se desarma → vuelve.
  _stepCrumble(m, dt) {
    m.dx = m.dy = m.dz = 0;
    const g = m.group;
    if (m.state === 'idle') {
      if (this.controller && this.controller.riding === m) {
        m.state = 'shake';
        m.t = 0;
        this.emit('crumbleStart', m);
      }
    } else if (m.state === 'shake') {
      m.t += dt;
      const j = 0.02 + 0.06 * (m.t / m.delay);
      g.position.set(m.x + (Math.random() - 0.5) * j * 2, m.top + (Math.random() - 0.5) * j, m.z + (Math.random() - 0.5) * j * 2);
      g.rotation.set((Math.random() - 0.5) * j, 0, (Math.random() - 0.5) * j);
      if (m.t >= m.delay) {
        m.state = 'fall';
        m.t = 0;
        m.active = false;
        this.emit('crumble', m);
      }
    } else if (m.state === 'fall') {
      m.t += dt;
      const k = Math.min(1, m.t / 0.45);
      g.position.set(m.x, m.top - k * k * 1.8, m.z);
      g.scale.setScalar(Math.max(0.001, 1 - k));
      if (k >= 1) {
        m.state = 'gone';
        m.t = 0;
        g.visible = false;
      }
    } else if (m.state === 'gone') {
      m.t += dt;
      if (m.t > 2.2 && !this._overlapsPlayer(m)) {
        m.state = 'grow';
        m.t = 0;
        g.visible = true;
        g.rotation.set(0, 0, 0);
        g.position.set(m.x, m.top, m.z);
      }
    } else if (m.state === 'grow') {
      m.t += dt;
      const k = Math.min(1, m.t / 0.4);
      g.scale.setScalar(Math.max(0.001, easeBack(k)));
      if (k > 0.5) m.active = true;
      if (k >= 1) {
        m.state = 'idle';
        g.scale.setScalar(1);
      }
    }
  }

  _overlapsPlayer(m) {
    const c = this.controller;
    if (!c) return false;
    const p = c.position;
    return Math.abs(p.x - m.x) < m.hx + 0.45 && Math.abs(p.z - m.z) < m.hz + 0.45 && p.y > m.top - 1.9 && p.y < m.top + 0.8;
  }

  // Ráfagas: calma → aviso → sopla (con rampa de subida y de bajada).
  _stepWinds() {
    for (const w of this.winds) {
      if (w.type !== 'gust' || !w.active) continue;
      const c = (((this.t + w.phase) % w.period) + w.period) % w.period;
      const calm = w.period - w.on;
      const stage = c >= calm ? 'on' : c >= calm - w.warn ? 'warn' : 'calm';
      w.warnK = stage === 'warn' ? (c - (calm - w.warn)) / w.warn : 0;
      w.k = stage === 'on' ? Math.min(1, (c - calm) / 0.25, (w.period - c) / 0.35) : 0;
      if (stage !== w.stage) {
        w.stage = stage;
        if (stage !== 'calm') this.emit(stage === 'on' ? 'gust' : 'gustWarn', w);
      }
    }
  }

  _surfaceAt(feet) {
    for (const m of this.movers) {
      if (!m.active || m.kind === 'body') continue;
      if (Math.abs(feet.x - m.x) <= m.hx + 0.5 && Math.abs(feet.z - m.z) <= m.hz + 0.5 && feet.y >= m.top - 0.3 && feet.y <= m.top + 0.6) return m;
    }
    for (const pl of this.platforms) {
      if (!this.levels[Math.min(pl.level, this.total) - 1].unlocked && !pl.goal) continue;
      if (Math.abs(feet.x - pl.x) <= pl.hx + 0.5 && Math.abs(feet.z - pl.z) <= pl.hz + 0.5 && feet.y >= pl.top - 0.3 && feet.y <= pl.top + 1.8) return pl;
    }
    return null;
  }

  // Después de la física: progreso, entrada de zonas, banderas y monedas.
  // Devuelve la moneda recolectada en este frame (o null).
  update(dt, t, feet, grounded, center) {
    this.uFlagT.value = t;
    if (!grounded) this.surface = null;

    if (grounded) {
      const surf = this._surfaceAt(feet);
      this.surface = surf; // para el cronómetro de récords
      this.courseLevel = surf ? surf.level : 0;
      this.onGoalPad = !!(surf && surf.goal);
      this.onMover = !!(surf && surf.top !== undefined && surf.group);
      if (surf && surf.lantern) {
        const L = this.levels[surf.level - 1];
        if (L.lantern && !L.lantern.lit) {
          this._lightLantern(L);
          this.emit('lantern', L);
        }
      }
      const next = this.completed + 1;
      if (next <= this.total) {
        const g = ZONES[next - 1].goal;
        if (Math.abs(feet.y - g.top) < 0.5 && Math.hypot(feet.x - g.x, feet.z - g.z) < g.r + 0.1) {
          this.completed = next;
          this._save(LS_ZONES, String(next));
          this.courseLevel = Math.min(next + 1, this.total + 1);
          this.onGoalPad = true;
          this.emit('complete', next, this.levels[next - 1]);
        }
      }
    }

    for (const L of this.levels) {
      L.flag.update(dt);
      const lt = L.lantern;
      if (lt && lt.lit) {
        // Al encenderse destella y después titila suave.
        lt.glowT = Math.min(1, lt.glowT + dt * 1.6);
        const flare = Math.sin(lt.glowT * Math.PI) * (1 - lt.glowT * 0.4);
        lt.halo.material.opacity = 0.72 + Math.sin(t * 6.3) * 0.05 + Math.sin(t * 13.7) * 0.03 + flare * 0.9;
        lt.halo.scale.setScalar(2.2 + flare * 1.8);
      }
      if (!L.revealing) continue;
      L.revealT += dt * 5.5;
      L.std.userData.uReveal.value = L.revealT;
      L.glow.userData.uReveal.value = L.revealT;
      for (const m of L.movers) this._moverScale(m, Math.max(0.001, easeBack(THREE.MathUtils.clamp(L.revealT - m.seq, 0, 1))));
      if (L.revealT > L.count + 1.5) {
        L.revealing = false;
        L.std.userData.uReveal.value = 1000;
        L.glow.userData.uReveal.value = 1000;
        L.meshes.std.castShadow = true;
      }
    }

    return this._updateCoins(dt, t, center);
  }

  _updateCoins(dt, t, center) {
    let got = null;
    const mesh = this.coinMesh;
    const q = this._q;
    const pv = this._pv;
    const sv = this._sv;
    this.coins.forEach((c, i) => {
      let s = 0;
      let y = c.y;
      let spin = t * 2.6 + c.phase;
      if (c.state === 'idle') {
        s = 1;
        y += Math.sin(t * 2.3 + c.phase) * 0.1;
        // Las monedas de una zona recién abierta aparecen con ella.
        const L = this.levels[c.level - 1];
        if (L.revealing) s = easeOut(THREE.MathUtils.clamp(L.revealT / L.count, 0, 1));
        const dx = center.x - c.x;
        const dy = center.y - y;
        const dz = center.z - c.z;
        if (dx * dx + dy * dy + dz * dz < 1.2 * 1.2) {
          c.state = 'pop';
          c.t = 0;
          this.collected.add(c.id);
          this._save(LS_COINS, JSON.stringify([...this.collected]));
          got = c;
        }
      } else if (c.state === 'pop') {
        c.t += dt / 0.3;
        const k = Math.min(1, c.t);
        s = (1 - k) * (1 + k * 0.7);
        y += k * 0.9;
        spin += k * 10;
        if (k >= 1) c.state = 'gone';
      }
      this._e.set(0, spin, 0);
      q.setFromEuler(this._e);
      pv.set(c.x, y, c.z);
      sv.setScalar(Math.max(s, 0.0001));
      this._m.compose(pv, q, sv);
      mesh.setMatrixAt(i, this._m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return got;
  }
}
