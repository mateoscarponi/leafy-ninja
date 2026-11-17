import * as THREE from 'three';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Giro automático: velocidad máxima (rad/s) con el personaje corriendo de costado.
const AUTO_RATE = 0.4;
const AUTO_AIR = 0.12; // en el aire casi no gira
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const _dir = new THREE.Vector3();
const _ray = new THREE.Ray();
const _follow = new THREE.Vector3();
const _look = new THREE.Vector3();

// Cámara en tercera persona: sigue al personaje con suavizado (más lento en
// vertical para que los saltos no sacudan), se orbita arrastrando, hace zoom
// con la rueda, evita atravesar paredes y hace transiciones a "tomas" fijas.
// Además gira solo, muy despacio, hacia atrás del personaje: el que nunca arrastra
// la cámara igual la ve acompañar el recorrido.
export class CameraRig {
  constructor(camera, dom, bvh) {
    this.camera = camera;
    this.bvh = bvh;
    this.azimuth = 0;
    this.elevation = 0.42;
    this.distance = 10;
    this._az = this.azimuth;
    this._el = this.elevation;
    this._dist = this.distance;
    this._colDist = this.distance;
    this.focus = new THREE.Vector3();
    this.shot = null;
    this.blend = 0;
    this.blendSpeed = 0.75;
    this.enabled = true;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.lookUp = 0.8; // mira un poco por encima del personaje: se ve más mundo adelante
    this.sharp = 0; // 0..1: seguimiento más pegado (viaje en nube, que va rápido)
    this._time = 0;
    this._dragging = false;
    this._lastManual = -10;
    this._autoRate = 0;
    this._motion = { x: 0, z: 0, speed: 0, grounded: true, active: false };
    this._leadX = 0;
    this._leadZ = 0;
    this._shakeT = 0;
    this._shakeDur = 1;
    this._shakeAmp = 0;

    this._shotPos = new THREE.Vector3();
    this._shotTarget = new THREE.Vector3();
    this._initialized = false;
    this._bindPointer(dom);
  }

