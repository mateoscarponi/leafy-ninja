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
    this._releaseStick?.();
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

  // Controles táctiles: joystick flotante a la izquierda y botón de salto a la
  // derecha. El joystick descansa en la esquina; al apoyar el dedo en cualquier
  // punto de la zona de abajo a la izquierda, el aro aparece debajo del dedo y
  // ese punto pasa a ser el centro (neutro). Al soltar, vuelve a la esquina.
  bindTouch(root) {
    const zone = document.querySelector('.joy-zone');
    const stick = root.querySelector('.joystick');
    const knob = root.querySelector('.joystick-knob');
    const jump = root.querySelector('.touch-jump');
    const max = 46;
    let pid = null;
    let cx = 0;
    let cy = 0;
    // Mueve el aro respecto de su lugar de reposo (0, 0 = vuelve a la esquina).
    const place = (x, y) => {
      stick.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
    };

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

    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pid !== null) return; // un solo dedo maneja el joystick
      pid = e.pointerId;
      try {
        zone.setPointerCapture(pid);
      } catch {
        /* sin captura igual se sigue el dedo desde window */
      }
      // El neutro es exactamente donde apoyó el dedo: tocar no mueve al
      // personaje, recién arrastrar.
      cx = e.clientX;
      cy = e.clientY;
      // Centro de reposo según el layout (offsetLeft/Top ignoran el transform,
      // así da bien aunque el aro todavía esté volviendo a la esquina).
      const p = stick.offsetParent?.getBoundingClientRect() || { left: 0, top: 0 };
      const restX = p.left + stick.offsetLeft + stick.offsetWidth / 2;
      const restY = p.top + stick.offsetTop + stick.offsetHeight / 2;
      stick.classList.add('active');
      place(cx - restX, cy - restY);
      this.touch.active = true;
      set(cx, cy);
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
    // Soltar: el aro vuelve a la esquina (con transición CSS) y el personaje frena.
    const release = () => {
      pid = null;
      this.touch.active = false;
      this.touch.x = this.touch.y = 0;
      knob.style.transform = '';
      stick.classList.remove('active');
      place(0, 0);
    };
    const end = (e) => {
      if (e.pointerId === pid) release();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    // Pausa, cambio de pestaña, etc.: reset() también suelta el joystick.
    this._releaseStick = () => pid !== null && release();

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
