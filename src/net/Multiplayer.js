import * as THREE from 'three';
import { Ninja } from '../player/Ninja.js';
import { PHYS } from '../player/Controller.js';

// ─────────────────────────────────────────────────────────────────────────────
//  MULTIJUGADOR (cliente) — muestra a los demás jugadores en tiempo real.
//  Cada navegador simula su propio personaje y manda su estado ~15 veces por
//  segundo; los demás se dibujan con un pequeño retraso (INTERP) e interpolados,
//  para que se muevan suave aunque los mensajes lleguen a saltos.
//
//  Servidor: server/ (Cloudflare). Dirección: VITE_MP_URL, o en desarrollo
//  ws://<este host>:8787/room/main. Sin dirección, el juego sigue solo.
// ─────────────────────────────────────────────────────────────────────────────

const SEND_HZ = 15;
const INTERP = 0.12; // s de retraso al dibujar a los demás
const BUFFER = 0.6; // s de estados guardados por jugador
const STALE = 4; // s sin noticias → se oculta
const EV = { jump: 1, double: 2, triple: 4, bounce: 8, land: 16 };

const NICK_KEY = 'mateo.nick';

export function savedNick() {
  try {
    return localStorage.getItem(NICK_KEY) || '';
  } catch {
    return '';
  }
}

export function multiplayerUrl() {
  const q = new URLSearchParams(location.search);
  if (q.has('solo')) return null;
  const env = import.meta.env.VITE_MP_URL;
  if (env) return env;
  if (import.meta.env.DEV) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8787/room/${q.get('room') || 'main'}`;
  // En producción, la sala vive en el mismo Worker que sirve el juego.
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/room/${q.get('room') || 'main'}`;
}

export function nameTag(name) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 30px "Inter Variable", system-ui, sans-serif';
  const w = Math.min(244, g.measureText(name).width + 28);
  const x = (256 - w) / 2;
  g.fillStyle = 'rgba(32, 22, 15, 0.72)';
  g.beginPath();
  g.roundRect(x, 10, w, 44, 22);
  g.fill();
  g.fillStyle = '#FFF3E2';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(name, 128, 33, w - 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(1.2, 0.3, 1);
  sprite.position.y = 1.45;
  sprite.renderOrder = 10;
  return sprite;
}

function shade(hex, k) {
  return '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
}

class Remote {
  constructor(scene, palette, { id, name, color }) {
    this.id = id;
    this.name = name;
    this.color = color;
    // Mismo ninja, con bufanda y faja de su color.
    const p = { ...palette, ninjaScarf: color, ninjaScarfTip: shade(color, 1.25), ninjaGold: shade(color, 0.85) };
    this.hero = new Ninja(p);
    this.hero.root.rotation.order = 'YXZ';
    this.tag = nameTag(name);
    this.hero.root.add(this.tag);
    this.hero.root.visible = false;
    scene.add(this.hero.root);
    this.buf = []; // { t, s }
    this.seen = -1e9;
    this.pending = 0; // eventos por aplicar
    this.feet = new THREE.Vector3();
    this.yaw = 0;
    this.state = { speed: 0, maxSpeed: PHYS.speed, grounded: true, vy: 0, airTime: 0, yaw: 0, mode: 'play', lookX: 0, events: {} };
    this.placed = false;
  }

  rename(name) {
    this.name = name;
    this.hero.root.remove(this.tag);
    this.tag.material.map.dispose();
    this.tag.material.dispose();
    this.tag = nameTag(name);
    this.hero.root.add(this.tag);
  }

  push(t, s) {
    this.buf.push({ t, s });
    this.seen = t;
    this.pending |= s.e;
    while (this.buf.length > 2 && this.buf[1].t < t - BUFFER) this.buf.shift();
  }