  _bindPointer(dom) {
    let id = null;
    let lx = 0;
    let ly = 0;
    dom.addEventListener('pointerdown', (e) => {
      if (id !== null || !this.enabled || this.shot) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      id = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      dom.setPointerCapture(id);
      dom.classList.add('dragging');
      this._dragging = true;
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      this.azimuth -= dx * 0.0055;
      this._lastManual = this._time;
      this.elevation = THREE.MathUtils.clamp(this.elevation + dy * 0.004, 0.12, 1.05);
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      dom.classList.remove('dragging');
      this._dragging = false;
      this._lastManual = this._time;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled || this.shot) return;
        e.preventDefault();
        this.distance = THREE.MathUtils.clamp(this.distance * Math.exp(e.deltaY * 0.001), 6, 16);
      },
      { passive: false },
    );
  }

  setShot(shot) {
    this.shot = shot;
    if (shot) {
      this._shotPos.copy(shot.position);
      this._shotTarget.copy(shot.target);
    }
  }

  clearShot() {
    this.shot = null;
  }

  // Coloca la cámara en una toma sin transición (para la intro).
  jumpToShot(shot) {
    this.setShot(shot);
    this.blend = 1;
  }

  // Movimiento del personaje, para el giro automático y el leve adelanto.
  setMotion(velocity, grounded, active) {
    const m = this._motion;
    m.x = velocity.x;
    m.z = velocity.z;
    m.speed = Math.hypot(velocity.x, velocity.z);
    m.grounded = grounded;
    m.active = active;
  }

  shake(amount = 0.2, duration = 0.45) {
    if (this.reducedMotion) return;
    this._shakeAmp = amount;
    this._shakeDur = duration;
    this._shakeT = duration;
  }

  // Coloca el foco de golpe (después de teletransportar al personaje).
  snap(feet) {
    this.focus.set(feet.x, feet.y + 1.05, feet.z);
    this._leadX = 0;
    this._leadZ = 0;
    this._autoRate = 0;
  }

  _autoFollow(dt) {
    const m = this._motion;
    let target = 0;
    if (m.active && !this.shot && !this._dragging && !this.reducedMotion && m.speed > 0.5) {
      // Después de arrastrar a mano, la cámara respeta esa elección un rato.
      const gate = smooth(1.4, 3.0, this._time - this._lastManual);
      const speedK = clamp((m.speed - 1.5) / 5, 0, 1);
      // sin(delta) vale 0 si ya está detrás y también si corre hacia la cámara,
      // así nunca da media vuelta de golpe.
      const delta = wrapAngle(Math.atan2(m.x, m.z) + Math.PI - this.azimuth);
      target = Math.sin(delta) * AUTO_RATE * speedK * gate * (m.grounded ? 1 : AUTO_AIR);
    }
    this._autoRate = damp(this._autoRate, target, 3.2, dt);
    this.azimuth += this._autoRate * dt;
  }

  update(dt, feet) {
    this._time += dt;
    this._autoFollow(dt);
    const desiredY = feet.y + 1.05;
    if (!this._initialized) {
      this.focus.set(feet.x, desiredY, feet.z);
      this._initialized = true;
    }
    // Leve adelanto hacia donde corre: la cámara acompaña sin marear.
    const lead = this._motion.active && !this.reducedMotion ? 0.05 : 0;
    this._leadX = damp(this._leadX, this._motion.x * lead, 2.5, dt);
    this._leadZ = damp(this._leadZ, this._motion.z * lead, 2.5, dt);
    const sharp = this.sharp * 40;
    this.focus.x = damp(this.focus.x, feet.x + this._leadX, 9 + sharp, dt);
    this.focus.z = damp(this.focus.z, feet.z + this._leadZ, 9 + sharp, dt);
    // En vertical sigue más lento, salvo que el personaje se aleje mucho.
    const dy = desiredY - this.focus.y;
    this.focus.y = damp(this.focus.y, desiredY, (Math.abs(dy) > 3.5 ? 10 : 4.5) + sharp, dt);

    this._az = damp(this._az, this.azimuth, 12, dt);
    this._el = damp(this._el, this.elevation, 12, dt);
    this._dist = damp(this._dist, this.distance, 8, dt);

    const ce = Math.cos(this._el);
    _dir.set(Math.sin(this._az) * ce, Math.sin(this._el), Math.cos(this._az) * ce);

    // Evitar paredes: rayo del foco hacia la cámara.
    let allowed = this._dist;
    _ray.origin.copy(this.focus);
    _ray.direction.copy(_dir);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, this._dist + 0.4);
    if (hit) allowed = Math.max(1.6, hit.distance - 0.4);
    this._colDist = allowed < this._colDist ? allowed : damp(this._colDist, allowed, 3, dt);
    _follow.copy(this.focus).addScaledVector(_dir, this._colDist);

    // Mezcla con la toma fija (Works / About / intro).
    const target = this.shot ? 1 : 0;
    const speed = this.reducedMotion ? 2.5 : this.blendSpeed;
    this.blend = target > this.blend ? Math.min(1, this.blend + dt * speed) : Math.max(0, this.blend - dt * speed);
    const k = ease(this.blend);
    const cam = this.camera;
    if (k > 0) {
      const sway = this.reducedMotion ? 0 : 1;
      const t = performance.now() / 1000;
      _look.copy(this._shotTarget);
      cam.position.copy(this._shotPos);
      cam.position.x += Math.sin(t * 0.25) * 0.18 * sway;
      cam.position.y += Math.sin(t * 0.33) * 0.1 * sway;
      cam.position.lerpVectors(_follow, cam.position, k);
      _look.lerpVectors(this.focus, _look, k);
    } else {
      cam.position.copy(_follow);
      _look.copy(this.focus);
    }
    _look.y += this.lookUp * (1 - k);
    if (this._shakeT > 0) {
      this._shakeT = Math.max(0, this._shakeT - dt);
      const a = (this._shakeT / this._shakeDur) ** 2 * this._shakeAmp;
      const s = this._time;
      cam.position.x += Math.sin(s * 57) * a;
      cam.position.y += Math.cos(s * 71) * a * 0.8;
      cam.position.z += Math.sin(s * 43 + 1) * a * 0.6;
    }
    cam.lookAt(_look);
  }
}
