import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Emitter } from './emitter.js';

// Niveles de calidad. El motor arranca en el más alto razonable para el
// dispositivo y baja solo si los FPS no alcanzan.
export const QUALITY = [
  { name: 'low', dprMax: 1, bloom: false, samples: 0, bloomScale: 0, shadows: false, shadowSize: 512 },
  { name: 'medium', dprMax: 1.25, bloom: true, samples: 0, bloomScale: 0.6, shadows: true, shadowSize: 1024 },
  { name: 'high', dprMax: 2, bloom: true, samples: 4, bloomScale: 1, shadows: true, shadowSize: 2048 },
];

const isCoarse = () => window.matchMedia?.('(pointer: coarse)').matches;

export class Engine extends Emitter {
  constructor(canvas) {
    super();
    this.canvas = canvas;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.time = 0;
    this._last = null;
    this._updaters = [];

    // Estadísticas para el HUD.
    this.stats = { fps: 0, cpu: 0, _frames: 0, _acc: 0, _cpuAcc: 0 };

    // Calidad adaptativa.
    const forced = new URLSearchParams(location.search).get('quality');
    const forcedIndex = QUALITY.findIndex((q) => q.name === forced);
    this.autoQuality = forcedIndex < 0;
    this.level = forcedIndex >= 0 ? forcedIndex : isCoarse() ? 1 : 2;
    this._adapt = { acc: 0, frames: 0, slowWindows: 0, cooldown: 3 };

    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', () => {
      this._last = null;
      this._adapt.cooldown = 2;
    });

    this.resize();
    this.applyQuality(this.level);
  }

  get quality() {
    return QUALITY[this.level];
  }

  get api() {
    return this.renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL';
  }

  onUpdate(fn) {
    this._updaters.push(fn);
  }

  resize() {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    const aspect = this.width / this.height;
    this.camera.aspect = aspect;
    // En vertical (celulares) se abre el FOV para no ver el mundo "por un tubo".
    this.camera.fov = aspect >= 1 ? 42 : 42 + (1 - aspect) * 30;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, true);
    this.composer?.setSize(this.width, this.height);
    this.emit('resize', this.width, this.height);
  }

  applyQuality(level) {
    this.level = THREE.MathUtils.clamp(level, 0, QUALITY.length - 1);
    const q = QUALITY[this.level];
    this.dpr = Math.min(window.devicePixelRatio || 1, q.dprMax);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, true);

    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.bloom?.dispose();
      this.composer = null;
      this.bloom = null;
    }

    if (q.bloom) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q.samples });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(this.dpr);
      composer.setSize(this.width, this.height);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.62, 0.5, 0.92);
      // Defensa: un solo píxel NaN/Inf se esparciría por todo el bloom y
      // dejaría la pantalla en negro. Se descartan antes del filtro.
      const hp = bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv );\n\t\t\tif ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );\n\t\t\ttexel = clamp( texel, 0.0, 64.0 );\n\t\t\ttexel.rgb *= clamp( texel.a, 0.0, 1.0 );',
      );
      hp.needsUpdate = true;
      // La pantalla de Works escribe alfa 0 (ver SCREEN_MARK): esos píxeles no
      // brillan (arriba) y el halo del bloom no toca ese alfa al sumarse.
      const bm = bloom.blendMaterial;
      bm.blending = THREE.CustomBlending;
      bm.blendEquation = THREE.AddEquation;
      bm.blendSrc = THREE.OneFactor;
      bm.blendDst = THREE.OneFactor;
      bm.blendSrcAlpha = THREE.ZeroFactor;
      bm.blendDstAlpha = THREE.OneFactor;
      // El bloom trabaja en píxeles CSS (no en píxeles del dispositivo): mismo
      // look y bastante menos costo en pantallas de alta densidad.
      const setSize = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => setSize(Math.max(2, Math.round((w / this.dpr) * q.bloomScale)), Math.max(2, Math.round((h / this.dpr) * q.bloomScale)));
      bloom.setSize(this.width * this.dpr, this.height * this.dpr);
      composer.addPass(bloom);
      // Paso final: tone mapping para el mundo, pero los píxeles marcados
      // (alfa 0, la pantalla de Works) salen con su color original, así el
      // sitio se ve igual que en el navegador y no lavado hacia el blanco.
      const out = new OutputPass();
      out.material.fragmentShader = out.material.fragmentShader
        .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'vec4 src = texture2D( tDiffuse, vUv );\n\t\t\tgl_FragColor = src;')
        .replace('// color space', 'gl_FragColor.rgb = mix( clamp( src.rgb, 0.0, 1.0 ), gl_FragColor.rgb, clamp( src.a, 0.0, 1.0 ) );\n\t\t\tgl_FragColor.a = 1.0;\n\n\t\t\t// color space');
      composer.addPass(out);
      this.composer = composer;
      this.bloom = bloom;
    }

    this.emit('quality', q, this.level);
  }

  start() {
    this.renderer.setAnimationLoop((now) => this._tick(now));
  }

  _tick(now) {
    const t0 = performance.now();
    const raw = this._last === null ? 0 : (now - this._last) / 1000;
    this._last = now;
    const dt = Math.min(Math.max(raw, 0), 1 / 20);
    this.time += dt;

    for (const fn of this._updaters) fn(dt, this.time);

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);

    const cpu = performance.now() - t0;
    this._stats(dt, cpu);
    this._adaptQuality(raw);
  }

  _stats(dt, cpu) {
    const s = this.stats;
    s._frames++;
    s._acc += dt;
    s._cpuAcc += cpu;
    if (s._acc >= 0.5) {
      s.fps = Math.round(s._frames / s._acc);
      s.cpu = s._cpuAcc / s._frames;
      s._frames = 0;
      s._acc = 0;
      s._cpuAcc = 0;
      this.emit('stats', s);
    }
  }

  // Baja un nivel si el promedio queda por debajo de ~45 FPS dos ventanas seguidas.
  // Intervalos muy largos (pestaña en segundo plano, tirones puntuales) no cuentan.
  _adaptQuality(dt) {
    if (!this.autoQuality || this.level === 0 || dt <= 0 || dt > 0.25) return;
    const a = this._adapt;
    if (a.cooldown > 0) {
      a.cooldown -= dt;
      return;
    }
    a.acc += dt;
    a.frames++;
    if (a.acc < 2) return;
    const fps = a.frames / a.acc;
    a.acc = 0;
    a.frames = 0;
    a.slowWindows = fps < 45 ? a.slowWindows + 1 : 0;
    if (a.slowWindows >= 2) {
      a.slowWindows = 0;
      a.cooldown = 3;
      this.applyQuality(this.level - 1);
    }
  }
}
