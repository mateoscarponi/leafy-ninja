// Leafy Ninja — servidor en Cloudflare.
// El Worker sirve la build estática (dist/) y abre /ws, que conecta a cada
// visitante con una sala compartida (un Durable Object). La sala solo reenvía
// la posición de cada ninja a los demás: no guarda nada ni corre física.
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 60;
const MAX_MSG = 256; // bytes: un estado ocupa ~80
const MIN_GAP = 50; // ms entre mensajes de un mismo jugador (tope ~20 Hz)

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const room = env.ROOM.get(env.ROOM.idFromName('world'));
      return room.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

// Números finitos y acotados: un cliente roto no puede mandar basura a los demás.
const num = (v, lim) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, Math.round(v * 100) / 100)) : 0);
const MODES = new Set(['explore', 'works', 'about', 'coffee']);

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.seq = 0;
    for (const ws of ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.id > this.seq) this.seq = a.id;
    }
  }

  async fetch() {
    const open = this.ctx.getWebSockets();
    if (open.length >= MAX_PLAYERS) return new Response('Room full', { status: 503 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const id = ++this.seq;
    server.serializeAttachment({ id, s: null, last: 0 });

    const peers = [];
    for (const ws of open) {
      const a = ws.deserializeAttachment();
      if (a && a.s) peers.push({ id: a.id, ...a.s });
    }
    server.send(JSON.stringify({ t: 'hello', id, peers, online: open.length + 1 }));
    this.broadcast({ t: 'online', online: open.length + 1 }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return;
    const a = ws.deserializeAttachment();
    if (!a) return;
    const now = Date.now();
    if (now - a.last < MIN_GAP) return;
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!m || m.t !== 's') return;
    const s = {
      x: num(m.x, 500),
      y: num(m.y, 500),
      z: num(m.z, 500),
      r: num(m.r, 10),
      v: num(m.v, 100),
      g: m.g ? 1 : 0,
      e: (m.e | 0) & 31,
      m: MODES.has(m.m) ? m.m : 'explore',
    };
    a.s = s;
    a.last = now;
    ws.serializeAttachment(a);
    this.broadcast({ t: 's', id: a.id, ...s }, ws);
  }

  webSocketClose(ws) {
    this.leave(ws);
  }

  webSocketError(ws) {
    this.leave(ws);
  }

  leave(ws) {
    const a = ws.deserializeAttachment();
    try {
      ws.close(1000, 'bye');
    } catch {
      /* ya cerrado */
    }
    if (!a) return;
    const online = this.ctx.getWebSockets().filter((w) => w !== ws).length;
    this.broadcast({ t: 'bye', id: a.id, online }, ws);
  }

  broadcast(msg, except) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(text);
      } catch {
        /* se va a cerrar solo */
      }
    }
  }
}
