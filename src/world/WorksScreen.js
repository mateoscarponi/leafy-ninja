import * as THREE from 'three';
import { makeCanvas, canvasTexture, roundRect, FONT_DISPLAY, FONT_BODY, FONT_MONO } from './textures.js';

// W × H es el tamaño con el que se diseña la portada generada; el canvas es
// más grande (1920 × 1080) para que la captura del sitio se vea nítida.
const W = 1280;
const H = 720;
const CW = 1920;
const CH = 1080;

// Pantalla gigante de la isla Works. Cada proyecto se dibuja en un canvas y
// el cambio entre proyectos usa un barrido con glitch en un shader.
export class WorksScreen {
  constructor(scene, anchor, works, palette) {
    this.works = works;
    this.palette = palette;
    this.cache = new Map();
    this.index = 0;
    this.auto = true;
    this.autoTimer = 0;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tA: { value: null },
        tB: { value: null },
        uProgress: { value: 1 },
        uTime: { value: 0 },
        uBright: { value: 1 },
        // 1 si tA / tB es video: three.js guarda los videos sin decodificar
        // el sRGB y solo sus materiales propios lo hacen; acá va a mano.
        uVidA: { value: 0 },
        uVidB: { value: 0 },
      },
      // El sitio se muestra con sus colores reales: sin tone mapping y con
      // alfa 0, la marca que el Engine usa para dejarlo fuera del bloom.
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tA, tB;
        uniform float uProgress, uTime, uBright, uVidA, uVidB;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec2 uv = vUv;
          float p = uProgress;
          float band = floor(uv.y * 28.0);
          float act = sin(clamp(p, 0.0, 1.0) * 3.14159);
          float g = (hash(vec2(band, floor(uTime * 24.0))) - 0.5) * 0.05 * act;
          float edge = p * 1.3 - 0.15;
          float m = smoothstep(edge - 0.12, edge, uv.x + (hash(vec2(band, 7.0)) - 0.5) * 0.1 * act);
          vec4 ta = texture2D(tA, uv + vec2(g, 0.0));
          vec4 tb = texture2D(tB, uv - vec2(g, 0.0));
          vec3 a = mix(ta.rgb, sRGBTransferEOTF(ta).rgb, uVidA);
          vec3 b = mix(tb.rgb, sRGBTransferEOTF(tb).rgb, uVidB);
          vec3 col = mix(b, a, m);
          float line = smoothstep(0.018, 0.0, abs(uv.x - edge)) * act;
          col += vec3(1.0, 0.72, 0.32) * line * 1.6;
          // Líneas de monitor solo durante el cambio: quieto, el sitio se ve
          // igual que en el navegador.
          col *= 1.0 - act * (0.05 - 0.05 * sin(uv.y * 1100.0 + uTime * 5.0));
          vec2 q = uv - 0.5;
          col *= 1.0 - dot(q, q) * 0.12 * act;
          gl_FragColor = vec4(col * uBright, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(anchor.width, anchor.height), this.material);
    mesh.position.copy(anchor.position);
    const ry = anchor.rotationY || 0;
    mesh.rotation.y = ry;
    mesh.position.x += Math.sin(ry) * 0.02;
    mesh.position.z += Math.cos(ry) * 0.02;
    scene.add(mesh);
    this.mesh = mesh;

