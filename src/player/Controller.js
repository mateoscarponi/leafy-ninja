import * as THREE from 'three';
import { Emitter } from '../core/emitter.js';

// Parámetros de "game feel". La gravedad y la velocidad de salto se derivan
// de la altura y el tiempo deseados (como hace el original), así es fácil
// ajustar la sensación sin pelear con números físicos.
export const PHYS = {
  radius: 0.36,
  segment: 0.52, // distancia entre los centros de las esferas de la cápsula
  speed: 7.2,
  boost: 1.3, // multiplicador al correr un rato seguido
  boostTime: 1.1,
  sprint: 1.45, // con Shift
  accelGround: 16,
  accelAir: 6.5,
  jumpHeight: 2.6,
  timeToApex: 0.36,
  fallTime: 0.31,
  doubleJumpHeight: 2.3,
  tripleJumpHeight: 1.6, // el tercero es un poco más bajo
  maxJumps: 3,
  cutGravity: 2.3, // soltar Space antes corta el salto
  coyote: 0.1,
  buffer: 0.13,
  maxFall: 34,
  steps: 3,
  snap: 0.32,
};

const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ray = new THREE.Ray();
const DOWN = new THREE.Vector3(0, -1, 0);

const dampAngle = (a, b, k, dt) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * (1 - Math.exp(-k * dt));
};

// Controlador de personaje: cápsula contra el BVH del mundo con subpasos,
// aceleración, coyote time, buffer de salto, triple salto y "pegado" al suelo.
// `bvh` puede ser un Collision (varios BVH) y `movers` son plataformas móviles.
export class Controller extends Emitter {
  constructor(bvh) {
    super();
    this.bvh = bvh;
    this.position = new THREE.Vector3(); // centro de la esfera inferior
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.grounded = false;
    this.enabled = true;
    this.time = 0;
    this.lastGrounded = -10;
    this.jumps = 0;
    this.buffer = 0;
    this.boost = 0;
    this.airTime = 0;
    this.bounced = false;
    this.lookAtYaw = null; // si se define, el personaje gira hacia ese ángulo
    this.lastSafe = new THREE.Vector3();
    this.pads = [];
    this.movers = []; // cajas móviles: { x, y, z, hx, hy, hz, dx, dy, dz, active }
    this.riding = null;
    this.winds = []; // corrientes de aire (las arma Parkour): 'up', 'gust' y 'stream'
    this.drift = new THREE.Vector3(); // empuje horizontal del viento
    this.inLift = false;
    this.windIgnore = 0; // tras saltar, las columnas no te toman por un instante
    this._wind = { x: 0, z: 0, lift: null, column: false };
    this.events = { jump: false, double: false, triple: false, land: 0, bounce: false };
    this._impact = 0;

    const P = PHYS;
    this.gUp = (2 * P.jumpHeight) / (P.timeToApex * P.timeToApex);
    this.v0 = (2 * P.jumpHeight) / P.timeToApex;
    this.gDown = (2 * P.jumpHeight) / (P.fallTime * P.fallTime);
    this.v2 = Math.sqrt(2 * this.gUp * P.doubleJumpHeight);
    this.v3 = Math.sqrt(2 * this.gUp * P.tripleJumpHeight);
  }

