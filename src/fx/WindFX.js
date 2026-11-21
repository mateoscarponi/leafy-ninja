import * as THREE from 'three';
import { leafTones } from '../theme.js';

const TAU = Math.PI * 2;
// Hojas por corriente según el tipo (se escalan con la calidad).
const COUNT = { up: 34, spiral: 64, stream: 70, gust: 40 };
// Estelas de aire por corriente.
const STREAKS = { up: 12, spiral: 20, stream: 16, gust: 12 };
const QUALITY = { low: 0.5, medium: 0.75, high: 1 };
const SEG = 28; // tramos de cada estela

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);

// ── Estelas de viento ──────────────────────────────────────────────────────
// En vez de un tubo, trazos finos y cortos que viajan con el flujo: aparecen,
// recorren un tramo y se desvanecen. El shader arma cada trazo de frente a la
// cámara, más angosto en la punta y en la cola, con bordes suaves.
const STREAK_VERT = /* glsl */ `
  attribute float aT;    // 0 = cola, 1 = punta
  attribute float aSide; // -1 / 1 (ancho)
  attribute vec4 iA;     // radio, fase, velocidad (m/s), semilla
  attribute vec4 iB;     // desvío lateral, largo (fracción), ancho, desvío vertical
  uniform float uTime, uVis, uLen, uSwirl, uMode, uDensity;
  uniform vec3 uOrigin, uAxis, uP1, uP2;
  varying float vA;
  varying float vSide;
  varying float vFog;

  vec3 pathAt(float s) {
    float column = 1.0 - uMode;
    float ang = iA.y + s * uSwirl * 6.2831853 + uTime * mix(0.35, 0.9, column) * (0.6 + iA.w);
    float r = iA.x * mix(1.0, 0.88 + 0.12 * sin(uTime * 1.3 + iA.w * 17.0 + s * 4.0), column);
    vec3 p = uOrigin + uAxis * (s * uLen) + (uP1 * cos(ang) + uP2 * sin(ang)) * r;
    p += uP1 * iB.x + uP2 * iB.w;
    // Turbulencia suave, perpendicular al flujo.
    p += (uP1 * sin(s * 9.0 + uTime * 2.1 + iA.w * 30.0) + uP2 * cos(s * 7.0 + uTime * 1.7 + iA.w * 11.0)) * 0.09;
    return p;
  }

  void main() {
    float L = iB.y;
    float head = fract(uTime * iA.z / uLen + iA.w) * (1.0 + L);
    float s = head - L * (1.0 - aT);
    float inside = step(0.0, s) * step(s, 1.0);
    float sc = clamp(s, 0.0, 1.0);
    vec3 p = pathAt(sc);
    vec3 q = pathAt(min(sc + 0.012, 1.0));
    vec3 tangent = normalize(q - p + vec3(0.0, 1e-4, 0.0));
    vec3 side = normalize(cross(tangent, normalize(cameraPosition - p)) + vec3(1e-4));
    float taper = sin(3.14159 * aT);
    p += side * aSide * iB.z * taper;
    float ends = smoothstep(0.0, 0.08, sc) * (1.0 - smoothstep(0.86, 1.0, sc));
    vA = uVis * inside * ends * pow(taper, 1.3);
    vSide = aSide;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = length(mv.xyz);
    vFog = 1.0 - exp(-uDensity * uDensity * d * d);
  }
`;

