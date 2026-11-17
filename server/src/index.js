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
//    cliente → sala   { t:'n', name }                 cambiar mi apodo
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
    const me = {
      id: crypto.randomUUID().slice(0, 8),
      name: `${pick(ANIMALS)} ${pick(TONES)}`,
      color: COLORS.find((c) => !used.has(c)) || pick(COLORS),
    };
    server.serializeAttachment({ ...me, at: 0 });

    const peers = sockets.map((ws) => {
      const p = ws.deserializeAttachment();
      return { id: p.id, name: p.name, color: p.color, s: this.last.get(p.id) || null };
    });
    server.send(JSON.stringify({ t: 'hi', ...me, peers }));
    this._broadcast(server, { t: 'j', ...me });
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MSG) return;
    const me = ws.deserializeAttachment();
    if (!me) return;
    const now = Date.now();
    if (now - (me.at || 0) < MIN_GAP) return;
    me.at = now;
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (msg?.t === 'n') {
      const name = cleanName(msg.name);
      if (!name || now - (me.renamed || 0) < 1500) return;
      me.name = name;
      me.renamed = now;
      ws.serializeAttachment(me);
      const out = { t: 'n', id: me.id, name };
      ws.send(JSON.stringify(out));
      this._broadcast(ws, out);
      return;
    }
    if (msg?.t !== 's') return;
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
