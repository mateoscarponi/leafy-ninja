import * as THREE from 'three';

const _ray = new THREE.Ray();
const DOWN = new THREE.Vector3(0, -1, 0);

function firstHit(list, ray, side, near, far) {
  let best = null;
  for (const bvh of list) {
    const hit = bvh.raycastFirst(ray, side, near, far);
    if (hit && (!best || hit.distance < best.distance)) best = hit;
  }
  return best;
}

// Fachada sobre varios BVH: el mundo base y cada nivel de parkour desbloqueado.
// `solid` es todo lo que choca; `surface` deja afuera los colliders invisibles
// (barandas, troncos), así las hojas no se apoyan en el aire.
export class Collision {
  constructor() {
    this.solid = [];
    this.surface = [];
  }

  setBase(solidBvh, surfaceBvh) {
    this.solid.push(solidBvh);
    this.surface.push(surfaceBvh);
  }

  add(bvh) {
    if (this.solid.includes(bvh)) return;
    this.solid.push(bvh);
    this.surface.push(bvh);
  }

  shapecast(callbacks) {
    for (const bvh of this.solid) bvh.shapecast(callbacks);
  }

  raycastFirst(ray, side = THREE.DoubleSide, near = 0, far = Infinity) {
    return firstHit(this.solid, ray, side, near, far);
  }

  // Superficie visible debajo de un punto (o null si abajo hay vacío).
  surfaceBelow(x, y, z, maxDist = 60) {
    _ray.origin.set(x, y, z);
    _ray.direction.copy(DOWN);
    return firstHit(this.surface, _ray, THREE.DoubleSide, 0, maxDist);
  }

  // ¿Hay piso firme alrededor? Se usa para guardar un punto seguro de reaparición
  // que no esté justo en el borde.
  isSupported(feet, margin = 0.6) {
    const y = feet.y + 0.6;
    for (const [dx, dz] of [[margin, 0], [-margin, 0], [0, margin], [0, -margin]]) {
      const hit = this.surfaceBelow(feet.x + dx, y, feet.z + dz, 1.4);
      if (!hit) return false;
    }
    return true;
  }
}
