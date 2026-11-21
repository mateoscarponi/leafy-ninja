import * as THREE from 'three';
import { Emitter } from '../core/emitter.js';
import { createCharacter } from '../player/characters.js';

// Multijugador en tiempo real: cada visitante ve a los demás ninjas moverse.
// Habla con la sala de Cloudflare en /ws (ver worker/index.js). Si no hay
// servidor (por ejemplo con `npm run dev`), el juego sigue igual, sin otros jugadores.

const SEND_HZ = 8; // mensajes por segundo mientras te movés
const HEARTBEAT = 4; // s: reenvía el estado aunque estés quieto (para los que llegan)
const MAX_VISIBLE = 24; // ninjas ajenos que se dibujan como máximo
const EV = { jump: 1, double: 2, triple: 4, land: 8, bounce: 16 };

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const dampAngle = (a, b, k, dt) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * (1 - Math.exp(-k * dt));

export class Multiplayer extends Emitter {
  constructor(scene, palette) {
    super();
    this.scene = scene;
    this.palette = palette;
    this.peers = new Map();
    this.online = 1;
    this.ws = null;
    this.id = null;
    this.tries = 0;
    this._sendT = 0;
    this._beatT = 0;
    this._evBits = 0;
    this._last = '';
    this._closed = false;
  }

  connect() {
    if (this._closed || typeof WebSocket === 'undefined') return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try {
      ws = new WebSocket(`${proto}//${location.host}/ws`);
    } catch {
      return this._retry();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this._last = '';
    };
    ws.onmessage = (e) => this._onMessage(e.data);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.id = null;
      for (const id of [...this.peers.keys()]) this._remove(id);
      this._setOnline(1);
      this._retry();
    };
    ws.onerror = () => {
      /* onclose se encarga */
    };
  }

  _retry() {
    this.tries++;
    // En desarrollo no hay servidor: no insistir para siempre.
    if (import.meta.env.DEV && this.tries > 2) return;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(this.tries, 5)) * (0.75 + Math.random() * 0.5);
    setTimeout(() => this.connect(), wait);
  }

  _onMessage(raw) {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === 'hello') {
      this.id = m.id;
      for (const p of m.peers || []) this._state(p);
      this._setOnline(m.online);
    } else if (m.t === 's') {
      if (m.id !== this.id) this._state(m);
    } else if (m.t === 'bye') {
      this._remove(m.id);
      this._setOnline(m.online);
    } else if (m.t === 'online') {
      this._setOnline(m.online);
    }
  }

  _setOnline(n) {
    const v = Math.max(1, n | 0);
    if (v === this.online) return;
    this.online = v;
    this.emit('online', v);
  }

  _state(s) {
    let p = this.peers.get(s.id);
    if (!p) {
      if (this.peers.size >= MAX_VISIBLE) return;
      const hero = createCharacter(this.palette, 'ninja');
      hero.root.position.set(s.x, s.y, s.z);
      hero.root.rotation.y = s.r;
      this.scene.add(hero.root);
      p = {
        hero,
        target: new THREE.Vector3(s.x, s.y, s.z),
        prev: new THREE.Vector3(s.x, s.y, s.z),
        yaw: s.r,
        speed: 0,
        state: { speed: 0, maxSpeed: 7.2, grounded: true, vy: 0, airTime: 0, yaw: 0, mode: 'play', lookX: 0, events: { jump: false, double: false, triple: false, land: 0, bounce: false } },
        ev: 0,
        seen: performance.now(),
      };
      this.peers.set(s.id, p);
      hero.snap();
    }
    p.target.set(s.x, s.y, s.z);
    p.yaw = s.r;
    p.state.vy = s.v;
    p.state.grounded = !!s.g;
    p.state.mode = s.m === 'works' ? 'present' : s.m === 'about' ? 'sit' : 'play';
    p.ev |= s.e | 0;
    // Un salto a otra sección (o una reaparición) se ve como teletransporte.
    if (p.hero.root.position.distanceToSquared(p.target) > 36) {
      p.hero.root.position.copy(p.target);
      p.hero.snap();
    }
    p.seen = performance.now();
  }

  _remove(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.scene.remove(p.hero.root);
    this.peers.delete(id);
  }

  // Llamar una vez por frame, después de mover al personaje propio.
  update(dt, t, me) {
    const ev = me.events;
    if (ev.jump) this._evBits |= EV.jump;
    if (ev.double) this._evBits |= EV.double;
    if (ev.triple) this._evBits |= EV.triple;
    if (ev.land) this._evBits |= EV.land;
    if (ev.bounce) this._evBits |= EV.bounce;
    this._send(dt, me);

    for (const p of this.peers.values()) {
      const root = p.hero.root;
      p.prev.copy(root.position);
      root.position.x = damp(root.position.x, p.target.x, 12, dt);
      root.position.z = damp(root.position.z, p.target.z, 12, dt);
      root.position.y = damp(root.position.y, p.target.y, 16, dt);
      root.rotation.y = dampAngle(root.rotation.y, p.yaw, 12, dt);
      const v = Math.hypot(root.position.x - p.prev.x, root.position.z - p.prev.z) / Math.max(dt, 1e-4);
      p.speed = damp(p.speed, v, 10, dt);
      const s = p.state;
      s.speed = p.speed;
      s.yaw = root.rotation.y;
      s.airTime = s.grounded ? 0 : s.airTime + dt;
      s.events.jump = !!(p.ev & EV.jump);
      s.events.double = !!(p.ev & EV.double);
      s.events.triple = !!(p.ev & EV.triple);
      s.events.land = p.ev & EV.land ? 6 : 0;
      s.events.bounce = !!(p.ev & EV.bounce);
      p.ev = 0;
      p.hero.update(dt, t, s);
    }
  }

  _send(dt, me) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1 || this.id === null) return;
    this._sendT -= dt;
    this._beatT -= dt;
    if (this._sendT > 0) return;
    const f = me.feet;
    const msg = {
      t: 's',
      x: Math.round(f.x * 100) / 100,
      y: Math.round(f.y * 100) / 100,
      z: Math.round(f.z * 100) / 100,
      r: Math.round(me.yaw * 100) / 100,
      v: Math.round(me.vy * 10) / 10,
      g: me.grounded ? 1 : 0,
      e: this._evBits,
      m: me.mode,
    };
    const key = `${msg.x},${msg.y},${msg.z},${msg.r},${msg.g},${msg.m}`;
    // Quieto y sin eventos: no gasta mensajes (salvo un latido cada tanto).
    if (key === this._last && !msg.e && this._beatT > 0) return;
    this._last = key;
    this._evBits = 0;
    this._sendT = 1 / SEND_HZ;
    this._beatT = HEARTBEAT;
    ws.send(JSON.stringify(msg));
  }
}