  // Posición de los pies (vector reutilizado: copiarlo si se necesita guardar).
  get feet() {
    if (!this._feet) this._feet = new THREE.Vector3();
    return this._feet.set(this.position.x, this.position.y - PHYS.radius, this.position.z);
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get maxSpeed() {
    return PHYS.speed;
  }

  teleport(feet, yaw = this.yaw) {
    this.position.set(feet.x, feet.y + PHYS.radius, feet.z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.grounded = false;
    this.jumps = 0;
    this.buffer = 0;
    this.airTime = 0;
    this.riding = null;
    this.drift.set(0, 0, 0);
    this.lastSafe.copy(this.position);
  }

  requestJump() {
    this.buffer = PHYS.buffer;
  }

  update(dt, input, camAzimuth) {
    const ev = this.events;
    ev.jump = false;
    ev.double = false;
    ev.triple = false;
    ev.land = 0;
    ev.bounce = false;
    if (dt <= 0) return;
    this.time += dt;
    const P = PHYS;

    // Si está parado en una plataforma móvil, se mueve con ella.
    if (this.riding) {
      this.position.x += this.riding.dx;
      this.position.y += this.riding.dy;
      this.position.z += this.riding.dz;
    }

    // Dirección deseada relativa a la cámara.
    const move = this.enabled ? input.move : { x: 0, z: 0 };
    const sn = Math.sin(camAzimuth);
    const cs = Math.cos(camAzimuth);
    const wx = move.x * cs + move.z * sn;
    const wz = -move.x * sn + move.z * cs;
    const mag = Math.min(1, Math.hypot(wx, wz));

    if (mag > 0.1) this.boost = Math.min(P.boostTime, this.boost + (this.grounded ? dt : dt * 0.5));
    else this.boost = Math.max(0, this.boost - dt * 3);
    // Viento: columnas que elevan, ráfagas que empujan y corrientes que llevan.
    // Dentro de una columna el aire frena: así no se la cruza de largo.
    this.windIgnore = Math.max(0, this.windIgnore - dt);
    const wind = this._sampleWind();
    const speed = P.speed * (1 + (P.boost - 1) * (this.boost / P.boostTime)) * (this.enabled && input.sprint ? P.sprint : 1) * (wind.column ? 0.5 : 1);
    const k = 1 - Math.exp(-(this.grounded ? P.accelGround : P.accelAir) * dt);
    this.velocity.x += (wx * speed - this.velocity.x) * k;
    this.velocity.z += (wz * speed - this.velocity.z) * k;

    if (mag > 0.1) this.yaw = dampAngle(this.yaw, Math.atan2(wx, wz), 14, dt);
    else if (this.lookAtYaw !== null) this.yaw = dampAngle(this.yaw, this.lookAtYaw, 5, dt);

    // Saltos: buffer + coyote time + saltos en el aire.
    this.buffer -= dt;
    const coyote = this.time - this.lastGrounded < P.coyote;
    if (!this.grounded && !coyote && this.jumps === 0) this.jumps = 1;
    let jumpedNow = false;
    if (this.buffer > 0 && this.enabled) {
      if ((this.grounded || coyote) && this.jumps === 0) {
        this.velocity.y = this.v0;
        this.jumps = 1;
        this.buffer = 0;
        this.grounded = false;
        this.lastGrounded = -10;
        this.bounced = false;
        ev.jump = true;
        jumpedNow = true;
        this.emit('jump');
      } else if (!this.grounded && this.jumps < P.maxJumps) {
        const second = this.jumps === 1;
        this.velocity.y = second ? this.v2 : this.v3;
        this.jumps++;
        this.buffer = 0;
        this.bounced = false;
        jumpedNow = true;
        if (second) {
          ev.double = true;
          this.emit('doublejump');
        } else {
          ev.triple = true;
          this.emit('triplejump');
        }
      }
    }

    // El empuje horizontal del viento va aparte de la velocidad propia (como una cinta).
    const kd = 1 - Math.exp(-6 * dt);
    this.drift.x += (wind.x - this.drift.x) * kd;
    this.drift.z += (wind.z - this.drift.z) * kd;
    // Saltar adentro de una columna es salir de ella: el salto conserva su arco.
    if (jumpedNow) this.windIgnore = 0.35;
    this.inLift = wind.lift !== null && !jumpedNow;

    if (this.inLift) {
      // Dentro de una corriente: no hay gravedad, la velocidad vertical va
      // hacia la del viento y se recuperan el doble y el triple salto.
      this.velocity.y += (wind.lift - this.velocity.y) * (1 - Math.exp(-6.5 * dt));
      if (this.jumps > 1) this.jumps = 1;
    } else {
      // Gravedad (más fuerte al caer y si se suelta el salto).
      const rising = this.velocity.y > 0;
      const g = rising ? this.gUp * (input.jumpHeld || this.bounced || !this.enabled ? 1 : P.cutGravity) : this.gDown;
      this.velocity.y = Math.max(this.velocity.y - g * dt, -P.maxFall);
    }

    // Integración con subpasos y colisión.
    const wasGrounded = this.grounded;
    this._wasGrounded = wasGrounded;
    const fallSpeed = -this.velocity.y;
    this.grounded = false;
    this.riding = null;
    const sdt = dt / P.steps;
    for (let i = 0; i < P.steps; i++) {
      this.position.addScaledVector(this.velocity, sdt);
      this.position.x += this.drift.x * sdt;
      this.position.z += this.drift.z * sdt;
      this._collide(sdt);
    }

    // Pegarse al piso al bajar rampas o escalones chicos.
    if (wasGrounded && !this.grounded && !jumpedNow && this.velocity.y <= 0) this._snapDown();

    if (this.grounded) {
      if (!wasGrounded && this.airTime > 0.05) {
        ev.land = Math.max(fallSpeed, 1);
        this.emit('land', ev.land);
      }
      this.lastGrounded = this.time;
      this.jumps = 0;
      this.airTime = 0;
      this.bounced = false;
      this.lastSafe.copy(this.position);
      this._checkPads();
    } else {
      this.airTime += dt;
    }

    if (this.position.y < -22) this.emit('fall');
  }

  _collide(sdt) {
    const r = PHYS.radius;
    _seg.start.copy(this.position);
    _seg.end.copy(this.position);
    _seg.end.y += PHYS.segment;
    _box.makeEmpty();
    _box.expandByPoint(_seg.start);
    _box.expandByPoint(_seg.end);
    _box.min.addScalar(-r);
    _box.max.addScalar(r);

    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(_box),
      intersectsTriangle: (tri) => {
        const dist = tri.closestPointToSegment(_seg, _triPoint, _capPoint);
        if (dist < r) {
          const depth = r - dist;
          const dir = _capPoint.sub(_triPoint).normalize();
          _seg.start.addScaledVector(dir, depth);
          _seg.end.addScaledVector(dir, depth);
        }
      },
    });

    let ride = null;
    for (const m of this.movers) {
      if (!m.active) continue;
      if (this._pushOut(m, r)) ride = m;
    }

    _delta.subVectors(_seg.start, this.position);
    const len = _delta.length();
    if (len < 1e-6) return;
    const onGround = _delta.y > Math.abs(sdt * this.velocity.y * 0.25) && _delta.y / len > 0.5;
    _n.copy(_delta).divideScalar(len);
    // En pisos caminables (< ~32°) empujar sólo hacia arriba: así no se
    // resbala por pendientes suaves como el toldo del café.
    if (onGround && _n.y > 0.85) this.position.y += len / _n.y;
    else this.position.copy(_seg.start);
    if (onGround) {
      this.grounded = true;
      if (this.velocity.y < 0) this.velocity.y = 0;
      if (ride) this.riding = ride;
    } else {
      const d = this.velocity.dot(_n);
      if (d < 0) this.velocity.addScaledVector(_n, -d);
    }
  }

