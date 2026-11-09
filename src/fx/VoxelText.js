import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Tipografía de 5×7 hecha a mano: combina con los árboles de bloques y no hay
// que descargar ninguna fuente 3D.
const GLYPHS = {
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  N: ['10001', '11001', '10101', '10101', '10011', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
};

const MAX = 480;
const easeBack = (x) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const TOP = new THREE.Color('#FFE3A1');
const BOTTOM = new THREE.Color('#D9672C');
const BACK = new THREE.Color('#3A2214');

// Letras 3D de bloques que entran de a una con un rebote suave ("ZONE 1/3").
// Cuando no se usa no cuesta nada: la malla queda invisible.
export class VoxelText {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.name = 'voxel-text';
    scene.add(this.group);
    const geo = new RoundedBoxGeometry(1, 1, 1, 1, 0.1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.02, emissive: '#8A4A16', emissiveIntensity: 0.6, envMapIntensity: 0.9 });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, TOP);
    this.group.add(this.mesh);
    this.cubes = [];
    this.T = 0;
    this.active = false;
    this.anchor = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._q = new THREE.Quaternion();
  }

  show(text, position, { duration = 3.8 } = {}) {
    const chars = [...text.toUpperCase()];
    const cols = chars.reduce((n, ch) => n + (ch === ' ' ? 3 : 6), -1);
    const v = 0.21;
    this.voxel = v;
    this.textWidth = cols * v;
    this.fit = -1;
    this.anchor.copy(position);
    this.duration = duration;
    this.T = 0;
    this.active = true;
    this.group.visible = true;
    this.group.position.copy(position);
    this.cubes.length = 0;

    let col = -cols / 2;
    let glyphIndex = 0;
    const c = new THREE.Color();
    for (const ch of chars) {
      if (ch === ' ') {
        col += 3;
        continue;
      }
      const g = GLYPHS[ch];
      if (g) {
        for (let row = 0; row < 7; row++) {
          for (let x = 0; x < 5; x++) {
            if (g[row][x] !== '1') continue;
            if (this.cubes.length + 2 > MAX) break;
            const front = {
              x: (col + x + 0.5) * v,
              y: (3 - row) * v,
              z: 0.5 * v,
              size: v * 0.96,
              depth: v * 1.0,
              glyph: glyphIndex,
              row,
            };
            c.copy(TOP).lerp(BOTTOM, row / 6);
            this.mesh.setColorAt(this.cubes.length, c);
            this.cubes.push(front);
            this.mesh.setColorAt(this.cubes.length, BACK);
            this.cubes.push({ ...front, z: -0.5 * v, depth: v * 1.0 });
          }
        }
      }
      col += 6;
      glyphIndex++;
    }
    this.glyphs = glyphIndex;
    this.mesh.count = this.cubes.length;
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt, t, camera) {
    if (!this.active) return;
    this.T += dt;
    const T = this.T;
    // Mira a la cámara girando alrededor de Y.
    const yaw = Math.atan2(camera.position.x - this.anchor.x, camera.position.z - this.anchor.z);
    const cur = this.group.rotation.y;
    const d = Math.atan2(Math.sin(yaw - cur), Math.cos(yaw - cur));
    this.group.rotation.y = T < 0.05 ? yaw : cur + d * (1 - Math.exp(-5 * dt));

    // Siempre entra en pantalla, sea cual sea la distancia o el ancho de la ventana.
    const dist = camera.position.distanceTo(this.group.position);
    const frameW = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect;
    const fit = Math.min(1, (frameW * 0.82) / this.textWidth);
    this.fit = this.fit < 0 ? fit : this.fit + (fit - this.fit) * (1 - Math.exp(-6 * dt));
    this.group.scale.setScalar(this.fit);

    const end = this.duration;
    const out = clamp01((T - (end - 0.75)) / 0.75);
    const v = this.voxel;
    this.cubes.forEach((c, i) => {
      const delay = c.glyph * 0.07 + c.row * 0.012;
      const k = clamp01((T - delay) / 0.6);
      const e = k > 0 ? easeBack(k) : 0;
      const float = Math.sin(t * 1.5 + c.glyph * 0.55) * v * 0.45;
      const outK = clamp01(out * 1.6 - c.glyph * 0.05);
      const s = Math.max(0.0001, e * (1 - outK * outK));
      this._p.set(c.x, c.y + float + (1 - e) * -0.9 + outK * outK * 1.2, c.z);
      this._s.set(c.size * s, c.size * s, c.depth * s);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;

    if (T >= end) {
      this.active = false;
      this.group.visible = false;
    }
  }
}
