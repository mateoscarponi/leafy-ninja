import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Emitter } from '../core/emitter.js';
import { StaticBuilder, mat4, jitter } from './StaticBuilder.js';
import { flagTexture, glowTexture } from './textures.js';

const LS_ZONES = 'mateo.parkour';
const LS_COINS = 'mateo.coins';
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
//  saltar), pad (hongo saltarín) y move (plataforma móvil: { ax, az, speed }).
//  `goal` es donde se clava la bandera y queda guardado el checkpoint.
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
    goal: { x: 10.4, top: 38.6, z: -32.0, r: 2.6, flagAt: [1.1, -1.0], yaw: 2.2 },
  },
];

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
    this.t = 0;
    this.uFlagT = { value: 0 };
    this.collected = this._loadSet(LS_COINS);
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
    b.add(rbox(sx + 0.06, 0.08, sz + 0.06, 0.04), { color: trim, intensity: 1.5, layer: 'glow', matrix: mat4([x, top - h + 0.1, z]), seq });
    const cone = jitter(new THREE.ConeGeometry(Math.min(sx, sz) * 0.42, 1.4, 7, 2).translate(0, 0.7, 0).rotateX(Math.PI), 0.18, x + z, true);
    b.add(cone, { color: p.rock, matrix: mat4([x, top - h, z]), flat: true, seq });
    for (const w of plat.walls || []) {
      b.add(rbox(w.sx, w.h, w.sz, 0.08), { color: p.woodDark, matrix: mat4([w.x, top + w.h / 2, w.z]), collide: true, seq });
      b.add(rbox(w.sx + 0.04, 0.07, w.sz + 0.04, 0.03), { color: trim, intensity: 1.5, layer: 'glow', matrix: mat4([w.x, top + w.h, w.z]), seq });
    }
    if (plat.pad) this._mushroom(b, x, top, z, seq);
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
    } else {
      const cone = jitter(new THREE.ConeGeometry(r * 0.85, 2.6, 9, 3).translate(0, 1.3, 0).rotateX(Math.PI), 0.25, x + z, true);
      b.add(cone, { color: p.rock, matrix: mat4([x, top - 0.6, z]), flat: true, seq });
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
      this._platform(b, plat, trim, seq);
      seq++;
    }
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
    };

    // Plataformas móviles: cajas analíticas, cada una con su malla.
    for (const { plat, seq: s } of statics) {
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

    // Rectángulos que dicen "esto es parte de la zona N".
    for (const plat of zone.route) {
      if (plat.move) continue;
      this.platforms.push({ level, x: plat.x, z: plat.z, hx: plat.sx / 2, hz: plat.sz / 2, top: plat.top, goal: false });
      if (plat.pad) L.pads.push({ x: plat.x, z: plat.z, y: plat.top + 0.8, radius: 1.05, height: plat.pad.height });
    }
    // La meta de una zona es el comienzo de la siguiente.
    this.platforms.push({ level: level + 1, x: zone.goal.x, z: zone.goal.z, hx: zone.goal.r, hz: zone.goal.r, top: zone.goal.top, goal: true });

    const [fx, fz] = zone.goal.flagAt;
    L.flagPos = new THREE.Vector3(zone.goal.x + fx, zone.goal.top, zone.goal.z + fz);
    L.flag = new Flag(this.group, flagTexture(zone.flag[0], zone.flag[1]), this.uFlagT, p);
    return L;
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
        } else {
          add(level, (a.x + b.x) / 2, (a.top + b.top) / 2 + 2.1, (a.z + b.z) / 2);
        }
        if (b.kind === 'beam') {
          for (const f of [-0.3, 0, 0.3]) add(level, b.x + b.sx * f, b.top + 0.9, b.z);
        } else if (k + 1 < pts.length - 1 && !b.pad && !b.move && !b.walls) {
          add(level, b.x, b.top + 0.95, b.z);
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
    for (const L of this.levels) if (L.unlocked) controller.pads.push(...L.pads);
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
    }
    if (this.controller) this.controller.pads.push(...L.pads);
    if (instant) {
      L.std.userData.uReveal.value = 1000;
      L.glow.userData.uReveal.value = 1000;
      L.meshes.std.castShadow = true;
      for (const m of L.movers) m.group.scale.setScalar(1);
    } else {
      L.revealing = true;
      L.revealT = 0;
      L.std.userData.uReveal.value = 0;
      L.glow.userData.uReveal.value = 0;
      L.meshes.std.castShadow = false;
      for (const m of L.movers) m.group.scale.setScalar(0.001);
    }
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
    if (level <= 1) {
      const s = ZONES[0].start;
      return { position: new THREE.Vector3(s.x, s.y, s.z), yaw: s.yaw };
    }
    const g = ZONES[Math.min(level - 1, ZONES.length) - 1].goal;
    return { position: new THREE.Vector3(g.x, g.top + 0.1, g.z), yaw: g.yaw };
  }

  // Altura de la zona `level`: si caés muy por debajo, volvés al checkpoint.
  floorFor(level) {
    if (level <= 1) return -Infinity;
    return ZONES[Math.min(level - 1, ZONES.length) - 1].goal.top;
  }

  resetProgress() {
    this._save(LS_ZONES, '0');
    this._save(LS_COINS, '[]');
  }

  // ── Por frame ─────────────────────────────────────────────────────────────
  // Antes de la física: mueve las plataformas.
  stepMovers(dt) {
    this.t += dt;
    for (const m of this.movers) {
      const s = Math.sin(this.t * m.speed + m.phase);
      const nx = m.cx + m.ax * s;
      const nz = m.cz + m.az * s;
      m.dx = nx - m.x;
      m.dz = nz - m.z;
      m.x = nx;
      m.z = nz;
      m.group.position.set(nx, m.top, nz);
    }
  }

  _surfaceAt(feet) {
    for (const m of this.movers) {
      if (!m.active) continue;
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

    if (grounded) {
      const surf = this._surfaceAt(feet);
      this.courseLevel = surf ? surf.level : 0;
      this.onGoalPad = !!(surf && surf.goal);
      this.onMover = !!(surf && surf.top !== undefined && surf.group);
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
      if (!L.revealing) continue;
      L.revealT += dt * 5.5;
      L.std.userData.uReveal.value = L.revealT;
      L.glow.userData.uReveal.value = L.revealT;
      for (const m of L.movers) m.group.scale.setScalar(Math.max(0.001, easeBack(THREE.MathUtils.clamp(L.revealT - m.seq, 0, 1))));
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
