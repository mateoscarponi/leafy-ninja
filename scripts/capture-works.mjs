// Saca la captura del inicio (home) de cada proyecto para la pantalla grande
// de la isla Works. Una vista de escritorio en 16:9, igual que la pantalla.
// Uso: node scripts/capture-works.mjs   (necesita Google Chrome instalado)
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = new URL('../public/works/', import.meta.url);
const WIDTH = 1600;
const HEIGHT = 900;
const SCALE = 1.2; // 1920 × 1080: nítida aunque la cámara se acerque.

const SITES = [
  { name: 'built-by-oak', url: 'https://www.builtbyoak.com/', settle: 6000 },
  { name: 'pampa-rentals', url: 'https://pamparentals.com/', settle: 3000 },
  { name: 'meridian-medical', url: 'https://meridianmedical.vercel.app/', settle: 3000 },
];
const only = process.argv[2];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9355;
const profile = await mkdtemp(path.join(tmpdir(), 'works-chrome-'));
const child = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 60 && !target; i++) {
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
const events = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  } else if (m.method && events.has(m.method)) {
    events.get(m.method)(m.params);
    events.delete(m.method);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => { const n = id++; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const once = (method) => new Promise((res) => events.set(method, res));

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE, mobile: false });
await mkdir(OUT, { recursive: true });
for (const site of SITES) {
  if (only && site.name !== only) continue;
  const loaded = once('Page.loadEventFired');
  await send('Page.navigate', { url: site.url });
  await loaded;
  await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true });
  await wait(site.settle);
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  await writeFile(new URL(`${site.name}.jpg`, OUT), Buffer.from(data, 'base64'));
  console.log(`${site.name}.jpg  ${(Buffer.from(data, 'base64').length / 1024).toFixed(0)} KB`);
}
ws.close();
child.kill();
await wait(400);
await rm(profile, { recursive: true, force: true }).catch(() => {});
