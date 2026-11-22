import '@fontsource-variable/unbounded';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import * as THREE from 'three';
import { palette, applyCssVars } from './theme.js';
import { site, works, about, support, copy } from './content.js';
import { Engine } from './core/Engine.js';
import { Input } from './core/Input.js';
import { AudioEngine } from './core/AudioEngine.js';
import { Router } from './core/Router.js';
import { Collision } from './core/Collision.js';
import { World, LAYOUT } from './world/World.js';
import { Parkour } from './world/Parkour.js';
import { Sky } from './world/Sky.js';
import { Keycaps } from './world/Keycaps.js';
import { Zones } from './world/Zones.js';
import { WorksScreen } from './world/WorksScreen.js';
import { blobTexture } from './world/textures.js';
import { Particles } from './fx/Particles.js';
import { Leaves } from './fx/Leaves.js';
import { WindFX } from './fx/WindFX.js';
import { LanternsFX } from './fx/Lanterns.js';
import { Wisps } from './fx/Wisps.js';
import { VoxelText } from './fx/VoxelText.js';
import { createCharacter } from './player/characters.js';
import { Controller, PHYS } from './player/Controller.js';
import { CameraRig } from './player/CameraRig.js';
import { Quests } from './game/Quests.js';
import { CloudTravel } from './game/CloudTravel.js';
import { RunClock } from './core/RunClock.js';
import { blockZoom } from './core/NoZoom.js';
import { UI } from './ui/UI.js';
import { Multiplayer, multiplayerUrl } from './net/Multiplayer.js';

applyCssVars();
const isTouch = window.matchMedia('(pointer: coarse)').matches;
// También en iPad con teclado y trackpad (no cuenta como "táctil" pero se
// puede pellizcar igual).
if (isTouch || navigator.maxTouchPoints > 0) blockZoom();
const ui = new UI({ site, works, about, support, copy, isTouch });
ui.loaderProgress(0.08, copy.loading);

// Cede un frame para que el loader se pinte; con timeout por si la pestaña
// está en segundo plano (ahí requestAnimationFrame no corre).
const nextFrame = () =>
  new Promise((r) => {
    const id = setTimeout(r, 60);
    requestAnimationFrame(() => {
      clearTimeout(id);
      r();
    });
  });
const TUT_KEY = 'mateo.tutorial';
const storage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* noop */
    }
  },
};

const DUST = '#E8DBC0';

