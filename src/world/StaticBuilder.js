import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

// Matriz a partir de posición, rotación (Euler XYZ, radianes) y escala.
export function mat4(position = [0, 0, 0], rotation = [0, 0, 0], scale = 1) {
  _p.fromArray(position);
  _e.set(rotation[0], rotation[1], rotation[2]);
  _q.setFromEuler(_e);
  if (typeof scale === 'number') _s.setScalar(scale);
  else _s.fromArray(scale);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// PRNG determinístico (mismo mundo en cada carga).
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Desplaza vértices con ruido según su posición (vértices duplicados se mueven
// igual, así no se abren grietas). Usar antes de convertir a no indexada.
export function jitter(geometry, amount, seed = 1, keepTop = false) {
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (keepTop && v.y > -0.001) continue;
    const h = hash3(v.x, v.y, v.z, seed);
    v.x += (h[0] - 0.5) * amount;
    v.y += (h[1] - 0.5) * amount;
    v.z += (h[2] - 0.5) * amount;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  return geometry;
}

function hash3(x, y, z, seed) {
  const k = (n) => {
    const s = Math.sin(n) * 43758.5453;
    return s - Math.floor(s);
  };
  const qx = Math.round(x * 1000) / 1000;
  const qy = Math.round(y * 1000) / 1000;
  const qz = Math.round(z * 1000) / 1000;
  return [k(qx * 12.9898 + qy * 78.233 + qz * 37.719 + seed), k(qx * 39.346 + qy * 11.135 + qz * 83.155 + seed * 1.7), k(qx * 73.156 + qy * 52.235 + qz * 9.151 + seed * 2.3)];
}

// Junta toda la geometría estática del mundo en una malla por material, con
// colores por vértice, y arma el collider con BVH para el personaje.
export class StaticBuilder {
  constructor() {
    this.layers = { std: [], glow: [], pool: [], canopy: [] };
    this.colliders = []; // { geometry, ghost }
  }

  // seq: orden de aparición (va en la UV; lo usa la animación de los niveles).
  add(geometry, { color = '#ffffff', intensity = 1, layer = 'std', matrix = null, collide = false, flat = false, collider = null, colliderMatrix = null, ghost = false, seq = null } = {}) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (flat || !g.attributes.normal) g.computeVertexNormals();

    _c.set(color).multiplyScalar(intensity);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = _c.r;
      arr[i * 3 + 1] = _c.g;
      arr[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (seq !== null) {
      const uv = g.attributes.uv;
      for (let i = 0; i < n; i++) uv.setXY(i, seq, 0);
    }
    if (matrix) g.applyMatrix4(matrix);
    this.layers[layer].push(g);

    if (collide) this.addCollider(collider || geometry, collider ? colliderMatrix || matrix : matrix, { ghost });
    return g;
  }

  // Geometría ya armada con position/normal/uv/color (por ejemplo vóxeles).
  addRaw(geometry, { layer = 'std', matrix = null } = {}) {
    const g = geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    this.layers[layer].push(g);
    return g;
  }

  // ghost: choca con el personaje pero no es una superficie visible
  // (barandas invisibles, troncos): las hojas no se apoyan ahí.
  addCollider(geometry, matrix = null, { ghost = false } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    if (matrix) g.applyMatrix4(matrix);
    this.colliders.push({ geometry: g, ghost });
  }

  build(materials) {
    const meshes = {};
    for (const [layer, list] of Object.entries(this.layers)) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, materials[layer]);
      mesh.matrixAutoUpdate = false;
      mesh.name = `static-${layer}`;
      meshes[layer] = mesh;
    }
    if (!this.colliders.length) return { meshes, collider: null, surface: null };

    const colGeo = mergeGeometries(this.colliders.map((c) => c.geometry), false);
    colGeo.boundsTree = new MeshBVH(colGeo, { targetLeafSize: 10 });
    const visible = this.colliders.filter((c) => !c.ghost).map((c) => c.geometry);
    let surface = colGeo.boundsTree;
    if (visible.length !== this.colliders.length && visible.length) {
      const visGeo = mergeGeometries(visible, false);
      surface = new MeshBVH(visGeo, { targetLeafSize: 10 });
    }
    this.colliders.forEach((c) => c.geometry.dispose());

    const collider = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ wireframe: true, color: 0xff00ff }));
    collider.visible = false;
    collider.matrixAutoUpdate = false;
    collider.name = 'collider';
    return { meshes, collider, surface };
  }
}
