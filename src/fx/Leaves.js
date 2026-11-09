import * as THREE from 'three';
import { leafAtlas } from '../world/textures.js';
import { leafTones } from '../theme.js';

const TAU = Math.PI * 2;
const FREE = 0;
const AIR = 1;
const GROUND = 2;
const FADE = 3;
const WAIT = 4; // hoja del piso que se cayó al vacío: vuelve a su lugar en un rato

// Cuántas hojas hay según la calidad: [en el piso desde el inicio, para caer].
const BUDGET = { low: [90, 64], medium: [190, 104], high: [300, 156] };
const RATE = { low: 0.5, medium: 0.8, high: 1 };
const CASTS_PER_FRAME = 16; // tope de rayos al piso por frame
const REST_GAP = 0.02;

const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const VERT = /* glsl */ `
  attribute vec4 aPos;   // xyz + tamaño
  attribute vec4 aRot;   // cuaternión
  attribute vec4 aTint;  // rgb + casilla del atlas
  attribute vec2 aMisc;  // aleteo + semilla
  uniform float uTime, uDensity;
  uniform vec3 uSunDir, uSun, uSky, uGround;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vFog;

  vec3 qrot(vec4 q, vec3 v) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  void main() {
    float flutter = aMisc.x;
    float seed = aMisc.y;
    vec3 p = position;

    // La hoja se pliega por la nervadura y se curva a lo largo. En el aire
    // aletea; apoyada queda casi plana.
    float fold = 0.14 + flutter * (0.2 + 0.26 * sin(uTime * (7.0 + seed * 5.0) + seed * 40.0));
    float curl = 0.2 + seed * 0.45 + flutter * 0.35;
    p.y += abs(p.x) * fold - p.z * p.z * curl;
    vec3 n = normalize(vec3(-sign(p.x) * fold, 1.0, 2.0 * p.z * curl));

    vec3 wp = aPos.xyz + qrot(aRot, p * aPos.w);
    vec3 wn = qrot(aRot, n);

    float tile = aTint.w;
    vUv = (uv + vec2(mod(tile, 2.0), floor(tile / 2.0))) * 0.5;

    // Luz simple: cielo/suelo + sol. Las hojas son finas, así que el sol
    // las ilumina de los dos lados.
    float ndl = abs(dot(wn, uSunDir));
    vec3 light = mix(uGround, uSky, wn.y * 0.5 + 0.5) + uSun * (ndl * 0.75 + 0.12);
    vColor = aTint.rgb * light;

    vec4 mv = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = length(mv.xyz);
    vFog = 1.0 - exp(-uDensity * uDensity * d * d);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uFog;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vFog;

  void main() {
    vec4 t = texture2D(uMap, vUv, -0.6);
    // Borde nítido a cualquier distancia (y suave con MSAA).
    float w = max(fwidth(t.a), 0.0001);
    float a = clamp((t.a - 0.5) / w + 0.5, 0.0, 1.0);
    if (a < 0.02) discard;
    vec3 c = vColor * t.rgb * 1.3 * (gl_FrontFacing ? 1.0 : 0.86);
    c = mix(c, uFog, vFog);
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Hojas de otoño que caen, se apoyan y reaccionan al personaje.
//
// Toda la simulación son arreglos planos y una sola llamada de dibujo
// instanciada. Cada hoja pasa por: en el aire (planea oscilando, como una hoja
// real) → en el piso (se queda un rato) → se achica y se libera. Las del piso
// salen volando cuando el personaje las pisa, corre cerca o aterriza al lado.
export class Leaves {
  constructor(scene, { engine, collision, palette, sun, hemiIntensity, sunIntensity, sources, litter, fog }) {
    this.collision = collision;
    this.sources = sources;
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const q = engine.quality.name;
    const [nCarpet, nAir] = BUDGET[q] || BUDGET.high;
    this.carpet = nCarpet;
    const N = (this.N = nCarpet + nAir);
    this.rate = RATE[q] * (this.reduced ? 0.35 : 1);
    engine.on('quality', (nq) => {
      this.rate = RATE[nq.name] * (this.reduced ? 0.35 : 1);
    });

    const F = () => new Float32Array(N);
    this.state = new Uint8Array(N);
    this.isCarpet = new Uint8Array(N);
    this.px = F();
    this.py = F();
    this.pz = F();
    this.vx = F();
    this.vy = F();
    this.vz = F();
    this.gy = F(); // altura del piso debajo
    this.cast = F(); // cuánto falta para volver a medir el piso
    this.phase = F();
    this.freq = F();
    this.swayA = F();
    this.swayX = F();
    this.swayZ = F();
    this.term = F(); // velocidad de caída
    this.yaw = F();
    this.spin = F();
    this.tum = F(); // volteretas después de una patada
    this.bank = F();
    this.tiltX = F();
    this.tiltZ = F();
    this.restX = F();
    this.restZ = F();
    this.size = F();
    this.scale = F();
    this.flutter = F();
    this.rest = F();
    this.age = F();
    this.seed = F();
    this.cool = F();
    this.kickT = F();
    this.gx = F(); // deslizamiento en el piso
    this.gz = F();
    this.homeX = F();
    this.homeY = F();
    this.homeZ = F();

    this.cursor = nCarpet;
    this.treeTimer = 0.5;
    this.skyTimer = 2;
    this.bursts = [];
    this.windX = 0;
    this.windZ = 0;
    this.lastRustle = 0;
    this.time = 0;
    this.kicks = 0;
    this.onRustle = null;
    this._tones = leafTones.flatMap(([w, hex]) => Array(w).fill(new THREE.Color(hex)));

    this._buildMesh(scene, { palette, sun, hemiIntensity, sunIntensity, fog });
    this._seedCarpet(litter);
    this._flushAll();
  }

  _buildMesh(scene, { palette, sun, hemiIntensity, sunIntensity, fog }) {
    const N = this.N;
    const plane = new THREE.PlaneGeometry(1, 1, 2, 3);
    plane.rotateX(-Math.PI / 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    geo.setAttribute('uv', plane.attributes.uv);
    geo.instanceCount = N;
    const dyn = (size) => new THREE.InstancedBufferAttribute(new Float32Array(N * size), size).setUsage(THREE.DynamicDrawUsage);
    this.aPos = dyn(4);
    this.aRot = dyn(4);
    this.aTint = dyn(4);
    this.aMisc = dyn(2);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aRot', this.aRot);
    geo.setAttribute('aTint', this.aTint);
    geo.setAttribute('aMisc', this.aMisc);

    const toLight = (hex, k) => new THREE.Color(hex).multiplyScalar(k / Math.PI);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      uniforms: {
        uMap: { value: leafAtlas() },
        uTime: { value: 0 },
        uDensity: { value: fog.density },
        uFog: { value: new THREE.Color(fog.color) },
        uSunDir: { value: sun.clone().normalize() },
        uSun: { value: toLight(palette.sunLight, sunIntensity) },
        uSky: { value: toLight(palette.hemiSky, hemiIntensity * 1.15) },
        uGround: { value: toLight(palette.hemiGround, hemiIntensity * 1.15) },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'leaves';
    scene.add(this.mesh);
  }

  _tint(i, k = 1, tile = Math.floor(Math.random() * 4)) {
    const c = this._tones[Math.floor(Math.random() * this._tones.length)];
    const v = 0.9 + Math.random() * 0.22;
    this.aTint.setXYZW(i, c.r * v * k, c.g * v * k, c.b * v * k, tile);
    this.tintDirty = true;
  }

  // Hojas que ya están en el piso al llegar, sobre todo bajo los árboles.
  _seedCarpet(litter) {
    const total = litter.reduce((n, l) => n + l.weight, 0);
    let placed = 0;
    let guard = 0;
    while (placed < this.carpet && guard++ < this.carpet * 12) {
      let pick = Math.random() * total;
      let l = litter[0];
      for (const item of litter) {
        pick -= item.weight;
        if (pick <= 0) {
          l = item;
          break;
        }
      }
      let x;
      let z;
      if (l.bridge) {
        const along = rand(-l.bridge.len / 2, l.bridge.len / 2);
        const side = rand(-l.bridge.width / 2 + 0.3, l.bridge.width / 2 - 0.3);
        x = l.x + Math.sin(l.bridge.ang) * along + Math.cos(l.bridge.ang) * side;
        z = l.z + Math.cos(l.bridge.ang) * along - Math.sin(l.bridge.ang) * side;
      } else {
        const a = Math.random() * TAU;
        const inner = l.inner || 0;
        // Más densas cerca del tronco.
        const r = inner + Math.pow(Math.random(), l.inner ? 0.85 : 0.5) * (l.r - inner);
        x = l.x + Math.cos(a) * r;
        z = l.z + Math.sin(a) * r;
      }
      const hit = this.collision.surfaceBelow(x, 3.4, z, 8);
      if (!hit || hit.point.y > 1.2 || (hit.face && hit.face.normal.y < 0.8)) continue;
      const i = placed++;
      this.isCarpet[i] = 1;
      this.homeX[i] = x;
      this.homeY[i] = hit.point.y;
      this.homeZ[i] = z;
      this._tint(i, 0.92);
      this._placeHome(i, 1);
    }
    // Si sobró lugar (mundo chico), esas casillas quedan para las que caen.
    this.carpetPlaced = placed;
    this.cursor = placed;
  }

  _placeHome(i, scale) {
    this.state[i] = GROUND;
    this.px[i] = this.homeX[i];
    this.pz[i] = this.homeZ[i];
    this.seed[i] = Math.random();
    this.gy[i] = this.homeY[i];
    this.py[i] = this.homeY[i] + REST_GAP + this.seed[i] * 0.014;
    this.yaw[i] = Math.random() * TAU;
    this.restX[i] = this.tiltX[i] = rand(-0.08, 0.08);
    this.restZ[i] = this.tiltZ[i] = rand(-0.08, 0.08);
    this.size[i] = rand(0.27, 0.44);
    this.scale[i] = scale;
    this.flutter[i] = 0;
    this.rest[i] = Infinity;
    this.vx[i] = this.vy[i] = this.vz[i] = this.gx[i] = this.gz[i] = 0;
    this.age[i] = 0;
    this.cool[i] = 0;
  }

  _alloc() {
    const first = this.carpetPlaced;
    const span = this.N - first;
    for (let n = 0; n < span; n++) {
      const i = first + ((this.cursor - first + n) % span);
      if (this.state[i] === FREE) {
        this.cursor = first + ((i - first + 1) % span);
        return i;
      }
    }
    // Sin lugar: se reemplaza la hoja temporal del piso que lleva más tiempo.
    let best = -1;
    let least = Infinity;
    for (let i = first; i < this.N; i++) {
      if (this.state[i] === GROUND && this.rest[i] < least) {
        least = this.rest[i];
        best = i;
      }
    }
    return best;
  }

  // Crea una hoja en el aire.
  spawn(x, y, z, { vx = 0, vy = 0, vz = 0, size = rand(0.3, 0.47), tum = 0, spin = rand(-2.4, 2.4), grow = true } = {}) {
    const i = this._alloc();
    if (i < 0) return -1;
    this.state[i] = AIR;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.gy[i] = -1e6;
    this.cast[i] = 0;
    this.phase[i] = Math.random() * TAU;
    this.freq[i] = rand(2.6, 4.4);
    this.swayA[i] = rand(0.7, 1.5);
    const a = Math.random() * TAU;
    this.swayX[i] = Math.cos(a);
    this.swayZ[i] = Math.sin(a);
    this.term[i] = rand(1.15, 1.9);
    this.yaw[i] = Math.random() * TAU;
    this.spin[i] = spin;
    this.tum[i] = tum;
    this.bank[i] = rand(0.5, 0.95);
    this.tiltX[i] = rand(-0.5, 0.5);
    this.tiltZ[i] = rand(-0.5, 0.5);
    this.size[i] = size;
    this.scale[i] = grow ? 0.1 : 1;
    this.flutter[i] = 1;
    this.age[i] = 0;
    this.seed[i] = Math.random();
    this.cool[i] = 0;
    this.kickT[i] = 0;
    this.gx[i] = this.gz[i] = 0;
    this._tint(i);
    return i;
  }

  // Pone en vuelo una hoja que estaba en el piso.
  _kick(i, vx, vy, vz) {
    this.state[i] = AIR;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.py[i] += 0.04;
    this.gy[i] = this.py[i] - 0.06;
    this.cast[i] = 0.1;
    this.phase[i] = Math.random() * TAU;
    this.freq[i] = rand(2.6, 4.4);
    this.swayA[i] = rand(0.6, 1.3);
    const a = Math.random() * TAU;
    this.swayX[i] = Math.cos(a);
    this.swayZ[i] = Math.sin(a);
    this.term[i] = rand(1.2, 2.0);
    this.spin[i] = rand(-9, 9);
    this.tum[i] = rand(-16, 16);
    this.bank[i] = rand(0.5, 0.95);
    this.age[i] = 0;
    this.kickT[i] = 0.4;
    this.cool[i] = 0.2;
    this.kicks++;
  }

  _land(i) {
    this.state[i] = GROUND;
    this.py[i] = this.gy[i] + REST_GAP + this.seed[i] * 0.014;
    this.restX[i] = rand(-0.09, 0.09);
    this.restZ[i] = rand(-0.09, 0.09);
    this.tiltX[i] = wrap(this.tiltX[i]);
    this.tiltZ[i] = wrap(this.tiltZ[i]);
    this.gx[i] = this.vx[i] * 0.3;
    this.gz[i] = this.vz[i] * 0.3;
    this.spin[i] *= 0.2;
    this.tum[i] = 0;
    this.vx[i] = this.vy[i] = this.vz[i] = 0;
    this.rest[i] = this.isCarpet[i] ? Infinity : rand(2.8, 6.2);
    this.cool[i] = 0.12;
  }

  // Aterrizaje del personaje: onda expansiva. strength: 0..1.
  impact(feet, strength) {
    const R = 1.25 + 2.4 * strength;
    let n = 0;
    for (let i = 0; i < this.N; i++) {
      if (this.state[i] !== GROUND || Math.abs(this.py[i] - feet.y) > 0.8) continue;
      const dx = this.px[i] - feet.x;
      const dz = this.pz[i] - feet.z;
      const d = Math.hypot(dx, dz);
      if (d > R) continue;
      const f = 1 - d / R;
      const nx = d > 0.001 ? dx / d : Math.cos(this.seed[i] * TAU);
      const nz = d > 0.001 ? dz / d : Math.sin(this.seed[i] * TAU);
      const power = (2.0 + 6.5 * strength) * (0.45 + f * 0.75) * rand(0.75, 1.2);
      this._kick(i, nx * power, (1.6 + 6.0 * strength) * (0.4 + f * 0.8) * rand(0.7, 1.25), nz * power);
      n++;
    }
    if (n && this.onRustle) this.onRustle(Math.min(1, n / 8 + strength * 0.4));
  }

  // Remolino de hojas del tercer salto.
  swirl(center, count = 16) {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * TAU + Math.random() * 0.4;
      const r = rand(0.25, 0.6);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const speed = rand(3.6, 6.4);
      this.spawn(center.x + cos * r, center.y + rand(-0.2, 0.3), center.z + sin * r, {
        vx: -sin * speed + cos * rand(0.8, 2),
        vy: rand(-1.8, 2.6),
        vz: cos * speed + sin * rand(0.8, 2),
        tum: rand(-18, 18),
        spin: rand(-10, 10),
        size: rand(0.3, 0.42),
        grow: false,
      });
    }
  }

  // Lluvia de hojas durante unos segundos (celebración de fin de nivel).
  burst(center, { radius = 7, count = 90, height = 8, duration = 2 } = {}) {
    this.bursts.push({ x: center.x, y: center.y, z: center.z, radius, left: Math.round(count * (this.reduced ? 0.4 : 1)), rate: count / duration, acc: 0, height });
  }

  _flushAll() {
    for (let i = 0; i < this.N; i++) this._write(i);
    this.aPos.needsUpdate = true;
    this.aRot.needsUpdate = true;
    this.aMisc.needsUpdate = true;
    this.aTint.needsUpdate = true;
  }

  _write(i) {
    const state = this.state[i];
    const size = state === FREE || state === WAIT ? 0 : this.size[i] * this.scale[i];
    this.aPos.setXYZW(i, this.px[i], this.py[i], this.pz[i], size);
    const hx = this.tiltX[i] * 0.5;
    const hz = this.tiltZ[i] * 0.5;
    const hy = this.yaw[i] * 0.5;
    const cx = Math.cos(hx);
    const sx = Math.sin(hx);
    const cz = Math.cos(hz);
    const sz = Math.sin(hz);
    const cy = Math.cos(hy);
    const sy = Math.sin(hy);
    const bx = sx * cz;
    const by = -sx * sz;
    const bz = cx * sz;
    const bw = cx * cz;
    this.aRot.setXYZW(i, cy * bx + sy * bz, cy * by + sy * bw, cy * bz - sy * bx, cy * bw - sy * by);
    this.aMisc.setXY(i, this.flutter[i], this.seed[i]);
  }

  // ctx: { feet, vel, speed, grounded, height (metros sobre el piso) }
  update(dt, t, ctx) {
    if (dt <= 0) return;
    this.time = t;
    this.material.uniforms.uTime.value = t;

    // Viento: brisa constante con ráfagas lentas.
    const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.91 + 1.3);
    this.windX = (0.55 + Math.sin(t * 0.13) * 0.25) * (0.45 + gust * 0.95);
    this.windZ = (0.28 + Math.cos(t * 0.17) * 0.28) * (0.45 + gust * 0.95);

    this._spawners(dt, ctx, gust);
    this._simulate(dt, t, ctx, gust);

    if (this.kicks && this.onRustle && t - this.lastRustle > 0.13) {
      this.onRustle(Math.min(1, this.kicks / 5));
      this.lastRustle = t;
      this.kicks = 0;
    } else if (t - this.lastRustle > 0.4) this.kicks = 0;

    this.aPos.needsUpdate = true;
    this.aRot.needsUpdate = true;
    this.aMisc.needsUpdate = true;
    if (this.tintDirty) {
      this.aTint.needsUpdate = true;
      this.tintDirty = false;
    }
  }

  _spawners(dt, ctx, gust) {
    const { feet } = ctx;

    // Hojas que se sueltan de los árboles, con preferencia por los cercanos.
    this.treeTimer -= dt;
    if (this.treeTimer <= 0 && this.sources.length) {
      this.treeTimer = rand(0.16, 0.42) / (this.rate * (0.55 + gust * 0.9));
      const a = this.sources[Math.floor(Math.random() * this.sources.length)];
      const b = this.sources[Math.floor(Math.random() * this.sources.length)];
      const da = (a.x - feet.x) ** 2 + (a.z - feet.z) ** 2;
      const db = (b.x - feet.x) ** 2 + (b.z - feet.z) ** 2;
      const s = da < db ? a : b;
      if (Math.min(da, db) < 62 * 62) {
        this.spawn(s.x + rand(-0.85, 0.85) * s.rx, s.y + rand(-0.7, 0.2) * s.ry, s.z + rand(-0.85, 0.85) * s.rz, { vx: this.windX * 0.5, vz: this.windZ * 0.5 });
      }
    }

    // De vez en cuando, alguna cae del cielo.
    this.skyTimer -= dt;
    if (this.skyTimer <= 0) {
      this.skyTimer = rand(1.3, 3.2) / this.rate;
      const n = Math.random() < 0.3 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * 15;
        this.spawn(feet.x + Math.cos(a) * r + ctx.vel.x * 0.8, Math.max(feet.y, 0) + rand(9, 15), feet.z + Math.sin(a) * r + ctx.vel.z * 0.8, { size: rand(0.32, 0.5) });
      }
    }

    for (let b = this.bursts.length - 1; b >= 0; b--) {
      const job = this.bursts[b];
      job.acc += job.rate * dt;
      while (job.acc >= 1 && job.left > 0) {
        job.acc -= 1;
        job.left--;
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * job.radius;
        this.spawn(job.x + Math.cos(a) * r, job.y + job.height * rand(0.45, 1.15), job.z + Math.sin(a) * r, { vy: rand(-0.6, 0.4), size: rand(0.32, 0.52), tum: rand(-4, 4) });
      }
      if (job.left <= 0) this.bursts.splice(b, 1);
    }
  }

  _simulate(dt, t, ctx, gust) {
    const { feet, vel, speed, grounded, height } = ctx;
    const nearGround = grounded || height < 0.45;
    const moving = nearGround && speed > 1.1;
    const R = 0.58 + Math.min(0.58, speed * 0.058);
    const R2 = R * R;
    const W2 = R2 * 3.6;
    const mx = speed > 0.01 ? vel.x / speed : 0;
    const mz = speed > 0.01 ? vel.z / speed : 0;
    const run = Math.min(1, speed / 8);
    let casts = CASTS_PER_FRAME;
    const expAir = 1 - Math.exp(-3.4 * dt);
    const expKick = 1 - Math.exp(-2.1 * dt);
    const expTilt = 1 - Math.exp(-14 * dt);
    const expFlut = 1 - Math.exp(-12 * dt);

    for (let i = 0; i < this.N; i++) {
      const st = this.state[i];
      if (st === FREE) continue;

      if (st === WAIT) {
        this.rest[i] -= dt;
        if (this.rest[i] <= 0) this._placeHome(i, 0.05);
        else continue;
      }

      if (this.state[i] === AIR) {
        this.age[i] += dt;
        const ph = (this.phase[i] += this.freq[i] * dt);
        const sp = Math.sin(ph);
        const cp = Math.cos(ph);

        // Planeo: oscila de lado a lado y cae más rápido en el centro del vaivén.
        const sway = this.swayA[i] * cp;
        const wobble = 0.72 + 0.5 * Math.sin(this.px[i] * 0.13 + t * 0.7 + this.seed[i] * 3);
        const tx = this.windX * wobble + this.swayX[i] * sway;
        const tz = this.windZ * wobble + this.swayZ[i] * sway;
        const ty = -this.term[i] * (0.58 + 0.68 * sp * sp);
        const kicked = this.kickT[i] > 0;
        const k = kicked ? expKick : expAir;
        if (kicked) this.kickT[i] -= dt;
        this.vx[i] += (tx - this.vx[i]) * k;
        this.vy[i] += (ty - this.vy[i]) * k;
        this.vz[i] += (tz - this.vz[i]) * k;
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        this.pz[i] += this.vz[i] * dt;

        this.yaw[i] += this.spin[i] * dt;
        this.tum[i] *= Math.exp(-2.8 * dt);
        if (Math.abs(this.tum[i]) > 1.2) {
          this.tiltX[i] += this.tum[i] * dt;
        } else {
          // Se inclina hacia donde planea.
          const bank = this.bank[i] * sp;
          this.tiltX[i] = wrap(this.tiltX[i]);
          this.tiltX[i] += (bank * this.swayZ[i] - this.tiltX[i]) * Math.min(1, 7 * dt);
          this.tiltZ[i] += (-bank * this.swayX[i] - this.tiltZ[i]) * Math.min(1, 7 * dt);
        }
        if (this.scale[i] < 1) this.scale[i] = Math.min(1, this.scale[i] + dt * 3.6);
        this.flutter[i] += (1 - this.flutter[i]) * expFlut;

        // Medir el piso de vez en cuando (seguido si está cerca).
        this.cast[i] -= dt;
        if (this.cast[i] <= 0 && casts > 0) {
          casts--;
          const hit = this.collision.surfaceBelow(this.px[i], this.py[i] + 0.25, this.pz[i], 80);
          if (hit && (!hit.face || hit.face.normal.y > 0.65)) this.gy[i] = hit.point.y;
          else this.gy[i] = -1e6;
          this.cast[i] = this.py[i] - this.gy[i] > 3 ? rand(0.25, 0.4) : rand(0.05, 0.09);
        }

        if (this.vy[i] <= 0 && this.py[i] <= this.gy[i] + REST_GAP) this._land(i);
        else if (this.py[i] < -30 || this.age[i] > 45 || (this.gy[i] < -1e5 && this.py[i] < feet.y - 24)) {
          if (this.isCarpet[i]) {
            this.state[i] = WAIT;
            this.rest[i] = rand(7, 14);
          } else this.state[i] = FREE;
          this._write(i);
          continue;
        }

        // El cuerpo aparta las hojas que pasan cerca.
        const dx = this.px[i] - feet.x;
        const dy = this.py[i] - (feet.y + 0.6);
        const dz = this.pz[i] - feet.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.8 && d2 > 1e-4) {
          const f = (6 + speed * 1.4) * dt;
          const d = Math.sqrt(d2);
          this.vx[i] += (dx / d) * f + vel.x * 0.6 * dt;
          this.vy[i] += (dy / d) * f * 0.5;
          this.vz[i] += (dz / d) * f + vel.z * 0.6 * dt;
        }
      } else if (this.state[i] === GROUND) {
        // Se acomoda en el piso.
        this.tiltX[i] += (this.restX[i] - this.tiltX[i]) * expTilt;
        this.tiltZ[i] += (this.restZ[i] - this.tiltZ[i]) * expTilt;
        this.flutter[i] += (0 - this.flutter[i]) * expFlut;
        if (this.scale[i] < 1) this.scale[i] = Math.min(1, this.scale[i] + dt * 2.2);
        this.px[i] += this.gx[i] * dt;
        this.pz[i] += this.gz[i] * dt;
        const fr = Math.exp(-7 * dt);
        this.gx[i] *= fr;
        this.gz[i] *= fr;
        this.spin[i] *= fr;
        this.yaw[i] += this.spin[i] * dt;
        // Con ráfagas fuertes, las del piso tiemblan apenas.
        if (gust > 0.62) this.yaw[i] += Math.sin(t * 9 + this.seed[i] * 50) * (gust - 0.62) * 0.9 * dt;
        if (this.cool[i] > 0) this.cool[i] -= dt;

        if (Math.abs(this.py[i] - feet.y) < 0.55) {
          const dx = this.px[i] - feet.x;
          const dz = this.pz[i] - feet.z;
          const d2 = dx * dx + dz * dz;
          if (moving && d2 < R2 && this.cool[i] <= 0) {
            // Pisada: la hoja sale volando según lo rápido que vaya el personaje.
            const d = Math.sqrt(d2) || 0.001;
            let nx = (dx / d) * 0.72 + mx * 0.68;
            let nz = (dz / d) * 0.72 + mz * 0.68;
            const len = Math.hypot(nx, nz) || 1;
            nx /= len;
            nz /= len;
            const power = 1.0 + run * 3.6 + Math.random() * 1.1;
            this._kick(i, nx * power, 0.9 + run * 2.7 + Math.random() * 1.3, nz * power);
          } else if (speed > 3.5 && nearGround && d2 < W2) {
            // Corriendo cerca: el aire las arrastra un poquito.
            const d = Math.sqrt(d2) || 0.001;
            const f = (speed * 0.5) * dt * 2.6;
            this.gx[i] += ((dx / d) * 0.6 + mx * 0.5) * f;
            this.gz[i] += ((dz / d) * 0.6 + mz * 0.5) * f;
            this.spin[i] += (Math.random() - 0.5) * 18 * dt;
          }
        }

        if (this.rest[i] !== Infinity) {
          this.rest[i] -= dt;
          if (this.rest[i] <= 0) {
            this.state[i] = FADE;
            this.rest[i] = 0.75;
          }
        }
      } else if (this.state[i] === FADE) {
        this.rest[i] -= dt;
        this.scale[i] = Math.max(0, this.rest[i] / 0.75);
        this.py[i] -= dt * 0.012;
        if (this.rest[i] <= 0) {
          this.state[i] = FREE;
          this.scale[i] = 0;
        }
      }

      this._write(i);
    }
  }
}