  update(dt, t, now) {
    const root = this.hero.root;
    const last = this.buf[this.buf.length - 1];
    const live = last && now - this.seen < STALE && !last.s.h;
    root.visible = !!live;
    if (!live) return;

    // Busca los dos estados alrededor de (ahora − INTERP) e interpola.
    const at = now - INTERP;
    let a = this.buf[0];
    let b = last;
    for (let i = 0; i < this.buf.length - 1; i++) {
      if (this.buf[i].t <= at && this.buf[i + 1].t >= at) {
        a = this.buf[i];
        b = this.buf[i + 1];
        break;
      }
    }
    const span = b.t - a.t;
    const k = span > 1e-4 ? THREE.MathUtils.clamp((at - a.t) / span, 0, 1.25) : 1;
    const pa = a.s.p;
    const pb = b.s.p;
    const tx = pa[0] + (pb[0] - pa[0]) * k;
    const ty = pa[1] + (pb[1] - pa[1]) * k;
    const tz = pa[2] + (pb[2] - pa[2]) * k;
    let dy = b.s.y - a.s.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const yaw = a.s.y + dy * Math.min(k, 1);

    // Saltos grandes (respawn, viaje cortado): aparece directo, sin deslizarse.
    if (!this.placed || this.feet.distanceToSquared(new THREE.Vector3(tx, ty, tz)) > 36) {
      this.feet.set(tx, ty, tz);
      this.placed = true;
      this.hero.snap();
    } else this.feet.set(tx, ty, tz);
    this.yaw = yaw;

    const s = b.s;
    root.position.copy(this.feet);
    root.rotation.set(s.m === 'sit' ? s.pi : 0, yaw, s.m === 'sit' ? s.ro : 0);
    const st = this.state;
    st.speed = Math.hypot(s.v[0], s.v[2]);
    st.grounded = s.g;
    st.vy = s.v[1];
    st.airTime = s.a;
    st.yaw = yaw;
    st.mode = s.m;
    const e = this.pending;
    this.pending = 0;
    st.events = { jump: !!(e & EV.jump), double: !!(e & EV.double), triple: !!(e & EV.triple), bounce: !!(e & EV.bounce), land: e & EV.land ? 12 : 0 };
    this.hero.update(dt, t, st);
  }

  dispose(scene) {
    scene.remove(this.hero.root);
    this.hero.root.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) {
        o.material.map?.dispose?.();
        o.material.dispose?.();
      }
    });
  }
}

export class Multiplayer {
  constructor({ scene, palette, url, hero }) {
    this.hero = hero; // personaje local: lleva su propio cartel con el nombre
    this.tag = null;
    this.onMe = null; // ({ name, color }) => void
    this.scene = scene;
    this.palette = palette;
    this.url = url;
    this.remotes = new Map();
    this.ws = null;
    this.me = null;
    this.retry = 1;
    this.sendAcc = 0;
    this.events = 0;
    this.status = 'off';
    this.onChange = null; // (count) => void
    this.onTaken = null; // (apodo pedido) => void
    this.onMusic = null; // ({ i, el } | null) => void: tema de la sala
    this.onBoard = null; // ([{ name, ms } | null]) => void: récords por zona
    this.onRecord = null; // ({ z, name, ms }) => void: alguien hizo un récord
    this.onRunResult = null; // ({ z, ms, rank, ok }) => void: mi corrida
  }

  get online() {
    return !!this.me && this.ws?.readyState === 1;
  }

  // Cronómetro: avisa a la sala ('rs' arranqué, 'rp'/'ru' pausa, 'rx' cancelé,
  // 'rf' llegué). La sala mide por su lado y guarda los récords.
  run(t, z, ms) {
    if (!this.online) return false;
    this.ws.send(JSON.stringify({ t, z, ms }));
    return true;
  }

  // Música compartida: 'start' | 'next' | 'prev' | 'end'. Devuelve false sin sala.
  music(op, n, i) {
    if (!this.online) return false;
    this.ws.send(JSON.stringify({ t: 'm', op, n, i }));
    return true;
  }

  get count() {
    let n = 0;
    for (const r of this.remotes.values()) if (r.hero.root.visible) n++;
    return n;
  }

  connect() {
    if (!this.url || this.ws) return;
    this.status = 'connecting';
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch {
      return this._later();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.status = 'online';
      this.retry = 1;
    };
    ws.onmessage = (ev) => this._message(ev.data);
    ws.onclose = () => {
      this.ws = null;
      this.me = null;
      for (const r of this.remotes.values()) r.dispose(this.scene);
      this.remotes.clear();
      this.onChange?.(0);
      this.onMusic?.(null);
      if (this.status !== 'full') this._later();
    };
    ws.onerror = () => {};
  }

  _later() {
    this.status = 'retry';
    const wait = Math.min(30, this.retry) * 1000;
    this.retry *= 2;
    setTimeout(() => this.connect(), wait);
  }

