import * as THREE from 'three';
import { Emitter } from '../core/emitter.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dampAngle = (a, b, k, dt) => a + wrap(b - a) * (1 - Math.exp(-k * dt));
const smooth = (x) => x * x * (3 - 2 * x);
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeBack = (x) => {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

// Tiempos de cada momento del viaje (segundos).
const T_CALL = 0.8; // la nube baja de la copa
const T_INFLATE = 0.42; // se infla al lado del personaje
const T_HOP = 0.5; // el personaje se sube de un salto
const T_LIFT = 0.42; // se hunde un poco antes de salir disparada
const T_HOVER = 0.38; // llega y flota sobre el checkpoint
const T_DISMOUNT = 0.46; // el personaje baja de un salto
const HOVER = 1.2; // altura del centro de la nube sobre el checkpoint
const R_FLY = 1.2; // radio libre que se pide alrededor de la nube en vuelo
const DIRS = 16;
const MAX_TESTS = 300; // tope de combinaciones a probar al planear (por si algo queda encerrado)

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _sphere = new THREE.Sphere();

const hdir = (i) => {
  const a = (i / DIRS) * TAU;
  return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
};
const up = (v, h) => new THREE.Vector3(v.x, v.y + h, v.z);
const quad = (a, c, b, t, out) => {
  const u = 1 - t;
  return out.set(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y, u * u * a.z + 2 * u * t * c.z + t * t * b.z);
};
// Salto en arco de `a` a `b` con `h` metros extra en el punto más alto.
const arc = (a, b, h, k, out) => {
  out.lerpVectors(a, b, k);
  out.y += 4 * h * k * (1 - k);
  return out;
};

// ─────────────────────────────────────────────────────────────────────────────
//  VIAJE EN NUBE — del árbol de las nubes al checkpoint de una zona.
//  1. call      una nubecita baja de la copa en curva hasta el personaje
//  2. inflate   se infla con una ola que recorre sus bolas
//  3. hop       el personaje se sube de un salto y se sienta
//  4. lift      la nube se hunde (anticipación) y sale disparada
//  5. fly       recorre un camino planeado: despega del árbol, sube en diagonal
//               y llega desde arriba (o de costado si hay algo encima). Cada
//               tramo se prueba contra la colisión del mundo con una esfera.
//  6. hover     frena y flota sobre el checkpoint; el personaje mira la zona
//  7. dismount  baja de un salto (aterriza con su polvo de siempre)
//  8. vanish    la nube se deshace en bolitas y vuelve a crecer en el árbol
//  Mientras está `busy`, el viaje maneja los pies, el giro y la inclinación del
//  personaje; main.js los copia al controlador.
// ─────────────────────────────────────────────────────────────────────────────
export class CloudTravel extends Emitter {
  constructor({ collision, tree }) {
    super();
    this.collision = collision;
    this.tree = tree;
    this.phase = 'idle';
    this.t = 0;
    this.cloud = null;
    this.feet = new THREE.Vector3(); // pies del personaje
    this.velocity = new THREE.Vector3();
    this.cloudVel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.heading = 0;
    this.speed = 0;
    this.maxSpeed = 1;
    this.grounded = true;
    this.events = { jump: false, double: false, triple: false, land: 0, bounce: false };
    this.hopFrom = new THREE.Vector3();
    this._prevFeet = new THREE.Vector3();
    this._prevCloud = new THREE.Vector3();
    this._tests = 0;
  }

  // Mientras está ocupado, el personaje no se controla.
  get busy() {
    return this.phase !== 'idle' && this.phase !== 'vanish';
  }

  get seated() {
    return this.phase === 'lift' || this.phase === 'fly' || this.phase === 'hover';
  }

  // ── Arranque ──────────────────────────────────────────────────────────────
  start({ level, feet, yaw, dest, camRight, reduced = false }) {
    if (this.busy) return false;
    if (this.phase === 'vanish') this._finish();
    this.level = level;
    this.reduced = reduced;
    this.blinked = false;
    this.dest = dest.position.clone();
    this.destYaw = dest.yaw;
    this.feet.copy(feet);
    this._prevFeet.copy(feet);
    this.yaw = yaw;
    this.pitch = 0;
    this.roll = 0;
    this.grounded = true;
    const toDest = new THREE.Vector3(this.dest.x - feet.x, 0, this.dest.z - feet.z);
    this.heading = toDest.lengthSq() > 0.01 ? Math.atan2(toDest.x, toDest.z) : yaw;
    toDest.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const away = new THREE.Vector3(feet.x - this.tree.center.x, 0, feet.z - this.tree.center.z);
    if (away.lengthSq() < 0.01) away.copy(this.tree.face);
    away.normalize();

    this._tests = 0;
    this.pathMode = '';
    this.spawn = this._spawnPoint(feet, away, toDest, camRight);
    this.hoverAt = this._hoverPoint(this.dest, dest.flag);
    const took = this.tree.takeCloud(this.spawn);
    this.cloud = took.cloud;
    this.nestSize = took.nestSize;
    this.callFrom = took.from;
    // La nube baja de la copa hacia afuera (no atraviesa las hojas) y después
    // llega al costado del personaje.
    const out = _d.set(this.spawn.x - this.tree.center.x, 0, this.spawn.z - this.tree.center.z).normalize();
    this.callCtrl = this.callFrom.clone().addScaledVector(out, 3.8);
    this.callCtrl.y = Math.max(this.callFrom.y, this.spawn.y + 3) + 0.4;
    this._buildPath(this._plan(this.spawn, this.hoverAt, away, toDest));
    this._prevCloud.copy(this.callFrom);
    this.cloud.root.rotation.set(0, this.heading, 0);
    this.phase = 'call';
    this.t = 0;
    this.emit('call', this.callFrom);
    return true;
  }

  // Corta el viaje (por ejemplo si se navega a otra sección): la nube se deshace.
  abort() {
    if (!this.busy) return;
    this.phase = 'vanish';
    this.t = 0;
    this.cloud.dissolve();
  }

  // ── Planificación ─────────────────────────────────────────────────────────
  _clear(p, r) {
    _sphere.center.copy(p);
    _sphere.radius = r;
    for (const bvh of this.collision.solid) if (bvh.intersectsSphere(_sphere)) return false;
    return true;
  }

  _segClear(a, b, r = R_FLY) {
    this._tests++;
    const len = a.distanceTo(b);
    const n = Math.max(1, Math.ceil(len / (r * 0.6)));
    for (let i = 0; i <= n; i++) {
      _p.lerpVectors(a, b, i / n);
      if (!this._clear(_p, r)) return false;
    }
    return true;
  }

  // La nube aparece al costado del personaje (a la vista de la cámara), del
  // lado libre y alejada del tronco.
  _spawnPoint(feet, away, toDest, camRight) {
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < DIRS; i++) {
      const d = hdir(i);
      const p = feet.clone().addScaledVector(d, 1.8);
      p.y += 1.0;
      if (!this._clear(p, 0.85)) continue;
      const score = Math.abs(d.dot(camRight)) + d.dot(away) * 0.35 + d.dot(toDest) * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best || up(feet, 2.2);
  }

  // Donde flota la nube al llegar: sobre el checkpoint o un poco al costado
  // si ahí hay algo (un farol, la bandera).
  _hoverPoint(dest, flag) {
    const base = up(dest, HOVER);
    const cands = [base];
    for (const r of [1.3, 2.2]) for (let i = 0; i < DIRS; i++) cands.push(base.clone().addScaledVector(hdir(i), r));
    for (const c of cands) {
      if (flag && Math.hypot(c.x - flag.x, c.z - flag.z) < 1.75) continue;
      if (this._clear(c, R_FLY)) return c;
    }
    return up(base, 1.2);
  }

  _plan(S, A, away, toDest) {
    const pref = (d) => d.dot(away) * 0.6 + d.dot(toDest) * 0.4;
    const dirs = [...Array(DIRS).keys()].map(hdir).sort((a, b) => pref(b) - pref(a));
    // 1) Despegue: se aleja del árbol subiendo.
    const lifts = [];
    for (const d of dirs) {
      const L = S.clone().addScaledVector(d, 2.4);
      L.y += 2.4;
      if (this._segClear(S, L, 0.95)) lifts.push(L);
      if (lifts.length >= 3) break;
    }
    if (!lifts.length) lifts.push(up(S, 2.4));

    // 2) Llegada: desde arriba; si hay algo encima, de costado.
    const ends = [];
    let prev = A;
    for (const k of [2.5, 5, 9, 15, 24, 36]) {
      const E = up(A, k);
      if (!this._segClear(prev, E)) break;
      ends.push({ pts: [E], cost: k });
      prev = E;
    }
    if (ends.length < 4) {
      const toS = new THREE.Vector3(S.x - A.x, 0, S.z - A.z).normalize();
      const sdirs = [...Array(DIRS).keys()].map(hdir).sort((a, b) => b.dot(toS) - a.dot(toS));
      for (const d of sdirs) {
        for (const dist of [8, 14]) {
          const E = A.clone().addScaledVector(d, dist);
          E.y += 1.0;
          if (!this._segClear(A, E)) continue;
          const base = 6 + dist * 0.5 + (1 - d.dot(toS)) * 6;
          ends.push({ pts: [E], cost: base });
          let top = E;
          for (const h of [6, 14, 24]) {
            const T = up(E, h);
            if (!this._segClear(top, T)) break;
            ends.push({ pts: [T, E], cost: base + h });
            top = T;
          }
        }
      }
    }
    if (!ends.length) ends.push({ pts: [up(A, 2.5)], cost: 99 });

    // 3) Tramo del medio: recto o pasando por un punto alto. Se prueban las
    //    combinaciones de menor a mayor costo (altura extra y desvíos).
    const combos = [];
    lifts.forEach((L, li) => {
      for (const h of [0, 4, 9, 16, 26]) for (const e of ends) for (const m of [0, 12, 28]) combos.push({ L, li, h, e, m, cost: li * 3 + h * 1.1 + e.cost + m * 1.4 });
    });
    combos.sort((a, b) => a.cost - b.cost);
    const cols = new Map();
    const budget = this._tests + MAX_TESTS;
    for (const c of combos) {
      if (this._tests > budget) break;
      const key = `${c.li}:${c.h}`;
      const Lh = up(c.L, c.h);
      if (!cols.has(key)) cols.set(key, c.h === 0 || this._segClear(c.L, Lh));
      if (!cols.get(key)) continue;
      const E0 = c.e.pts[0];
      const head = c.h ? [S, c.L, Lh] : [S, c.L];
      if (c.m === 0) {
        if (this._segClear(Lh, E0)) return [...head, ...c.e.pts, A];
      } else {
        const M = Lh.clone().add(E0).multiplyScalar(0.5);
        M.y = Math.max(Lh.y, E0.y) + c.m;
        if (this._segClear(Lh, M) && this._segClear(M, E0)) return [...head, M, ...c.e.pts, A];
      }
    }
    // Último recurso: subir alto, cruzar y bajar.
    this.pathMode = 'fallback';
    return [S, up(S, 60), up(A, 60), A];
  }

  // Redondea las esquinas del camino con curvas (así sube, planea y baja).
  _fillet(poly, radius) {
    const out = [poly[0].clone()];
    for (let i = 1; i < poly.length - 1; i++) {
      const P = poly[i - 1];
      const V = poly[i];
      const N = poly[i + 1];
      const d = Math.min(radius, V.distanceTo(P) * 0.45, N.distanceTo(V) * 0.45);
      const P1 = V.clone().addScaledVector(_a.subVectors(P, V).normalize(), d);
      const N1 = V.clone().addScaledVector(_b.subVectors(N, V).normalize(), d);
      out.push(P1);
      for (let k = 1; k < 12; k++) out.push(quad(P1, V, N1, k / 12, new THREE.Vector3()));
      out.push(N1);
    }
    out.push(poly[poly.length - 1].clone());
    return out;
  }

  _pathClear(pts) {
    for (let i = 1; i < pts.length; i++) if (!this._segClear(pts[i - 1], pts[i], 0.92)) return false;
    return true;
  }

  _buildPath(poly) {
    let pts = this._fillet(poly, 14);
    if (this.pathMode !== 'fallback') this.pathMode = 'smooth';
    if (!this._pathClear(pts)) {
      pts = this._fillet(poly, 3);
      this.pathMode = 'tight';
      if (!this._pathClear(pts)) {
        pts = poly.map((v) => v.clone());
        this.pathMode = 'poly';
      }
    }
    this.poly = poly;
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.pts = pts;
    this.lens = lens;
    this.total = Math.max(0.01, lens[lens.length - 1]);
    // Más largo el viaje, más tiempo de vuelo (con tope: nunca aburre).
    this.T = clamp(1.5 + this.total / 32, 2.2, 5.6);
    // Perfil de velocidad: arranca y frena suave; tabla de distancia por tiempo.
    const N = 240;
    const ta = 0.26;
    const td = 0.32;
    const v = (u) => (u < ta ? smooth(u / ta) : u > 1 - td ? smooth((1 - u) / td) : 1);
    const s = new Float32Array(N + 1);
    for (let i = 1; i <= N; i++) s[i] = s[i - 1] + v((i - 0.5) / N);
    const k = this.total / s[N];
    for (let i = 0; i <= N; i++) s[i] *= k;
    this.prof = s;
    this.maxSpeed = (k * N) / this.T; // velocidad crucero (m/s)
  }

  _sAt(t) {
    const N = this.prof.length - 1;
    const u = clamp(t / this.T, 0, 1) * N;
    const i = Math.floor(u);
    if (i >= N) return this.total;
    return this.prof[i] + (this.prof[i + 1] - this.prof[i]) * (u - i);
  }

  _pointAt(s, out) {
    const L = this.lens;
    let lo = 0;
    let hi = L.length - 1;
    s = clamp(s, 0, this.total);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (L[mid] <= s) lo = mid;
      else hi = mid;
    }
    const seg = L[hi] - L[lo] || 1;
    return out.lerpVectors(this.pts[lo], this.pts[hi], (s - L[lo]) / seg);
  }

  // Lomo de la nube, donde se sienta el personaje.
  _seat(out) {
    const c = this.cloud;
    return out.set(0, c.seatHeight, 0).applyQuaternion(c.root.quaternion).add(c.root.position);
  }

  _finish() {
    if (this.cloud) this.tree.giveBack(this.cloud);
    this.cloud = null;
    this.phase = 'idle';
  }

  // ── Por frame ─────────────────────────────────────────────────────────────
  update(dt, t) {
    const ev = this.events;
    ev.jump = false;
    ev.double = false;
    ev.triple = false;
    ev.land = 0;
    ev.bounce = false;
    if (this.phase === 'idle' || dt <= 0) return;
    const c = this.cloud;
    this.t += dt;
    this._prevFeet.copy(this.feet);
    this._prevCloud.copy(c.root.position);
    const prevHeading = this.heading;
    const bob = Math.sin(t * 2.4) * 0.04;

    if (this.phase === 'call') {
      const k = clamp(this.t / T_CALL, 0, 1);
      const e = smooth(k);
      quad(this.callFrom, this.callCtrl, this.spawn, e, c.root.position);
      c.size = this.nestSize + (0.62 - this.nestSize) * e;
      c.root.rotation.set(0, this.heading, 0);
      // El personaje se da vuelta para mirarla bajar.
      this.yaw = dampAngle(this.yaw, Math.atan2(c.root.position.x - this.feet.x, c.root.position.z - this.feet.z), 5, dt);
      if (k >= 1) {
        this.phase = 'inflate';
        this.t = 0;
        c.pop();
        this.emit('inflate', this.spawn);
      }
    } else if (this.phase === 'inflate') {
      const k = clamp(this.t / T_INFLATE, 0, 1);
      c.size = 0.62 + 0.38 * easeBack(k);
      c.root.position.copy(this.spawn);
      c.root.position.y += bob;
      this.yaw = dampAngle(this.yaw, Math.atan2(this.spawn.x - this.feet.x, this.spawn.z - this.feet.z), 6, dt);
      if (k >= 1) {
        this.phase = 'hop';
        this.t = 0;
        this.grounded = false;
        this.hopFrom.copy(this.feet);
        ev.jump = true;
        this.emit('hop');
      }
    } else if (this.phase === 'hop') {
      const k = clamp(this.t / T_HOP, 0, 1);
      c.root.position.copy(this.spawn);
      c.root.position.y += bob;
      arc(this.hopFrom, this._seat(_a), 0.75, k, this.feet);
      this.yaw = dampAngle(this.yaw, this.heading, 7, dt);
      if (k >= 1) {
        this.phase = 'lift';
        this.t = 0;
        c.squash(0.66);
        this.emit('seat', this.spawn);
      }
    } else if (this.phase === 'lift') {
      const k = clamp(this.t / T_LIFT, 0, 1);
      const dip = k < 0.7 ? -0.3 * smooth(k / 0.7) : -0.3 * (1 - smooth((k - 0.7) / 0.3));
      c.root.position.copy(this.spawn);
      c.root.position.y += dip;
      if (k >= 1) {
        this.phase = 'fly';
        this.t = 0;
        this.ft = 0;
        this._prevS = 0;
        this._prevSpeed = 0;
        c.squash(1.22);
        this.emit('lift', this.spawn);
      }
    } else if (this.phase === 'fly') {
      this.ft += dt;
      // Movimiento reducido: un parpadeo en vez de todo el vuelo.
      if (this.reduced && !this.blinked && this.ft > 0.42) {
        this.blinked = true;
        this.ft = Math.max(this.ft, this.T - 0.5);
        this._prevS = this._sAt(this.ft - dt);
        this.emit('blink');
      }
      const s = this._sAt(this.ft);
      this._pointAt(s, c.root.position);
      // Rumbo según la tangente (en los tramos verticales se mantiene).
      this._pointAt(s + 1.2, _a);
      this._pointAt(s - 1.2, _b);
      _d.subVectors(_a, _b);
      const hl = Math.hypot(_d.x, _d.z);
      if (hl > 0.05 && hl > 0.35 * _d.length()) this.heading = dampAngle(this.heading, Math.atan2(_d.x, _d.z), 3.2, dt);
      const speed = (s - this._prevS) / dt;
      const acc = (speed - this._prevSpeed) / dt;
      this._prevS = s;
      this._prevSpeed = speed;
      this.speed = speed;
      // Se inclina hacia adentro de las curvas y hacia adelante al acelerar.
      const yawRate = wrap(this.heading - prevHeading) / dt;
      this.roll = damp(this.roll, clamp(-yawRate * 0.32, -0.42, 0.42), 4, dt);
      this.pitch = damp(this.pitch, clamp(acc * 0.012, -0.2, 0.22), 3, dt);
      c.root.rotation.set(this.pitch, this.heading, this.roll);
      this.yaw = this.heading;
      if (this.ft >= this.T) {
        this.phase = 'hover';
        this.t = 0;
        this.speed = 0;
        this.emit('arrive', this.hoverAt);
      }
    } else if (this.phase === 'hover') {
      const k = clamp(this.t / T_HOVER, 0, 1);
      c.root.position.copy(this.hoverAt);
      c.root.position.y += Math.sin(t * 2.2) * 0.05 * k;
      this.roll = damp(this.roll, 0, 7, dt);
      this.pitch = damp(this.pitch, 0, 7, dt);
      // Antes de bajar, el personaje gira hacia donde sigue la zona.
      this.heading = dampAngle(this.heading, this.destYaw, 7, dt);
      c.root.rotation.set(this.pitch, this.heading, this.roll);
      this.yaw = this.heading;
      if (k >= 1) {
        this.phase = 'dismount';
        this.t = 0;
        this.grounded = false;
        this.hopFrom.copy(this.feet);
        c.squash(0.78);
        ev.jump = true;
        this.emit('dismount');
      }
    } else if (this.phase === 'dismount') {
      const k = clamp(this.t / T_DISMOUNT, 0, 1);
      arc(this.hopFrom, this.dest, 0.55, k, this.feet);
      this.yaw = dampAngle(this.yaw, this.destYaw, 8, dt);
      this.pitch = damp(this.pitch, 0, 10, dt);
      this.roll = damp(this.roll, 0, 10, dt);
      c.root.position.copy(this.hoverAt);
      c.root.position.y += 0.6 * easeOut(k);
      if (k >= 1) {
        this.feet.copy(this.dest);
        this.pitch = 0;
        this.roll = 0;
        this.phase = 'vanish';
        this.t = 0;
        c.dissolve();
        this.emit('landed', this.dest, this.destYaw, this.level);
        this.emit('vanish', c.root.position);
      }
    } else if (this.phase === 'vanish') {
      c.root.position.y += dt * 0.9;
      if (c.gone || this.t > 1.6) {
        this._finish();
        this.emit('done');
        return;
      }
    }

    c.update(dt, t);
    if (this.seated) this._seat(this.feet);
    this.velocity.subVectors(this.feet, this._prevFeet).divideScalar(dt);
    this.cloudVel.subVectors(c.root.position, this._prevCloud).divideScalar(dt);
  }
}
