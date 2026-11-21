import * as THREE from 'three';
import { rng } from '../world/StaticBuilder.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

// Asiento: altura del lomo de la nube sobre su centro (a escala 1).
export const CLOUD_SEAT = 0.4;

let _geo = null;
const puffGeometry = () => (_geo ??= new THREE.IcosahedronGeometry(1, 3));

// Algodón de atardecer: crema arriba, durazno en la panza y un borde de luz
// dorada que la despega del cielo. Un poco de brillo propio para que la cara
// en sombra no quede gris.
function cloudMaterial(palette) {
  const m = new THREE.MeshStandardMaterial({
    color: '#FFF8EE',
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.3,
    emissive: new THREE.Color(palette.sunLight),
    emissiveIntensity: 0.1,
  });
  const rim = new THREE.Color(palette.lampWarm).multiplyScalar(0.38);
  const belly = new THREE.Color('#EBC7A4');
  m.onBeforeCompile = (s) => {
    s.uniforms.uRim = { value: rim };
    s.uniforms.uBelly = { value: belly };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vNy;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvNy = normalize(mat3(modelMatrix) * objectNormal).y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform vec3 uBelly;\nvarying float vNy;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(uBelly, diffuseColor.rgb, smoothstep(-0.65, 0.3, vNy));')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.4);
        totalEmissiveRadiance += uRim * rimF;`,
      );
  };
  m.customProgramCacheKey = () => 'cloud-puff';
  return m;
}

// Nubecita de viaje: un racimo de bolas mullidas. Se infla bola por bola,
// respira, se aplasta como gelatina cuando alguien se sube y al final se
// deshace en bolitas que suben. La misma nube sirve chiquita (anidada en la
// copa del árbol) y grande (para llevar al personaje).
export class Cloud {
  constructor(palette, { seed = 1, material = null } = {}) {
    this.root = new THREE.Group(); // posición y giro en el mundo
    this.root.rotation.order = 'YXZ';
    this.body = new THREE.Group(); // aplastado y tamaño
    this.root.add(this.body);
    this.root.name = 'cloud';
    this.material = material || cloudMaterial(palette);
    this.size = 1;
    this.sq = 1;
    this.sqVel = 0;
    this.popT = -1;
    this.goneT = -1;
    this.gone = false;

    const r = rng(seed * 97 + 5);
    const L = [{ x: 0, y: -0.03, z: 0, r: 0.66, sy: 0.6 }];
    const n = 7;
    const a0 = r() * TAU;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * TAU + (r() - 0.5) * 0.35;
      const d = 0.62 + r() * 0.12;
      L.push({ x: Math.cos(a) * d, y: -0.04 + (r() - 0.5) * 0.1, z: Math.sin(a) * d * 0.8, r: 0.34 + r() * 0.13, sy: 0.8 });
    }
    for (let k = 0; k < 3; k++) {
      const a = a0 + 0.6 + (k / 3) * TAU;
      L.push({ x: Math.cos(a) * 0.3, y: 0.17 + r() * 0.05, z: Math.sin(a) * 0.24, r: 0.31 + r() * 0.08, sy: 0.86 });
    }
    // Todas las bolas en una sola malla instanciada: una llamada de dibujo por nube.
    this.mesh = new THREE.InstancedMesh(puffGeometry(), this.material, L.length);
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.body.add(this.mesh);
    this.puffs = L.map((p, i) => {
      return {
        ...p,
        phase: r() * TAU,
        // Al inflarse: primero el núcleo, después el anillo y al final el copete.
        delay: i === 0 ? 0 : i <= n ? 0.04 + (i - 1) * 0.03 : 0.28 + (i - n - 1) * 0.04,
        // Al deshacerse, en orden al azar.
        out: r() * 0.3,
        drift: new THREE.Vector3((r() - 0.5) * 0.8, 0.5 + r() * 0.7, (r() - 0.5) * 0.8),
      };
    });
  }

  // Gelatina: < 1 aplasta, > 1 estira.
  squash(amount) {
    this.sq = amount;
    this.sqVel = 0;
  }

  // Inflado con rebote, bola por bola.
  pop() {
    this.popT = 0;
  }

  dissolve() {
    this.goneT = 0;
    this.gone = false;
  }

  reset() {
    this.popT = -1;
    this.goneT = -1;
    this.gone = false;
    this.sq = 1;
    this.sqVel = 0;
    this.root.rotation.set(0, 0, 0);
    this.root.visible = true;
  }

  // Altura del asiento (lomo) sobre el centro, con el tamaño y el aplastado actuales.
  get seatHeight() {
    return CLOUD_SEAT * this.size * clamp(this.sq, 0.6, 1.4);
  }

  update(dt, t) {
    this.sqVel += ((1 - this.sq) * 150 - this.sqVel * 10) * dt;
    this.sq += this.sqVel * dt;
    const sq = clamp(this.sq, 0.6, 1.4);
    const inv = 1 / Math.sqrt(sq);
    this.body.scale.set(this.size * inv, this.size * sq, this.size * inv);

    if (this.popT >= 0) this.popT += dt;
    if (this.goneT >= 0) this.goneT += dt;
    let alive = 0;
    this.puffs.forEach((p, i) => {
      let k = 1;
      let off = 0;
      if (this.popT >= 0) {
        // Cada bola se hincha y vuelve: una ola que recorre la nube.
        const x = clamp((this.popT - p.delay) / 0.3, 0, 1);
        k = 1 + 0.32 * Math.sin(Math.PI * x);
        if (x >= 1 && p === this.puffs[this.puffs.length - 1]) this.popT = -1;
      }
      if (this.goneT >= 0) {
        const x = clamp((this.goneT - p.out) / 0.42, 0, 1);
        off = x;
        k *= 1 - x * x;
      }
      const b = 1 + Math.sin(t * 1.8 + p.phase) * 0.035;
      const s = p.r * b * k > 0.004 ? p.r * b * k : 0;
      if (s > 0) alive++;
      _s.set(s, s * p.sy, s);
      _p.set(p.x + p.drift.x * off, p.y + p.drift.y * off + Math.sin(t * 1.3 + p.phase) * 0.012, p.z + p.drift.z * off);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.goneT >= 0 && alive === 0) {
      this.gone = true;
      this.root.visible = false;
    }
  }
}