const STREAK_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying float vA;
  varying float vSide;
  varying float vFog;
  void main() {
    float a = vA * (1.0 - vSide * vSide) * uAlpha * (1.0 - vFog * 0.85);
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function streakGeometry(count) {
  const geo = new THREE.InstancedBufferGeometry();
  const n = (SEG + 1) * 2;
  const aT = new Float32Array(n);
  const aSide = new Float32Array(n);
  for (let i = 0; i <= SEG; i++) {
    aT[i * 2] = aT[i * 2 + 1] = i / SEG;
    aSide[i * 2] = -1;
    aSide[i * 2 + 1] = 1;
  }
  const idx = [];
  for (let i = 0; i < SEG; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  geo.instanceCount = count;
  return geo;
}

// Lo que se ve del viento: hojas que siguen cada corriente, estelas de aire y
// las máquinas de las ráfagas (el ventilador acelera antes de soplar y el aro
// brilla mientras sopla). Las hojas usan el mismo material que las que caen.
export class WindFX {
  constructor(scene, { parkour, leaves, palette, quality = 'high' }) {
    this.parkour = parkour;
    this.winds = parkour.winds;
    this.group = new THREE.Group();
    this.group.name = 'wind';
    scene.add(this.group);
    const q = QUALITY[quality] ?? 1;
    this._buildLeaves(leaves, q);
    this._buildStreaks(leaves, palette, q);
    this._buildMachines(palette);
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p1 = new THREE.Vector3();
    this._p2 = new THREE.Vector3();
    this._u = new THREE.Vector3();
  }

  _buildLeaves(leaves, q) {
    const owner = [];
    for (let i = 0; i < this.winds.length; i++) {
      const w = this.winds[i];
      const n = Math.round(COUNT[w.spiral ? 'spiral' : w.type] * q);
      for (let j = 0; j < n; j++) owner.push(i);
    }
    const N = (this.N = owner.length);
    this.owner = Uint16Array.from(owner);
    const F = () => new Float32Array(N);
    this.a0 = F();
    this.rf = F();
    this.u0 = F();
    this.sf = F();
    this.size = F();
    this.seed = F();
    for (let i = 0; i < N; i++) {
      this.a0[i] = Math.random() * TAU;
      this.rf[i] = 0.3 + Math.random() * 0.65;
      this.u0[i] = Math.random();
      this.sf[i] = 0.75 + Math.random() * 0.5;
      this.size[i] = 0.2 + Math.random() * 0.16;
      this.seed[i] = Math.random();
    }
    const plane = new THREE.PlaneGeometry(1, 1, 2, 3);
    plane.rotateX(-Math.PI / 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    geo.setAttribute('uv', plane.attributes.uv);
    geo.instanceCount = N;
    const attr = (size, dynamic) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, N) * size), size);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aPos = attr(4, true);
    this.aRot = attr(4, true);
    const aTint = attr(4, false);
    const aMisc = attr(2, false);
    const tones = leafTones.flatMap(([w, hex]) => Array(w).fill(new THREE.Color(hex)));
    for (let i = 0; i < N; i++) {
      const c = tones[Math.floor(Math.random() * tones.length)];
      const v = 0.95 + Math.random() * 0.25;
      aTint.setXYZW(i, c.r * v, c.g * v, c.b * v, Math.floor(Math.random() * 4));
      aMisc.setXY(i, 1, this.seed[i]);
    }
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aRot', this.aRot);
    geo.setAttribute('aTint', aTint);
    geo.setAttribute('aMisc', aMisc);
    this.mesh = new THREE.Mesh(geo, leaves.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'wind-leaves';
    this.group.add(this.mesh);
  }

  _buildStreaks(leaves, palette, q) {
    this.streaks = [];
    const color = new THREE.Color(palette.wind).multiplyScalar(1.08);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const w of this.winds) {
      const count = Math.max(4, Math.round(STREAKS[w.spiral ? 'spiral' : w.type] * q));
      const geo = streakGeometry(count);
      const iA = geo.attributes.iA;
      const iB = geo.attributes.iB;
      let u;
      const r = Math.random;
      if (w.type === 'up') {
        u = { origin: V(w.x, w.from - 0.3, w.z), axis: V(0, 1, 0), p1: V(1, 0, 0), p2: V(0, 0, 1), len: w.to - w.from + 1.8, swirl: w.spiral ? 1.4 : 0.55, mode: 0, alpha: 0.5 };
        for (let i = 0; i < count; i++) {
          iA.setXYZW(i, w.r * (0.35 + 0.6 * r()), r() * TAU, w.lift * (0.85 + 0.5 * r()), r());
          iB.setXYZW(i, 0, 0.22 + 0.25 * r(), 0.045 + 0.05 * r(), 0);
        }
      } else if (w.type === 'stream') {
        const U = V(w.ux, w.uy, w.uz);
        const p1 = V(-w.uz, 0, w.ux).normalize();
        u = { origin: V(w.ax, w.ay, w.az), axis: U, p1, p2: V().crossVectors(p1, U), len: w.len, swirl: 0.3, mode: 1, alpha: 0.48 };
        for (let i = 0; i < count; i++) {
          iA.setXYZW(i, w.r * (0.15 + 0.8 * r()), r() * TAU, w.speed * (1 + 0.5 * r()), r());
          iB.setXYZW(i, 0, 0.1 + 0.12 * r(), 0.05 + 0.06 * r(), 0);
        }
      } else {
        const back = w.len / 2 + 0.5;
        const h = Math.min(3.8, w.y1 - w.y0 - 0.5);
        u = { origin: V(w.x - w.dx * back, w.y0, w.z - w.dz * back), axis: V(w.dx, 0, w.dz), p1: V(-w.dz, 0, w.dx), p2: V(0, 1, 0), len: w.len + 1.2, swirl: 0.1, mode: 1, alpha: 0.6 };
        for (let i = 0; i < count; i++) {
          iA.setXYZW(i, 0.12 * r(), r() * TAU, w.speed * 2.6 * (0.8 + 0.4 * r()), r());
          iB.setXYZW(i, (r() - 0.5) * w.wide * 0.95, 0.35 + 0.3 * r(), 0.04 + 0.04 * r(), 0.35 + r() * h);
        }
      }
      const mat = new THREE.ShaderMaterial({
        vertexShader: STREAK_VERT,
        fragmentShader: STREAK_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uVis: { value: 0 },
          uAlpha: { value: u.alpha },
          uColor: { value: color },
          uOrigin: { value: u.origin },
          uAxis: { value: u.axis },
          uP1: { value: u.p1 },
          uP2: { value: u.p2 },
          uLen: { value: u.len },
          uSwirl: { value: u.swirl },
          uMode: { value: u.mode },
          uDensity: leaves.material.uniforms.uDensity,
        },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.name = `wind-streaks-${w.type}`;
      this.streaks.push({ w, mesh });
      this.group.add(mesh);
    }
  }

  _buildMachines(palette) {
    this.machines = [];
    const blade = new THREE.MeshStandardMaterial({ color: palette.path, roughness: 0.65 });
    const hubMat = new THREE.MeshStandardMaterial({ color: palette.walnut, roughness: 0.5, metalness: 0.2 });
    const bladeGeo = new THREE.BoxGeometry(0.18, 0.44, 0.024).translate(0, 0.3, 0);
    const hubGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.16, 12).rotateX(Math.PI / 2);
    const ringGeo = new THREE.TorusGeometry(0.585, 0.028, 6, 36);
    this.ringBase = new THREE.Color(palette.glowWind);
    for (const w of this.winds) {
      if (w.type !== 'gust' || !w.machine) continue;
      const g = new THREE.Group();
      g.position.set(w.machine.x, w.machine.y, w.machine.z);
      g.rotation.y = w.machine.rot;
      const fan = new THREE.Group();
      fan.position.z = 0.44;
      fan.add(new THREE.Mesh(hubGeo, hubMat));
      for (let k = 0; k < 5; k++) {
        const pivot = new THREE.Object3D();
        pivot.rotation.z = (k / 5) * TAU;
        const b = new THREE.Mesh(bladeGeo, blade);
        b.rotation.y = 0.42; // paso de la pala
        b.castShadow = true;
        pivot.add(b);
        fan.add(pivot);
      }
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: this.ringBase.clone() }));
      ring.position.z = 0.66;
      g.add(fan, ring);
      g.visible = false;
      this.group.add(g);
      this.machines.push({ w, g, fan, ring, speed: 1.2 });
    }
  }

  // 0 = zona cerrada, 1 = abierta (mientras aparece, crece con la animación).
  _vis(w) {
    const L = this.parkour.levels[w.level - 1];
    if (!L.unlocked) return 0;
    if (L.revealing) return Math.min(1, Math.max(0, (L.revealT - 1) / L.count));
    return 1;
  }

  update(dt, t) {
    const vis = this.winds.map((w) => this._vis(w));
    this._updateLeaves(t, vis);

    for (const s of this.streaks) {
      const v = vis[this.winds.indexOf(s.w)];
      const k = s.w.type === 'gust' ? s.w.k : 1;
      s.mesh.visible = v * k > 0.001;
      s.mesh.material.uniforms.uTime.value = t;
      s.mesh.material.uniforms.uVis.value = v * k;
    }

    for (const m of this.machines) {
      const w = m.w;
      const v = vis[this.winds.indexOf(w)];
      m.g.visible = v > 0;
      m.g.scale.setScalar(Math.max(0.001, v));
      // Ventilador: lento en calma, acelera al avisar, a fondo mientras sopla.
      const target = w.k > 0 ? 26 : w.warnK > 0 ? 4 + 20 * w.warnK * w.warnK : 1.2;
      m.speed += (target - m.speed) * (1 - Math.exp(-(target > m.speed ? 5 : 2.2) * dt));
      m.fan.rotation.z -= m.speed * dt;
      const warn = w.warnK > 0 ? 0.55 + 0.45 * Math.sin(t * 22) : 0;
      m.ring.material.color.copy(this.ringBase).multiplyScalar(0.3 + warn * (0.6 + w.warnK) + w.k * 1.6);
    }
  }

  _updateLeaves(t, vis) {
    const pos = this.aPos.array;
    const rot = this.aRot.array;
    const q = this._q;
    const e = this._e;
    for (let i = 0; i < this.N; i++) {
      const wi = this.owner[i];
      const w = this.winds[wi];
      const sf = this.sf[i];
      const seed = this.seed[i];
      let x = 0;
      let y = -999;
      let z = 0;
      let s = 0;
      let heading = 0;
      if (vis[wi] > 0) {
        if (w.type === 'up') {
          const y0 = w.from + 0.1;
          const y1 = w.to + 1.3;
          const u = fract(this.u0[i] + (t * w.lift * 0.55 * sf) / (y1 - y0));
          const ang = this.a0[i] + t * (w.spiral ? 2.3 : 1.5) * sf + u * (w.spiral ? 5.5 : 2.0);
          const rad = w.r * this.rf[i] * (0.86 + 0.14 * Math.sin(t * 1.3 + seed * 9));
          x = w.x + Math.cos(ang) * rad;
          y = y0 + u * (y1 - y0);
          z = w.z + Math.sin(ang) * rad;
          s = smooth(0, 0.08, u) * (1 - smooth(0.82, 1, u));
          heading = ang + Math.PI / 2;
        } else if (w.type === 'stream') {
          const u = fract(this.u0[i] + (t * w.speed * 0.9 * sf) / w.len);
          const U = this._u.set(w.ux, w.uy, w.uz);
          const p1 = this._p1.set(-w.uz, 0, w.ux).normalize();
          const p2 = this._p2.crossVectors(p1, U);
          const phi = this.a0[i] + t * 1.4 * sf + u * 4;
          const rr = w.r * this.rf[i] * 0.85;
          const along = u * w.len;
          x = w.ax + w.ux * along + (p1.x * Math.cos(phi) + p2.x * Math.sin(phi)) * rr;
          y = w.ay + w.uy * along + (p1.y * Math.cos(phi) + p2.y * Math.sin(phi)) * rr;
          z = w.az + w.uz * along + (p1.z * Math.cos(phi) + p2.z * Math.sin(phi)) * rr;
          s = smooth(0, 0.06, u) * (1 - smooth(0.9, 1, u));
          heading = Math.atan2(w.ux, w.uz);
        } else if (w.type === 'gust') {
          const perpX = -w.dz;
          const perpZ = w.dx;
          const hgt = Math.min(4, w.y1 - w.y0) - 0.6;
          if (w.k > 0) {
            // Sopla: las hojas salen de la boca y cruzan la viga.
            const span = w.len + 2.4;
            const u = fract(this.u0[i] + (t * w.speed * 2.4 * sf) / span);
            const along = -w.len / 2 - 0.8 + u * span;
            const side = (this.rf[i] * 2 - 1.3) * (w.wide / 2);
            x = w.x + w.dx * along + perpX * side;
            z = w.z + w.dz * along + perpZ * side;
            y = w.y0 + 0.4 + seed * hgt + Math.sin(t * 5 + seed * 30) * 0.15;
            s = w.k * smooth(0, 0.08, u) * (1 - smooth(0.85, 1, u));
            heading = Math.atan2(w.dx, w.dz);
          } else if (w.warnK > 0 && w.emitters && w.emitters.length) {
            // Aviso: las hojas se juntan y giran frente a la boca.
            const em = w.emitters[i % w.emitters.length];
            const phi = t * 7 * sf + seed * TAU;
            const rr = 0.25 + this.rf[i] * 0.45;
            x = em.x + w.dx * (0.45 + Math.cos(phi) * rr * 0.6) + perpX * Math.sin(phi) * rr;
            z = em.z + w.dz * (0.45 + Math.cos(phi) * rr * 0.6) + perpZ * Math.sin(phi) * rr;
            y = em.y + (seed - 0.5) * 1.1;
            s = w.warnK * 0.85;
            heading = phi;
          }
        }
        s *= vis[wi];
      }
      pos[i * 4] = x;
      pos[i * 4 + 1] = y;
      pos[i * 4 + 2] = z;
      pos[i * 4 + 3] = this.size[i] * s;
      e.set(t * 2.6 * sf + seed * 10, heading, Math.sin(t * 3 + seed * 20) * 0.7);
      q.setFromEuler(e);
      rot[i * 4] = q.x;
      rot[i * 4 + 1] = q.y;
      rot[i * 4 + 2] = q.z;
      rot[i * 4 + 3] = q.w;
    }
    this.aPos.needsUpdate = true;
    this.aRot.needsUpdate = true;
  }
}
