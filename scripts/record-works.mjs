// Graba el inicio (home) de cada proyecto, animado tal cual se ve en el
// navegador, y arma un MP4 que se repite sin cortes para la pantalla de Works.
//
//  · Chrome sin interfaz, 1600 × 900 a escala 1.2 (1920 × 1080).
//  · El tiempo de la página es virtual: avanza exactamente 1/30 s por cuadro,
//    así las animaciones quedan suaves aunque grabar cada cuadro tarde más.
//  · El final se funde con el comienzo, así el loop no tiene salto.
//
// Uso: node scripts/record-works.mjs [built-by-oak|pampa-rentals|meridian-medical]
// Sale en public/works/<nombre>.mp4 (y la primera imagen en <nombre>.jpg).
import { writeFile, readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = new URL('../public/works/', import.meta.url);
const WIDTH = 1600;
const HEIGHT = 900;
const SCALE = 1.2;
const FPS = 30;

const SITES = [
  // search: entre qué segundos buscar el punto donde la animación se repite.
  // Las hojas caen al azar: ahí no hay repetición y se usa un fundido largo.
  // Las hojas cambian en cada cuadro: con calidad 28 pesa un tercio y casi no se nota.
  { name: 'built-by-oak', url: 'https://www.builtbyoak.com/', warm: 5, seconds: 12, fade: 2, qp: 28 },
  { name: 'pampa-rentals', url: 'https://pamparentals.com/', warm: 3, seconds: 12, fade: 1.5, search: [8, 20] },
  // La columna da una vuelta cada 19,6 s (rotation.x += delta * 0.32 en el sitio).
  { name: 'meridian-medical', url: 'https://meridianmedical.vercel.app/', warm: 6, seconds: 19.635, fade: 1.5 },
];
const only = process.argv[2];
// Menor = más calidad y más peso (H.264: 18 casi sin pérdida, 26 liviano).
const QP = +(process.env.QP ?? 23);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Corta con un error claro si Chrome no contesta, en vez de quedar colgado.
const limit = (p, ms, what) => Promise.race([p, wait(ms).then(() => { throw new Error(`Chrome no contestó: ${what}`); })]);

async function launch(port) {
  const profile = await mkdtemp(path.join(tmpdir(), 'works-rec-'));
  const child = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await wait(250);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  if (!target) throw new Error('Chrome no respondió');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let id = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method) for (const fn of listeners.get(m.method) ?? []) fn(m.params);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const n = id++; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
  const once = (method) => new Promise((res) => {
    const fn = (p) => { listeners.get(method).delete(fn); res(p); };
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(fn);
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const close = async () => { ws.close(); child.kill(); await wait(500); await rm(profile, { recursive: true, force: true }).catch(() => {}); };
  return { send, once, evaluate, close };
}

// Avanza el reloj virtual de la página y espera a que termine ese tramo.
// Si Chrome no avisa (pasa a veces mientras carga), sigue igual a los 4 s.
async function advance(c, ms) {
  const done = c.once('Emulation.virtualTimeBudgetExpired');
  await c.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: ms });
  const ok = await Promise.race([done.then(() => true), wait(4000).then(() => false)]);
  if (!ok) console.log('  (el reloj virtual no respondió, sigo)');
}

async function record(site) {
  const c = await launch(9370);
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE, mobile: false });
  // Desde el arranque, la página corre con tiempo virtual (en pausa).
  await c.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  await limit(c.send('Page.navigate', { url: site.url }), 20000, 'abrir la página');
  console.log(site.name, 'cargando…');
  // Deja cargar con tiempo virtual: red y scripts siguen, el reloj avanza a
  // pedido. (No se espera document.fonts.ready: con el reloj en pausa puede no
  // resolverse nunca; se mira el estado y se sigue avanzando.)
  for (let t = 0; t < site.warm * 1000; t += 250) await advance(c, 250);
  for (let k = 0; k < 40; k++) {
    const ok = await limit(c.evaluate("document.readyState === 'complete' && document.fonts.status === 'loaded'"), 5000, 'estado').catch(() => false);
    if (ok) break;
    await advance(c, 250);
  }
  await advance(c, 500);

  const total = Math.round(((site.search ? site.search[1] : site.seconds) + site.fade) * FPS + 3);
  const frames = [];
  const started = Date.now();
  for (let i = 0; i < total; i++) {
    await advance(c, 1000 / FPS);
    const { data } = await limit(c.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: false }), 30000, `captura ${i}`);
    frames.push(Buffer.from(data, 'base64'));
    if (i % 60 === 0) console.log(site.name, 'cuadro', i, '/', total);
  }
  console.log(site.name, total, 'cuadros en', ((Date.now() - started) / 1000).toFixed(0), 's');
  await c.close();
  return frames;
}

