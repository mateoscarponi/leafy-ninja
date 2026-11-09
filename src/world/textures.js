import * as THREE from 'three';

export const FONT_DISPLAY = '"Unbounded Variable", "Arial Black", system-ui, sans-serif';
export const FONT_BODY = '"Inter Variable", system-ui, sans-serif';
export const FONT_MONO = '"JetBrains Mono Variable", ui-monospace, monospace';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTexture(canvas, { srgb = true, mipmaps = true, anisotropy = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = mipmaps;
  t.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.anisotropy = anisotropy;
  return t;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Gradiente radial blanco → transparente (halos, partículas, charcos de luz).
let _glow = null;
export function glowTexture() {
  if (_glow) return _glow;
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  _glow = canvasTexture(c, { srgb: false });
  return _glow;
}

// Sombra difusa para debajo del personaje.
export function blobTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return canvasTexture(c, { srgb: false });
}

// Ruido fBm repetible (tileable), para las nubes y el vapor.
export function noiseTexture(size = 256, seed = 7) {
  let a = seed;
  const rand = () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
  const periods = [4, 8, 16, 32, 64];
  const grids = periods.map((p) => {
    const g = new Float32Array(p * p);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return g;
  });
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.5;
      let tot = 0;
      for (let o = 0; o < periods.length; o++) {
        const p = periods[o];
        const fx = (x / size) * p;
        const fy = (y / size) * p;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = fx - x0;
        const ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const x1 = (x0 + 1) % p;
        const y1 = (y0 + 1) % p;
        const g = grids[o];
        const A = g[y0 * p + x0];
        const B = g[y0 * p + x1];
        const C = g[y1 * p + x0];
        const D = g[y1 * p + x1];
        v += amp * (A + (B - A) * sx + (C - A) * sy + (A - B - C + D) * sx * sy);
        tot += amp;
        amp *= 0.5;
      }
      const i = (y * size + x) * 4;
      const n = Math.round((v / tot) * 255);
      data[i] = data[i + 1] = data[i + 2] = n;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Cartel luminoso: letras claras con halo y sombra oscura para que se lean
// sobre el cielo del atardecer (el bloom hace el resto).
export function neonTexture(text, color, { width = 1024, height = 256, shadow = '#2C1D14' } = {}) {
  const c = makeCanvas(width, height);
  const ctx = c.getContext('2d');
  let size = Math.floor(height * 0.56);
  ctx.font = `700 ${size}px ${FONT_DISPLAY}`;
  while (ctx.measureText(text).width > width * 0.88 && size > 20) {
    size -= 4;
    ctx.font = `700 ${size}px ${FONT_DISPLAY}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const x = width / 2;
  const y = height / 2 + size * 0.04;
  ctx.lineJoin = 'round';
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 26;
  ctx.fillStyle = shadow;
  ctx.fillText(text, x, y + 4);
  ctx.shadowColor = color;
  for (const blur of [40, 20]) {
    ctx.shadowBlur = blur;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(4, size * 0.06);
    ctx.strokeText(text, x, y);
  }
  ctx.shadowBlur = 4;
  ctx.fillStyle = '#FFF6E2';
  ctx.fillText(text, x, y);
  return canvasTexture(c);
}

// Tabla de cartel (señalética de madera con texto).
export function signTexture(text, { bg = '#F3E9D7', fg = '#2C211A', accent = '#DBAB52', arrow = '' } = {}) {
  const w = 512;
  const h = 160;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, w, h, 28);
  ctx.fill();
  ctx.fillStyle = accent;
  roundRect(ctx, 14, h - 26, w - 28, 10, 5);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = `700 64px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(arrow ? `${text}  ${arrow}` : text, w / 2, h / 2 - 6);
  return canvasTexture(c);
}

// Leyenda pintada en el piso (por ejemplo "MOVE" o "JUMP ×3").
export function floorLabelTexture(text, color = '#ffffff') {
  const w = 512;
  const h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.font = `700 64px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.fillText(text, w / 2, h / 2);
  return canvasTexture(c);
}

// ── Hojas de roble ───────────────────────────────────────────────────────────

// Silueta lobulada de una hoja en un cuadrado de lado `size`, con la punta
// hacia arriba. Es la idea de las hojas de Built by Oak en versión liviana: acá
// se ven chicas, así que alcanza con silueta y nervaduras.
function leafOutline(size, random) {
  const center = size / 2;
  const tipY = size * 0.05;
  const baseY = size * 0.84;
  const length = baseY - tipY;
  const halfWidth = size * 0.31;
  const lobes = 4;
  const atY = (t) => baseY - length * t;
  const envelope = (t) => Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, Math.max(0, t)), 0.92)), 0.72);
  const veins = [];
  const side = (s) => {
    const pts = [[center + s * size * 0.016, baseY]];
    for (let i = 0; i < lobes; i++) {
      const at = 0.15 + (i / (lobes - 1)) * 0.6 + (random() - 0.5) * 0.035;
      const width = halfWidth * envelope(at) * (1.05 + (random() - 0.5) * 0.22);
      const sinus = halfWidth * envelope(at) * (0.36 + random() * 0.13);
      const tip = at + 0.05;
      pts.push([center + s * sinus, atY(at - 0.085)]);
      pts.push([center + s * width * 0.82, atY(at - 0.04)]);
      pts.push([center + s * width, atY(tip)]);
      pts.push([center + s * width * 0.78, atY(tip + 0.042)]);
      veins.push({ fromY: atY(at - 0.1), x: center + s * width * 0.9, y: atY(tip) });
    }
    pts.push([center + s * halfWidth * 0.3, atY(0.855)]);
    pts.push([center + s * halfWidth * 0.4, atY(0.93)]);
    return pts;
  };
  const right = side(1);
  const left = side(-1).reverse();
  return { outline: [...right, [center, tipY], ...left], veins, center, baseY, tipY };
}

function traceLeaf(ctx, outline) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(outline[outline.length - 1], outline[0]);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < outline.length; i++) {
    const next = outline[(i + 1) % outline.length];
    const end = mid(outline[i], next);
    ctx.quadraticCurveTo(outline[i][0], outline[i][1], end[0], end[1]);
  }
  ctx.closePath();
}

// Silueta plana de hoja (para emblemas: bandera, cartel, etc.).
export function drawLeafIcon(ctx, x, y, size, color, seed = 3) {
  let a = seed * 1231 + 7;
  const random = () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
  const { outline, center, baseY, tipY } = leafOutline(size, random);
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.fillStyle = color;
  traceLeaf(ctx, outline);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = size * 0.026;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(center, baseY);
  ctx.lineTo(center, tipY + size * 0.12);
  ctx.stroke();
  ctx.restore();
}

// Atlas 2×2 de hojas en gris claro: el color lo pone cada instancia.
export function leafAtlas(seed = 5) {
  let a = seed * 9973 + 11;
  const random = () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
  const tile = 256;
  const c = makeCanvas(tile * 2, tile * 2);
  const ctx = c.getContext('2d');
  for (let iy = 0; iy < 2; iy++) {
    for (let ix = 0; ix < 2; ix++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ix * tile, iy * tile, tile, tile);
      ctx.clip();
      ctx.translate(ix * tile, iy * tile);
      const { outline, veins, center, baseY, tipY } = leafOutline(tile, random);
      // Pecíolo.
      ctx.strokeStyle = '#9a9a9a';
      ctx.lineCap = 'round';
      ctx.lineWidth = tile * 0.03;
      ctx.beginPath();
      ctx.moveTo(center, baseY - tile * 0.02);
      ctx.lineTo(center - tile * 0.012, tile * 0.985);
      ctx.stroke();
      // Lámina.
      traceLeaf(ctx, outline);
      ctx.fillStyle = '#e4e4e4';
      ctx.fill();
      ctx.globalCompositeOperation = 'source-atop';
      // Volumen a los lados de la nervadura y manchas.
      const shade = ctx.createLinearGradient(center - tile * 0.3, 0, center + tile * 0.3, 0);
      shade.addColorStop(0, 'rgba(255,255,255,.24)');
      shade.addColorStop(0.47, 'rgba(0,0,0,.2)');
      shade.addColorStop(0.53, 'rgba(0,0,0,.2)');
      shade.addColorStop(1, 'rgba(255,255,255,.24)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, tile, tile);
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = random() > 0.5 ? `rgba(255,255,255,${0.04 + random() * 0.08})` : `rgba(0,0,0,${0.04 + random() * 0.1})`;
        ctx.beginPath();
        ctx.ellipse(random() * tile, random() * tile, 2 + random() * 8, 1 + random() * 5, random() * 6.28, 0, 6.2832);
        ctx.fill();
      }
      // Nervaduras.
      ctx.lineCap = 'round';
      for (const v of veins) {
        for (const [off, col, w] of [[2, 'rgba(0,0,0,.26)', 3.4], [0, 'rgba(255,255,255,.6)', 2.2]]) {
          ctx.strokeStyle = col;
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.moveTo(center, v.fromY + off);
          ctx.quadraticCurveTo((center + v.x) / 2, (v.fromY + v.y) / 2 + off, v.x, v.y + off);
          ctx.stroke();
        }
      }
      for (const [off, col, w] of [[2, 'rgba(0,0,0,.3)', 6], [0, 'rgba(255,255,255,.8)', 3.6]]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(center + off, baseY);
        ctx.lineTo(center + off, tipY + tile * 0.02);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  return canvasTexture(c, { anisotropy: 2 });
}

// Bandera de una zona: tela con guarda y hoja de roble.
export function flagTexture(bg, fg) {
  const w = 256;
  const h = 164;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.globalAlpha = 1;
  drawLeafIcon(ctx, w / 2, h / 2, 128, fg, 8);
  return canvasTexture(c, { anisotropy: 4 });
}

// Cartel de pizarra o madera con una o más líneas de texto.
export function boardTexture(lines, { w = 512, h = 256, bg = '#2C211A', fg = '#FBF7EC', accent = '#DBAB52', size = 58 } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, w, h, 26);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  roundRect(ctx, 14, 14, w - 28, h - 28, 18);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const gap = size * 1.22;
  lines.forEach((text, i) => {
    ctx.fillStyle = i === 0 ? fg : accent;
    let s = size;
    ctx.font = `700 ${s}px ${FONT_DISPLAY}`;
    while (ctx.measureText(text).width > w * 0.84 && s > 18) {
      s -= 2;
      ctx.font = `700 ${s}px ${FONT_DISPLAY}`;
    }
    ctx.fillText(text, w / 2, h / 2 + (i - (lines.length - 1) / 2) * gap);
  });
  return canvasTexture(c, { anisotropy: 4 });
}
