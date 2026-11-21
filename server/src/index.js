import { DurableObject } from 'cloudflare:workers';

// ─────────────────────────────────────────────────────────────────────────────
//  MULTIJUGADOR — un Worker que manda cada conexión a una sala (Durable Object).
//  La sala no simula nada: cada navegador calcula su propio personaje y la sala
//  reenvía su estado a los demás. Así el servidor es barato y entra en el plan
//  gratis de Cloudflare.
//
//  Protocolo (JSON):
//    cliente → sala   { t:'s', ...estado }           ~15 por segundo
//    sala → cliente   { t:'hi', id, name, color, peers:[{id,name,color,s}] }
//                     { t:'j', id, name, color }      alguien entró
//                     { t:'l', id }                   alguien salió
//                     { t:'s', id, ...estado }        estado de otro jugador
//                     { t:'n', id, name }             alguien cambió de apodo
//                     { t:'full' }                    sala llena
//    cliente → sala   { t:'n', name }                 cambiar mi apodo (si está
//                                                     ocupado vuelve el actual)
//    cliente → sala   { t:'m', op, n, i }             música: 'start' | 'next' |
//                                                     'prev' | 'end' (terminó i)
//    sala → cliente   { t:'m', i, el }                tema i, que empezó hace el ms
//                     (también va en 'hi' como music): todos oyen lo mismo
// ─────────────────────────────────────────────────────────────────────────────

const MAX_PLAYERS = 30;
const MAX_MSG = 600; // bytes; un estado normal ocupa ~150
const MIN_GAP = 40; // ms entre estados de un mismo jugador (máx. 25 por segundo)

