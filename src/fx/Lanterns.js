import * as THREE from 'three';
import { lanternProfile } from '../world/LanternParts.js';

const TONES = ['#FFC877', '#FFB45E', '#FFD9A6', '#F7A35C', '#FFE2A8'];
const EXTRA = 46; // faroles que salen del Gran Farol al terminar

// Faroles de papel que flotan alrededor de la zona 6 (Festival de Faroles).
// Aparecen cuando la zona se abre y, al plantar la bandera final, se sueltan:
// suben meciéndose hacia el cielo y salen más desde el Gran Farol.
// Una sola malla instanciada; el color brillante hace que el bloom los encienda.
export class LanternsFX {
  constructor(scene, { parkour, level, count = 72 }) {
    this.parkour = parkour;
    this.level = level;
    const zone = parkour.levels[level - 1].zone;
    const a = zone.route[0];
    const g = zone.goal;
    const dx = g.x - a.x;
    const dz = g.z - a.z;
    const len = Math.hypot(dx, dz);
    const D = [dx / len, dz / len];
    const N = [-D[1], D[0]];
    this.goal = new THREE.Vector3(g.x, g.top, g.z);

    const total = count + EXTRA;
    const prof = lanternProfile(0.34, 0.5, 8);
    const geo = new THREE.LatheGeometry(prof, 10);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.mesh = new THREE.InstancedMesh(geo, mat, total);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'sky-lanterns';
    this.mesh.visible = false;
    scene.add(this.mesh);

    const c = new THREE.Color();
    this.items = [];
    let guard = 0;
    while (this.items.length < count && guard++ < count * 20) {
      const s = -6 + Math.random() * (len + 18);
      const l = (Math.random() * 2 - 1) * 28;
      const y = a.top - 8 + Math.random() * 34;
      // Fuera del camino: que no tapen saltos ni la cámara.
      if (Math.abs(l) < 11 && s > -2 && s < len + 4 && y > a.top - 4 && y < g.top + 6) continue;
      this.items.push(this._item(a.x + D[0] * s + N[0] * l, y, a.z + D[1] * s + N[1] * l, false));
    }
    for (let i = 0; i < EXTRA; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rr = 2 + Math.random() * 5;
      this.items.push(this._item(g.x + Math.cos(ang) * rr, g.top - 3 + Math.random() * 3, g.z + Math.sin(ang) * rr, true));
    }
    this.items.forEach((it, i) => {
      c.set(TONES[i % TONES.length]).multiplyScalar(1.5 + Math.random() * 0.4);
      this.mesh.setColorAt(i, c);
    });
    this.mesh.count = this.items.length;
    this.released = false;
    this.relT = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  _item(x, y, z, extra) {
    return { x, y, z, extra, phase: Math.random() * Math.PI * 2, bob: 0.25 + Math.random() * 0.35, size: extra ? 0.8 + Math.random() * 0.5 : 0.9 + Math.random() * 1.1, rise: 1.6 + Math.random() * 2.2, delay: Math.random() * 1.6, drift: (Math.random() - 0.5) * 1.2 };
  }

  // Al terminar el recorrido: todos los faroles suben al cielo.
  release() {
    if (this.released) return;
    this.released = true;
    this.relT = 0;
  }

  update(dt, t) {
    const L = this.parkour.levels[this.level - 1];
    this.mesh.visible = L.unlocked;
    if (!L.unlocked) return;
    const reveal = L.revealing ? Math.min(1, Math.max(0, (L.revealT - 1) / L.count)) : 1;
    if (this.released) this.relT += dt;
    const m = this._m;
    const q = this._q;
    const e = this._e;
    const p = this._p;
    const s = this._s;
    this.items.forEach((it, i) => {
      let k = it.extra ? 0 : reveal;
      let y = it.y + Math.sin(t * 0.8 + it.phase) * it.bob;
      let x = it.x;
      let z = it.z;
      if (this.released) {
        const r = Math.max(0, this.relT - it.delay);
        if (it.extra) k = Math.min(1, r / 0.6);
        // Suben acelerando apenas y se mecen; se apagan muy arriba.
        const up = it.rise * r + 0.18 * r * r;
        y += up;
        x += Math.sin(r * 0.7 + it.phase) * 0.8 + it.drift * r;
        z += Math.cos(r * 0.6 + it.phase) * 0.8;
        k *= 1 - Math.min(1, Math.max(0, (up - 70) / 30));
      }
      e.set(Math.sin(t * 0.9 + it.phase) * 0.08, it.phase, Math.cos(t * 0.7 + it.phase) * 0.08);
      q.setFromEuler(e);
      p.set(x, y, z);
      s.setScalar(Math.max(0.0001, it.size * k));
      m.compose(p, q, s);
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
