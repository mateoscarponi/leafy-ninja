// Audio con WebAudio. Los efectos se sintetizan. La música son temas en
// /music (lista en tracks.json, orden aleatorio en cada visita); si no hay
// temas, suena la música ambiente generativa de siempre.

const LS_KEY = 'mateo.sound';
const LS_VOLUME = 'mateo.music.volume';
const MUSIC_URL = '/music/tracks.json';
const MUSIC_BUS = 0.6; // ganancia del bus de música con el volumen por defecto
const DEFAULT_VOLUME = 70; // 0-100; en 70 suena igual que antes
// Sonoridad de la música al entrar al master (volumen por defecto). La
// generativa medía −27,2 LUFS; los temas (EDM con voces) van 1,3 dB abajo
// para que saltos y efectos se sigan oyendo claro.
const MUSIC_LUFS = -28.5;
const BAR = 6.4; // segundos por acorde
const CHORDS = [
  [53, 57, 60, 64], // Fmaj7
  [52, 55, 59, 62], // Em7
  [50, 53, 57, 60], // Dm7
  [48, 52, 55, 59], // Cmaj7
];
const PENTA = [72, 74, 76, 79, 81, 84];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    let stored = null;
    try {
      stored = localStorage.getItem(LS_KEY);
    } catch {
      /* almacenamiento bloqueado */
    }
    this.enabled = stored !== 'off';
    this.musicOn = false;
    this._timer = null;

    // Temas.
    let vol = NaN;
    try {
      vol = parseFloat(localStorage.getItem(LS_VOLUME));
    } catch {
      /* noop */
    }
    this.volume = Number.isFinite(vol) ? Math.min(100, Math.max(0, vol)) : DEFAULT_VOLUME;
    this.tracks = [];
    this.order = [];
    this.pos = -1;
    this.track = null;
    this.failed = 0;
    this.el = null;
    this.onTrack = null; // (tema | null) → la interfaz muestra "Tema - Autor"
    // Música compartida con la sala: { i, start } (start en ms de performance.now).
    // Con sync, el final de un tema lo decide la sala (onEnded avisa).
    this.sync = null;
    this.onEnded = null; // (índice) => void
    // Con sala, al arrancar se espera su tema un rato antes de elegir uno propio
    // (si no, suenan dos temas seguidos en el primer segundo).
    this.awaitSync = false;
  }

  // Cambia de tema con un fundido corto: baja el que suena, carga el nuevo y
  // lo sube. Evita el corte seco al saltar.
  _swap(t, seekTo) {
    const g = this.trackGain.gain;
    const lufs = Number.isFinite(t.lufs) ? t.lufs : -14;
    const level = Math.pow(10, (MUSIC_LUFS - lufs) / 20) / MUSIC_BUS;
    const now = this.ctx.currentTime;
    const playing = this.track && !this.el.paused;
    this.track = t;
    this.onTrack?.(t);
    clearTimeout(this._swapTimer);
    const go = () => {
      const s = this.ctx.currentTime;
      g.cancelScheduledValues(s);
      g.setValueAtTime(0, s);
      this.el.src = t.file;
      const start = () => {
        const at = seekTo ? seekTo() : 0;
        if (at === null) return; // el tema ya terminó para la sala
        if (at > 0.5) this.el.currentTime = at;
        if (this.musicOn) this.el.play().catch(() => {});
        const s2 = this.ctx.currentTime;
        g.cancelScheduledValues(s2);
        g.setValueAtTime(0, s2);
        g.linearRampToValueAtTime(level, s2 + 0.6);
      };
      if (this.el.readyState >= 1) start();
      else this.el.addEventListener('loadedmetadata', start, { once: true });
    };
    if (playing) {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.3);
      this._swapTimer = setTimeout(go, 320);
    } else go();
  }

  /** La sala manda el tema i, que empezó hace el ms. null = cada uno con su lista. */
  syncTo(i, el) {
    if (i == null || !this.tracks[i]) {
      this.sync = null;
      return;
    }
    this.sync = { i, start: performance.now() - Math.max(0, el || 0) };
    if (this.el && this.musicOn) this._loadSynced();
  }

  _loadSynced() {
    clearTimeout(this._waitTimer);
    const { i } = this.sync;
    const t = this.tracks[i];
    const want = () => {
      if (!this.sync || this.sync.i !== i) return null;
      const at = (performance.now() - this.sync.start) / 1000;
      if (Number.isFinite(this.el.duration) && at >= this.el.duration - 0.5) {
        this.onEnded?.(i);
        return null;
      }
      return at;
    };
    if (this.track !== t) return this._swap(t, want);
    // Mismo tema (volvió el sonido o se reconectó): se corrige solo si se corrió.
    const at = want();
    if (at === null) return;
    if (Math.abs(this.el.currentTime - at) > 1.5) this.el.currentTime = at;
    if (this.musicOn) this.el.play().catch(() => {});
  }

  get ready() {
    return !!this.ctx && this.enabled;
  }

  get musicLevel() {
    return MUSIC_BUS * Math.pow(this.volume / DEFAULT_VOLUME, 1.6);
  }

  // Lee la lista de temas. Sin lista (o vacía) queda la música generativa.
  async loadTracks(url = MUSIC_URL) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return;
      const list = await res.json();
      if (!Array.isArray(list) || !list.length) return;
      this.tracks = list.filter((t) => t && t.file);
      this.order = this._shuffle(this.tracks.map((_, i) => i));
      // Si la música generativa ya estaba sonando, pasa a los temas.
      if (this.musicOn && !this.el) {
        this._stopGenerative();
        this.musicOn = false;
        this._startMusic();
      }
    } catch {
      /* sin lista: música generativa */
    }
  }

  // Volumen de la música, 0-100 (se guarda).
  setMusicVolume(v) {
    this.volume = Math.min(100, Math.max(0, Math.round(v)));
    try {
      localStorage.setItem(LS_VOLUME, String(this.volume));
    } catch {
      /* noop */
    }
    if (this.ctx && this.musicOn) {
      const now = this.ctx.currentTime;
      this.music.gain.cancelScheduledValues(now);
      this.music.gain.setTargetAtTime(this.musicLevel, now, 0.08);
    }
  }

  _shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  unlock() {
    if (!this.ctx) this._init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (this.enabled) this._startMusic();
  }

  setEnabled(on) {
    this.enabled = on;
    try {
      localStorage.setItem(LS_KEY, on ? 'on' : 'off');
    } catch {
      /* noop */
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(on ? 1 : 0, now, 0.08);
    if (on) this._startMusic();
    else this._stopMusic();
  }

  _init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 1 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);

    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);

    // Reverb con respuesta al impulso generada.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.8);
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    this.reverb.connect(wet).connect(this.master);

    // Delay para los "plucks" de la música.
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = BAR / 16;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const dl = ctx.createBiquadFilter();
    dl.type = 'lowpass';
    dl.frequency.value = 2400;
    this.delay.connect(dl).connect(fb).connect(this.delay);
    dl.connect(this.music);
    dl.connect(this.reverb);

    // Ruido blanco reutilizable.
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  _impulse(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  _tone({ type = 'sine', f0 = 440, f1 = 0, t = 0, dur = 0.15, gain = 0.15, attack = 0.006, dest, send = 0 }) {
    const ctx = this.ctx;
    const now = ctx.currentTime + t;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, now);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(dest || this.sfx);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s).connect(this.reverb);
    }
    o.start(now);
    o.stop(now + dur + 0.05);
    return o;
  }

  _noise({ t = 0, dur = 0.1, gain = 0.1, type = 'bandpass', f0 = 1000, f1 = 0, q = 1, send = 0 }) {
    const ctx = this.ctx;
    const now = ctx.currentTime + t;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(f0, now);
    if (f1) filt.frequency.exponentialRampToValueAtTime(f1, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filt).connect(g).connect(this.sfx);
    if (send) {
      const s = this.ctx.createGain();
      s.gain.value = send;
      g.connect(s).connect(this.reverb);
    }
    src.start(now, Math.random() * 0.5);
    src.stop(now + dur + 0.05);
  }

  // ── Efectos ────────────────────────────────────────────────────────────────
  jump() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 360, f1: 760, dur: 0.16, gain: 0.16 });
    this._noise({ dur: 0.08, gain: 0.03, f0: 2200, q: 0.8 });
  }

  doubleJump() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 540, f1: 1180, dur: 0.18, gain: 0.14, send: 0.2 });
    this._tone({ type: 'sine', f0: 1080, f1: 1620, t: 0.05, dur: 0.14, gain: 0.07 });
    this._noise({ dur: 0.32, gain: 0.07, f0: 3200, f1: 500, q: 1.4 });
  }

  // Tercer salto: un remolino de aire con hojas.
  tripleJump() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 760, f1: 1500, dur: 0.2, gain: 0.11, send: 0.3 });
    this._tone({ type: 'sine', f0: 1520, f1: 2280, t: 0.06, dur: 0.16, gain: 0.05, send: 0.3 });
    this._noise({ dur: 0.45, gain: 0.08, f0: 900, f1: 4200, q: 1.2, send: 0.2 });
  }

  // Hojas pisadas: un susurro corto.
  leaves(strength = 0.5) {
    if (!this.ready) return;
    const s = Math.min(1, Math.max(0.15, strength));
    this._noise({ dur: 0.1 + s * 0.14, gain: 0.018 + s * 0.035, type: 'highpass', f0: 3200 + Math.random() * 1800, q: 0.7 });
    this._noise({ t: 0.03, dur: 0.07, gain: 0.012 + s * 0.02, f0: 5200 + Math.random() * 1600, q: 2 });
  }

  coin() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 1319, t: 0, dur: 0.1, gain: 0.08 });
    this._tone({ type: 'triangle', f0: 1976, t: 0.06, dur: 0.24, gain: 0.08, send: 0.3 });
  }

  // La bandera clavándose en el piso.
  plant() {
    if (!this.ready) return;
    this._tone({ type: 'sine', f0: 170, f1: 44, dur: 0.26, gain: 0.26 });
    this._noise({ dur: 0.12, gain: 0.12, type: 'lowpass', f0: 900 });
    this._tone({ type: 'square', f0: 420, f1: 280, dur: 0.05, gain: 0.04 });
  }

  // Fanfarria cálida al conquistar una zona.
  conquer() {
    if (!this.ready) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];
    notes.forEach((f, i) => this._tone({ type: 'triangle', f0: f, t: 0.08 + i * 0.085, dur: 0.75, gain: 0.075, send: 0.5 }));
    [261.63, 392, 523.25].forEach((f) => this._tone({ type: 'sine', f0: f, t: 0.5, dur: 1.5, gain: 0.05, attack: 0.08, send: 0.45 }));
    this._noise({ t: 0.05, dur: 0.9, gain: 0.03, f0: 2400, f1: 6400, q: 0.6, send: 0.4 });
  }

  land(strength = 1) {
    if (!this.ready) return;
    const s = Math.min(1, Math.max(0.15, strength));
    this._tone({ type: 'sine', f0: 150, f1: 52, dur: 0.14, gain: 0.16 * s });
    this._noise({ dur: 0.07, gain: 0.05 * s, type: 'lowpass', f0: 600 });
  }

  collect() {
    if (!this.ready) return;
    [1047, 1319, 1568, 2093].forEach((f, i) => this._tone({ type: 'triangle', f0: f, t: i * 0.055, dur: 0.28, gain: 0.08, send: 0.35 }));
  }

  quest() {
    if (!this.ready) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this._tone({ type: 'triangle', f0: f, t: i * 0.09, dur: 0.5, gain: 0.07, send: 0.45 }));
    this._tone({ type: 'sine', f0: 262, t: 0, dur: 1.1, gain: 0.05, attack: 0.05, send: 0.3 });
  }

  bounce() {
    if (!this.ready) return;
    const o = this._tone({ type: 'sine', f0: 180, f1: 900, dur: 0.38, gain: 0.16 });
    const lfo = this.ctx.createOscillator();
    const depth = this.ctx.createGain();
    lfo.frequency.value = 16;
    depth.gain.value = 40;
    lfo.connect(depth).connect(o.frequency);
    lfo.start();
    lfo.stop(this.ctx.currentTime + 0.42);
  }

  respawn() {
    if (!this.ready) return;
    this._tone({ type: 'sine', f0: 880, f1: 180, dur: 0.42, gain: 0.12 });
    this._tone({ type: 'triangle', f0: 440, f1: 880, t: 0.5, dur: 0.16, gain: 0.08 });
  }

  whoosh() {
    if (!this.ready) return;
    this._noise({ dur: 0.55, gain: 0.06, f0: 300, f1: 2600, q: 0.9, send: 0.25 });
  }

  // Ráfaga de viento: un soplido largo con hojas.
  gust() {
    if (!this.ready) return;
    this._noise({ dur: 1.4, gain: 0.055, f0: 240, f1: 900, q: 0.6, send: 0.3 });
    this._noise({ t: 0.15, dur: 1.0, gain: 0.018, type: 'highpass', f0: 3600, q: 0.6 });
  }

  // Aviso de ráfaga: un carillón de viento.
  windChime() {
    if (!this.ready) return;
    this._tone({ type: 'sine', f0: 1568, dur: 0.7, gain: 0.04, send: 0.5 });
    this._tone({ type: 'sine', f0: 2093, t: 0.1, dur: 0.6, gain: 0.03, send: 0.5 });
    this._tone({ type: 'sine', f0: 2637, t: 0.2, dur: 0.5, gain: 0.02, send: 0.5 });
  }

  // Farol que se enciende (checkpoint a mitad de zona).
  lantern() {
    if (!this.ready) return;
    this._noise({ dur: 0.22, gain: 0.03, f0: 1800, f1: 500, q: 1.2 });
    this._tone({ type: 'triangle', f0: 660, t: 0.04, dur: 0.2, gain: 0.08, send: 0.3 });
    this._tone({ type: 'triangle', f0: 990, t: 0.12, dur: 0.34, gain: 0.07, send: 0.4 });
  }

  // ── Árbol de las nubes ─────────────────────────────────────────────────────
  // El tablero de madera baja colgado: golpe seco, crujido de soga y rebote.
  boardOpen() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 196, f1: 150, dur: 0.12, gain: 0.12 });
    this._noise({ dur: 0.1, gain: 0.06, type: 'lowpass', f0: 900 });
    this._noise({ t: 0.06, dur: 0.45, gain: 0.012, f0: 2600, f1: 1100, q: 6 });
    this._tone({ type: 'triangle', f0: 247, f1: 185, t: 0.5, dur: 0.1, gain: 0.07 });
    this._noise({ t: 0.5, dur: 0.08, gain: 0.035, type: 'lowpass', f0: 800 });
  }

  boardClose() {
    if (!this.ready) return;
    this._noise({ dur: 0.3, gain: 0.03, f0: 700, f1: 2200, q: 0.8 });
    this._tone({ type: 'triangle', f0: 220, f1: 300, dur: 0.1, gain: 0.05 });
  }

  // Una nubecita baja de la copa: arpegio suave con aire.
  cloudCall() {
    if (!this.ready) return;
    [784, 988, 1175, 1568].forEach((f, i) => this._tone({ type: 'sine', f0: f, t: i * 0.07, dur: 0.5, gain: 0.045, send: 0.55 }));
    this._noise({ dur: 0.8, gain: 0.03, f0: 1800, f1: 600, q: 0.7, send: 0.3 });
  }

  // La nube se infla: un "fum" mullido.
  cloudPuff() {
    if (!this.ready) return;
    this._noise({ dur: 0.35, gain: 0.09, type: 'lowpass', f0: 1400, f1: 260, q: 0.7 });
    this._tone({ type: 'sine', f0: 140, f1: 260, dur: 0.22, gain: 0.08 });
    this._tone({ type: 'triangle', f0: 523, f1: 784, t: 0.05, dur: 0.18, gain: 0.04, send: 0.3 });
  }

  // Subirse a la nube: un rebote blandito.
  cloudHop() {
    if (!this.ready) return;
    this._tone({ type: 'sine', f0: 210, f1: 520, dur: 0.24, gain: 0.08 });
    this._noise({ dur: 0.18, gain: 0.04, type: 'lowpass', f0: 900, f1: 300 });
  }

  // Despegue: un soplido que sube.
  cloudLift() {
    if (!this.ready) return;
    this._noise({ dur: 1.1, gain: 0.07, f0: 260, f1: 2400, q: 0.8, send: 0.3 });
    this._tone({ type: 'sine', f0: 262, f1: 523, dur: 0.6, gain: 0.05, send: 0.3 });
  }

  // Viento del vuelo: ruido continuo que sigue la velocidad (set(0..1)).
  rideWind() {
    if (!this.ready) return { set() {}, stop() {} };
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = 0.7;
    filt.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    src.connect(filt).connect(g).connect(this.sfx);
    src.start();
    let stopped = false;
    return {
      set: (k) => {
        if (stopped) return;
        const now = ctx.currentTime;
        filt.frequency.setTargetAtTime(300 + k * 1500, now, 0.1);
        g.gain.setTargetAtTime(0.004 + k * 0.05, now, 0.12);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = ctx.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setTargetAtTime(0.0001, now, 0.15);
        src.stop(now + 0.9);
      },
    };
  }

  // La nube se deshace: destellos que bajan.
  cloudPop() {
    if (!this.ready) return;
    [2093, 1568, 1319, 1047].forEach((f, i) => this._tone({ type: 'triangle', f0: f, t: i * 0.06, dur: 0.3, gain: 0.04, send: 0.5 }));
    this._noise({ dur: 0.4, gain: 0.04, type: 'highpass', f0: 2600, send: 0.3 });
  }

  key() {
    if (!this.ready) return;
    this._tone({ type: 'square', f0: 2200, f1: 1400, dur: 0.035, gain: 0.025 });
    this._noise({ dur: 0.03, gain: 0.03, type: 'highpass', f0: 3000 });
  }

  hover() {
    if (!this.ready) return;
    this._tone({ type: 'sine', f0: 1760, dur: 0.05, gain: 0.03 });
  }

  click() {
    if (!this.ready) return;
    this._tone({ type: 'triangle', f0: 880, f1: 1320, dur: 0.09, gain: 0.08 });
  }

  // ── Música ambiente generativa ─────────────────────────────────────────────
  _startMusic() {
    if (this.musicOn || !this.ctx) return;
    this.musicOn = true;
    const now = this.ctx.currentTime;
    this.music.gain.cancelScheduledValues(now);
    if (this.tracks.length && this.failed < this.tracks.length) {
      this.music.gain.setTargetAtTime(this.musicLevel, now, 0.35);
      this._playTracks();
      return;
    }
    this.music.gain.setTargetAtTime(this.musicLevel, now, 1.2);
    this._bar = 0;
    this._nextBar = now + 0.15;
    this._schedule();
    this._timer = setInterval(() => this._schedule(), 300);
  }

  _stopMusic() {
    if (!this.musicOn) return;
    this.musicOn = false;
    this._stopGenerative();
    const now = this.ctx.currentTime;
    this.music.gain.cancelScheduledValues(now);
    this.music.gain.setTargetAtTime(0, now, 0.25);
    // El tema se pausa cuando ya bajó el volumen (sigue desde ahí al volver).
    if (this.el) {
      clearTimeout(this._pauseTimer);
      this._pauseTimer = setTimeout(() => {
        if (!this.musicOn) this.el.pause();
      }, 600);
    }
  }

  _stopGenerative() {
    clearInterval(this._timer);
    this._timer = null;
  }

  // ── Temas ──────────────────────────────────────────────────────────────────
  _playTracks() {
    clearTimeout(this._pauseTimer);
    if (!this.el) {
      const el = new Audio();
      el.preload = 'auto';
      el.addEventListener('ended', () => {
        if (this.sync) this.onEnded?.(this.sync.i);
        else this._nextTrack();
      });
      el.addEventListener('error', () => {
        // Tema que no carga: se saltea. Si fallan todos, música generativa.
        this.failed++;
        if (this.failed >= this.tracks.length) {
          this.track = null;
          this.onTrack?.(null);
          if (this.musicOn) {
            this.musicOn = false;
            this._startMusic();
          }
        } else this._nextTrack();
      });
      this.el = el;
      this.trackGain = this.ctx.createGain();
      this.ctx.createMediaElementSource(el).connect(this.trackGain).connect(this.music);
    }
    if (this.sync) this._loadSynced();
    else if (!this.track) {
      if (this.awaitSync) {
        // Hasta 2 s para que llegue el tema de la sala; si no, uno propio.
        clearTimeout(this._waitTimer);
        this._waitTimer = setTimeout(() => {
          if (!this.sync && !this.track && this.musicOn) this._nextTrack();
        }, 2000);
      } else this._nextTrack();
    } else this.el.play().catch(() => {});
  }

  /** Tema siguiente (dir 1) o anterior (dir -1), solo en este navegador. */
  step(dir = 1) {
    if (!this.el || !this.tracks.length || this.failed >= this.tracks.length) return false;
    if (dir < 0) this.pos = (this.pos - 2 + this.order.length * 2) % this.order.length;
    this._nextTrack();
    return true;
  }

  _nextTrack() {
    if (!this.tracks.length) return;
    this.pos++;
    if (this.pos >= this.order.length) {
      // Vuelta completa: otro orden, sin repetir el último tema al empezar.
      const last = this.order[this.order.length - 1];
      this.order = this._shuffle(this.order.slice());
      if (this.order.length > 1 && this.order[0] === last) [this.order[0], this.order[1]] = [this.order[1], this.order[0]];
      this.pos = 0;
    }
    // Cada tema se normaliza a la sonoridad de la música (medida al prepararlos).
    this._swap(this.tracks[this.order[this.pos]]);
  }

  _schedule() {
    if (!this.musicOn) return;
    // Si la pestaña estuvo oculta, no recuperar compases atrasados.
    if (this._nextBar < this.ctx.currentTime) this._nextBar = this.ctx.currentTime + 0.1;
    while (this._nextBar < this.ctx.currentTime + 1.5) {
      this._playBar(this._bar, this._nextBar);
      this._nextBar += BAR;
      this._bar++;
    }
  }

  _playBar(i, t) {
    const ctx = this.ctx;
    const chord = CHORDS[i % CHORDS.length];
    const end = t + BAR;

    // Pad: dos osciladores desafinados por nota, filtrados.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 680;
    lp.Q.value = 0.4;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0, t);
    padGain.gain.linearRampToValueAtTime(1, t + 2.2);
    padGain.gain.setValueAtTime(1, end - 0.8);
    padGain.gain.linearRampToValueAtTime(0, end + 1.6);
    lp.connect(padGain);
    padGain.connect(this.music);
    const padSend = ctx.createGain();
    padSend.gain.value = 0.5;
    padGain.connect(padSend).connect(this.reverb);
    for (const n of chord) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(n);
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.value = 0.016;
        o.connect(g).connect(lp);
        o.start(t);
        o.stop(end + 1.8);
      }
    }

    // Bajo suave.
    const b = ctx.createOscillator();
    b.type = 'sine';
    b.frequency.value = mtof(chord[0] - 12);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0, t);
    bg.gain.linearRampToValueAtTime(0.07, t + 1.2);
    bg.gain.setValueAtTime(0.07, end - 0.6);
    bg.gain.linearRampToValueAtTime(0, end + 0.8);
    b.connect(bg).connect(this.music);
    b.start(t);
    b.stop(end + 1);

    // Plucks pentatónicos aleatorios con delay.
    for (let k = 0; k < 8; k++) {
      if (Math.random() > 0.4) continue;
      const tt = t + k * (BAR / 8) + Math.random() * 0.04;
      const n = PENTA[Math.floor(Math.random() * PENTA.length)];
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = mtof(n);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.exponentialRampToValueAtTime(0.035, tt + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 1.3);
      o.connect(g);
      g.connect(this.music);
      g.connect(this.delay);
      o.start(tt);
      o.stop(tt + 1.4);
    }
  }
}