// Codifica en el navegador (VideoEncoder H.264 + mp4-muxer), con el fundido
// del final sobre el comienzo para que el loop sea continuo.
async function encode(site, frames) {
  const muxer = await readFile(new URL('../node_modules/mp4-muxer/build/mp4-muxer.mjs', import.meta.url));
  const loopFrames = Math.round(site.seconds * FPS);
  const fadeFrames = Math.round(site.fade * FPS);
  const page = `<!doctype html><script type="module">
import { Muxer, ArrayBufferTarget } from '/mp4-muxer.mjs';
const img = async (i) => createImageBitmap(await (await fetch('/f/' + i)).blob());
let report = null;
window.encode = async ({ loop, fade, search, count, width, height, fps, qp: QP }) => {
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width, height, frameRate: fps }, fastStart: 'in-memory' });
  let error = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { error = e; } });
  enc.configure({ codec: 'avc1.640033', width, height, framerate: fps, bitrateMode: 'quantizer', latencyMode: 'quality', avc: { format: 'avc' } });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Busca dónde la animación vuelve a verse como al principio (la patente,
  // la cinta, la columna giran en ciclos): cortar ahí deja un loop sin
  // fantasmas. Compara 3 cuadros seguidos en miniatura para que también
  // coincida la velocidad, no solo la pose.
  if (search) {
    const tw = 160, th = 90;
    const small = new OffscreenCanvas(tw, th).getContext('2d', { willReadFrequently: true });
    const thumbs = [];
    for (let i = 0; i < count; i++) {
      const b = await img(i);
      small.drawImage(b, 0, 0, tw, th);
      b.close();
      thumbs.push(small.getImageData(0, 0, tw, th).data.slice());
    }
    const d = (a, b) => { let s = 0; for (let k = 0; k < a.length; k += 4) s += Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]); return s / (a.length / 4); };
    let best = loop, bestScore = Infinity;
    for (let L = search[0]; L <= search[1] && L + 3 < count; L++) {
      const sc = d(thumbs[L], thumbs[0]) + d(thumbs[L + 1], thumbs[1]) + d(thumbs[L + 2], thumbs[2]);
      if (sc < bestScore) { bestScore = sc; best = L; }
    }
    // Con coincidencia casi exacta alcanza un fundido cortito.
    const step = d(thumbs[1], thumbs[0]) * 3;
    loop = best;
    if (bestScore < step * 1.5) fade = Math.min(fade, Math.round(fps * 0.25));
    report = { loop, seconds: +(loop / fps).toFixed(2), score: +bestScore.toFixed(2), step: +step.toFixed(2), fade };
  }
  // Cuadro i del loop: los primeros "fade" cuadros mezclan el final grabado
  // (i + loop) con el comienzo, así el último cuadro empalma con el primero.
  for (let i = 0; i < loop; i++) {
    const a = await img(i);
    ctx.globalAlpha = 1;
    ctx.drawImage(a, 0, 0, width, height);
    a.close();
    if (i < fade) {
      const b = await img(i + loop);
      ctx.globalAlpha = 1 - i / fade;
      ctx.drawImage(b, 0, 0, width, height);
      b.close();
    }
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    // Calidad pareja en todos los cuadros (sin el primero borroso del modo por bitrate).
    enc.encode(frame, { keyFrame: i % (fps * 2) === 0, avc: { quantizer: QP } });
    frame.close();
    while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
    if (error) throw error;
  }
  await enc.flush();
  muxer.finalize();
  await fetch('/out', { method: 'POST', body: muxer.target.buffer });
  return { bytes: muxer.target.buffer.byteLength, report };
};
</script>`;
  let resolveOut;
  const outDone = new Promise((r) => (resolveOut = r));
  const server = createServer(async (req, res) => {
    if (req.url === '/enc.html') return res.writeHead(200, { 'content-type': 'text/html' }), res.end(page);
    if (req.url === '/mp4-muxer.mjs') return res.writeHead(200, { 'content-type': 'text/javascript' }), res.end(muxer);
    if (req.url.startsWith('/f/')) {
      const f = frames[+req.url.slice(3)];
      return f ? (res.writeHead(200, { 'content-type': 'image/jpeg' }), res.end(f)) : (res.writeHead(404), res.end());
    }
    if (req.url === '/out' && req.method === 'POST') {
      const parts = [];
      for await (const ch of req) parts.push(ch);
      await writeFile(new URL(`${site.name}.mp4`, OUT), Buffer.concat(parts));
      res.end('ok');
      return resolveOut();
    }
    res.writeHead(404);
    res.end();
  }).listen(9401);
  const c = await launch(9371);
  await c.send('Page.enable');
  const loaded = c.once('Page.loadEventFired');
  await c.send('Page.navigate', { url: 'http://127.0.0.1:9401/enc.html' });
  await loaded;
  await wait(800);
  const { bytes, report } = await c.evaluate(`encode(${JSON.stringify({ loop: loopFrames, fade: fadeFrames, search: site.search ? site.search.map((sec) => Math.round(sec * FPS)) : null, count: frames.length, width: WIDTH * SCALE, height: HEIGHT * SCALE, fps: FPS, qp: site.qp ?? QP })})`);
  await outDone;
  server.close();
  await c.close();
  // Primer cuadro del loop como imagen fija (se ve mientras carga el video).
  await writeFile(new URL(`${site.name}.jpg`, OUT), frames[0]);
  console.log(`${site.name}.mp4  ${(bytes / 1e6).toFixed(2)} MB`, JSON.stringify(report ?? { seconds: site.seconds }));
}

await mkdir(OUT, { recursive: true });
for (const site of SITES) {
  if (only && site.name !== only) continue;
  const frames = await record(site);
  await encode(site, frames);
}
