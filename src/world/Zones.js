import * as THREE from 'three';
import { Emitter } from '../core/emitter.js';

// Zonas de interacción: anillo animado en el piso + haz de luz.
// Emiten "enter"/"leave" cuando el personaje entra o sale.
export class Zones extends Emitter {
  constructor(scene, zones) {
    super();
    this.group = new THREE.Group();
    this.group.name = 'zones';
    scene.add(this.group);
    this.active = null;
    this.items = zones.map((z) => this._make(z));
  }

  _make(zone) {
    const color = new THREE.Color(zone.color);
    const uniforms = { uColor: { value: color }, uTime: { value: 0 }, uActive: { value: 0 } };

    const ringMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uTime, uActive;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          // atan(0, 0) no está definido: en el centro exacto daría NaN.
          float a = atan(vPos.y, vPos.x + (abs(vPos.x) < 1e-4 ? 1e-4 : 0.0));
          float ring = smoothstep(1.52, 1.6, r) * smoothstep(1.86, 1.78, r);
          float dash = smoothstep(0.42, 0.5, fract(a * 12.0 / 6.2831853 + uTime * 0.12));
          ring *= mix(0.45, 1.0, dash);
          float inner = smoothstep(1.5, 0.0, r);
          float wave = smoothstep(0.1, 0.0, abs(r / 1.5 - fract(uTime * 0.55))) * inner;
          float alpha = ring * (0.75 + 0.25 * sin(uTime * 3.0)) + inner * 0.06 + wave * 0.32;
          alpha *= 0.7 + uActive * 0.9;
          gl_FragColor = vec4(uColor * (1.6 + uActive * 1.4), alpha);
        }`,
    });
    const ring = new THREE.Mesh(new THREE.CircleGeometry(1.9, 64), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(zone.x, 0.05, zone.z);
    ring.renderOrder = 4;
    this.group.add(ring);

    const beamMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying float vY;
        void main() {
          vY = uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uTime, uActive;
        varying float vY;
        void main() {
          // clamp: pow() con base negativa (por error de interpolación) da NaN.
          float a = pow(clamp(1.0 - vY, 0.0, 1.0), 2.4) * (0.14 + 0.04 * sin(uTime * 2.0)) * (1.0 + uActive * 1.2);
          float stripes = 0.75 + 0.25 * sin(vY * 40.0 - uTime * 4.0);
          gl_FragColor = vec4(uColor * 1.4, a * stripes);
        }`,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 5, 40, 1, true), beamMat);
    beam.position.set(zone.x, 2.5, zone.z);
    beam.renderOrder = 4;
    this.group.add(beam);

    return { ...zone, uniforms, active: 0 };
  }

  update(dt, t, feet, enabled = true) {
    let inside = null;
    for (const z of this.items) {
      const d2 = (feet.x - z.x) ** 2 + (feet.z - z.z) ** 2;
      const isIn = enabled && d2 < z.radius * z.radius && feet.y < 1.5;
      if (isIn) inside = z;
      z.active += ((isIn ? 1 : 0) - z.active) * Math.min(1, dt * 8);
      z.uniforms.uActive.value = z.active;
      z.uniforms.uTime.value = t;
    }
    if (inside !== this.active) {
      if (this.active) this.emit('leave', this.active);
      this.active = inside;
      if (inside) this.emit('enter', inside);
    }
  }
}
