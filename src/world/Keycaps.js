import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCanvas, canvasTexture, roundRect, FONT_DISPLAY } from './textures.js';

// Teclas gigantes del tutorial: se hunden y brillan cuando apretás la tecla real.
export const KEYS = [
  { id: 'up', codes: ['ArrowUp', 'KeyW'], glyph: 'up', letter: 'W', x: -3.3, z: -4.72, lift: 0.46 },
  { id: 'left', codes: ['ArrowLeft', 'KeyA'], glyph: 'left', letter: 'A', x: -4.36, z: -3.62 },
  { id: 'down', codes: ['ArrowDown', 'KeyS'], glyph: 'down', letter: 'S', x: -3.3, z: -3.62 },
  { id: 'right', codes: ['ArrowRight', 'KeyD'], glyph: 'right', letter: 'D', x: -2.24, z: -3.62 },
  { id: 'space', codes: ['Space'], glyph: 'space', letter: '', x: 2.9, z: -3.62, w: 3.0 },
];
export const KEY_SIZE = { w: 0.94, h: 0.62, d: 0.94 };

function labelTexture(key, palette) {
  const w = key.glyph === 'space' ? 768 : 256;
  const h = 176;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = palette.botDark;
  ctx.strokeStyle = palette.botDark;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const cx = w / 2;
  const cy = h / 2;
  if (key.glyph === 'space') {
    ctx.font = `700 64px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SPACE', cx, cy + 4);
  } else {
    const rot = { up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 }[key.glyph];
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -46);
    ctx.lineTo(38, 6);
    ctx.lineTo(13, 6);
    ctx.lineTo(13, 44);
    ctx.lineTo(-13, 44);
    ctx.lineTo(-13, 6);
    ctx.lineTo(-38, 6);
    ctx.closePath();
    ctx.lineWidth = 8;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.globalAlpha = 0.55;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(key.letter, w - 18, h - 10);
  }
  return canvasTexture(c);
}

export class Keycaps {
  constructor(scene, input, palette, audio) {
    this.group = new THREE.Group();
    this.group.name = 'keycaps';
    scene.add(this.group);
    this.audio = audio;
    this.items = [];

    for (const key of KEYS) {
      const w = key.w || KEY_SIZE.w;
      const geo = new RoundedBoxGeometry(w, KEY_SIZE.h, KEY_SIZE.d, 3, 0.14);
      const mat = new THREE.MeshStandardMaterial({ color: palette.botShell, roughness: 0.45, emissive: palette.accent, emissiveIntensity: 0, envMapIntensity: 0.8 });
      const cap = new THREE.Mesh(geo, mat);
      cap.castShadow = true;
      cap.receiveShadow = true;
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.86, KEY_SIZE.h * 0.8),
        new THREE.MeshBasicMaterial({ map: labelTexture(key, palette), transparent: true, depthWrite: false }),
      );
      label.position.set(0, 0, KEY_SIZE.d / 2 + 0.006);
      cap.add(label);
      const holder = new THREE.Group();
      holder.position.set(key.x, KEY_SIZE.h / 2 + (key.lift || 0), key.z);
      holder.add(cap);
      this.group.add(holder);
      this.items.push({ key, cap, mat, pressed: false, depth: 0, glow: 0, vel: 0 });
    }

    input.on('press', (code) => this._set(code, true));
    input.on('release', (code) => this._set(code, false));
  }

  _set(code, down) {
    for (const it of this.items) {
      if (!it.key.codes.includes(code)) continue;
      if (down && !it.pressed) {
        it.vel = -3.2;
        this.audio?.key();
      }
      it.pressed = down;
    }
  }

  update(dt) {
    for (const it of this.items) {
      const target = it.pressed ? -0.16 : 0;
      // Resorte con un poco de rebote.
      it.vel += ((target - it.depth) * 520 - it.vel * 24) * dt;
      it.depth += it.vel * dt;
      it.cap.position.y = it.depth;
      it.glow += ((it.pressed ? 1 : 0) - it.glow) * Math.min(1, dt * 14);
      it.mat.emissiveIntensity = it.glow * 0.7;
    }
  }
}