async function loadFonts() {
  const fonts = ['700 64px "Unbounded Variable"', '500 32px "Inter Variable"', '600 28px "JetBrains Mono Variable"'];
  const all = Promise.all(fonts.map((f) => document.fonts.load(f))).catch(() => {});
  await Promise.race([all, new Promise((r) => setTimeout(r, 2500))]);
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

async function boot() {
  if (!hasWebGL()) {
    ui.loaderError('This experience needs WebGL 2. Try a recent version of Chrome, Edge, Firefox or Safari.');
    return;
  }
  await loadFonts();
  ui.loaderProgress(0.25);
  await nextFrame();

  const canvas = document.getElementById('scene');
  const engine = new Engine(canvas);
  const scene = engine.scene;
  const camera = engine.camera;
  const audio = new AudioEngine();
  const input = new Input();
  if (isTouch) input.bindTouch(document.querySelector('.touch'));

  const world = new World(engine, palette, site);
  const collision = new Collision();
  collision.setBase(world.bvh, world.surfaceBvh);
  const parkour = new Parkour(engine, world, collision);
  ui.loaderProgress(0.55);
  await nextFrame();

  const sky = new Sky(engine, palette, world.fireflyAreas);
  const keycaps = new Keycaps(scene, input, palette, audio);
  const zones = new Zones(scene, world.zones);
  const screen = new WorksScreen(scene, world.screenAnchor, works, palette);
  const dust = new Particles(scene, { max: 200 });
  const sparks = new Particles(scene, { max: 240, additive: true });
  const mist = new Particles(scene, { max: 280 }); // bolitas de nube (viaje en nube)
  const fog = { color: palette.fog, density: world.fogDensity };
  const leaves = new Leaves(scene, {
    engine,
    collision,
    palette,
    sun: world.lightDir,
    hemiIntensity: world.hemi.intensity,
    sunIntensity: world.sun.intensity,
    sources: world.leafSources,
    litter: world.litter,
    fog,
  });
  leaves.onRustle = (s) => audio.leaves(s);
  const windFx = new WindFX(scene, { parkour, leaves, palette, quality: engine.quality.name });
  const lanternsFx = new LanternsFX(scene, { parkour, level: parkour.total });
  const wisps = new Wisps(scene, world.wisps, fog);
  const banner = new VoxelText(scene);

  const hero = createCharacter(palette);
  scene.add(hero.root);
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 24),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.renderOrder = 1;
  scene.add(blob);

  const controller = new Controller(collision);
  controller.pads = [...world.pads];
  controller.enabled = false; // se habilita al empezar
  parkour.attach(controller);
  const rig = new CameraRig(camera, canvas, collision);
  const quests = new Quests();
  const router = new Router();
  // Viaje en nube desde el árbol de las nubes. El personaje se inclina con la
  // nube: giro primero y después cabeceo y balanceo.
  const travel = new CloudTravel({ collision, tree: world.travelTree });
  hero.root.rotation.order = 'YXZ';
  // Otros jugadores en tiempo real (si hay servidor; si no, se juega solo).
  const mp = new Multiplayer({ scene, palette, url: multiplayerUrl(), hero });
  mp.onMe = (me) => ui.setNick(me);
  mp.onTaken = () => ui.nickTaken();
  // Música compartida: la sala dice qué tema suena y desde cuándo.
  let roomMusic = null;
  audio.awaitSync = !!multiplayerUrl();
  mp.onMusic = (m) => {
    roomMusic = m;
    if (!m) return audio.syncTo(null);
    if (!audio.tracks.length) return;
    if (m.i == null || m.i >= audio.tracks.length) mp.music('start', audio.tracks.length);
    else audio.syncTo(m.i, m.el);
  };
  audio.onEnded = (i) => mp.music('end', audio.tracks.length, i);
  mp.onChange = (n) => ui.setOnline(n + 1);
  ui.on('nick', (name) => mp.setNick(name));

  const syncScale = () => {
    const s = (engine.height * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    dust.setScale(s);
    sparks.setScale(s);
    mist.setScale(s);
  };
  engine.on('resize', syncScale);
  syncScale();

  // ── Estado del juego ──────────────────────────────────────────────────────
  const state = {
    mode: 'intro',
    started: false,
    paused: false,
    workIndex: 0,
    idle: 0,
    tutorial: storage.get(TUT_KEY) === 'done' ? -1 : 0,
    moved: 0,
    activeZone: null,
    onCourseHud: null,
    homeHud: null,
  };
  const tutorialText = isTouch ? copy.tutorialTouch : copy.tutorial;
  const TUT_STEPS = 4;

  // Último lugar firme pisado fuera del parkour: si te caés, volvés cerca de ahí.
  const safeSpot = world.spots.spawn.clone();
  let safeTimer = 0;

  controller.teleport(world.spots.spawn, Math.PI);
  hero.root.position.copy(controller.feet);
  ui.setCoins(parkour.coinCount, parkour.coinsTotal);
  ui.setSound(audio.enabled);
  // Temas de música: orden aleatorio en cada visita; el nombre va bajo el vinilo.
  audio.onTrack = (t) => ui.setTrack(t);
  audio.loadTracks().then(() => roomMusic && mp.onMusic(roomMusic));

  // ── Pausa (Esc) ───────────────────────────────────────────────────────────
  function setPaused(on) {
    if (state.paused === on) return;
    state.paused = on;
    // El cronómetro se congela: la sala también descuenta la pausa.
    if (runClock?.state === 'running') mp.run(on ? 'rp' : 'ru');
    input.reset();
    if (on) ride?.set(0); // en pausa el viento del vuelo se calla
    ui.showPause(on, audio.volume);
    audio.click();
  }
  ui.on('resume', () => setPaused(false));
  // Botón "Menu" (solo táctil): abre el mismo menú que Esc.
  ui.on('menu', () => {
    if (state.started) setPaused(!state.paused);
  });
  ui.on('volume', (v) => audio.setMusicVolume(v));
  // Anterior / siguiente: con sala, cambia el tema para todos; sin sala, solo acá.
  const stepMusic = (dir) => {
    const n = audio.tracks.length;
    if (!n) return;
    if (!mp.music(dir > 0 ? 'next' : 'prev', n)) audio.step(dir);
    audio.click();
  };
  ui.on('next', () => stepMusic(1));
  ui.on('prev', () => stepMusic(-1));
  ui.setMode('explore');
  document.body.dataset.mode = 'intro';

  const introShot = { position: new THREE.Vector3(15, 15.5, 27), target: new THREE.Vector3(0, 4.5, -12) };
  rig.jumpToShot(introShot);

  // Tomas de cámara de cada sección, calculadas según el aspecto de la ventana
  // para dejar lugar a los paneles (a un costado en escritorio, abajo en celulares).
  const worksShot = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const aboutShot = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const coffeeShot = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const _right = new THREE.Vector3();
  const _back = new THREE.Vector3();
  function framedShot(out, subject, az, el, d, fx, fy) {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d;
    const halfW = halfH * (engine.width / engine.height);
    _back.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    _right.set(Math.cos(az), 0, -Math.sin(az));
    out.target.copy(subject).addScaledVector(_right, -fx * halfW);
    out.target.y -= fy * halfH;
    out.position.copy(out.target).addScaledVector(_back, d);
    // La cámara nunca queda por debajo del piso.
    if (out.position.y < 0.9) {
      const lift = 0.9 - out.position.y;
      out.position.y += lift;
      out.target.y += lift * 0.5;
    }
    return out;
  }
  function updateShots() {
    const aspect = engine.width / engine.height;
    const fovT = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const S = world.screenAnchor.position;
    const az = world.screenAnchor.rotationY;
    const seat = world.spots.aboutSeat.position.clone();
    seat.y += 0.55;
    const stand = world.spots.coffee.position.clone();
    stand.y += 0.7;
    const coffeeAz = world.coffee.rot - 0.3;
    if (aspect < 0.95) {
      framedShot(worksShot, S, az, 0.06, THREE.MathUtils.clamp(12.6 / (0.94 * 2 * fovT * aspect), 14, 60), 0, 0.4);
      framedShot(aboutShot, seat, -0.45, 0.4, 8.5, 0, 0.62);
      framedShot(coffeeShot, stand, coffeeAz, 0.4, 8.0, 0, 0.62);
    } else {
      const d = Math.max(12.4 / (0.58 * 2 * fovT * aspect), 7.4 / (0.8 * 2 * fovT));
      framedShot(worksShot, S, az, 0.06, d, 0.42, 0.04);
      framedShot(aboutShot, seat, -0.45, 0.2, 7.2, -0.42, -0.05);
      framedShot(coffeeShot, stand, coffeeAz, 0.2, 6.6, -0.38, -0.08);
    }
  }
  const aspectFollow = () => {
    const narrow = engine.width / engine.height < 0.9;
    return { distance: narrow ? 12.5 : 10, elevation: narrow ? 0.5 : 0.38, lookUp: narrow ? 0.25 : 0.8 };
  };
  const fitFollow = () => {
    const f = aspectFollow();
    rig.distance = f.distance;
    rig.elevation = f.elevation;
    rig.lookUp = f.lookUp;
  };
  fitFollow();
  updateShots();
  engine.on('resize', () => {
    fitFollow();
    updateShots();
    if (state.mode === 'works') rig.setShot(worksShot);
    if (state.mode === 'about') rig.setShot(aboutShot);
    if (state.mode === 'coffee') rig.setShot(coffeeShot);
  });

  // ── Efectos por eventos del controlador ───────────────────────────────────
  const feetPos = new THREE.Vector3();
  const DOWN = new THREE.Vector3(0, -1, 0);
  controller.on('jump', () => {
    audio.jump();
    dust.emit({ position: feetPos.copy(controller.feet), count: 8, color: DUST, intensity: 0.6, speed: 2.2, ring: true, up: 0.4, life: 0.45, size: 0.32, grow: 1.2, drag: 4 });
    leaves.impact(controller.feet, 0.12);
    if (state.tutorial === 1) advanceTutorial();
  });
  controller.on('doublejump', () => {
    audio.doubleJump();
    const p = feetPos.copy(controller.feet);
    p.y += 0.45;
    dust.emit({ position: p, count: 12, color: DUST, intensity: 0.7, speed: 2.6, ring: true, up: -0.3, life: 0.5, size: 0.4, grow: 1.6, drag: 3.5 });
    sparks.emit({ position: p, count: 14, color: palette.accent2, intensity: 1.8, speed: 3.6, spread: 0.7, dir: DOWN, life: 0.45, size: 0.13, gravity: 2, drag: 3 });
    if (state.tutorial === 2) advanceTutorial();
  });
  controller.on('triplejump', () => {
    audio.tripleJump();
    const p = feetPos.copy(controller.feet);
    p.y += 0.55;
    // El tercer salto suelta un remolino de hojas y un anillo dorado.
    leaves.swirl(p, 18);
    sparks.emit({ position: p, count: 26, color: palette.glowRust, intensity: 2.0, speed: 5.4, ring: true, up: 0.4, life: 0.55, size: 0.15, drag: 2.6 });
    sparks.emit({ position: p, count: 12, color: palette.accent2, intensity: 2.2, speed: 2.2, spread: 1, up: 2.2, life: 0.6, size: 0.12, drag: 2 });
  });
  controller.on('land', (impact) => {
    const k = Math.min(1, impact / 18);
    audio.land(k);
    leaves.impact(controller.feet, k);
    if (k > 0.25) dust.emit({ position: feetPos.copy(controller.feet), count: Math.round(6 + k * 14), color: DUST, intensity: 0.65, speed: 2 + k * 3, ring: true, up: 0.3, life: 0.5, size: 0.34, grow: 1.4, drag: 4 });
  });
  controller.on('bounce', () => {
    audio.bounce();
    leaves.impact(controller.feet, 0.8);
    sparks.emit({ position: feetPos.copy(controller.feet), count: 26, color: palette.glowRust, intensity: 2.2, speed: 5, ring: true, up: 2, life: 0.7, size: 0.18, drag: 2.5 });
    quests.complete('bounce');
  });

  function placeHero(spot, yaw) {
    controller.teleport(spot, yaw);
    hero.root.position.copy(controller.feet);
    hero.snap();
    rig.snap(controller.feet);
  }

  // Reaparición: en el parkour, en el último checkpoint de esa zona; en
  // cualquier otro lado, cerca de donde se cayó.
  function respawn() {
    runClock.cancel(); // caerse reinicia el reloj de la zona
    const level = parkour.courseLevel;
    if (level > 0) {
      const cp = parkour.checkpointFor(level);
      placeHero(cp.position, cp.yaw);
    } else {
      placeHero(safeSpot, controller.yaw);
    }
    ui.flash();
    hero.express('dizzy', 1.6);
    audio.respawn();
    const f = feetPos.copy(controller.feet);
    f.y += 0.8;
    sparks.emit({ position: f, count: 24, color: palette.accent, intensity: 2, speed: 3.5, life: 0.6, size: 0.16 });
    ui.toast(level > 0 ? copy.checkpoint : copy.oops, '↺', 'info');
  }
  controller.on('fall', respawn);

  quests.on('complete', (id, n, total) => {
    audio.quest();
    ui.toast(`${copy.questTitle} ${n}/${total}`, copy.quests[id]);
  });

  // ── Zonas de parkour ──────────────────────────────────────────────────────
  const fromHand = new THREE.Vector3();
  const bannerPos = new THREE.Vector3();
  parkour.on('complete', (n, L) => {
    const N = parkour.total;
    syncTreeBoard();
    if (n === 1) quests.complete('summit');
    if (n === N) quests.complete('zones');
    hero.express('happy', 3);
    hero.cheer?.(2.6);
    audio.whoosh();
    fromHand.copy(controller.feet);
    fromHand.y += 1.1;
    parkour.plantFlag(n, fromHand, () => {
      audio.plant();
      audio.conquer();
      rig.shake(0.26, 0.6);
      const at = L.flagPos;
      feetPos.copy(at).setY(at.y + 0.05);
      dust.emit({ position: feetPos, count: 26, color: DUST, intensity: 0.75, speed: 4.2, ring: true, up: 0.6, life: 0.7, size: 0.42, grow: 1.8, drag: 3.4 });
      feetPos.y += 1.4;
      sparks.emit({ position: feetPos, count: 44, color: palette.accent2, intensity: 2.4, speed: 5.5, spread: 1, up: 3, life: 0.9, size: 0.16, gravity: 3, drag: 2 });
      sparks.emit({ position: feetPos, count: 26, color: palette.glowRust, intensity: 2.2, speed: 4, spread: 1, up: 2.4, life: 0.8, size: 0.13, gravity: 3, drag: 2 });
      leaves.impact(at, 0.7);
      leaves.burst(at, { radius: 6, count: 100, height: 8.5, duration: 2.4 });
      const g = L.goal;
      // Sobre el personaje: queda centrado en pantalla, también en celulares.
      bannerPos.set(controller.feet.x, g.top + 3.25, controller.feet.z);
      banner.show(`ZONE ${n}/${N}`, bannerPos);
      ui.toast(`${copy.zone.conquered} ${n}/${N}`, copy.zone.saved, 'star');
      if (n < N) {
        setTimeout(() => {
          parkour.reveal(n + 1);
          audio.whoosh();
          ui.toast(copy.zone.unlocked, copy.zone.unlockedText, 'info');
        }, 1700);
      } else {
        // Final: se sueltan los faroles al cielo, con hojas y chispas doradas.
        lanternsFx.release();
        const top = at.clone();
        for (let k = 0; k < 3; k++) {
          setTimeout(() => {
            leaves.burst(top, { radius: 9 + k * 3, count: 120, height: 10 + k * 3, duration: 3 });
            feetPos.copy(top).setY(top.y + 2 + k * 1.5);
            sparks.emit({ position: feetPos, count: 50, color: palette.accent2, intensity: 2.6, speed: 7 + k * 2, spread: 1, up: 4, life: 1.1, size: 0.17, gravity: 2.5, drag: 1.6 });
            sparks.emit({ position: feetPos, count: 30, color: palette.glowRust, intensity: 2.3, speed: 5 + k * 2, spread: 1, up: 3.5, life: 1, size: 0.14, gravity: 2.5, drag: 1.8 });
            audio.whoosh();
          }, 500 + k * 650);
        }
        setTimeout(() => ui.toast(copy.zone.all, copy.zone.allText, 'star'), 2300);
      }
    });
  });

  // ── Viento y faroles (zona 4) ─────────────────────────────────────────────
  // Cada máquina se oye solo de cerca: así suena la que importa y no las tres.
  const nearWind = (w) => {
    const f = controller.feet;
    return (f.x - w.x) ** 2 + (f.z - w.z) ** 2 < 8 * 8 && Math.abs(f.y - w.y0) < 10;
  };
  parkour.on('gustWarn', (w) => {
    if (nearWind(w)) audio.windChime();
  });
  parkour.on('gust', (w) => {
    if (nearWind(w)) audio.gust();
  });
  // Montones de hojas del Gran Roble: susurro al pisarlos y lluvia de hojas al desarmarse.
  const pileAt = new THREE.Vector3();
  parkour.on('crumbleStart', () => audio.leaves(0.9));
  parkour.on('crumble', (m) => {
    audio.leaves(1);
    pileAt.set(m.x, m.top, m.z);
    leaves.burst(pileAt, { radius: 1.1, count: 26, height: 1.6, duration: 1.4 });
    leaves.impact(pileAt, 0.8);
  });
  // Puentes de luz (zona 6): se encienden con un carillón y avisan al borrarse.
  parkour.on('bridgeOn', () => {
    audio.lantern();
    audio.whoosh();
  });
  parkour.on('bridgeFade', () => audio.windChime());
  parkour.on('lantern', (L) => {
    audio.lantern();
    hero.express('happy', 1.4);
    sparks.emit({ position: L.lantern.head.position, count: 30, color: palette.lampWarm, intensity: 2.4, speed: 3.2, spread: 1, up: 1.5, life: 0.8, size: 0.14, drag: 2.4 });
    ui.toast(copy.zone.lantern, copy.zone.lanternText, 'info');
    syncTreeBoard();
  });

  // ── Árbol de las nubes: tablero de viajes y viaje en nube ────────────────
  const tree = world.travelTree;
  const CLOUD = '#FFF1DC';
  const _camRight = new THREE.Vector3();
  const trailAt = new THREE.Vector3();
  let ride = null; // viento del vuelo
  let camSide = 1;
  let savedDist = null;
  let trailAcc = 0;
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const dampAngle = (a, b, k, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));

  const travelZones = () =>
    Array.from({ length: parkour.total }, (_, i) => {
      const level = i + 1;
      const status = parkour.zoneStatus(level);
      const lt = parkour.levelData(level)?.lantern;
      return { level, status, name: copy.travel.zones[i] || `${copy.travel.zoneLabel} ${level}`, flag: parkour.zoneFlag(level), lantern: status === 'current' && !!lt?.lit };
    });
  // El cartel del tronco muestra el mismo progreso que el tablero.
  function syncTreeBoard() {
    tree.setProgress({ title: copy.travel.board, zones: travelZones() });
  }
  syncTreeBoard();

  // ── Récords por zona ──────────────────────────────────────────────────────
  // El cartel muestra el récord de cada zona (lo guarda la sala, para siempre)
  // y el cronómetro mide la vuelta en curso.
  const recordsBoard = world.recordsBoard;
  const recCopy = copy.records;
  let roomBoard = Array.from({ length: parkour.total }, () => null);
  const PB_KEY = 'mateo.dev:pb';
  const myBest = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(PB_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  })();
  const recordZones = () =>
    Array.from({ length: parkour.total }, (_, i) => ({ name: copy.travel.zones[i] || `${copy.travel.zoneLabel} ${i + 1}`, flag: parkour.zoneFlag(i + 1) }));
  const zoneName = (z) => recordZones()[z - 1]?.name || `${z}`;
  const recordsInfo = () => ({
    zones: recordZones(),
    board: roomBoard,
    pb: Array.from({ length: parkour.total }, (_, i) => myBest[i + 1] ?? null),
  });
  const drawSign = () => recordsBoard.set({ zones: recordZones(), board: roomBoard, title: recCopy.board, foot: recCopy.foot, emptyText: recCopy.empty });
  drawSign();
  // Las fuentes cargan después: se redibuja con la tipografía buena.
  document.fonts?.ready.then(drawSign);

  mp.onBoard = (board) => {
    roomBoard = Array.from({ length: parkour.total }, (_, i) => board[i] || null);
    recordsBoard.set({ board: roomBoard });
    ui.updateRecords({ board: roomBoard });
  };
  mp.onRecord = ({ z, name, ms }) => {
    recordsBoard.celebrate(z);
    sparks.emit({ position: recordsBoard.center, count: 40, color: palette.accent2, intensity: 2.4, speed: 3.4, spread: 1, up: 1.6, life: 0.9, size: 0.14, gravity: 1.5, drag: 2 });
    // El que lo hizo ya lo ve en su cronómetro; los demás, en un aviso.
    if (!(mp.me && name === mp.me.name)) ui.toast(`${recCopy.recordToast} · ${zoneName(z)}`, `${name} · ${(ms / 1000).toFixed(3)}s`);
  };

  const runClock = new RunClock(parkour.total);
  runClock.on('start', (z) => {
    mp.run('rs', z);
    ui.runClock('run', { zone: z, ms: 0, flag: parkour.zoneFlag(z) });
  });
  runClock.on('cancel', () => {
    mp.run('rx');
    ui.runClock('off');
  });
  runClock.on('finish', (z, ms) => {
    mp.run('rf', z, ms);
    const best = myBest[z] == null || ms < myBest[z];
    if (best) {
      myBest[z] = ms;
      try {
        localStorage.setItem(PB_KEY, JSON.stringify(myBest));
      } catch {
        /* sin almacenamiento */
      }
      ui.updateRecords({ pb: recordsInfo().pb });
    }
    ui.runClock(best ? 'pb' : 'done', { zone: z, ms });
  });
  mp.onRunResult = ({ z, ms, rank, ok }) => {
    if (!ok || rank !== 1) return;
    ui.runClock('record', { zone: z, ms });
    ui.toast(`${recCopy.newRecord} · ${zoneName(z)}`, `${(ms / 1000).toFixed(3)}s`);
    audio.quest();
  };

  // Mirar el cartel de cerca (anillo frente al cartel): mismo modo que el
  // tablero de viajes, con su propio panel.
  function openRecords() {
    if (state.mode !== 'explore' || travel.busy) return;
    state.mode = 'board';
    state.boardKind = 'records';
    ui.hidePrompt();
    input.reset();
    controller.enabled = false;
    const f = controller.feet;
    const c = recordsBoard.center;
    controller.lookAtYaw = Math.atan2(c.x - f.x, c.z - f.z);
    ui.setMode('board');
    ui.showRecords(recordsInfo());
    audio.boardOpen();
  }

  function openBoard() {
    if (state.mode !== 'explore' || travel.busy) return;
    state.mode = 'board';
    ui.hidePrompt();
    input.reset();
    controller.enabled = false;
    // El personaje mira el cartel y la cámara se pone detrás de él.
    const f = controller.feet;
    controller.lookAtYaw = Math.atan2(tree.center.x - f.x, tree.center.z - f.z);
    rig.azimuth = rig._az + wrapAngle(Math.atan2(f.x - tree.center.x, f.z - tree.center.z) - rig._az);
    ui.setMode('board');
    ui.showTravel(travelZones());
    audio.boardOpen();
  }

  function closeBoard(toExplore = true) {
    if (state.mode !== 'board') return;
    state.boardKind = null;
    ui.hideTravel();
    ui.hideRecords();
    audio.boardClose();
    if (toExplore) enterExplore();
  }

  function startTravel(level) {
    if (state.mode !== 'board' || parkour.zoneStatus(level) === 'locked') return;
    const dest = parkour.travelTarget(level);
    if (!dest) return;
    ui.hideTravel();
    audio.click();
    state.mode = 'travel';
    ui.setMode('travel');
    controller.enabled = false;
    controller.lookAtYaw = null;
    _camRight.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    const ok = travel.start({ level, feet: controller.feet.clone(), yaw: controller.yaw, dest, camRight: _camRight, reduced: rig.reducedMotion });
    if (!ok) enterExplore();
  }

  function endRide() {
    ride?.stop();
    ride = null;
  }

  // Cancela el viaje (por ejemplo al ir a Works): la nube se deshace donde esté.
  function cancelTravel() {
    if (!travel.busy) return;
    travel.abort();
    endRide();
    hero.root.rotation.set(0, controller.yaw, 0);
    if (savedDist !== null) rig.distance = savedDist;
    savedDist = null;
    rig.elevation = aspectFollow().elevation;
  }

  ui.on('travelGo', (level) => startTravel(level));
  ui.on('travelClose', () => closeBoard());

  travel.on('call', (at) => {
    audio.cloudCall();
    hero.express('surprised', 0.9);
    mist.emit({ position: at, count: 10, color: CLOUD, speed: 1.2, life: 0.7, size: 0.4, grow: 1.2, drag: 2 });
  });
  travel.on('inflate', (at) => {
    audio.cloudPuff();
    mist.emit({ position: at, count: 22, color: CLOUD, speed: 3, ring: true, up: 0.4, life: 0.75, size: 0.65, grow: 1.5, drag: 3.2 });
    sparks.emit({ position: at, count: 12, color: palette.accent2, intensity: 2, speed: 2.4, life: 0.5, size: 0.11, drag: 3 });
  });
  travel.on('hop', () => audio.jump());
  travel.on('seat', (at) => {
    audio.cloudHop();
    hero.express('happy', 1.2);
    feetPos.copy(at);
    feetPos.y -= 0.25;
    mist.emit({ position: feetPos, count: 14, color: CLOUD, speed: 2.2, ring: true, up: -0.2, life: 0.6, size: 0.5, grow: 1.3, drag: 3.5 });
  });
  travel.on('lift', (at) => {
    audio.cloudLift();
    ride = audio.rideWind();
    hero.express('happy', 2.2);
    // Las hojas del piso se arremolinan con el despegue.
    const ground = feetPos.set(at.x, at.y - 1.0, at.z);
    leaves.swirl(ground, 22);
    leaves.impact(ground, 0.8);
    dust.emit({ position: ground, count: 18, color: DUST, intensity: 0.7, speed: 3.6, ring: true, up: 0.3, life: 0.6, size: 0.4, grow: 1.6, drag: 3.5 });
    mist.emit({ position: at, count: 18, color: CLOUD, speed: 2.4, ring: true, up: -0.6, life: 0.8, size: 0.6, grow: 1.6, drag: 2.5 });
    // Cámara un poco más lejos, detrás y de costado (del lado donde ya estaba).
    savedDist = rig.distance;
    rig.distance = Math.min(16, rig.distance * 1.28);
    rig.elevation = 0.3;
    camSide = Math.sign(wrapAngle(rig.azimuth - (travel.heading + Math.PI))) || 1;
  });
  travel.on('blink', () => ui.flash());
  travel.on('arrive', (at) => {
    endRide();
    audio.whoosh();
    mist.emit({ position: at, count: 16, color: CLOUD, speed: 2.6, ring: true, up: 0.2, life: 0.7, size: 0.55, grow: 1.4, drag: 3 });
    // Antes de bajar, la cámara gira detrás del personaje: se ve la zona.
    rig.azimuth = rig._az + wrapAngle(travel.destYaw + Math.PI - rig._az);
    rig.elevation = aspectFollow().elevation;
  });
  travel.on('dismount', () => audio.jump());
  travel.on('landed', (dest, yaw, level) => {
    // Vuelve el control: cae los últimos centímetros y aterriza con su polvo.
    controller.teleport(dest, yaw);
    controller.velocity.y = -3;
    controller.airTime = 0.35;
    hero.root.rotation.set(0, yaw, 0);
    if (savedDist !== null) rig.distance = savedDist;
    savedDist = null;
    enterExplore();
    hero.express('happy', 1.6);
    ui.toast(`${copy.travel.zoneLabel} ${level} · ${copy.travel.zones[level - 1] || ''}`, copy.travel.arrived, 'info');
  });
  travel.on('vanish', (at) => {
    audio.cloudPop();
    mist.emit({ position: at, count: 26, color: CLOUD, speed: 2.6, spread: 1, up: 1.2, life: 1.0, size: 0.6, grow: 1.4, drag: 2 });
    sparks.emit({ position: at, count: 22, color: palette.accent2, intensity: 2.2, speed: 3.2, spread: 1, up: 1.6, life: 0.8, size: 0.12, gravity: 1.5, drag: 2 });
  });

  ui.on('home', () => {
    audio.click();
    placeHero(world.spots.spawn, Math.PI);
    parkour.courseLevel = 0;
    ui.flash();
  });

  // ── Tutorial ──────────────────────────────────────────────────────────────
  function showTutorial() {
    if (state.tutorial < 0) return ui.setTutorial(-1);
    ui.setTutorial(state.tutorial, TUT_STEPS, tutorialText[state.tutorial]);
  }
  function finishTutorial() {
    state.tutorial = -1;
    storage.set(TUT_KEY, 'done');
    ui.setTutorial(-1);
  }
  function advanceTutorial() {
    state.tutorial++;
    if (state.tutorial >= TUT_STEPS - 1) {
      state.tutorial = TUT_STEPS - 1;
      showTutorial();
      quests.complete('tutorial');
      setTimeout(finishTutorial, 3800);
      return;
    }
    showTutorial();
  }
  ui.on('skipTutorial', finishTutorial);

  // ── Modos: explorar / works / about / café ────────────────────────────────
  function poof(at, color = palette.accent) {
    sparks.emit({ position: at, count: 18, color, intensity: 2, speed: 3, life: 0.5, size: 0.15, drag: 3 });
    dust.emit({ position: at, count: 8, color: DUST, intensity: 0.5, speed: 1.6, life: 0.6, size: 0.45, grow: 1.5, drag: 3 });
  }

  function teleportHero(feet, yaw) {
    poof(feetPos.copy(controller.feet).setY(controller.feet.y + 0.6));
    controller.teleport(feet, yaw);
    hero.snap();
    poof(feetPos.copy(feet).setY(feet.y + 0.6));
  }

  function markVisited(section) {
    quests.visited.add(section);
    if (quests.visited.has('works') && quests.visited.has('about')) quests.complete('sections');
  }

  function selectWork(i, instant = false) {
    const n = works.length;
    state.workIndex = ((i % n) + n) % n;
    screen.show(state.workIndex, instant);
    ui.setWork(state.workIndex);
    quests.seenWorks.add(state.workIndex);
    if (quests.seenWorks.size >= n) quests.complete('works');
  }

  function enterWorks(id) {
    const idx = id ? Math.max(0, works.findIndex((w) => w.id === id)) : state.workIndex;
    if (state.mode !== 'works') {
      state.mode = 'works';
      audio.whoosh();
      ui.hidePrompt();
      controller.enabled = false;
      controller.lookAtYaw = null;
      input.capture = true;
      teleportHero(world.spots.worksPresenter, 0.35 + world.screenAnchor.rotationY);
      parkour.courseLevel = 0;
      rig.setShot(worksShot);
      screen.auto = false;
      ui.setMode('works');
      markVisited('works');
      selectWork(idx, false);
    } else selectWork(idx);
  }

  function enterAbout() {
    if (state.mode === 'about') return;
    state.mode = 'about';
    audio.whoosh();
    ui.hidePrompt();
    controller.enabled = false;
    controller.lookAtYaw = null;
    input.capture = false;
    teleportHero(world.spots.aboutSeat.position, world.spots.aboutSeat.yaw);
    parkour.courseLevel = 0;
    rig.setShot(aboutShot);
    screen.auto = true;
    ui.setMode('about');
    markVisited('about');
    setTimeout(() => state.mode === 'about' && hero.startWave(2.2), 1300);
  }

  function enterCoffee() {
    if (state.mode === 'coffee') return;
    state.mode = 'coffee';
    audio.whoosh();
    ui.hidePrompt();
    controller.enabled = false;
    controller.lookAtYaw = null;
    input.capture = false;
    teleportHero(world.spots.coffee.position, world.spots.coffee.yaw);
    parkour.courseLevel = 0;
    rig.setShot(coffeeShot);
    screen.auto = true;
    ui.setMode('coffee');
    hero.express('love', 1.6);
    setTimeout(() => state.mode === 'coffee' && hero.startWave(2.0), 1200);
  }

  function enterExplore() {
    const was = state.mode;
    state.mode = 'explore';
    controller.enabled = true;
    input.capture = true;
    screen.auto = true;
    rig.clearShot();
    ui.setMode('explore');
    if (was === 'works' || was === 'about' || was === 'coffee') audio.whoosh();
    if (state.activeZone) ui.showPrompt(copy.prompts[state.activeZone.id]);
  }

  function applyRoute(route) {
    if (!state.started) return;
    // En pleno viaje, "Explore" no cambia nada; otra sección corta el viaje.
    if (travel.busy) {
      if (route.name === 'explore') return;
      cancelTravel();
    }
    if (state.mode === 'board') closeBoard(route.name === 'explore');
    if (route.name === 'works') enterWorks(route.id);
    else if (route.name === 'about') enterAbout();
    else if (route.name === 'coffee') enterCoffee();
    else enterExplore();
  }
  router.on('change', applyRoute);
  ui.on('navigate', (path) => {
    audio.click();
    router.go(path);
  });
  ui.on('hover', () => audio.hover());
  ui.on('click', () => audio.click());
  ui.on('work', (i) => {
    audio.click();
    selectWork(i);
  });
  ui.on('workStep', (d) => {
    audio.click();
    selectWork(state.workIndex + d);
  });
  ui.on('sound', () => {
    audio.unlock();
    audio.setEnabled(!audio.enabled);
    ui.setSound(audio.enabled);
  });
  const interact = () => {
    if (state.mode !== 'explore' || !state.activeZone) return;
    if (state.activeZone.action === 'travel') openBoard();
    else if (state.activeZone.action === 'records') openRecords();
    else router.go(state.activeZone.route);
  };
  ui.on('interact', interact);

  zones.on('enter', (z) => {
    state.activeZone = z;
    if (state.mode === 'explore') ui.showPrompt(copy.prompts[z.id]);
  });
  zones.on('leave', () => {
    state.activeZone = null;
    ui.hidePrompt();
  });

  // ── Teclado ───────────────────────────────────────────────────────────────
  input.on('press', (code) => {
    if (!state.started) return;
    if (state.paused) {
      if (code === 'Escape') setPaused(false);
      return;
    }
    // Tablero de viajes: flechas para elegir, Enter/Espacio para viajar.
    if (state.mode === 'board' && state.boardKind === 'records') {
      if (code === 'Escape' || code === 'KeyE' || code === 'Enter' || code === 'Space') closeBoard();
      else if (code === 'KeyM') ui.emit('sound');
      return;
    }
    if (state.mode === 'board') {
      if (code === 'Escape' || code === 'KeyE') closeBoard();
      else if (code === 'ArrowLeft' || code === 'KeyA') ui.travelMove(-1, 0);
      else if (code === 'ArrowRight' || code === 'KeyD') ui.travelMove(1, 0);
      else if (code === 'ArrowUp' || code === 'KeyW') ui.travelMove(0, -1);
      else if (code === 'ArrowDown' || code === 'KeyS') ui.travelMove(0, 1);
      else if (code === 'Enter' || code === 'Space') ui.travelActivate();
      else if (code === 'KeyM') ui.emit('sound');
      return;
    }
    if (state.mode === 'travel') {
      if (code === 'Escape') setPaused(true);
      else if (code === 'KeyM') ui.emit('sound');
      return;
    }
    state.idle = 0;
    controller.lookAtYaw = null;
    if (state.mode === 'explore') {
      if (code === 'Space') controller.requestJump();
      else if (code === 'KeyE' || code === 'Enter') interact();
      else if (code === 'KeyH') hero.startWave(2.2);
      else if (code === 'Escape') setPaused(true);
    } else if (state.mode === 'works') {
      if (code === 'ArrowLeft' || code === 'KeyA') ui.emit('workStep', -1);
      else if (code === 'ArrowRight' || code === 'KeyD') ui.emit('workStep', 1);
      else if (code === 'Escape') router.go('/');
    } else if (state.mode === 'about' || state.mode === 'coffee') {
      if (code === 'Escape') router.go('/');
    }
    if (code === 'KeyM') ui.emit('sound');
    else if (code === 'KeyP') ui.toggleStats();
  });

  engine.on('stats', (s) => ui.setStats(`${s.cpu.toFixed(1)} ms · ${s.fps} FPS`));

  // ── Bucle principal ───────────────────────────────────────────────────────
  const prompt3D = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const heroCenter = new THREE.Vector3();
  const heroState = { speed: 0, maxSpeed: PHYS.speed, grounded: true, vy: 0, airTime: 0, yaw: 0, mode: 'play', lookX: 0, events: controller.events };
  const leafCtx = { feet: null, vel: controller.velocity, speed: 0, grounded: true, height: 0 };
  const play = LAYOUT.play;
  const spotCoffee = world.spots.coffee.position;

  engine.onUpdate((dt, t) => {
    // En pausa el mundo queda quieto (se sigue dibujando el último cuadro).
    if (state.paused) return;
    // Las plataformas móviles van antes de la física.
    parkour.stepMovers(dt);

    // Personaje. En el viaje en nube lo lleva la nube (sin física).
    let riding = travel.busy;
    if (riding) {
      travel.update(dt, t);
      riding = travel.busy; // al aterrizar, el viaje ya devolvió el control
      if (riding) {
        const f = travel.feet;
        controller.position.set(f.x, f.y + PHYS.radius, f.z);
        controller.velocity.copy(travel.velocity);
        controller.yaw = travel.yaw;
        controller.grounded = travel.grounded;
        controller.airTime = travel.grounded ? 0 : controller.airTime + dt;
      }
    } else {
      controller.update(dt, input, rig._az);
      mp.separate(controller.position, dt);
      if (travel.phase === 'vanish') travel.update(dt, t);
    }
    const feet = controller.feet;
    hero.root.position.copy(feet);
    hero.root.rotation.set(riding ? travel.pitch : 0, controller.yaw, riding ? travel.roll : 0);
    heroState.speed = controller.horizontalSpeed;
    heroState.grounded = controller.grounded;
    heroState.vy = controller.velocity.y;
    heroState.airTime = controller.airTime;
    heroState.yaw = controller.yaw;
    heroState.mode = state.mode === 'works' ? 'present' : state.mode === 'about' || (riding && travel.seated) ? 'sit' : 'play';
    heroState.lookX = state.mode === 'explore' ? input.move.x : 0;
    heroState.events = riding ? travel.events : controller.events;
    hero.update(dt, t, heroState);
    mp.noteEvents(heroState.events);
    mp.update(dt, t, {
      feet,
      velocity: controller.velocity,
      yaw: controller.yaw,
      pitch: riding ? travel.pitch : 0,
      roll: riding ? travel.roll : 0,
      grounded: controller.grounded,
      airTime: controller.airTime,
      mode: heroState.mode,
      level: parkour.courseLevel,
      hidden: !state.started || ['works', 'about', 'coffee'].includes(state.mode),
    });

    // Estela de la nube: bolitas que quedan atrás (más cuanto más rápido va).
    const cloud = travel.cloud;
    if (cloud && (travel.phase === 'call' || travel.phase === 'fly')) {
      const v = travel.cloudVel;
      trailAcc += dt * Math.min(40, 3 + v.length() * 0.9);
      while (trailAcc >= 1) {
        trailAcc -= 1;
        const s = cloud.size;
        // Del borde de atrás y un poco abajo: así no pasan pegadas a la cámara.
        trailAt.copy(cloud.root.position).addScaledVector(v, -0.02);
        trailAt.x += (Math.random() - 0.5) * 1.8 * s;
        trailAt.y += (Math.random() - 0.8) * 0.6 * s;
        trailAt.z += (Math.random() - 0.5) * 1.8 * s;
        mist.emit({ position: trailAt, count: 1, color: CLOUD, speed: 0.4, life: 0.45 + Math.random() * 0.35, size: 0.18 + (0.2 + Math.random() * 0.25) * s, grow: 0.5, drag: 1.6 });
        if (Math.random() < 0.12) sparks.emit({ position: trailAt, count: 1, color: palette.accent2, intensity: 2, speed: 0.6, life: 0.5, size: 0.09, drag: 2 });
      }
      if (ride) ride.set(Math.min(1, travel.speed / Math.max(1, travel.maxSpeed)));
    }


    // Sombra de contacto.
    const ground = controller.groundBelow(40);
    let height = 99;
    if (ground !== null) {
      const h = Math.max(0, feet.y - ground);
      height = h;
      blob.visible = true;
      blob.position.set(feet.x, ground + 0.03, feet.z);
      const s = THREE.MathUtils.lerp(1.15, 0.5, Math.min(1, h / 6));
      blob.scale.setScalar(s);
      blob.material.opacity = THREE.MathUtils.lerp(0.55, 0.12, Math.min(1, h / 6));
    } else blob.visible = false;

    // Tutorial: moverse un poco cuenta como completado el primer paso.
    if (state.started && state.mode === 'explore') {
      const m = input.move;
      if (m.x || m.z) {
        state.idle = 0;
        controller.lookAtYaw = null;
        if (state.tutorial === 0) {
          state.moved += controller.horizontalSpeed * dt;
          if (state.moved > 2.5) advanceTutorial();
        }
      } else if (controller.grounded && controller.horizontalSpeed < 0.2) {
        state.idle += dt;
        if (state.idle > 6.5) {
          // Mira a la cámara y saluda.
          camDir.subVectors(camera.position, feet);
          controller.lookAtYaw = Math.atan2(camDir.x, camDir.z);
          if (state.idle > 7.2) {
            hero.startWave(2.4);
            state.idle = -9;
          }
        }
      }
    }

    // Monedas.
    heroCenter.copy(feet);
    heroCenter.y += 0.62;
    const coin = parkour.update(dt, t, feet, controller.grounded, heroCenter);

    // Cronómetro de zona: solo explorando a pie (viajar o irse lo cancela).
    if (state.started && state.mode === 'explore' && !riding) {
      const onGrass = controller.grounded && !parkour.surface && parkour.courseLevel === 0 && feet.y < 1 && (feet.x - play.x) ** 2 + (feet.z - play.z) ** 2 < (play.r + 1) ** 2;
      runClock.update(dt, { grounded: controller.grounded, surf: parkour.surface, ground: onGrass, feet });
      if (runClock.state === 'running') ui.runTick(runClock.ms);
    } else if (runClock.state !== 'idle') runClock.cancel();
    if (coin) {
      audio.coin();
      feetPos.set(coin.x, coin.y, coin.z);
      sparks.emit({ position: feetPos, count: 14, color: palette.accent2, intensity: 2.2, speed: 3, life: 0.45, size: 0.12, drag: 3 });
      ui.setCoins(parkour.coinCount, parkour.coinsTotal, true);
    }

    // Punto seguro para reaparecer fuera del parkour.
    if (state.started && controller.grounded && parkour.courseLevel === 0) {
      safeTimer -= dt;
      if (safeTimer <= 0) {
        safeTimer = 0.2;
        if (collision.isSupported(feet)) safeSpot.set(feet.x, feet.y + 0.1, feet.z);
      }
    }
    // En las zonas altas no hace falta esperar toda la caída.
    const level = parkour.courseLevel;
    if (state.started && level >= 2 && !parkour.onGoalPad && !controller.grounded && feet.y < parkour.floorFor(level) - 6.5) respawn();

    // Contador de monedas y botón para volver, solo cuando corresponde.
    if (state.mode === 'explore') {
      const onCourse = level > 0 || (feet.x - play.x) ** 2 + (feet.z - play.z) ** 2 < (play.r + 1.5) ** 2;
      if (onCourse !== state.onCourseHud) {
        state.onCourseHud = onCourse;
        ui.showCoins(onCourse);
      }
      const canGoHome = level >= 2;
      if (canGoHome !== state.homeHud) {
        state.homeHud = canGoHome;
        ui.showHome(canGoHome);
      }
    }

    // Mundo.
    zones.update(dt, t, feet, state.mode === 'explore' && state.started);
    if (ui.promptVisible && state.activeZone) {
      prompt3D.set(state.activeZone.x, state.activeZone.promptY ?? 2.7, state.activeZone.z).project(camera);
      ui.placePrompt(((prompt3D.x + 1) / 2) * engine.width, ((1 - prompt3D.y) / 2) * engine.height);
    }
    keycaps.update(dt);
    screen.update(dt, t, camera);
    const dCoffee = Math.hypot(feet.x - spotCoffee.x, feet.z - spotCoffee.z);
    const coffeeNear = state.mode === 'coffee' ? 1 : THREE.MathUtils.clamp(1 - (dCoffee - 2) / 6, 0, 1);
    world.coffee.setNear(coffeeNear);
    world.update(dt, t, feet, state.mode === 'explore');
    sky.update(dt, t);
    wisps.update(t, coffeeNear);
    dust.update(dt);
    sparks.update(dt);
    mist.update(dt);
    banner.update(dt, t, camera);

    leafCtx.feet = feet;
    leafCtx.speed = controller.horizontalSpeed;
    leafCtx.grounded = controller.grounded;
    leafCtx.height = height;
    leaves.update(dt, t, leafCtx);
    windFx.update(dt, t);
    lanternsFx.update(dt, t);
    recordsBoard.update(dt);

    // Cámara.
    if (state.mode === 'intro') {
      introShot.position.set(Math.sin(t * 0.08) * 20 + 4, 15.5, Math.cos(t * 0.08) * 22 + 6);
      rig.setShot(introShot);
    }
    rig.setMotion(controller.velocity, controller.grounded, state.mode === 'explore' && state.started);
    // En vuelo la cámara se pega a la nube y se ubica detrás, un poco de costado
    // (salvo que el jugador la esté girando a mano).
    if (riding && (travel.phase === 'lift' || travel.phase === 'fly')) {
      rig.sharp = Math.min(1, rig.sharp + dt * 2.5);
      const manual = rig._dragging || rig._time - rig._lastManual < 2.5;
      if (!manual) rig.azimuth = dampAngle(rig.azimuth, travel.heading + Math.PI + camSide * 0.5, 1.4, dt);
    } else if (rig.sharp > 0) rig.sharp = Math.max(0, rig.sharp - dt * 1.2);
    rig.update(dt, feet);
  });

  // Compilar shaders antes de mostrar nada (evita tirones al empezar).
  rig.update(0, controller.feet);
  try {
    await engine.renderer.compileAsync(scene, camera);
  } catch {
    /* compileAsync no disponible: se compila al primer render */
  }
  ui.loaderProgress(1);
  engine.start();
  await nextFrame();

  // ── Inicio ────────────────────────────────────────────────────────────────
  const autostart = import.meta.env.DEV && new URLSearchParams(location.search).has('autostart');
  if (!autostart) await ui.loaderReady();
  audio.unlock();
  ui.setSound(audio.enabled);
  ui.hideLoader();
  state.started = true;
  state.mode = 'explore';
  controller.enabled = true;
  rig.blendSpeed = 0.55;
  rig.clearShot();
  setTimeout(() => (rig.blendSpeed = 0.75), 2200);
  hero.startWave(2.0);
  ui.setMode('explore');
  showTutorial();
  mp.connect();
  const initial = router.current;
  if (initial.name !== 'explore') setTimeout(() => applyRoute(initial), 400);

  // Utilidades de depuración (solo en desarrollo; no entran en la build).
  if (import.meta.env.DEV) {
    window.__mateo = { engine, world, controller, rig, hero, quests, audio, input, router, ui, parkour, leaves, collision, banner, state, respawn, lanternsFx, travel, tree, openBoard, closeBoard, mp, runClock, recordsBoard, screen };
    // Viaje directo a una zona (sin abrir el tablero): __travel(3)
    window.__travel = (level) => {
      state.mode = 'board';
      startTravel(level);
      return { phase: travel.phase, path: travel.pts?.length, total: +travel.total?.toFixed(1), T: +travel.T?.toFixed(2) };
    };
    let clock = performance.now();
    // Avanza N frames de 1/60 s simulando teclas: __sim(60, { hold: ['ArrowUp'] })
    window.__sim = (frames, { hold = [], press = [], release = [] } = {}) => {
      for (const c of release) {
        input.down.delete(c);
        if (c === 'Space') input.jumpHeld = false;
        input.emit('release', c);
      }
      for (const c of hold) input.down.add(c);
      for (const c of press) {
        input.down.add(c);
        if (c === 'Space') input.jumpHeld = true;
        input.emit('press', c);
      }
      const trace = [];
      for (let i = 0; i < frames; i++) {
        clock += 1000 / 60;
        engine._last = clock - 1000 / 60;
        engine._tick(clock);
        const f = controller.feet;
        if (i % 6 === 0) trace.push([+f.x.toFixed(2), +f.y.toFixed(2), +f.z.toFixed(2), controller.grounded ? 'G' : 'A']);
      }
      return trace;
    };
    // Vuela hacia target controlando con el joystick hasta tocar el piso.
    window.__fly = (target, { maxFrames = 240, doubleAtVy = null, stopGrounded = true } = {}) => {
      let f = 0;
      let d = false;
      while (f < maxFrames) {
        const p = controller.feet;
        const dx = target[0] - p.x;
        const dz = target[2] - p.z;
        const dist = Math.hypot(dx, dz);
        const az = rig._az;
        const wx = dist > 0.2 ? dx / dist : 0;
        const wz = dist > 0.2 ? dz / dist : 0;
        input.touch.active = true;
        input.touch.x = wx * Math.cos(az) - wz * Math.sin(az);
        input.touch.y = wx * Math.sin(az) + wz * Math.cos(az);
        if (doubleAtVy !== null && !d && !controller.grounded && controller.velocity.y < doubleAtVy) {
          window.__sim(1, { release: ['Space'] });
          window.__sim(1, { press: ['Space'] });
          d = true;
          f += 2;
        } else {
          window.__sim(1);
          f++;
        }
        if (stopGrounded && controller.grounded && f > 4) break;
        if (controller.position.y < -10) break;
      }
      input.touch.active = false;
      input.touch.x = input.touch.y = 0;
      window.__sim(1, { release: ['Space'] });
      return { at: controller.feet.toArray().map((v) => +v.toFixed(2)), f, g: controller.grounded, doubled: d };
    };
    // Piloto automático: camina hacia target [x, y, z] y salta a cierta
    // distancia (jumpAt) o en el borde (edge), con saltos extra opcionales.
    window.__pilot = (target, { jumpAt = 0, edge = false, double = false, triple = false, doubleVy = 1.5, maxFrames = 300 } = {}) => {
      let jumped = false;
      let doubled = false;
      let tripled = false;
      let left = false;
      let frames = 0;
      const log = [];
      while (frames < maxFrames) {
        const f = controller.feet;
        const dx = target[0] - f.x;
        const dz = target[2] - f.z;
        const dist = Math.hypot(dx, dz);
        // El joystick es relativo a la cámara: se convierte a su espacio.
        const az = rig._az;
        const wx = dist > 0.25 ? dx / dist : 0;
        const wz = dist > 0.25 ? dz / dist : 0;
        input.touch.active = true;
        input.touch.x = wx * Math.cos(az) - wz * Math.sin(az);
        input.touch.y = wx * Math.sin(az) + wz * Math.cos(az);
        let jumpNow = false;
        if (!jumped && controller.grounded) {
          if (jumpAt && dist < jumpAt) jumpNow = true;
          if (edge) {
            const save = controller.position.clone();
            controller.position.x += wx * 0.55;
            controller.position.z += wz * 0.55;
            const g = controller.groundBelow(3);
            controller.position.copy(save);
            if (g === null || g < f.y - 0.4) jumpNow = true;
          }
        }
        if (jumpNow) {
          window.__sim(1, { press: ['Space'] });
          jumped = true;
          log.push(`jump@${dist.toFixed(2)}`);
        } else if (double && jumped && !doubled && left && controller.velocity.y < doubleVy) {
          window.__sim(1, { release: ['Space'] });
          window.__sim(1, { press: ['Space'] });
          doubled = true;
          log.push('double');
        } else if (triple && doubled && !tripled && controller.velocity.y < doubleVy) {
          window.__sim(1, { release: ['Space'] });
          window.__sim(1, { press: ['Space'] });
          tripled = true;
          log.push('triple');
        } else window.__sim(1);
        frames++;
        if (jumped && !controller.grounded) left = true;
        if (left && controller.grounded) {
          log.push('landed');
          break;
        }
        if (controller.position.y < -10) {
          log.push('fell');
          break;
        }
      }
      input.touch.active = false;
      input.touch.x = input.touch.y = 0;
      window.__sim(1, { release: ['Space'] });
      const f = controller.feet;
      return { at: [+f.x.toFixed(2), +f.y.toFixed(2), +f.z.toFixed(2)], frames, log };
    };
  }
}

boot().catch((err) => {
  console.error(err);
  ui.loaderError('Something went wrong while starting the 3D world. Please reload the page.');
});