const ANIMALS = ['Zorro', 'Búho', 'Ciervo', 'Mapache', 'Ardilla', 'Liebre', 'Tejón', 'Gato', 'Lobo', 'Oso', 'Nutria', 'Erizo'];
const TONES = ['Ámbar', 'Cobre', 'Miel', 'Musgo', 'Ceniza', 'Canela', 'Arce', 'Roble', 'Brasa', 'Trigo', 'Niebla', 'Bruma'];
// Colores de bufanda: se distinguen bien entre sí y del naranja del jugador local.
const COLORS = ['#3F8FD2', '#5DB36A', '#C8508C', '#8A64D6', '#2FB5A8', '#E0C03A', '#D9534A', '#6C7BE0', '#9BC23F', '#E07FB0'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([a-z0-9-]{1,32})$/);
    if (!match) return new Response('mateo.dev multiplayer', { status: 200 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const room = env.ROOMS.get(env.ROOMS.idFromName(match[1]));
    return room.fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.last = new Map(); // id → último estado (solo memoria; se rehace solo)
  }

  async fetch() {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const sockets = this.ctx.getWebSockets();
    this.ctx.acceptWebSocket(server);

    if (sockets.length >= MAX_PLAYERS) {
      server.send(JSON.stringify({ t: 'full' }));
      server.close(4000, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }

    const used = new Set(sockets.map((ws) => ws.deserializeAttachment()?.color));
    const names = this._names();
    let name = `${pick(ANIMALS)} ${pick(TONES)}`;
    for (let k = 0; k < 40 && names.has(name.toLowerCase()); k++) name = `${pick(ANIMALS)} ${pick(TONES)}`;
    const me = {
      id: crypto.randomUUID().slice(0, 8),
      name,
      color: COLORS.find((c) => !used.has(c)) || pick(COLORS),
    };
    server.serializeAttachment({ ...me, at: 0 });

    const peers = sockets.map((ws) => {
      const p = ws.deserializeAttachment();
      return { id: p.id, name: p.name, color: p.color, s: this.last.get(p.id) || null };
    });
    const music = await this._music();
    server.send(JSON.stringify({ t: 'hi', ...me, peers, music: music ? { i: music.i, el: Date.now() - music.at } : null }));
    this._broadcast(server, { t: 'j', ...me });
    return new Response(null, { status: 101, webSocket: client });
  }

  // Apodos en uso (en minúsculas), sin contar al que pregunta.
  _names(except) {
    const out = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const p = ws.deserializeAttachment();
      if (p && !p.gone && p.name) out.add(p.name.toLowerCase());
    }
    return out;
  }

  // Tema que suena en la sala: { i, n, at }. Se guarda en el almacenamiento
  // del Durable Object para sobrevivir a la hibernación.
  async _music() {
    if (this.music === undefined) this.music = (await this.ctx.storage.get('music')) || null;
    return this.music;
  }

  async _setMusic(i, n) {
    this.music = { i, n, at: Date.now() };
    await this.ctx.storage.put('music', this.music);
    const text = JSON.stringify({ t: 'm', i, el: 0 });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.gone) continue;
      try {
        ws.send(text);
      } catch {
        /* conexión cerrándose */
      }
    }
  }

  async _musicOp(msg) {
    const n = Math.max(1, Math.min(500, msg.n | 0));
    const cur = await this._music();
    const valid = cur && cur.n === n && cur.i < n;
    if (msg.op === 'start') {
      if (!valid) await this._setMusic(Math.floor(Math.random() * n), n);
    } else if (msg.op === 'next' || msg.op === 'prev') {
      const base = valid ? cur.i : 0;
      await this._setMusic((base + (msg.op === 'next' ? 1 : n - 1)) % n, n);
    } else if (msg.op === 'end') {
      // Varios navegadores avisan que terminó el mismo tema: se avanza una vez.
      if (valid && msg.i === cur.i && Date.now() - cur.at > 5000) await this._setMusic((cur.i + 1) % n, n);
    }
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MSG) return;
    const me = ws.deserializeAttachment();
    if (!me) return;
    const now = Date.now();
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (msg?.t === 'm') {
      await this._musicOp(msg);
      return;
    }
    if (msg?.t === 'n') {
      const name = cleanName(msg.name);
      if (!name || now - (me.renamed || 0) < 1500) return;
      if (this._names(ws).has(name.toLowerCase())) {
        // Apodo ocupado: se le devuelve el que tenía.
        ws.send(JSON.stringify({ t: 'n', id: me.id, name: me.name, taken: name }));
        return;
      }
      me.name = name;
      me.renamed = now;
      ws.serializeAttachment(me);
      const out = { t: 'n', id: me.id, name };
      ws.send(JSON.stringify(out));
      this._broadcast(ws, out);
      return;
    }
    if (msg?.t !== 's') return;
    // Tope solo para los estados (los más frecuentes); apodo y música pasan siempre.
    if (now - (me.at || 0) < MIN_GAP) return;
    me.at = now;
    const state = clean(msg);
    if (!state) return;
    this.last.set(me.id, state);
    ws.serializeAttachment(me);
    this._broadcast(ws, { t: 's', id: me.id, ...state });
  }

  webSocketClose(ws) {
    this._leave(ws);
  }

  webSocketError(ws) {
    this._leave(ws);
  }

  _leave(ws) {
    const me = ws.deserializeAttachment();
    if (!me || me.gone) return;
    ws.serializeAttachment({ ...me, gone: true });
    this.last.delete(me.id);
    this._broadcast(ws, { t: 'l', id: me.id });
  }

  _broadcast(from, msg) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === from) continue;
      if (ws.deserializeAttachment()?.gone) continue;
      try {
        ws.send(text);
      } catch {
        /* conexión cerrándose */
      }
    }
  }
}

// Apodos: 2 a 16 caracteres visibles, sin saltos ni caracteres de control.
function cleanName(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  const chars = [...s];
  if (chars.length < 2) return null;
  return chars.slice(0, 16).join('');
}

// Solo se reenvían campos conocidos, con números finitos y acotados.
function clean(m) {
  const num = (v, lim = 1e4) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < lim ? Math.round(v * 1000) / 1000 : 0);
  if (!Array.isArray(m.p) || m.p.length !== 3) return null;
  return {
    p: m.p.map((v) => num(v)),
    v: Array.isArray(m.v) ? m.v.slice(0, 3).map((v) => num(v, 200)) : [0, 0, 0],
    y: num(m.y, 100),
    pi: num(m.pi, 4),
    ro: num(m.ro, 4),
    g: !!m.g,
    a: num(m.a, 1e3),
    m: ['play', 'sit', 'present'].includes(m.m) ? m.m : 'play',
    e: Math.max(0, Math.min(63, m.e | 0)),
    l: Math.max(0, Math.min(99, Math.round(num(m.l, 100)))),
    h: !!m.h,
  };
}