  // Empuja la cápsula fuera de una caja móvil. Devuelve true si la tiene encima.
  _pushOut(m, r) {
    const minX = m.x - m.hx;
    const maxX = m.x + m.hx;
    const minY = m.y - m.hy;
    const maxY = m.y + m.hy;
    const minZ = m.z - m.hz;
    const maxZ = m.z + m.hz;
    const x = _seg.start.x;
    const z = _seg.start.z;
    const y0 = _seg.start.y;
    const y1 = _seg.end.y;
    const cx = Math.min(maxX, Math.max(minX, x));
    const cz = Math.min(maxZ, Math.max(minZ, z));
    // Escalón: si la caja apenas sobresale del piso (un botón), se sube
    // caminando en vez de chocar contra el costado.
    const step = maxY - (y0 - r);
    if ((this.grounded || this._wasGrounded) && this.velocity.y <= 0.01 && step > 0.02 && step <= 0.36 && Math.hypot(x - cx, z - cz) < r) {
      _seg.start.y += step;
      _seg.end.y += step;
      return true;
    }
    let sy;
    let by;
    if (y1 < minY) {
      sy = y1;
      by = minY;
    } else if (y0 > maxY) {
      sy = y0;
      by = maxY;
    } else {
      sy = by = Math.max(y0, minY);
    }
    const dx = x - cx;
    const dy = sy - by;
    const dz = z - cz;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist >= r) return false;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    let depth = maxY - y0 + r;
    if (dist > 1e-5) {
      nx = dx / dist;
      ny = dy / dist;
      nz = dz / dist;
      depth = r - dist;
    }
    _seg.start.x += nx * depth;
    _seg.start.y += ny * depth;
    _seg.start.z += nz * depth;
    _seg.end.x += nx * depth;
    _seg.end.y += ny * depth;
    _seg.end.z += nz * depth;
    return ny > 0.5;
  }

  _snapDown() {
    _ray.origin.copy(this.position);
    _ray.direction.copy(DOWN);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, PHYS.radius / 0.6 + PHYS.snap);
    if (!hit) return;
    const ny = hit.face ? Math.abs(hit.face.normal.y) : 1;
    if (ny < 0.6) return; // demasiado empinado: dejar que caiga
    const desired = hit.point.y + PHYS.radius / ny;
    if (this.position.y > desired && this.position.y - desired < PHYS.snap) {
      this.position.y = desired;
      this.grounded = true;
      this.velocity.y = 0;
    }
  }

  // Suma el viento en el centro de la cápsula. `lift` es la velocidad vertical
  // a la que lleva una corriente (null = afuera de toda corriente).
  _sampleWind() {
    const out = this._wind;
    out.x = 0;
    out.z = 0;
    out.lift = null;
    out.column = false;
    if (!this.enabled || !this.winds.length) return out;
    const px = this.position.x;
    const py = this.position.y + PHYS.segment * 0.5;
    const pz = this.position.z;
    for (const w of this.winds) {
      if (!w.active || w.k < 0.01) continue;
      if (w.type === 'up') {
        if (this.windIgnore > 0) continue;
        const dx = px - w.x;
        const dz = pz - w.z;
        if (dx * dx + dz * dz > w.r * w.r || py < w.y0 || py > w.y1 + 1) continue;
        // Arriba de todo la corriente afloja: el personaje queda flotando.
        const s = Math.min(1, Math.max(0, (w.y1 - py) / 1.6));
        const lift = (-1.4 + (w.lift + 1.4) * s) * w.k;
        out.lift = out.lift === null ? lift : Math.max(out.lift, lift);
        // Tira suave hacia el centro (se puede salir caminando hacia afuera).
        out.column = true;
        out.x += (w.x - px) * 0.9;
        out.z += (w.z - pz) * 0.9;
      } else if (w.type === 'gust') {
        const dx = px - w.x;
        const dz = pz - w.z;
        const u = dx * w.dx + dz * w.dz;
        const v = dz * w.dx - dx * w.dz;
        if (Math.abs(u) > w.len / 2 || Math.abs(v) > w.wide / 2 || py < w.y0 || py > w.y1) continue;
        out.x += w.dx * w.speed * w.k;
        out.z += w.dz * w.speed * w.k;
      } else if (w.type === 'stream') {
        const t = (px - w.ax) * w.ux + (py - w.ay) * w.uy + (pz - w.az) * w.uz;
        if (t < 0 || t > w.len) continue;
        const ox = w.ax + w.ux * t - px;
        const oy = w.ay + w.uy * t - py;
        const oz = w.az + w.uz * t - pz;
        if (ox * ox + oy * oy + oz * oz > w.r * w.r) continue;
        // Lleva a lo largo del eje y tira suave hacia el centro.
        out.x += w.ux * w.speed + ox * 1.6;
        out.z += w.uz * w.speed + oz * 1.6;
        const lift = w.uy * w.speed + oy * 2.2;
        out.lift = out.lift === null ? lift : Math.max(out.lift, lift);
      }
    }
    return out;
  }

  _checkPads() {
    const f = this.feet;
    for (const pad of this.pads) {
      const d2 = (f.x - pad.x) ** 2 + (f.z - pad.z) ** 2;
      if (d2 < pad.radius * pad.radius && Math.abs(f.y - pad.y) < 0.35) {
        this.velocity.y = Math.sqrt(2 * this.gUp * pad.height);
        this.jumps = 1;
        this.grounded = false;
        this.bounced = true;
        this.lastGrounded = -10;
        this.events.bounce = true;
        this.emit('bounce', pad);
      }
    }
  }

  // Distancia al piso debajo (para la sombra del personaje).
  groundBelow(maxDist = 30) {
    _ray.origin.copy(this.position);
    _ray.direction.copy(DOWN);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
    let y = hit ? hit.point.y : null;
    for (const m of this.movers) {
      if (!m.active) continue;
      const top = m.y + m.hy;
      if (Math.abs(this.position.x - m.x) <= m.hx && Math.abs(this.position.z - m.z) <= m.hz && top <= this.position.y && (y === null || top > y)) y = top;
    }
    return y;
  }
}