    this.prevIndex = 0;
    this._video(0);
    const first = this.textureFor(0);
    this.material.uniforms.tA.value = first;
    this.material.uniforms.tB.value = first;
  }

  textureFor(i) {
    if (this.cache.has(i)) return this.cache.get(i);
    const canvas = makeCanvas(CW, CH);
    const tex = canvasTexture(canvas, { anisotropy: 8 });
    this.cache.set(i, tex);
    const work = this.works[i];
    this._draw(canvas, work, i, null);
    tex.needsUpdate = true;
    if (work.cover) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this._draw(canvas, work, i, img);
        tex.needsUpdate = true;
      };
      img.src = work.cover;
    }
    return tex;
  }

  // ── Video del sitio animado ────────────────────────────────────────────────
  // La imagen fija (primer cuadro del video) se ve mientras carga; cuando el
  // video ya está andando, la pantalla pasa a mostrarlo. Solo se reproduce el
  // proyecto que está en pantalla, y solo con la cámara cerca.
  _video(i) {
    if (!this.videos) this.videos = new Map();
    if (this.videos.has(i)) return this.videos.get(i);
    const work = this.works[i];
    if (!work.video) return null;
    const el = document.createElement('video');
    el.muted = true;
    el.defaultMuted = true;
    el.loop = true;
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    el.setAttribute('muted', '');
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.src = work.video;
    const tex = new THREE.VideoTexture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const entry = { el, tex, ready: false, playing: false };
    el.addEventListener('playing', () => (entry.ready = true));
    this.videos.set(i, entry);
    return entry;
  }

  // Textura para mostrar el proyecto i: el video si ya anda, si no la imagen.
  _tex(i) {
    const v = this._video(i);
    return v && v.ready ? v.tex : this.textureFor(i);
  }

  _playVideos(near) {
    if (!this.videos) return;
    const fading = this.material.uniforms.uProgress.value < 1;
    for (const [i, v] of this.videos) {
      const want = near && !document.hidden && (i === this.index || (fading && i === this.prevIndex));
      if (want && !v.playing) {
        v.playing = true;
        v.el.play().catch(() => (v.playing = false));
      } else if (!want && v.playing) {
        v.playing = false;
        v.el.pause();
      }
    }
    // Cuando el video arranca, reemplaza a la imagen fija en la pantalla.
    const u = this.material.uniforms;
    for (const k of ['tA', 'tB']) {
      for (const [i, v] of this.videos) if (v.ready && u[k].value === this.cache.get(i)) u[k].value = v.tex;
    }
  }

  _draw(canvas, work, i, img) {
    const ctx = canvas.getContext('2d');
    const p = this.palette;
    const accent = work.color || p.accent;

    // Con captura: el inicio del sitio ocupa la pantalla entera, sin nada
    // encima (el título y la descripción están en el panel de al lado).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (img) {
      const s = Math.max(CW / img.width, CH / img.height);
      ctx.drawImage(img, 0, 0, CW / s, CH / s, 0, 0, CW, CH);
      return;
    }
    ctx.setTransform(CW / W, 0, 0, CH / H, 0, 0);

    // Fondo: degradé + "auroras" del color del proyecto.
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#2C1D14');
    bg.addColorStop(1, '#140D09');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (img) {
      const s = Math.max(W / img.width, H / img.height);
      const iw = img.width * s;
      const ih = img.height * s;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
      ctx.globalAlpha = 1;
      const shade = ctx.createLinearGradient(0, 0, W * 0.75, H);
      shade.addColorStop(0, 'rgba(20,13,9,0.85)');
      shade.addColorStop(1, 'rgba(20,13,9,0.1)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, W, H);
    } else {
      const blobs = [
        [0.78, 0.3, 0.55, accent, 0.55],
        [0.95, 0.85, 0.4, p.rust, 0.35],
        [0.55, 0.95, 0.35, accent, 0.25],
      ];
      for (const [bx, by, br, c, a] of blobs) {
        const g = ctx.createRadialGradient(bx * W, by * H, 0, bx * W, by * H, br * W);
        g.addColorStop(0, hexA(c, a));
        g.addColorStop(1, hexA(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      // Figura generativa: anillos concéntricos según el índice.
      ctx.save();
      ctx.translate(W * 0.76, H * 0.42);
      ctx.strokeStyle = hexA(accent, 0.7);
      for (let k = 0; k < 7; k++) {
        ctx.lineWidth = 2 + (k % 3);
        ctx.beginPath();
        const rr = 60 + k * 34;
        const start = (i * 0.9 + k * 0.6) % (Math.PI * 2);
        ctx.arc(0, 0, rr, start, start + Math.PI * (0.6 + ((k + i) % 4) * 0.35));
        ctx.stroke();
      }
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Grilla sutil.
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }

    // Textos.
    const pad = 84;
    ctx.fillStyle = accent;
    ctx.font = `600 28px ${FONT_MONO}`;
    ctx.textBaseline = 'top';
    ctx.fillText(`${String(i + 1).padStart(2, '0')} / ${String(this.works.length).padStart(2, '0')}`, pad, pad);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('WORKS', pad + 160, pad);

    ctx.fillStyle = '#ffffff';
    let size = 104;
    ctx.font = `700 ${size}px ${FONT_DISPLAY}`;
    while (ctx.measureText(work.title).width > W * 0.62 && size > 48) {
      size -= 4;
      ctx.font = `700 ${size}px ${FONT_DISPLAY}`;
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(work.title, pad, H - pad - 96);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `500 32px ${FONT_BODY}`;
    ctx.fillText(`${work.role} · ${work.year}`, pad, H - pad - 40);

    // Tags.
    ctx.font = `600 22px ${FONT_MONO}`;
    let x = pad;
    const y = H - pad - 4;
    for (const tag of work.stack || []) {
      const tw = ctx.measureText(tag).width + 32;
      ctx.fillStyle = hexA(accent, 0.18);
      roundRect(ctx, x, y - 30, tw, 40, 20);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillText(tag, x + 16, y - 2);
      x += tw + 12;
    }

    // Marco interior.
    ctx.strokeStyle = hexA(accent, 0.35);
    ctx.lineWidth = 3;
    roundRect(ctx, 22, 22, W - 44, H - 44, 26);
    ctx.stroke();
  }

  show(i, instant = false) {
    const n = this.works.length;
    i = ((i % n) + n) % n;
    if (i === this.index && !instant) return;
    const u = this.material.uniforms;
    // El video del proyecto que entra arranca desde el principio.
    const v = this._video(i);
    if (v && v.el.readyState > 0) v.el.currentTime = 0;
    const next = this._tex(i);
    // Precargar la siguiente para que el cambio sea instantáneo.
    this.textureFor((i + 1) % n);
    this._video((i + 1) % n);
    this.prevIndex = this.index;
    if (instant) {
      u.tA.value = next;
      u.tB.value = next;
      u.uProgress.value = 1;
    } else {
      u.tA.value = u.uProgress.value >= 0.5 ? u.tB.value : u.tA.value;
      u.tB.value = next;
      u.uProgress.value = 0;
    }
    this.index = i;
    this.autoTimer = 0;
  }

  update(dt, t, camera) {
    const u = this.material.uniforms;
    u.uTime.value = t;
    if (u.uProgress.value < 1) u.uProgress.value = Math.min(1, u.uProgress.value + dt * 1.5);
    if (this.auto) {
      this.autoTimer += dt;
      // Con video, se deja ver la vuelta completa antes de pasar al siguiente.
      const v = this.videos?.get(this.index);
      const hold = v && v.ready && v.el.duration ? v.el.duration : 6;
      if (this.autoTimer > hold) this.show(this.index + 1);
    }
    const near = !camera || camera.position.distanceTo(this.mesh.position) < 55;
    this._playVideos(near);
    u.uVidA.value = u.tA.value?.isVideoTexture ? 1 : 0;
    u.uVidB.value = u.tB.value?.isVideoTexture ? 1 : 0;
  }
}

function hexA(hex, a) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