  _message(data) {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    const now = performance.now() / 1000;
    if (m.t === 'hi') {
      this.me = { id: m.id, name: m.name, color: m.color };
      this._myTag();
      this.onMusic?.(m.music || { i: null });
      if (Array.isArray(m.board)) this.onBoard?.(m.board);
      const nick = savedNick();
      if (nick && nick !== m.name) this.ws.send(JSON.stringify({ t: 'n', name: nick }));
      for (const p of m.peers) {
        const r = this._add(p);
        if (p.s) r.push(now, p.s);
      }
    } else if (m.t === 'j') this._add(m);
    else if (m.t === 'l') {
      this.remotes.get(m.id)?.dispose(this.scene);
      this.remotes.delete(m.id);
      this.onChange?.(this.count);
    } else if (m.t === 's') {
      const r = this.remotes.get(m.id);
      if (r) r.push(now, m);
    } else if (m.t === 'n') {
      if (this.me && m.id === this.me.id) {
        if (m.taken) this.onTaken?.(m.taken);
        this.me.name = m.name;
        this._myTag();
      } else this.remotes.get(m.id)?.rename(m.name);
    } else if (m.t === 'm') this.onMusic?.(m);
    else if (m.t === 'rr') this.onRunResult?.(m);
    else if (m.t === 'rec') {
      if (Array.isArray(m.board)) this.onBoard?.(m.board);
      this.onRecord?.(m);
    } else if (m.t === 'full') this.status = 'full';
  }

  _myTag() {
    if (!this.hero) return;
    if (this.tag) {
      this.hero.root.remove(this.tag);
      this.tag.material.map.dispose();
      this.tag.material.dispose();
    }
    this.tag = nameTag(this.me.name);
    this.hero.root.add(this.tag);
    this.onMe?.(this.me);
  }

  // Guarda el apodo y se lo avisa a la sala. Devuelve false si no es válido.
  setNick(raw) {
    const name = [...String(raw).replace(/\s+/g, ' ').trim()].slice(0, 16).join('');
    if ([...name].length < 2) return false;
    try {
      localStorage.setItem(NICK_KEY, name);
    } catch {
      /* noop */
    }
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'n', name }));
    return true;
  }

  _add(p) {
    let r = this.remotes.get(p.id);
    if (!r) {
      r = new Remote(this.scene, this.palette, p);
      this.remotes.set(p.id, r);
    }
    return r;
  }

  // Junta los eventos del cuadro (saltos, aterrizajes) hasta el próximo envío.
  noteEvents(ev) {
    if (ev.jump) this.events |= EV.jump;
    if (ev.double) this.events |= EV.double;
    if (ev.triple) this.events |= EV.triple;
    if (ev.bounce) this.events |= EV.bounce;
    if (ev.land) this.events |= EV.land;
  }

  // s: { feet, velocity, yaw, pitch, roll, grounded, airTime, mode, level, hidden }
  update(dt, t, s) {
    const now = performance.now() / 1000;
    let before = 0;
    for (const r of this.remotes.values()) {
      if (r.hero.root.visible) before++;
      r.update(dt, t, now);
    }
    const after = this.count;
    if (after !== before) this.onChange?.(after);

    if (this.tag) this.tag.visible = !s.hidden;
    if (!this.ws || this.ws.readyState !== 1 || !this.me) return;
    this.sendAcc += dt;
    if (this.sendAcc < 1 / SEND_HZ) return;
    this.sendAcc = 0;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    this.ws.send(
      JSON.stringify({
        t: 's',
        p: [r3(s.feet.x), r3(s.feet.y), r3(s.feet.z)],
        v: [r3(s.velocity.x), r3(s.velocity.y), r3(s.velocity.z)],
        y: r3(s.yaw),
        pi: r3(s.pitch || 0),
        ro: r3(s.roll || 0),
        g: s.grounded,
        a: r3(Math.min(s.airTime, 99)),
        m: s.mode,
        e: this.events,
        l: s.level | 0,
        h: !!s.hidden,
      }),
    );
    this.events = 0;
  }

  // Colisión suave: si el jugador local se mete dentro de otro, lo corre de a
  // poco hacia afuera. Nadie empuja a nadie fuera de una plataforma.
  separate(position, dt) {
    const R = PHYS.radius * 2 * 0.9;
    for (const r of this.remotes.values()) {
      if (!r.hero.root.visible || r.state.mode !== 'play') continue;
      const f = r.feet;
      const dy = position.y - PHYS.radius - f.y;
      if (Math.abs(dy) > 1.0) continue;
      let dx = position.x - f.x;
      let dz = position.z - f.z;
      const d = Math.hypot(dx, dz);
      if (d >= R) continue;
      if (d < 1e-3) {
        dx = Math.cos(this.retry + f.x);
        dz = Math.sin(this.retry + f.z);
      } else {
        dx /= d;
        dz /= d;
      }
      const push = Math.min(R - d, 6 * dt);
      position.x += dx * push;
      position.z += dz * push;
    }
  }
}
