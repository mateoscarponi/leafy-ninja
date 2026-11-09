import * as THREE from 'three';
import { glowTexture } from './textures.js';

const LS_KEY = 'mateo.stars';
const TAU = Math.PI * 2;

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.2 : 0.46;
    const a = (i / 10) * TAU + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 2, curveSegments: 1 });
  geo.center();
  return geo;
}

// Estrellas coleccionables. El progreso queda guardado en localStorage.
export class Collectibles {
  constructor(scene, list, palette) {
    this.group = new THREE.Group();
    this.group.name = 'stars';
    scene.add(this.group);

    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    } catch {
      saved = [];
    }
    this.collected = new Set(saved);

    const geo = starGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: palette.accent2, emissive: palette.accent2, emissiveIntensity: 1.35, roughness: 0.35, metalness: 0.1 });
    const haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(palette.accent2).multiplyScalar(0.9), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });

    this.items = list.map((s, i) => {
      const g = new THREE.Group();
      g.position.set(s.x, s.y, s.z);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      g.add(mesh);
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(2.1);
      g.add(halo);
      const done = this.collected.has(s.id);
      g.visible = !done;
      this.group.add(g);
      return { ...s, group: g, mesh, phase: i * 1.7, state: done ? 'gone' : 'idle', t: 0 };
    });
  }

  get total() {
    return this.items.length;
  }

  get count() {
    return this.items.filter((it) => this.collected.has(it.id)).length;
  }

  reset() {
    this.collected.clear();
    this._save();
    for (const it of this.items) {
      it.state = 'idle';
      it.group.visible = true;
      it.group.scale.setScalar(1);
    }
  }

  _save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify([...this.collected]));
    } catch {
      /* noop */
    }
  }

  // Devuelve la estrella recolectada en este frame (o null).
  update(dt, t, center) {
    let got = null;
    for (const it of this.items) {
      if (it.state === 'gone') continue;
      if (it.state === 'idle') {
        it.mesh.rotation.y += dt * 2.2;
        it.group.position.y = it.y + Math.sin(t * 2.2 + it.phase) * 0.14;
        const dx = center.x - it.x;
        const dy = center.y - it.group.position.y;
        const dz = center.z - it.z;
        if (dx * dx + dy * dy + dz * dz < 1.05 * 1.05) {
          it.state = 'pop';
          it.t = 0;
          this.collected.add(it.id);
          this._save();
          got = it;
        }
      } else if (it.state === 'pop') {
        it.t += dt;
        const k = Math.min(1, it.t / 0.35);
        it.mesh.rotation.y += dt * 14;
        it.group.scale.setScalar(1 + k * 0.9);
        it.group.position.y += dt * 2.5;
        it.mesh.material = it.mesh.material; // compartido
        if (k >= 1) {
          it.state = 'gone';
          it.group.visible = false;
        }
      }
    }
    return got;
  }
}
