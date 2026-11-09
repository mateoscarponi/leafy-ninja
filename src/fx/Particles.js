import * as THREE from 'three';

// Sistema de partículas con un pool fijo (polvo al aterrizar, chispas del
// jetpack, destellos al juntar estrellas). Un solo draw call por sistema.
export class Particles {
  constructor(scene, { max = 256, additive = false } = {}) {
    this.max = max;
    this.items = Array.from({ length: max }, () => ({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.2, grow: 0, gravity: 0, drag: 0, c: new THREE.Color() }));
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize, aAlpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAlpha <= 0.0 ? 0.0 : min(aSize * uScale / -mv.z, 120.0);
          vColor = aColor;
          vAlpha = aAlpha;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.15, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  setScale(s) {
    this.material.uniforms.uScale.value = s;
  }

  emit({ position, count = 10, color = '#ffffff', intensity = 1, speed = 2, spread = 1, up = 0, dir = null, life = 0.6, size = 0.25, grow = 0, gravity = 0, drag = 2, ring = false }) {
    const c = new THREE.Color(color).multiplyScalar(intensity);
    for (let i = 0; i < count; i++) {
      const it = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.max;
      it.alive = true;
      it.p.copy(position);
      if (ring) {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
        it.v.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(speed * (0.7 + Math.random() * 0.5));
        it.v.y = up * (0.5 + Math.random());
      } else {
        it.v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(speed * spread * Math.random());
        if (dir) it.v.addScaledVector(dir, speed);
        it.v.y += up * (0.5 + Math.random() * 0.5);
      }
      it.life = 0;
      it.max = life * (0.7 + Math.random() * 0.6);
      it.size = size * (0.7 + Math.random() * 0.6);
      it.grow = grow;
      it.gravity = gravity;
      it.drag = drag;
      it.c.copy(c);
    }
  }

  update(dt) {
    const pos = this.aPos.array;
    const col = this.aColor.array;
    const size = this.aSize.array;
    const alpha = this.aAlpha.array;
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (!it.alive) {
        alpha[i] = 0;
        continue;
      }
      it.life += dt;
      if (it.life >= it.max) {
        it.alive = false;
        alpha[i] = 0;
        continue;
      }
      const k = it.life / it.max;
      it.v.y -= it.gravity * dt;
      it.v.multiplyScalar(Math.exp(-it.drag * dt));
      it.p.addScaledVector(it.v, dt);
      pos[i * 3] = it.p.x;
      pos[i * 3 + 1] = it.p.y;
      pos[i * 3 + 2] = it.p.z;
      col[i * 3] = it.c.r;
      col[i * 3 + 1] = it.c.g;
      col[i * 3 + 2] = it.c.b;
      size[i] = it.size * (1 + it.grow * k);
      alpha[i] = (1 - k) * (1 - k) * Math.min(1, it.life * 12);
    }
    this.aPos.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
  }
}
