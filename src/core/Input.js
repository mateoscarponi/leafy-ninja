import { Emitter } from './emitter.js';

const MOVE_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
};
const SCROLL_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const isTyping = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// Teclado + joystick táctil. Expone un vector de movimiento normalizado y
// eventos "press"/"release" con el código de tecla.
export class Input extends Emitter {
  constructor() {
    super();
    this.down = new Set();
    this.jumpHeld = false;
    this.capture = true; // si es false, las flechas vuelven a scrollear (paneles)
    this.touch = { x: 0, y: 0, active: false };
    this._move = { x: 0, z: 0 };

    window.addEventListener('keydown', (e) => this._onKeyDown(e), { passive: false });
    window.addEventListener('keyup', (e) => this._onKeyUp(e), { passive: false });
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => document.hidden && this.reset());
  }

  _onKeyDown(e) {
    if (isTyping(e.target)) return;
    if (e.code === 'Space' || (this.capture && SCROLL_KEYS.has(e.code))) e.preventDefault();
    if (e.repeat) return;
    this.down.add(e.code);
    if (e.code === 'Space') this.jumpHeld = true;
    this.emit('press', e.code, e);
  }

  _onKeyUp(e) {
    if (isTyping(e.target)) return;
    if (e.code === 'Space') e.preventDefault();
    this.down.delete(e.code);
    if (e.code === 'Space') this.jumpHeld = false;
    this.emit('release', e.code, e);
  }

  reset() {
    for (const code of this.down) this.emit('release', code);
    this.down.clear();
    this.jumpHeld = false;
    this.touch.x = this.touch.y = 0;
    this.touch.active = false;
  }

  isDown(...codes) {
    return codes.some((c) => this.down.has(c));
  }

  get sprint() {
    return this.isDown('ShiftLeft', 'ShiftRight');
  }

  // Vector de movimiento en espacio "pantalla": x a la derecha, z hacia abajo (hacia la cámara).
  get move() {
    const m = this._move;
    if (this.touch.active) {
      m.x = this.touch.x;
      m.z = this.touch.y;
      return m;
    }
    let x = 0;
    let z = 0;
    if (this.isDown(...MOVE_KEYS.left)) x -= 1;
    if (this.isDown(...MOVE_KEYS.right)) x += 1;
    if (this.isDown(...MOVE_KEYS.up)) z -= 1;
    if (this.isDown(...MOVE_KEYS.down)) z += 1;
    const len = Math.hypot(x, z);
    m.x = len ? x / len : 0;
    m.z = len ? z / len : 0;
    return m;
  }

  // Controles táctiles: joystick a la izquierda y botón de salto a la derecha.
  bindTouch(root) {
    const stick = root.querySelector('.joystick');
    const knob = root.querySelector('.joystick-knob');
    const jump = root.querySelector('.touch-jump');
    const max = 46;
    let pid = null;
    let cx = 0;
    let cy = 0;

    const set = (clientX, clientY) => {
      let dx = clientX - cx;
      let dy = clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > max) {
        dx = (dx / len) * max;
        dy = (dy / len) * max;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // Zona muerta en el centro y carrera completa desde el 85 % del aro:
      // con el dedo en el borde o más afuera, el personaje corre.
      const raw = len / max;
      const mag = raw < 0.15 ? 0 : Math.min(1, (raw - 0.15) / 0.7);
      // Dirección con el vector ya recortado al aro (dividir por el largo
      // original achicaba el valor cuanto más lejos iba el dedo).
      const n = len > 0 ? 1 / Math.min(len, max) : 0;
      this.touch.x = dx * n * mag;
      this.touch.y = dy * n * mag;
    };

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pid = e.pointerId;
      try {
        stick.setPointerCapture(pid);
      } catch {
        /* sin captura igual se sigue el dedo desde window */
      }
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      this.touch.active = true;
      set(e.clientX, e.clientY);
      this.emit('touchmove');
    });
    // El dedo se sigue en toda la pantalla: si sale del aro, el joystick queda
    // a fondo en esa dirección (antes dejaba de recibir el movimiento y el
    // personaje pasaba a caminar).
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId === pid) set(e.clientX, e.clientY);
      },
      { passive: true },
    );
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      this.touch.active = false;
      this.touch.x = this.touch.y = 0;
      knob.style.transform = '';
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);

    jump.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.jumpHeld = true;
      this.emit('press', 'Space', e);
    });
    const jumpEnd = () => {
      if (!this.jumpHeld) return;
      this.jumpHeld = false;
      this.emit('release', 'Space');
    };
    jump.addEventListener('pointerup', jumpEnd);
    jump.addEventListener('pointercancel', jumpEnd);
    jump.addEventListener('pointerleave', jumpEnd);
  }
}
