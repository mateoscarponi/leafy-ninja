import * as THREE from 'three';
import { glowTexture, noiseTexture } from './textures.js';
import { rng } from './StaticBuilder.js';

const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);

// Atardecer de otoño: domo con degradé cálido, primeras estrellas, sol bajo con halo,
// mar de nubes debajo de las islas y luciérnagas animadas en GPU.
export class Sky {
  constructor(engine, palette, fireflyAreas = []) {
    this.engine = engine;
    this.group = new THREE.Group();
    this.group.name = 'sky';
    engine.scene.add(this.group);
    // Lo "infinitamente lejano" (domo, estrellas, luna) sigue a la cámara.
    this.far = new THREE.Group();
    this.group.add(this.far);

    this.sunDir = new THREE.Vector3(-0.5, 0.11, -0.86).normalize();
    this._dome(palette);
    this._stars();
    this._sun(palette);
    this._clouds(palette);
    this._fireflies(palette, fireflyAreas);

    const sync = () => {
      const s = engine.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(engine.camera.fov * 0.5));
      this.fireflies.material.uniforms.uScale.value = s;
      this.stars.material.uniforms.uPixelRatio.value = engine.dpr;
    };
    engine.on('resize', sync);
    engine.on('quality', sync);
    sync();
  }

  _dome(p) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: col(p.skyTop) },
        uHorizon: { value: col(p.skyHorizon) },
        uMid: { value: col(p.skyMid) },
        uBottom: { value: col(p.skyBottom) },
        uGlow: { value: col(p.sunLight, 0.9) },
        uGlowDir: { value: this.sunDir },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHorizon, uBottom, uGlow, uGlowDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = uHorizon;
          if (h > 0.0) {
            c = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
            c = mix(c, uTop, smoothstep(0.12, 0.72, h));
          } else {
            c = mix(uHorizon, uBottom, smoothstep(0.0, -0.3, h));
          }
          float g = max(dot(d, uGlowDir), 0.0);
          c += uGlow * (pow(g, 60.0) * 0.35 + pow(g, 7.0) * 0.1);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(460, 32, 16), mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.far.add(dome);
    this.dome = dome;
  }

  _stars() {
    const N = 520;
    const r = rng(42);
    const pos = new Float32Array(N * 3);
    const data = new Float32Array(N * 2);
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      do {
        v.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
      } while (v.lengthSq() > 1 || v.lengthSq() < 0.01);
      v.normalize();
      v.y = Math.abs(v.y) * 0.8 + 0.2;
      v.normalize().multiplyScalar(420);
      pos.set([v.x, v.y, v.z], i * 3);
      data[i * 2] = r(); // fase
      data[i * 2 + 1] = Math.pow(r(), 3); // tamaño
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aData', new THREE.BufferAttribute(data, 2));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 aData;
        uniform float uTime, uPixelRatio;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aData.x * 2.2) + aData.x * 40.0);
          vAlpha = tw * (0.35 + aData.y * 0.65);
          gl_PointSize = (1.2 + aData.y * 2.6) * uPixelRatio;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vAlpha;
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.66) * 1.25, a);
        }`,
    });
    const stars = new THREE.Points(geo, mat);
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    this.far.add(stars);
    this.stars = stars;
  }

  _sun(p) {
    const center = this.sunDir.clone().multiplyScalar(400);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(17, 32, 16), new THREE.MeshBasicMaterial({ color: col(p.sun, 1.6), fog: false }));
    sun.position.copy(center);
    sun.renderOrder = -8;
    this.far.add(sun);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: col(p.sunLight, 0.42), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
    );
    halo.scale.setScalar(190);
    halo.position.copy(center);
    halo.renderOrder = -7;
    this.far.add(halo);
  }

  _clouds(p) {
    const tex = noiseTexture(256, 11);
    const mat = new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        uNoise: { value: tex },
        uTime: { value: 0 },
        uLight: { value: col(p.cloud, 1.05) },
        uDeep: { value: col(p.cloudDeep) },
        uFog: { value: col(p.skyHorizon) },
        uMoonDir: { value: this.sunDir },
        uMoon: { value: col(p.sunLight, 0.45) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime;
        uniform vec3 uLight, uDeep, uFog, uMoonDir, uMoon;
        varying vec3 vWorld;
        void main() {
          vec2 p = vWorld.xz;
          float n1 = texture2D(uNoise, p * 0.0032 + vec2(uTime * 0.0035, uTime * 0.0015)).r;
          float n2 = texture2D(uNoise, p * 0.0085 - vec2(uTime * 0.005, -uTime * 0.0025)).r;
          float n = n1 * 0.62 + n2 * 0.38;
          float c = smoothstep(0.36, 0.78, n);
          vec3 color = mix(uDeep, uLight, c);
          vec3 view = normalize(vWorld - cameraPosition);
          vec3 refl = reflect(view, vec3(0.0, 1.0, 0.0));
          color += uMoon * pow(max(dot(refl, uMoonDir), 0.0), 12.0) * c;
          float dist = length(vWorld.xz - cameraPosition.xz);
          color = mix(color, uFog, smoothstep(120.0, 620.0, dist));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const clouds = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800, 1, 1), mat);
    clouds.rotation.x = -Math.PI / 2;
    clouds.position.y = -46;
    clouds.renderOrder = -6;
    this.group.add(clouds);
    this.clouds = clouds;
  }

  _fireflies(p, areas) {
    const r = rng(9);
    const list = [];
    for (const a of areas) {
      for (let i = 0; i < a.count; i++) {
        const ang = r() * Math.PI * 2;
        const rad = Math.sqrt(r()) * a.radius;
        list.push(a.x + Math.cos(ang) * rad, a.y + 0.6 + r() * a.height, a.z + Math.sin(ang) * rad);
      }
    }
    const N = list.length / 3;
    const seeds = new Float32Array(N);
    for (let i = 0; i < N; i++) seeds[i] = r();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 500 },
        uA: { value: col(p.lampWarm, 2.4) },
        uB: { value: col(p.glowRust, 2.0) },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uScale;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec3 p = position;
          float s = aSeed * 6.2831;
          p.x += sin(uTime * 0.45 + s * 3.0) * 0.9 + sin(uTime * 1.3 + s) * 0.15;
          p.y += sin(uTime * 0.7 + s * 5.0) * 0.45;
          p.z += cos(uTime * 0.38 + s * 4.0) * 0.9;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          vAlpha = smoothstep(-0.2, 1.0, sin(uTime * (0.8 + aSeed * 1.6) + s * 7.0));
          vSeed = aSeed;
          gl_PointSize = clamp(0.22 * uScale / -mv.z, 1.0, 26.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uA, uB;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.18, 0.0, d);
          float halo = smoothstep(0.5, 0.0, d) * 0.35;
          vec3 c = mix(uA, uB, step(0.62, vSeed));
          gl_FragColor = vec4(c, (core + halo) * vAlpha);
        }`,
    });
    const flies = new THREE.Points(geo, mat);
    flies.frustumCulled = false;
    this.group.add(flies);
    this.fireflies = flies;
  }

  update(dt, t) {
    this.stars.material.uniforms.uTime.value = t;
    this.clouds.material.uniforms.uTime.value = t;
    this.fireflies.material.uniforms.uTime.value = t;
    this.far.position.copy(this.engine.camera.position);
  }
}
