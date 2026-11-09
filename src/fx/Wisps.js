import * as THREE from 'three';
import { noiseTexture } from '../world/textures.js';

// Vapor y humo: cintas suaves dibujadas en el shader (una sola llamada de
// dibujo para todas). Cada una es un cuadrilátero que mira a la cámara.
export class Wisps {
  constructor(scene, list, fog) {
    const n = list.length;
    const pos = new Float32Array(n * 4 * 3);
    const uv = new Float32Array(n * 4 * 2);
    const size = new Float32Array(n * 4 * 2);
    const data = new Float32Array(n * 4 * 4); // rgb + seed
    const strength = new Float32Array(n * 4);
    const index = [];
    const c = new THREE.Color();
    list.forEach((w, i) => {
      c.set(w.color);
      const seed = i * 0.37 + 0.13;
      for (let v = 0; v < 4; v++) {
        const k = i * 4 + v;
        pos.set([w.x, w.y, w.z], k * 3);
        uv.set([v === 1 || v === 2 ? 1 : 0, v >= 2 ? 1 : 0], k * 2);
        size.set([w.w, w.h], k * 2);
        data.set([c.r, c.g, c.b, seed], k * 4);
        strength[k] = w.strength;
      }
      const a = i * 4;
      index.push(a, a + 1, a + 2, a, a + 2, a + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 2));
    geo.setAttribute('aData', new THREE.BufferAttribute(data, 4));
    geo.setAttribute('aStrength', new THREE.BufferAttribute(strength, 1));
    geo.setIndex(index);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uNoise: { value: noiseTexture(64, 23) },
        uTime: { value: 0 },
        uBoost: { value: 0 },
        uFog: { value: new THREE.Color(fog.color) },
        uDensity: { value: fog.density },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aSize;
        attribute vec4 aData;
        attribute float aStrength;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vSeed;
        varying float vStrength;
        varying float vFog;
        uniform float uDensity;
        void main() {
          vUv = uv;
          vColor = aData.rgb;
          vSeed = aData.a;
          vStrength = aStrength;
          // Mira a la cámara girando solo alrededor de Y.
          vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
          vec3 p = position + right * (uv.x - 0.5) * aSize.x + vec3(0.0, 1.0, 0.0) * uv.y * aSize.y;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = length(mv.xyz);
          vFog = 1.0 - exp(-uDensity * uDensity * d * d);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime, uBoost;
        uniform vec3 uFog;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vSeed;
        varying float vStrength;
        varying float vFog;
        void main() {
          float t = uTime * 0.2 + vSeed * 7.0;
          float y = vUv.y;
          float n1 = texture2D(uNoise, vec2(0.18 + vSeed, y * 0.42 - t)).r;
          float n2 = texture2D(uNoise, vec2(vUv.x * 0.55 + vSeed * 3.0, y * 0.7 - t * 1.5)).r;
          float wobble = (n1 - 0.5) * 1.05 * (0.25 + y);
          float x = vUv.x - 0.5 + wobble;
          float width = mix(0.07, 0.3, y);
          float core = smoothstep(width, width * 0.15, abs(x));
          float body = smoothstep(0.26, 0.68, n2 + (1.0 - y) * 0.25);
          float ends = smoothstep(0.0, 0.1, y) * pow(clamp(1.0 - y, 0.0, 1.0), 1.5);
          float a = core * body * ends * vStrength * (0.62 + uBoost * 0.3);
          if (a < 0.004) discard;
          vec3 c = mix(vColor, uFog, vFog);
          gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.name = 'wisps';
    scene.add(this.mesh);
  }

  update(t, boost = 0) {
    this.material.uniforms.uTime.value = t;
    this.material.uniforms.uBoost.value = boost;
  }
}
