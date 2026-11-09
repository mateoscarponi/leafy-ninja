import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BotFace } from './BotFace.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// "Bit", el robot mini. Todo el modelo es geometría primitiva y toda la
// animación es procedural, así que no hay archivos que descargar.
// Para cambiar de personaje alcanza con otra clase que exponga la misma API:
//   root (Object3D en los pies), update(dt, t, state), express(), startWave()
export class Bot {
  constructor(palette) {
    const p = palette;
    this.root = new THREE.Group();
    this.root.name = 'bot';
    this.squash = new THREE.Group();
    this.root.add(this.squash);
    this.lean = new THREE.Group();
    this.squash.add(this.lean);
    this.body = new THREE.Group();
    this.body.position.y = 0.6;
    this.lean.add(this.body);

    const shell = new THREE.MeshStandardMaterial({ color: p.botShell, roughness: 0.3, metalness: 0, envMapIntensity: 1.15 });
    const accent = new THREE.MeshStandardMaterial({ color: p.botAccent, roughness: 0.36, emissive: p.botAccent, emissiveIntensity: 0.14, envMapIntensity: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: p.botDark, roughness: 0.5, envMapIntensity: 0.9 });
    this.face = new BotFace(p);
    const faceMat = new THREE.MeshBasicMaterial({ map: this.face.texture, color: new THREE.Color(1.55, 1.55, 1.55) });
    const glowAmber = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.botAntenna).multiplyScalar(2.6) });
    const glowMint = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.botEye).multiplyScalar(2.2) });
    this.flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.botAntenna).multiplyScalar(3), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });

    const add = (parent, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.fromArray(pos);
      m.rotation.set(rot[0], rot[1], rot[2]);
      m.castShadow = shadow;
      parent.add(m);
      return m;
    };

    // Torso.
    const torso = add(this.body, new THREE.CapsuleGeometry(0.25, 0.12, 6, 20), shell, [0, -0.13, 0]);
    torso.scale.set(1, 1, 0.92);
    add(this.body, new THREE.TorusGeometry(0.252, 0.03, 8, 40), accent, [0, -0.17, 0], [Math.PI / 2, 0, 0]);
    add(this.body, new THREE.CircleGeometry(0.038, 16), glowMint, [0, -0.02, 0.233], [0, 0, 0], false);

    // Cabeza (pantalla).
    this.head = new THREE.Group();
    this.head.position.y = 0.39;
    this.body.add(this.head);
    add(this.head, new RoundedBoxGeometry(0.78, 0.58, 0.6, 4, 0.2), shell);
    add(this.head, new RoundedBoxGeometry(0.62, 0.43, 0.08, 3, 0.1), dark, [0, -0.01, 0.27]);
    add(this.head, new THREE.PlaneGeometry(0.56, 0.373), faceMat, [0, -0.01, 0.3125], [0, 0, 0], false);
    for (const s of [-1, 1]) add(this.head, new THREE.CylinderGeometry(0.08, 0.08, 0.08, 20), accent, [s * 0.41, 0, 0], [0, 0, Math.PI / 2]);

    // Antena con resorte.
    this.antenna = new THREE.Group();
    this.antenna.position.y = 0.28;
    this.head.add(this.antenna);
    add(this.antenna, new THREE.CylinderGeometry(0.016, 0.022, 0.2, 6), dark, [0, 0.1, 0]);
    add(this.antenna, new THREE.SphereGeometry(0.062, 16, 12), glowAmber, [0, 0.22, 0], [0, 0, 0], false);

    // Brazos (side 1 = izquierda del robot = +X).
    this.arms = [1, -1].map((s) => {
      const g = new THREE.Group();
      g.position.set(s * 0.29, 0.03, 0);
      this.body.add(g);
      add(g, new THREE.CapsuleGeometry(0.055, 0.12, 4, 10), dark, [0, -0.12, 0]);
      add(g, new THREE.SphereGeometry(0.078, 14, 10), shell, [0, -0.25, 0]);
      g.userData.side = s;
      return g;
    });

    // Pies.
    this.feet = [1, -1].map((s) => {
      const g = new THREE.Group();
      g.position.set(s * 0.13, -0.47, 0.02);
      this.body.add(g);
      add(g, new RoundedBoxGeometry(0.2, 0.13, 0.28, 2, 0.06), dark, [0, -0.065, 0.02]);
      g.userData.side = s;
      return g;
    });

    // Jetpack (se enciende en el doble salto).
    this.pack = new THREE.Group();
    this.pack.position.set(0, -0.06, -0.25);
    this.body.add(this.pack);
    add(this.pack, new RoundedBoxGeometry(0.3, 0.32, 0.14, 2, 0.05), accent);
    this.flames = [-1, 1].map((s) => {
      add(this.pack, new THREE.CylinderGeometry(0.045, 0.06, 0.08, 10), dark, [s * 0.08, -0.19, 0]);
      const f = add(this.pack, new THREE.ConeGeometry(0.05, 0.26, 10), this.flameMat, [s * 0.08, -0.36, 0], [Math.PI, 0, 0], false);
      f.scale.setScalar(0.001);
      return f;
    });

    // Estado de animación.
    this.phase = 0;
    this.sq = 1;
    this.sqVel = 0;
    this.flipT = -1;
    this.flame = 0;
    this.antOff = new THREE.Vector2();
    this.antVel = new THREE.Vector2();
    this._prevPos = null;
    this._prevVel = new THREE.Vector3();
    this._vel = new THREE.Vector3();
    this._yawPrev = 0;
    this.waveT = 0;
    this.wave = 0;
    this.exprT = 0;
    this.exprOverride = null;
    this.pose = { bodyY: 0.6, leanX: 0, leanZ: 0, armX: [0, 0], armZ: [0.1, -0.1], footZ: [0, 0], footY: [0, 0], footX: [0, 0], headX: 0, headY: 0 };
  }

  // Expresión temporal (por ejemplo "love" al juntar una estrella).
  express(expr, seconds = 1) {
    this.exprOverride = expr;
    this.exprT = seconds;
  }

  startWave(seconds = 2.4) {
    this.waveT = seconds;
  }

  // Llamar al teletransportar para que la antena no "latigue".
  snap() {
    this._prevPos = null;
    this.antOff.set(0, 0);
    this.antVel.set(0, 0);
  }

  // s: { speed, maxSpeed, grounded, vy, airTime, yaw, mode, lookX, events }
  update(dt, t, s) {
    if (dt <= 0) return;
    const ev = s.events || {};
    const pose = this.pose;

    // Velocidad/aceleración del root para la antena.
    const pos = this.root.position;
    if (this._prevPos) {
      this._vel.copy(pos).sub(this._prevPos).divideScalar(dt);
    } else {
      this._prevPos = new THREE.Vector3();
      this._vel.set(0, 0, 0);
      this._prevVel.set(0, 0, 0);
    }
    const ax = (this._vel.x - this._prevVel.x) / dt;
    const az = (this._vel.z - this._prevVel.z) / dt;
    this._prevPos.copy(pos);
    this._prevVel.copy(this._vel);

    // Rebotes de squash & stretch.
    if (ev.jump) {
      this.sq = 1.22;
      this.sqVel = 0;
    }
    if (ev.double) {
      this.flipT = 0;
      this.flame = 1;
      this.sq = 1.12;
      this.express('squint', 0.55);
    }
    if (ev.bounce) {
      this.sq = 1.32;
      this.express('happy', 0.9);
    }
    if (ev.land) {
      const k = Math.min(1, ev.land / 20);
      this.sq = 0.9 - 0.24 * k;
      this.sqVel = 0;
    }
    this.sqVel += ((1 - this.sq) * 260 - this.sqVel * 12) * dt;
    this.sq += this.sqVel * dt;
    const sq = clamp(this.sq, 0.55, 1.5);
    const inv = 1 / Math.sqrt(sq);
    this.squash.scale.set(inv, sq, inv);

    // Voltereta del doble salto.
    if (this.flipT >= 0) {
      this.flipT += dt / 0.44;
      const k = Math.min(1, this.flipT);
      this.body.rotation.x = easeOutCubic(k) * Math.PI * 2;
      if (k >= 1) {
        this.flipT = -1;
        this.body.rotation.x = 0;
      }
    }

    // Fuego del jetpack.
    this.flame = Math.max(0, this.flame - dt * 2.6);
    for (const f of this.flames) {
      const k = this.flame > 0 ? this.flame * (0.8 + Math.random() * 0.4) : 0.001;
      f.scale.set(k, k * (1 + Math.random() * 0.4), k);
    }

    // Saludo.
    if (this.waveT > 0) this.waveT -= dt;
    this.wave = damp(this.wave, this.waveT > 0 ? 1 : 0, 8, dt);

    // ── Poses objetivo ──
    const speed = s.speed || 0;
    const maxSpeed = s.maxSpeed || 7;
    const step = clamp(speed / 5, 0, 1);
    if (s.grounded && speed > 0.2) this.phase += dt * (3 + speed * 1.35);
    const ph = this.phase;
    const T = {
      bodyY: 0.6,
      leanX: 0,
      armX: [0, 0],
      armZ: [0.12, -0.12],
      footZ: [0, 0],
      footY: [0, 0],
      footX: [0, 0],
      headX: 0,
      headY: 0,
    };

    if (s.mode === 'sit') {
      T.bodyY = 0.38;
      T.footX = [-1.3, -1.3];
      T.footZ = [0.2, 0.2];
      T.footY = [0.17, 0.17];
      T.armX = [-0.35, -0.35];
      T.armZ = [0.3, -0.3];
      T.bodyY += Math.sin(t * 2) * 0.01;
      T.headX = 0.05 + Math.sin(t * 0.7) * 0.04;
      T.headY = Math.sin(t * 0.45) * 0.18;
    } else if (!s.grounded) {
      const rising = s.vy > 0;
      const flail = rising ? 0 : Math.sin(t * 18) * 0.16;
      T.armZ = rising ? [1.05, -1.05] : [2.25 + flail, -2.25 + flail];
      T.armX = rising ? [-0.35, -0.35] : [0.1, 0.1];
      T.footY = rising ? [0.08, 0.08] : [0.0, 0.02];
      T.footX = rising ? [-0.45, -0.45] : [0.35, 0.25];
      T.footZ = [0.05, -0.04];
      T.leanX = rising ? 0.12 : -0.05;
      T.headX = rising ? -0.12 : 0.12;
    } else {
      const sw = Math.sin(ph);
      const cw = Math.cos(ph);
      T.footZ = [sw * 0.15 * step, -sw * 0.15 * step];
      T.footY = [Math.max(0, cw) * 0.09 * step, Math.max(0, -cw) * 0.09 * step];
      T.footX = [-sw * 0.5 * step, sw * 0.5 * step];
      T.armX = [-sw * 0.95 * step, sw * 0.95 * step];
      T.armZ = [0.12 + 0.1 * step, -0.12 - 0.1 * step];
      T.bodyY = 0.6 + Math.abs(Math.sin(ph)) * 0.055 * step + (1 - step) * Math.sin(t * 2.2) * 0.012;
      T.leanX = 0.22 * clamp(speed / maxSpeed, 0, 1.3);
      T.headX = -T.leanX * 0.4 + Math.sin(ph * 2) * 0.03 * step;
      if (step < 0.1) {
        T.armZ = [0.1 + Math.sin(t * 2.2) * 0.03, -0.1 - Math.sin(t * 2.2) * 0.03];
        T.headY = Math.sin(t * 0.6) * 0.1;
      }
      if (s.mode === 'present') {
        // Señala la pantalla (que queda a su izquierda, +X) con el brazo izquierdo.
        T.armZ[0] = 1.75 + Math.sin(t * 2.4) * 0.08;
        T.armX[0] = -0.35;
        T.headY = 0.3;
      }
    }

    // Saludo con la mano derecha.
    if (this.wave > 0.01) {
      T.armZ[1] = T.armZ[1] * (1 - this.wave) + (-2.65 + Math.sin(t * 11) * 0.38) * this.wave;
      T.armX[1] = T.armX[1] * (1 - this.wave);
    }

    // Suavizado de la pose.
    const k = 16;
    pose.bodyY = damp(pose.bodyY, T.bodyY, k, dt);
    pose.leanX = damp(pose.leanX, T.leanX, 8, dt);
    pose.headX = damp(pose.headX, T.headX, 10, dt);
    pose.headY = damp(pose.headY, T.headY, 6, dt);
    for (let i = 0; i < 2; i++) {
      pose.armX[i] = damp(pose.armX[i], T.armX[i], k, dt);
      pose.armZ[i] = damp(pose.armZ[i], T.armZ[i], k, dt);
      pose.footZ[i] = damp(pose.footZ[i], T.footZ[i], k + 4, dt);
      pose.footY[i] = damp(pose.footY[i], T.footY[i], k + 4, dt);
      pose.footX[i] = damp(pose.footX[i], T.footX[i], k + 4, dt);
    }

    this.body.position.y = pose.bodyY;
    this.lean.rotation.x = pose.leanX;
    const yawRate = wrapAngle((s.yaw ?? 0) - this._yawPrev) / dt;
    this._yawPrev = s.yaw ?? 0;
    this.lean.rotation.z = damp(this.lean.rotation.z, clamp(-yawRate * 0.05, -0.3, 0.3) * (s.grounded ? 1 : 0.4), 10, dt);
    this.head.rotation.x = pose.headX;
    this.head.rotation.y = pose.headY;
    this.arms.forEach((a, i) => {
      a.rotation.x = pose.armX[i];
      a.rotation.z = pose.armZ[i];
    });
    this.feet.forEach((f, i) => {
      f.position.z = 0.02 + pose.footZ[i];
      f.position.y = -0.47 + pose.footY[i] + (0.6 - pose.bodyY) * (s.mode === 'sit' ? 0 : 1);
      f.rotation.x = pose.footX[i];
    });

    // Antena: resorte que reacciona a la aceleración (en espacio local).
    const yaw = s.yaw ?? 0;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const lx = ax * c - az * sn;
    const lz = ax * sn + az * c;
    this.antVel.x += (-this.antOff.x * 140 - this.antVel.x * 7 - clamp(lx, -60, 60) * 0.02) * dt;
    this.antVel.y += (-this.antOff.y * 140 - this.antVel.y * 7 - clamp(lz, -60, 60) * 0.02) * dt;
    this.antOff.x += this.antVel.x * dt;
    this.antOff.y += this.antVel.y * dt;
    this.antenna.rotation.z = clamp(-this.antOff.x, -0.7, 0.7);
    this.antenna.rotation.x = clamp(-this.antOff.y + (ev.jump ? 0 : 0), -0.7, 0.7) + Math.sin(t * 3) * 0.03;

    // Expresión.
    let expr = 'neutral';
    if (this.exprT > 0) {
      this.exprT -= dt;
      expr = this.exprOverride;
    } else if (s.mode === 'sit') expr = this.wave > 0.4 ? 'wink' : 'happy';
    else if (s.mode === 'present') expr = this.wave > 0.4 ? 'wink' : 'happy';
    else if (this.wave > 0.3) expr = 'happy';
    else if (!s.grounded && s.vy < -8 && s.airTime > 0.75) expr = 'surprised';
    else if (speed > maxSpeed * 1.15) expr = 'focus';
    this.face.expr = expr;
    this.face.lookX = damp(this.face.lookX, clamp(s.lookX || 0, -1, 1), 8, dt);
    this.face.lookY = damp(this.face.lookY, s.grounded ? 0 : clamp(-s.vy * 0.06, -1, 1), 8, dt);
    this.face.update(dt);
  }
}
