// Leafy Ninja — servidor en Cloudflare.
// El Worker sirve la build estática (dist/) y abre /room/<nombre>, que conecta
// a cada visitante con una sala compartida (el Durable Object de server/).
import server, { Room } from '../server/src/index.js';

export { Room };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/room/')) return server.fetch(request, { ...env, ROOMS: env.ROOM }, ctx);
    return env.ASSETS.fetch(request);
  },
};
