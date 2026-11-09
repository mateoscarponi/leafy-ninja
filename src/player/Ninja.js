import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NinjaFace } from './NinjaFace.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TAU = Math.PI * 2;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _side = new THREE.Vector3();
const _n = new THREE.Vector3();

function matrix(pos = [0, 0, 0], rot = [0, 0, 0], scale = 1) {
  _p.fromArray(pos);
  _e.set(rot[0], rot[1], rot[2]);
  _q.setFromEuler(_e);
  if (typeof scale === 'number') _s.setScalar(scale);
  else _s.fromArray(scale);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// Junta varias piezas en una sola geometría con colores por vértice: cada parte
// móvil del personaje es una sola llamada de dibujo.
class Parts {
  constructor() {
    this.list = [];
  }

  // shade: { from, to, low, high }: oscurece abajo y aclara arriba.
  add(geometry, color, m = null, shade = null) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    _c.set(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      let k = 1;
      if (shade) {
        const t = clamp((g.attributes.position.getY(i) - shade.from) / (shade.to - shade.from), 0, 1);
        k = shade.low + (shade.high - shade.low) * t;
      }
      arr[i * 3] = _c.r * k;
      arr[i * 3 + 1] = _c.g * k;
      arr[i * 3 + 2] = _c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (m) g.applyMatrix4(m);
    this.list.push(g);
  }

  build() {
    const merged = mergeGeometries(this.list, false);
    this.list.forEach((g) => g.dispose());
    merged.computeBoundingSphere();
    return merged;
  }
}

// Tela con un borde de luz suave: despega al personaje del fondo.
function clothMaterial(rim, { side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.45, side });
  const color = new THREE.Color(rim);
  m.onBeforeCompile = (s) => {
    s.uniforms.uRim = { value: color };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 3.0);
      totalEmissiveRadiance += uRim * rimF * 0.26;`,
    );
  };
  m.customProgramCacheKey = () => `ninja-rim-${side}`;
  return m;
}

// Cinta de tela simulada: una cadena de puntos con inercia. Barata y le da
// muchísima vida al personaje cuando corre, salta o cae.
class Ribbon {
  constructor(parent, local, { length, segments, width, stiffness = 0.93, gravity = 8 }) {
    this.parent = parent;
    this.local = local;
    this.n = segments + 1;
    this.seg = length / segments;
    this.width = width;
    this.stiffness = stiffness;
    this.gravity = gravity;
    this.pos = new Float32Array(this.n * 3);
    this.prev = new Float32Array(this.n * 3);
    this.ready = false;
  }

  reset() {
    this.ready = false;
  }

  step(dt, t, phase, floorY) {
    _a.copy(this.local).applyMatrix4(this.parent.matrixWorld);
    const { pos, prev, n, seg } = this;
    if (!this.ready) {
      for (let i = 0; i < n; i++) {
        pos[i * 3] = prev[i * 3] = _a.x;
        pos[i * 3 + 1] = prev[i * 3 + 1] = _a.y - i * seg;
        pos[i * 3 + 2] = prev[i * 3 + 2] = _a.z;
      }
      this.ready = true;
      return;
    }
    pos[0] = _a.x;
    pos[1] = _a.y;
    pos[2] = _a.z;
    const damping = Math.pow(this.stiffness, dt * 60);
    const dt2 = dt * dt;
    for (let i = 1; i < n; i++) {
      const k = i * 3;
      for (let c = 0; c < 3; c++) {
        const v = (pos[k + c] - prev[k + c]) * damping;
        prev[k + c] = pos[k + c];
        pos[k + c] += v;
      }
      pos[k + 1] -= this.gravity * dt2;
      // Brisa que mantiene la cinta viva cuando el personaje está quieto.
      pos[k] += Math.sin(t * 3.1 + i * 0.7 + phase) * 1.1 * dt2;
      pos[k + 2] += Math.cos(t * 2.6 + i * 0.5 + phase) * 1.1 * dt2;
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 1; i < n; i++) {
        const a = (i - 1) * 3;
        const b = i * 3;
        let dx = pos[b] - pos[a];
        let dy = pos[b + 1] - pos[a + 1];
        let dz = pos[b + 2] - pos[a + 2];
        const len = Math.hypot(dx, dy, dz) || 1e-5;
        if (len > seg) {
          const f = seg / len;
          pos[b] = pos[a] + dx * f;
          pos[b + 1] = pos[a + 1] + dy * f;
          pos[b + 2] = pos[a + 2] + dz * f;
        }
        if (pos[b + 1] < floorY) pos[b + 1] = floorY;
      }
    }
  }
}

// El mini ninja. Diseño propio: cabeza grande con capucha, placa con hoja de
// roble, bufanda larga y katana enfundada en la espalda. Todo el modelo es
// geometría generada y toda la animación es procedural.
// API de personaje (la misma que Bot): root, update(dt, t, state), express(),
// startWave(), snap(). Opcional: cheer().
export class Ninja {
  constructor(palette) {
    const p = palette;
    this.root = new THREE.Group();
    this.root.name = 'ninja';
    this.squash = new THREE.Group();
    this.root.add(this.squash);
    this.lean = new THREE.Group();
    this.squash.add(this.lean);
    this.body = new THREE.Group();
    this.body.position.y = 0.46;
    this.lean.add(this.body);

    const mat = clothMaterial(p.lampWarm);
    const mesh = (parent, geometry) => {
      const m = new THREE.Mesh(geometry, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    const cloth = p.ninjaCloth;
    const clothLight = p.ninjaClothLight;
    const wrap = p.ninjaWrap;
    const gold = p.ninjaGold;
    const scarf = p.ninjaScarf;

    // ── Torso ──
    const torso = new Parts();
    const profile = [
      [0.0, -0.225],
      [0.13, -0.22],
      [0.195, -0.16],
      [0.212, -0.06],
      [0.196, 0.05],
      [0.156, 0.14],
      [0.09, 0.205],
      [0.0, 0.225],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    torso.add(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(16), 26), cloth);
    // Faja con moño atrás.
    torso.add(new THREE.CylinderGeometry(0.212, 0.212, 0.075, 26, 1, true), gold, matrix([0, -0.1, 0]));
    torso.add(new THREE.TorusGeometry(0.212, 0.015, 6, 26), clothLight, matrix([0, -0.06, 0], [Math.PI / 2, 0, 0]));
    torso.add(new THREE.TorusGeometry(0.212, 0.015, 6, 26), clothLight, matrix([0, -0.14, 0], [Math.PI / 2, 0, 0]));
    torso.add(new THREE.SphereGeometry(0.05, 10, 8), gold, matrix([0, -0.1, -0.215], [0, 0, 0], [1, 0.8, 0.6]));
    for (const s of [-1, 1]) torso.add(new THREE.SphereGeometry(0.07, 10, 8), gold, matrix([s * 0.085, -0.13, -0.225], [0, 0, s * 0.8], [1.25, 0.55, 0.3]));
    // Correa cruzada que sostiene la katana.
    torso.add(new THREE.TorusGeometry(0.2, 0.014, 6, 32), wrap, matrix([0, 0.0, 0], [Math.PI / 2, 0.62, 0], [1.04, 1.0, 1.0]));
    // Cuello de la bufanda.
    torso.add(new THREE.TorusGeometry(0.135, 0.078, 12, 26), scarf, matrix([0, 0.18, 0], [Math.PI / 2, 0, 0], [1, 1, 0.85]));
    // Katana enfundada en la espalda (no se mueve ni toca el piso).
    const sheathTilt = -1.0;
    const K = (dist, r = [0, 0, sheathTilt]) => matrix([Math.sin(-sheathTilt) * dist, Math.cos(sheathTilt) * dist - 0.03, -0.25], r);
    torso.add(new THREE.CylinderGeometry(0.03, 0.037, 0.6, 12), clothLight, K(-0.06));
    torso.add(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), gold, K(-0.3));
    torso.add(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), gold, K(0.12));
    torso.add(new THREE.CylinderGeometry(0.058, 0.058, 0.018, 18), gold, K(0.255));
    torso.add(new THREE.CylinderGeometry(0.023, 0.026, 0.2, 10), wrap, K(0.365));
    torso.add(new THREE.SphereGeometry(0.03, 10, 8), p.ninjaSteel, K(0.47));
    mesh(this.body, torso.build());

    // ── Cabeza ──
    this.head = new THREE.Group();
    this.head.position.y = 0.4;
    this.body.add(this.head);
    const R = 0.385;
    const head = new Parts();
    head.add(new THREE.SphereGeometry(R, 40, 28), cloth, matrix([0, 0, 0], [0, 0, 0], [1.05, 0.97, 1.0]), { from: -R, to: R, low: 0.72, high: 1.3 });
    // Costuras de la capucha: de la frente a la nuca y de lado a lado.
    head.add(new THREE.TorusGeometry(R * 1.002, 0.011, 6, 48, Math.PI), clothLight, matrix([0, 0.0, 0], [0, Math.PI / 2, 0], [1.0, 0.97, 1.0]));
    head.add(new THREE.TorusGeometry(R * 1.004, 0.009, 6, 48, Math.PI * 0.86), clothLight, matrix([0, 0.0, 0], [0, 0, Math.PI * 0.07], [1.05, 0.97, 1.0]));
    // Remate de la capucha atrás, debajo de la vincha.
    head.add(new THREE.SphereGeometry(0.12, 14, 10), clothLight, matrix([0, -0.13, -R * 0.93], [0, 0, 0], [1.25, 0.8, 0.5]));
    // Vincha y placa con forma de hoja.
    head.add(new THREE.TorusGeometry(R * 1.02, 0.036, 10, 44), scarf, matrix([0, 0.105, 0], [Math.PI / 2 - 0.06, 0, 0], [1.05, 1.0, 1.0]));
    const leaf = new THREE.Shape();
    const lobes = 3;
    const pts = [];
    for (let s = -1; s <= 1; s += 2) {
      const side = [];
      for (let i = 0; i <= lobes * 2; i++) {
        const t = i / (lobes * 2);
        const w = Math.sin(Math.PI * t) ** 0.7 * (i % 2 ? 0.075 : 0.05);
        side.push([s * w, -0.09 + t * 0.18]);
      }
      pts.push(s < 0 ? side : side.reverse());
    }
    const outline = [...pts[0], ...pts[1]];
    leaf.moveTo(outline[0][0], outline[0][1]);
    for (const [x, y] of outline.slice(1)) leaf.lineTo(x, y);
    leaf.closePath();
    const plate = new THREE.ExtrudeGeometry(leaf, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 2 });
    head.add(plate, gold, matrix([0, 0.185, R * 1.0], [-0.24, 0, 0], 1.05));
    // Nudo de la vincha atrás.
    head.add(new THREE.SphereGeometry(0.055, 10, 8), scarf, matrix([0, 0.11, -R * 1.02], [0, 0, 0], [1.1, 0.85, 0.7]));
    // Pliegues de la capucha.
    head.add(new THREE.TorusGeometry(R * 0.86, 0.022, 8, 30, Math.PI), clothLight, matrix([0, -0.13, 0.02], [Math.PI * 1.5, 0, 0], [1.1, 1, 1]));
    mesh(this.head, head.build());

    // Rostro: un casquete esférico apenas por encima de la capucha.
    this.face = new NinjaFace(p);
    const faceMat = new THREE.MeshStandardMaterial({ map: this.face.texture, alphaTest: 0.5, roughness: 0.65, envMapIntensity: 0.5, emissive: 0xffffff, emissiveMap: this.face.texture, emissiveIntensity: 0.28 });
    const phiW = 1.72;
    const thetaH = 0.76;
    const faceGeo = new THREE.SphereGeometry(R * 1.008, 30, 12, Math.PI / 2 - phiW / 2, phiW, Math.PI / 2 - thetaH / 2 + 0.03, thetaH);
    faceGeo.scale(1.05, 0.97, 1.0);
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    this.head.add(faceMesh);

    // ── Brazos (índice 0 = izquierda = +X) ──
    this.arms = [1, -1].map((s) => {
      const g = new THREE.Group();
      g.position.set(s * 0.205, 0.095, 0);
      this.body.add(g);
      const arm = new Parts();
      arm.add(new THREE.SphereGeometry(0.075, 14, 10), cloth);
      arm.add(new THREE.CapsuleGeometry(0.052, 0.1, 4, 12), cloth, matrix([0, -0.1, 0]));
      arm.add(new THREE.CylinderGeometry(0.06, 0.056, 0.05, 14), wrap, matrix([0, -0.185, 0]));
      arm.add(new THREE.SphereGeometry(0.07, 14, 10), clothLight, matrix([0, -0.245, 0], [0, 0, 0], [1, 0.94, 1]));
      mesh(g, arm.build());
      return g;
    });

    // ── Piernas ──
    this.legs = [1, -1].map((s) => {
      const g = new THREE.Group();
      g.position.set(s * 0.1, -0.18, 0);
      this.body.add(g);
      const leg = new Parts();
      leg.add(new THREE.CapsuleGeometry(0.07, 0.07, 4, 12), cloth, matrix([0, -0.07, 0]));
      leg.add(new THREE.CylinderGeometry(0.068, 0.062, 0.07, 14), wrap, matrix([0, -0.16, 0]));
      leg.add(new THREE.SphereGeometry(0.1, 14, 10), wrap, matrix([0, -0.22, 0.03], [0, 0, 0], [0.92, 0.62, 1.32]));
      leg.add(new RoundedBoxGeometry(0.17, 0.03, 0.28, 2, 0.012), p.woodDark, matrix([0, -0.265, 0.03]));
      mesh(g, leg.build());
      return g;
    });

    // ── Cintas ──
    const ribbonMat = clothMaterial(p.lampWarm, { side: THREE.DoubleSide });
    this.ribbons = [
      new Ribbon(this.head, new THREE.Vector3(0.04, 0.11, -R * 1.05), { length: 0.56, segments: 6, width: 0.06, stiffness: 0.9, gravity: 6.5 }),
      new Ribbon(this.head, new THREE.Vector3(-0.04, 0.09, -R * 1.05), { length: 0.42, segments: 5, width: 0.05, stiffness: 0.9, gravity: 6.5 }),
      new Ribbon(this.body, new THREE.Vector3(0.07, 0.17, -0.17), { length: 0.8, segments: 9, width: 0.115, stiffness: 0.94, gravity: 9 }),
    ];
    let verts = 0;
    let tris = 0;
    for (const r of this.ribbons) {
      verts += r.n * 2;
      tris += (r.n - 1) * 2;
    }
    const pos = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const uv = new Float32Array(verts * 2);
    const idx = new Uint16Array(tris * 3);
    const base = new THREE.Color(p.ninjaScarf);
    const tip = new THREE.Color(p.ninjaScarfTip);
    let v = 0;
    let t = 0;
    for (const r of this.ribbons) {
      r.first = v;
      for (let i = 0; i < r.n; i++) {
        const k = i / (r.n - 1);
        _c.copy(base).lerp(tip, k * k);
        for (let e = 0; e < 2; e++) {
          col.set([_c.r, _c.g, _c.b], (v + e) * 3);
          uv.set([e, k], (v + e) * 2);
        }
        if (i < r.n - 1) {
          idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], t);
          t += 6;
        }
        v += 2;
      }
    }
    const ribbonGeo = new THREE.BufferGeometry();
    this.ribbonPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.ribbonNor = new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage);
    ribbonGeo.setAttribute('position', this.ribbonPos);
    ribbonGeo.setAttribute('normal', this.ribbonNor);
    ribbonGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ribbonGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    ribbonGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    const ribbons = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbons.frustumCulled = false;
    ribbons.castShadow = true;
    // Las cintas ya están en coordenadas de mundo.
    ribbons.matrixAutoUpdate = false;
    ribbons.matrixWorldAutoUpdate = false;
    ribbons.matrix.identity();
    ribbons.matrixWorld.identity();
    this.root.add(ribbons);
    this.ribbonMesh = ribbons;

    // Estado de animación.
    this.phase = 0;
    this.sq = 1;
    this.sqVel = 0;
    this.flipT = -1;
    this.spinT = -1;
    this.waveT = 0;
    this.wave = 0;
    this.cheerT = 0;
    this.cheer_ = 0;
    this.exprT = 0;
    this.exprOverride = null;
    this._yawPrev = 0;
    this.pose = { bodyY: 0.46, leanX: 0, armX: [0, 0], armZ: [0.2, -0.2], legX: [0, 0], legZ: [0, 0], headX: 0, headY: 0, headZ: 0 };
  }

  express(expr, seconds = 1) {
    this.exprOverride = expr;
    this.exprT = seconds;
  }

  startWave(seconds = 2.4) {
    this.waveT = seconds;
  }

  cheer(seconds = 2) {
    this.cheerT = seconds;
  }

  snap() {
    for (const r of this.ribbons) r.reset();
  }

  // s: { speed, maxSpeed, grounded, vy, airTime, yaw, mode, lookX, events }
  update(dt, t, s) {
    if (dt <= 0) return;
    const ev = s.events || {};
    const pose = this.pose;

    if (ev.jump) {
      this.sq = 1.2;
      this.sqVel = 0;
    }
    if (ev.double) {
      this.flipT = 0;
      this.sq = 1.1;
      this.express('squint', 0.55);
    }
    if (ev.triple) {
      this.spinT = 0;
      this.sq = 1.16;
      this.express('focus', 0.7);
    }
    if (ev.bounce) {
      this.sq = 1.3;
      this.express('happy', 0.9);
    }
    if (ev.land) {
      const k = Math.min(1, ev.land / 20);
      this.sq = 0.9 - 0.22 * k;
      this.sqVel = 0;
    }
    this.sqVel += ((1 - this.sq) * 260 - this.sqVel * 12) * dt;
    this.sq += this.sqVel * dt;
    const sq = clamp(this.sq, 0.58, 1.45);
    const inv = 1 / Math.sqrt(sq);
    this.squash.scale.set(inv, sq, inv);

    // Voltereta del doble salto.
    if (this.flipT >= 0) {
      this.flipT += dt / 0.44;
      const k = Math.min(1, this.flipT);
      this.body.rotation.x = easeOutCubic(k) * TAU;
      if (k >= 1) {
        this.flipT = -1;
        this.body.rotation.x = 0;
      }
    }
    // Tirabuzón del tercer salto: su efecto propio.
    if (this.spinT >= 0) {
      this.spinT += dt / 0.56;
      const k = Math.min(1, this.spinT);
      this.body.rotation.y = easeOutCubic(k) * TAU * 2;
      if (k >= 1) {
        this.spinT = -1;
        this.body.rotation.y = 0;
      }
    }

    if (this.waveT > 0) this.waveT -= dt;
    this.wave = damp(this.wave, this.waveT > 0 ? 1 : 0, 8, dt);
    if (this.cheerT > 0) this.cheerT -= dt;
    this.cheer_ = damp(this.cheer_, this.cheerT > 0 ? 1 : 0, 9, dt);

    // ── Poses objetivo ──
    const speed = s.speed || 0;
    const maxSpeed = s.maxSpeed || 7;
    const step = clamp(speed / 5, 0, 1);
    if (s.grounded && speed > 0.2) this.phase += dt * (5 + speed * 1.7);
    const ph = this.phase;
    const dash = smooth(0.7, 1.05, speed / maxSpeed); // carrera ninja con los brazos atrás
    const T = {
      bodyY: 0.46,
      leanX: 0,
      armX: [0, 0],
      armZ: [0.2, -0.2],
      legX: [0, 0],
      legZ: [0, 0],
      headX: 0,
      headY: 0,
      headZ: 0,
    };

    if (s.mode === 'sit') {
      T.bodyY = 0.27 + Math.sin(t * 2) * 0.006;
      T.legX = [-1.4, -1.4];
      T.legZ = [0.12, -0.12];
      T.armX = [-0.7, -0.7];
      T.armZ = [0.1, -0.1];
      T.headX = 0.04 + Math.sin(t * 0.7) * 0.04;
      T.headY = Math.sin(t * 0.45) * 0.18;
    } else if (!s.grounded) {
      const rising = s.vy > 0;
      const flail = rising ? 0 : Math.sin(t * 18) * 0.14;
      T.armZ = rising ? [0.75, -0.75] : [2.2 + flail, -2.2 + flail];
      T.armX = rising ? [0.7, 0.7] : [0.12, 0.12];
      T.legX = rising ? [-0.75, 0.35] : [0.3, -0.2];
      T.leanX = rising ? 0.18 : -0.04;
      T.headX = rising ? -0.14 : 0.12;
      if (this.spinT >= 0) {
        T.armZ = [1.5, -1.5];
        T.armX = [0, 0];
        T.legX = [-0.1, -0.1];
      }
    } else {
      const sw = Math.sin(ph);
      const cw = Math.cos(ph);
      const swing = 0.95 * step;
      T.legX = [-sw * swing, sw * swing];
      T.armX = [sw * 0.9 * step, -sw * 0.9 * step];
      T.armZ = [0.2 + 0.1 * step, -0.2 - 0.1 * step];
      T.bodyY = 0.46 + Math.abs(cw) * 0.04 * step + (1 - step) * Math.sin(t * 2.2) * 0.008;
      T.leanX = 0.2 * clamp(speed / maxSpeed, 0, 1.2);
      T.headX = -T.leanX * 0.55 + Math.sin(ph * 2) * 0.025 * step;
      if (dash > 0) {
        T.armX[0] = T.armX[0] * (1 - dash) + (1.25 + sw * 0.12) * dash;
        T.armX[1] = T.armX[1] * (1 - dash) + (1.25 - sw * 0.12) * dash;
        T.armZ[0] = T.armZ[0] * (1 - dash) + 0.32 * dash;
        T.armZ[1] = T.armZ[1] * (1 - dash) - 0.32 * dash;
        T.leanX += 0.26 * dash;
        T.headX -= 0.14 * dash;
      }
      if (step < 0.1) {
        T.armZ = [0.2 + Math.sin(t * 2.2) * 0.03, -0.2 - Math.sin(t * 2.2) * 0.03];
        T.headY = Math.sin(t * 0.6) * 0.14;
        T.headZ = Math.sin(t * 0.37) * 0.04;
      }
      if (s.mode === 'present') {
        // Señala la pantalla (a su izquierda, +X) con el brazo izquierdo.
        T.armZ[0] = 1.75 + Math.sin(t * 2.4) * 0.08;
        T.armX[0] = -0.35;
        T.headY = 0.3;
      }
    }

    if (this.wave > 0.01) {
      T.armZ[1] = T.armZ[1] * (1 - this.wave) + (-2.65 + Math.sin(t * 11) * 0.38) * this.wave;
      T.armX[1] = T.armX[1] * (1 - this.wave);
    }
    if (this.cheer_ > 0.01) {
      const c = this.cheer_;
      const bob = Math.sin(t * 11) * 0.22;
      T.armZ[0] = T.armZ[0] * (1 - c) + (2.65 + bob) * c;
      T.armZ[1] = T.armZ[1] * (1 - c) + (-2.65 + bob) * c;
      T.armX[0] *= 1 - c;
      T.armX[1] *= 1 - c;
    }

    const k = 16;
    pose.bodyY = damp(pose.bodyY, T.bodyY, k, dt);
    pose.leanX = damp(pose.leanX, T.leanX, 8, dt);
    pose.headX = damp(pose.headX, T.headX, 10, dt);
    pose.headY = damp(pose.headY, T.headY, 6, dt);
    pose.headZ = damp(pose.headZ, T.headZ, 6, dt);
    for (let i = 0; i < 2; i++) {
      pose.armX[i] = damp(pose.armX[i], T.armX[i], k, dt);
      pose.armZ[i] = damp(pose.armZ[i], T.armZ[i], k, dt);
      pose.legX[i] = damp(pose.legX[i], T.legX[i], k + 6, dt);
      pose.legZ[i] = damp(pose.legZ[i], T.legZ[i], k, dt);
    }

    this.body.position.y = pose.bodyY;
    this.lean.rotation.x = pose.leanX;
    const yawRate = wrapAngle((s.yaw ?? 0) - this._yawPrev) / dt;
    this._yawPrev = s.yaw ?? 0;
    this.lean.rotation.z = damp(this.lean.rotation.z, clamp(-yawRate * 0.05, -0.3, 0.3) * (s.grounded ? 1 : 0.4), 10, dt);
    this.head.rotation.set(pose.headX, pose.headY, pose.headZ);
    this.arms.forEach((a, i) => {
      a.rotation.x = pose.armX[i];
      a.rotation.z = pose.armZ[i];
    });
    this.legs.forEach((l, i) => {
      l.rotation.x = pose.legX[i];
      l.rotation.z = pose.legZ[i];
    });

    // Expresión.
    let expr = 'neutral';
    if (this.exprT > 0) {
      this.exprT -= dt;
      expr = this.exprOverride;
    } else if (this.cheer_ > 0.3) expr = 'happy';
    else if (s.mode === 'sit' || s.mode === 'present') expr = this.wave > 0.4 ? 'wink' : 'happy';
    else if (this.wave > 0.3) expr = 'happy';
    else if (!s.grounded && s.vy < -8 && s.airTime > 0.75) expr = 'surprised';
    else if (speed > maxSpeed * 1.15) expr = 'focus';
    this.face.expr = expr;
    this.face.lookX = damp(this.face.lookX, clamp(s.lookX || 0, -1, 1), 8, dt);
    this.face.lookY = damp(this.face.lookY, s.grounded ? 0 : clamp(-s.vy * 0.05, -1, 1), 8, dt);
    this.face.update(dt);

    this._updateRibbons(dt, t, s.yaw ?? 0, s.grounded ? this.root.position.y + 0.03 : -Infinity);
  }

  _updateRibbons(dt, t, yaw, floorY) {
    this.root.updateMatrixWorld(true);
    const pos = this.ribbonPos.array;
    const nor = this.ribbonNor.array;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    this.ribbons.forEach((r, ri) => {
      r.step(Math.min(dt, 1 / 30), t, ri * 2.1, floorY);
      const { n, width } = r;
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        const a = Math.max(0, i - 1) * 3;
        const b = Math.min(n - 1, i + 1) * 3;
        _a.set(r.pos[b] - r.pos[a], r.pos[b + 1] - r.pos[a + 1], r.pos[b + 2] - r.pos[a + 2]);
        if (_a.lengthSq() < 1e-8) _a.set(0, -1, 0);
        _a.normalize();
        // La cinta se abre hacia los costados del personaje.
        _side.set(cy, 0, -sy);
        const twist = Math.sin(t * 2.4 + i * 0.55 + ri) * 0.16;
        _b.set(sy * twist, 0.1, cy * twist);
        _side.add(_b);
        _side.addScaledVector(_a, -_side.dot(_a));
        if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
        _side.normalize();
        _n.crossVectors(_side, _a).normalize();
        const w = width * (1 - (i / (n - 1)) * 0.45);
        const v = (r.first + i * 2) * 3;
        pos[v] = r.pos[k] - _side.x * w;
        pos[v + 1] = r.pos[k + 1] - _side.y * w;
        pos[v + 2] = r.pos[k + 2] - _side.z * w;
        pos[v + 3] = r.pos[k] + _side.x * w;
        pos[v + 4] = r.pos[k + 1] + _side.y * w;
        pos[v + 5] = r.pos[k + 2] + _side.z * w;
        nor[v] = nor[v + 3] = _n.x;
        nor[v + 1] = nor[v + 4] = _n.y;
        nor[v + 2] = nor[v + 5] = _n.z;
      }
    });
    this.ribbonPos.needsUpdate = true;
    this.ribbonNor.needsUpdate = true;
  }
}
