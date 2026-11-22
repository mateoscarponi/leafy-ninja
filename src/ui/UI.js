import { Emitter } from '../core/emitter.js';
import { drawRecords, fmtTime } from '../world/RecordsBoard.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad2 = (n) => String(n).padStart(2, '0');
const modeOf = (route) => (route.startsWith('/works') ? 'works' : route.startsWith('/about') ? 'about' : 'explore');

// Íconos de las zonas para el tablero del árbol de viajes (trazo, 32 × 32).
const svg = (d) => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ZONE_ICONS = [
  // 1 · la torre con su bandera
  svg('<path d="M10 28h12"/><path d="M11.5 28l1.5-14h6l1.5 14"/><path d="M12.5 14h7"/><path d="M16 14V4.5"/><path d="M16 5l6 2.6-6 2.6"/>'),
  // 2 · hongo saltarín
  svg('<path d="M4.5 17.5C4.5 10.6 9.6 6 16 6s11.5 4.6 11.5 11.5z"/><path d="M12.5 17.5v6.5a3.5 3.5 0 0 0 7 0v-6.5"/><circle cx="11" cy="12.5" r="1.4"/><circle cx="19.5" cy="11" r="1.4"/>'),
  // 3 · tablones que se mueven
  svg('<rect x="3.5" y="9" width="14" height="5" rx="1.6"/><rect x="14.5" y="19" width="14" height="5" rx="1.6"/><path d="M21 9.5h7"/><path d="M25.5 7l2.5 2.5-2.5 2.5"/><path d="M11 23.5H4"/><path d="M6.5 21L4 23.5 6.5 26"/>'),
  // 4 · viento de otoño
  svg('<path d="M4 12h14.5a3.5 3.5 0 1 0-3.5-3.5"/><path d="M4 17.5h20a3.5 3.5 0 1 1-3.5 3.5"/><path d="M4 23h9"/>'),
  // 5 · el Gran Roble
  svg('<path d="M16 28v-9"/><path d="M16 22l-4-3"/><path d="M16 20.5l4-3.5"/><path d="M9.5 18.5a5 5 0 0 1-1.3-9.6 6.5 6.5 0 0 1 12.2-2.7 5 5 0 0 1 5.6 7.4 4.2 4.2 0 0 1-3.2 4.9z"/>'),
  // 6 · farol de papel
  svg('<path d="M16 3.5v3"/><path d="M12 6.5h8"/><path d="M11.5 9C8 12 8 20 11.5 23h9c3.5-3 3.5-11 0-14z"/><path d="M16 9v14"/><path d="M12.5 23v1.5h7V23"/><path d="M16 24.5v4"/>'),
];
const LOCK_ICON = svg('<rect x="8" y="14" width="16" height="13" rx="2.6"/><path d="M11.5 14v-3.5a4.5 4.5 0 0 1 9 0V14"/><path d="M16 19.5v3"/>');
const TILTS = [-1.6, 1.2, -0.8, 1.5, -1.2, 0.9];

// Capa de interfaz en DOM (encima del canvas). Solo emite intenciones; la
// lógica del juego vive en main.js.
export class UI extends Emitter {
  constructor({ site, works, about, support, copy, isTouch }) {
    super();
    const $ = (s) => document.querySelector(s);
    this.$ = $;
    this.works = works;
    this.copy = copy;
    this.isTouch = isTouch;
    document.body.classList.toggle('is-touch', isTouch);

    // Encabezado: "Leafy Ninja".
    $('.logo-name').textContent = site.name;
    $('.role').innerHTML = site.role.map((l) => `<span>${esc(l)}</span>`).join('');
    document.title = `${site.name} — ${site.role[0]}`;

    // Navegación.
    this.navButtons = [...document.querySelectorAll('[data-route]')];
    for (const btn of this.navButtons) {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.emit('navigate', btn.dataset.route);
        btn.blur();
      });
      btn.addEventListener('pointerenter', () => this.emit('hover'));
    }

    // Works.
    const list = $('.works-list');
    this.workItems = works.map((w, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'works-item';
      b.innerHTML = `<span class="works-item-n">${pad2(i + 1)}</span><span class="works-item-t">${esc(w.title)}</span>`;
      b.addEventListener('click', () => {
        this.emit('work', i);
        b.blur();
      });
      b.addEventListener('pointerenter', () => this.emit('hover'));
      li.append(b);
      list.append(li);
      return b;
    });
    $('.works-prev').addEventListener('click', (e) => {
      this.emit('workStep', -1);
      e.currentTarget.blur();
    });
    $('.works-next').addEventListener('click', (e) => {
      this.emit('workStep', 1);
      e.currentTarget.blur();
    });
    // Cruz del recuadro: otra forma de salir de Works, igual que Escape.
    $('.works-close').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.emit('navigate', '/');
    });

    // About.
    $('.about-kicker').textContent = about.kicker;
    $('.about-title').textContent = about.title;
    $('.about-body').innerHTML = about.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('');
    $('.about-skills').innerHTML = about.skills.map((s) => `<li>${esc(s)}</li>`).join('');
    $('.about-exp').innerHTML = about.experience.map((x) => `<li><span class="when">${esc(x.when)}</span><span class="what">${esc(x.what)}</span></li>`).join('');
    $('.about-links').innerHTML = about.links
      .map((l, i) => `<a class="btn ${i === 0 ? 'btn-solid' : 'btn-ghost'}" href="${esc(l.href)}" ${l.href.startsWith('mailto:') ? '' : 'target="_blank" rel="noopener"'}>${esc(l.label)} ↗</a>`)
      .join('');

    this._buildSupport(support);

    // Prompt de interacción.
    this.prompt = $('.prompt');
    this.prompt.addEventListener('click', () => this.emit('interact'));
    this.prompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.emit('interact');
    });
    this.promptVisible = false;

    // Sonido.
    this.soundBtn = $('.sound-toggle');
    this.soundBtn.addEventListener('click', (e) => {
      this.emit('sound');
      e.currentTarget.blur();
    });
    this.nowPlaying = $('.now-playing');

    // Pausa (Esc): seguir jugando y volumen de la música.
    this.pauseEl = $('.pause');
    this.pauseResume = $('.pause-resume');
    this.pauseSlider = $('.pause-slider');
    this.pauseValue = $('.pause-value');
    this.pauseResume.addEventListener('click', () => this.emit('resume'));
    // En pantallas táctiles no hay Esc: un botón junto al título abre el menú.
    $('.menu-btn').addEventListener('click', () => this.emit('menu'));
    this.pauseNow = $('.pause-now');
    $('.pause-next').addEventListener('click', () => this.emit('next'));
    $('.pause-prev').addEventListener('click', () => this.emit('prev'));
    this._buildKeycaps();
    this.pauseEl.addEventListener('pointerdown', (e) => {
      if (e.target === this.pauseEl) this.emit('resume');
    });
    this.pauseSlider.addEventListener('input', () => {
      const v = Number(this.pauseSlider.value);
      this._syncSlider(v);
      this.emit('volume', v);
    });

    // Tutorial.
    this.tutorial = $('.tutorial');
    $('.tutorial-skip').addEventListener('click', (e) => {
      this.emit('skipTutorial');
      e.currentTarget.blur();
    });

    // Loader.
    this.loader = $('#loader');
    this.loaderFill = $('.loader-fill');
    this.loaderText = $('.loader-text');
    this.startBtn = $('.loader-start');

    this.toasts = $('.toasts');
    this.stats = $('.hud-stats');
    this.coinsValue = $('.coins-value');
    this.coinsBox = $('.coins-counter');
    this.homeBtn = $('.home-btn');
    this.homeBtn.addEventListener('click', (e) => {
      this.emit('home');
      e.currentTarget.blur();
    });
    this.flashEl = $('.flash');
    this._buildTravel(copy.travel);
    this._buildRecords(copy.records);
    this._buildNick();
  }

  setMode(mode) {
    document.body.dataset.mode = mode;
    // El tablero y el viaje en nube siguen siendo "explorar" para el menú.
    const nav = mode === 'board' || mode === 'travel' ? 'explore' : mode;
    for (const b of this.navButtons) {
      if (!b.classList.contains('pill')) continue;
      const active = modeOf(b.dataset.route) === nav;
      b.classList.toggle('active', active);
      b.setAttribute('aria-current', active ? 'page' : 'false');
    }
    this.$('.works-panel').setAttribute('aria-hidden', mode !== 'works');
    this.$('.works-nav').setAttribute('aria-hidden', mode !== 'works');
    this.$('.about-panel').setAttribute('aria-hidden', mode !== 'about');
    this.$('.support-panel').setAttribute('aria-hidden', mode !== 'coffee');
    if (mode === 'coffee') this.$('.support-panel .about-scroll').scrollTop = 0;
    else this._closeSupport();
    if (mode === 'about') this.$('.about-scroll').scrollTop = 0;
  }

  setWork(i) {
    const w = this.works[i];
    const $ = this.$;
    const panel = $('.works-panel');
    panel.classList.remove('swap');
    void panel.offsetWidth; // reinicia la animación
    panel.classList.add('swap');
    panel.style.setProperty('--work-color', w.color || 'var(--accent)');
    $('.works-index').textContent = `${pad2(i + 1)} / ${pad2(this.works.length)}`;
    $('.works-title').textContent = w.title;
    $('.works-meta').textContent = `${w.role} · ${w.year}`;
    $('.works-desc').textContent = w.description;
    $('.works-tags').innerHTML = (w.stack || []).map((s) => `<li>${esc(s)}</li>`).join('');
    const visit = $('.works-visit');
    const repo = $('.works-repo');
    visit.hidden = !w.link;
    if (w.link) visit.href = w.link;
    repo.hidden = !w.repo;
    if (w.repo) repo.href = w.repo;
    this.workItems.forEach((b, k) => b.classList.toggle('active', k === i));
  }

  // ── Café: métodos de pago ──────────────────────────────────────────────────
  _buildSupport(support) {
    const $ = this.$;
    this.support = support;
    $('.support-kicker').textContent = support.kicker;
    $('.support-title').textContent = support.title;
    $('.support-text').textContent = support.text;
    this.supportDetail = $('.support-detail');
    this.supportStatus = $('.support-status');
    const copyBtn = $('.support-copy');
    copyBtn.textContent = support.copy;
    copyBtn.addEventListener('click', async () => {
      if (!this.supportAddress) return;
      this.emit('click');
      try {
        await navigator.clipboard.writeText(this.supportAddress);
        copyBtn.textContent = support.copied;
        setTimeout(() => (copyBtn.textContent = support.copy), 1600);
      } catch {
        // Sin permiso para el portapapeles: se selecciona para copiar a mano.
        const range = document.createRange();
        range.selectNodeContents($('.support-address'));
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    });

    const box = $('.support-methods');
    this.supportButtons = support.methods.map((m) => {
      const ready = m.kind === 'link' ? !!m.url : !!m.address;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `support-method${ready ? '' : ' is-soon'}`;
      b.innerHTML = `<span class="support-method-label">${esc(m.label)}</span><span class="support-method-detail">${esc(ready ? m.detail : support.soon)}</span>`;
      b.addEventListener('click', () => {
        this.emit('click');
        this._selectSupport(m, b);
        b.blur();
      });
      b.addEventListener('pointerenter', () => this.emit('hover'));
      box.append(b);
      return b;
    });
  }

  _closeSupport() {
    if (this.supportDetail) this.supportDetail.hidden = true;
    if (this.supportStatus) this.supportStatus.textContent = '';
    this.supportAddress = '';
    this.supportButtons?.forEach((b) => b.classList.remove('active'));
  }

  _selectSupport(m, button) {
    this._closeSupport();
    button.classList.add('active');
    const ready = m.kind === 'link' ? !!m.url : !!m.address;
    if (!ready) {
      this.supportStatus.textContent = `${m.label}: ${this.support.soon}`;
      return;
    }
    if (m.kind === 'link') {
      window.open(m.url, '_blank', 'noopener');
      return;
    }
    const $ = this.$;
    this.supportAddress = m.address;
    $('.support-network').textContent = `${m.label} · ${m.network}`;
    $('.support-address').textContent = m.address;
    $('.support-warning').textContent = m.warning || '';
    this.supportDetail.hidden = false;
    this._drawQr(m.address);
  }

  // La librería del QR se descarga recién cuando hace falta.
  async _drawQr(text) {
    const canvas = this.$('.support-qr canvas');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    try {
      const { default: qrcode } = await import('qrcode-generator');
      if (text !== this.supportAddress) return;
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      const quiet = 3;
      const cell = Math.floor(canvas.width / (n + quiet * 2));
      const off = Math.floor((canvas.width - cell * n) / 2);
      ctx.fillStyle = '#FBF7EC';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#1E1612';
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          if (qr.isDark(y, x)) ctx.fillRect(off + x * cell, off + y * cell, cell, cell);
        }
      }
    } catch {
      this.$('.support-qr').hidden = true;
    }
  }

  // ── Árbol de viajes: tablero de madera con las zonas ───────────────────────
  // Apodo del jugador (multijugador). Aparece cuando hay conexión.
  _buildNick() {
    const form = document.querySelector('.nick');
    if (!form) return;
    const input = form.querySelector('.nick-input');
    this.nickForm = form;
    this.nickInput = input;
    this.nickName = '';
    const commit = () => {
      const v = input.value.replace(/\s+/g, ' ').trim();
      if ([...v].length >= 2 && v !== this.nickName) this.emit('nick', v);
      else input.value = this.nickName;
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      commit();
      input.blur();
    });
    input.addEventListener('blur', commit);
    input.addEventListener('input', () => form.querySelector('.nick-field')?.classList.remove('taken'));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = this.nickName;
        input.blur();
      }
      e.stopPropagation();
    });
  }

  // Apodo ocupado por otro jugador: el campo tiembla y vuelve al de antes.
  nickTaken() {
    if (!this.nickForm) return;
    this.nickInput.value = this.nickName;
    const f = this.nickForm.querySelector('.nick-field');
    f.classList.remove('taken');
    void f.offsetWidth;
    f.classList.add('taken');
    this.nickInput.placeholder = 'Taken: try another';
  }

  setNick({ name }) {
    if (!this.nickForm) return;
    this.nickName = name;
    this.nickInput.placeholder = 'Nickname';
    if (document.activeElement !== this.nickInput) this.nickInput.value = name;
    this.nickForm.hidden = false;
  }

  // ── Récords: panel grande (desde el anillo del cartel) y cronómetro ─────────
  _buildRecords(t) {
    const root = document.querySelector('.records');
    this.recordsCopy = t;
    this.recordsEl = root;
    this.recordsVisible = false;
    this.recordsCanvas = root.querySelector('.records-canvas');
    root.querySelector('.records-kicker').textContent = t.kicker;
    root.querySelector('.records-title').textContent = t.title;
    root.querySelector('.records-text').textContent = t.text;
    root.querySelector('.records-foot').textContent = this.isTouch ? t.hintTouch : t.hint;
    const close = root.querySelector('.records-close');
    close.setAttribute('aria-label', t.close);
    close.addEventListener('click', () => this.emit('travelClose'));
    root.addEventListener('pointerdown', (e) => {
      if (e.target === root) this.emit('travelClose');
    });
    this.runEl = document.querySelector('.run-clock');
    this.runZone = this.runEl.querySelector('.run-zone');
    this.runTime = this.runEl.querySelector('.run-time');
    this.runTag = this.runEl.querySelector('.run-tag');
  }

  // info: lo mismo que el cartel (zones, board) + pb (mejores propios).
  showRecords(info) {
    clearTimeout(this._recordsTimer);
    this.recordsInfo = info;
    this._drawRecordsPanel();
    this.recordsEl.classList.remove('closing');
    this.recordsEl.hidden = false;
    this.recordsVisible = true;
    requestAnimationFrame(() => this.recordsEl.querySelector('.records-close').focus({ preventScroll: true }));
  }

  // Si el panel está abierto y llega un récord nuevo, se redibuja.
  updateRecords(info) {
    if (!this.recordsVisible) return;
    Object.assign(this.recordsInfo, info);
    this._drawRecordsPanel();
  }

  _drawRecordsPanel() {
    const t = this.recordsCopy;
    const i = this.recordsInfo;
    drawRecords(this.recordsCanvas, { ...i, title: t.board, foot: t.foot, emptyText: t.empty });
    const lines = i.zones.map((z, k) => `${k + 1}. ${z.name}: ${i.board[k] ? `${i.board[k].name}, ${fmtTime(i.board[k].ms)} s` : t.empty}`);
    this.recordsCanvas.setAttribute('aria-label', lines.join('. '));
  }

  hideRecords() {
    if (!this.recordsVisible) return;
    this.recordsVisible = false;
    this.recordsEl.classList.add('closing');
    if (this.recordsEl.contains(document.activeElement)) document.activeElement.blur();
    clearTimeout(this._recordsTimer);
    this._recordsTimer = setTimeout(() => {
      this.recordsEl.hidden = true;
      this.recordsEl.classList.remove('closing');
    }, 420);
  }

  // Cronómetro arriba del disco. state: 'run' | 'done' | 'record' | 'pb' | 'off'.
  runClock(state, { zone, ms, flag } = {}) {
    const el = this.runEl;
    clearTimeout(this._runTimer);
    if (state === 'off') {
      el.classList.remove('on');
      return;
    }
    if (zone) {
      this.runZone.textContent = `Z${zone}`;
      if (flag) {
        this.runZone.style.background = flag[0];
        this.runZone.style.color = flag[1];
      }
    }
    if (ms != null) this.runTime.textContent = fmtTime(ms);
    el.classList.add('on');
    el.classList.toggle('done', state === 'done' || state === 'pb' || state === 'record');
    el.classList.toggle('record', state === 'record');
    this.runTag.textContent = state === 'record' ? this.recordsCopy.newRecord : state === 'pb' ? this.recordsCopy.newBest : '';
    if (state !== 'run') this._runTimer = setTimeout(() => el.classList.remove('on'), state === 'record' ? 5000 : 3500);
  }

  // Cada cuadro mientras corre (solo el número: barato).
  runTick(ms) {
    this.runTime.textContent = fmtTime(ms);
  }

  _buildTravel(t) {
    const $ = this.$;
    this.travelCopy = t;
    this.travelEl = $('.travel');
    this.travelList = $('.travel-zones');
    this.travelVisible = false;
    $('.travel-kicker').textContent = t.kicker;
    $('.travel-title').textContent = t.title;
    $('.travel-text').textContent = t.text;
    $('.travel-foot').textContent = this.isTouch ? t.hintTouch : t.hint;
    const close = $('.travel-close');
    close.setAttribute('aria-label', t.close);
    close.addEventListener('click', () => this.emit('travelClose'));
    // Tocar afuera del tablero lo cierra.
    this.travelEl.addEventListener('pointerdown', (e) => {
      if (e.target === this.travelEl) this.emit('travelClose');
    });
    this.travelList.addEventListener('click', (e) => {
      const btn = e.target.closest('.tz-card');
      if (!btn || btn.disabled) return;
      // En pantallas táctiles no hay "hover": el primer toque elige y el segundo viaja.
      if (this.isTouch && !btn.classList.contains('is-selected')) {
        this._selectTravel(btn);
        this.emit('click');
        return;
      }
      this.emit('travelGo', Number(btn.dataset.level));
    });
    // Pasar el mouse elige la tarjeta (muestra su botón para viajar).
    this.travelList.addEventListener('pointerover', (e) => {
      const btn = e.target.closest('.tz-card');
      if (!btn || btn.disabled || btn === this._travelHover) return;
      this._travelHover = btn;
      if (!this.isTouch) this._selectTravel(btn, false);
      this.emit('hover');
    });
  }

  _travelCard(z, i) {
    const t = this.travelCopy;
    const locked = z.status === 'locked';
    const name = locked ? '???' : z.name;
    const state = z.status === 'done' ? t.done : z.status === 'current' ? (z.lantern ? t.lantern : t.current) : t.locked;
    const action = locked
      ? `<span class="tz-hint">${esc(t.lockedHint.replace('{n}', z.level - 1))}</span>`
      : `<span class="tz-go">${esc(z.status === 'done' ? t.go : t.resume)}<i aria-hidden="true">→</i></span>`;
    const label = `${t.zoneLabel} ${z.level}: ${name}. ${state}`;
    return `<li class="tz tz-${z.status}" style="--flag:${z.flag[0]};--flag-ink:${z.flag[1]};--tilt:${TILTS[i % TILTS.length]}deg;--i:${i}">
      <button type="button" class="tz-card" data-level="${z.level}"${locked ? ' disabled' : ''} aria-label="${esc(label)}">
        <span class="tz-pin" aria-hidden="true"></span>
        <span class="tz-top"><span class="tz-num">${pad2(z.level)}</span><span class="tz-state">${esc(state)}</span></span>
        <span class="tz-icon" aria-hidden="true">${locked ? LOCK_ICON : ZONE_ICONS[(z.level - 1) % ZONE_ICONS.length]}</span>
        <span class="tz-name">${esc(name)}</span>
        ${action}
        ${z.status === 'done' ? '<span class="tz-stamp" aria-hidden="true">✓</span>' : ''}
      </button>
    </li>`;
  }

  _selectTravel(btn, focus = true) {
    for (const b of this.travelList.querySelectorAll('.tz-card')) b.classList.toggle('is-selected', b === btn);
    if (focus) btn.focus({ preventScroll: true });
  }

  // zones: [{ level, name, status: 'done' | 'current' | 'locked', flag: [fondo, tinta], lantern }]
  showTravel(zones) {
    clearTimeout(this._travelTimer);
    this.travelList.innerHTML = zones.map((z, i) => this._travelCard(z, i)).join('');
    this.travelEl.classList.remove('closing');
    this.travelEl.hidden = false;
    this.travelVisible = true;
    this._travelHover = null;
    // Arranca elegida la zona en curso (o la última conquistada).
    const open = [...this.travelList.querySelectorAll('.tz-card:not([disabled])')];
    const first = this.travelList.querySelector('.tz-current .tz-card') || open[open.length - 1];
    if (first) {
      first.classList.add('is-selected');
      requestAnimationFrame(() => first.focus({ preventScroll: true }));
    }
  }

  hideTravel() {
    if (!this.travelVisible) return;
    this.travelVisible = false;
    this.travelEl.classList.add('closing');
    if (this.travelEl.contains(document.activeElement)) document.activeElement.blur();
    clearTimeout(this._travelTimer);
    this._travelTimer = setTimeout(() => {
      this.travelEl.hidden = true;
      this.travelEl.classList.remove('closing');
    }, 420);
  }

  // Flechas: mueve la selección por la grilla salteando las bloqueadas.
  travelMove(dx, dy) {
    const cards = [...this.travelList.querySelectorAll('.tz-card')];
    if (!cards.length) return;
    const cols = Math.max(1, getComputedStyle(this.travelList).gridTemplateColumns.split(' ').length);
    let i = cards.findIndex((c) => c.classList.contains('is-selected'));
    if (i < 0) i = cards.indexOf(document.activeElement);
    if (i < 0) i = Math.max(0, cards.findIndex((c) => !c.disabled));
    else {
      const step = dx + dy * cols;
      let j = i + step;
      while (j >= 0 && j < cards.length && cards[j].disabled) j += step;
      if (j < 0 || j >= cards.length) return;
      i = j;
    }
    if (cards[i].disabled) return;
    this._selectTravel(cards[i]);
    this.emit('hover');
  }

  travelActivate() {
    const btn = this.travelList.querySelector('.tz-card.is-selected') || document.activeElement;
    if (btn && btn.classList?.contains('tz-card') && !btn.disabled) this.emit('travelGo', Number(btn.dataset.level));
  }

  showPrompt(text) {
    this.$('.prompt-text').textContent = text;
    this.prompt.classList.add('visible');
    this.prompt.setAttribute('aria-hidden', 'false');
    this.promptVisible = true;
  }

  hidePrompt() {
    this.prompt.classList.remove('visible');
    this.prompt.setAttribute('aria-hidden', 'true');
    this.promptVisible = false;
  }

  placePrompt(x, y) {
    this.prompt.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`;
  }

  toast(title, text, kind = 'quest') {
    // No apilar demasiados avisos (en celular tapan el juego).
    const max = window.innerWidth <= 760 ? 2 : 3;
    while (this.toasts.children.length >= max) this.toasts.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.innerHTML = `<span class="toast-icon" aria-hidden="true">${kind === 'star' ? '★' : '✦'}</span><div><p class="toast-title">${esc(title)}</p><p class="toast-text">${esc(text)}</p></div>`;
    this.toasts.append(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => {
      el.classList.remove('in');
      el.classList.add('out');
      setTimeout(() => el.remove(), 500);
    }, 3400);
  }

  setOnline(n) {
    const el = this.$('.online');
    el.hidden = n < 2;
    this.$('.online-value').textContent = `${n} online`;
  }

  setCoins(n, total, bump = false) {
    this.coinsValue.textContent = `${n}/${total}`;
    if (!bump) return;
    this.coinsBox.classList.remove('bump');
    void this.coinsBox.offsetWidth;
    this.coinsBox.classList.add('bump');
  }

  showCoins(on) {
    this.coinsBox.classList.toggle('visible', on);
  }

  showHome(on) {
    this.homeBtn.classList.toggle('visible', on);
  }

  // Destello que tapa el corte al reaparecer.
  flash() {
    const el = this.flashEl;
    el.classList.remove('run');
    void el.offsetWidth;
    el.classList.add('run');
  }

  setStats(text) {
    this.stats.textContent = text;
  }

  toggleStats() {
    document.body.classList.toggle('hide-stats');
  }

  setSound(on) {
    this.soundBtn.classList.toggle('off', !on);
    this.soundBtn.setAttribute('aria-pressed', String(on));
  }

  // "Tema - Autor" debajo del vinilo (vacío si suena la música generativa).
  // Teclas del cartel de controles: se hunden mientras el jugador las aprieta.
  _buildKeycaps() {
    const map = {
      ArrowUp: '.k-up', KeyW: '.k-up',
      ArrowLeft: '.k-left', KeyA: '.k-left',
      ArrowDown: '.k-down', KeyS: '.k-down',
      ArrowRight: '.k-right', KeyD: '.k-right',
      Space: '.k-space',
    };
    const held = new Set();
    const sync = () => {
      for (const sel of new Set(Object.values(map))) {
        const on = [...held].some((c) => map[c] === sel);
        document.querySelector(`.controls ${sel}`)?.classList.toggle('down', on);
      }
    };
    window.addEventListener('keydown', (e) => {
      if (!map[e.code] || e.target?.closest?.('input, textarea')) return;
      held.add(e.code);
      sync();
    });
    window.addEventListener('keyup', (e) => {
      if (held.delete(e.code)) sync();
    });
    window.addEventListener('blur', () => {
      held.clear();
      sync();
    });
  }

  setTrack(track) {
    const text = track ? `${track.title} - ${track.artist}` : '';
    if (this.pauseNow) this.pauseNow.textContent = text;
    if (this.nowPlaying.textContent === text) return;
    clearTimeout(this._trackTimer);
    this.nowPlaying.classList.add('swap');
    this._trackTimer = setTimeout(() => {
      this.nowPlaying.textContent = text;
      this.nowPlaying.title = text;
      this.nowPlaying.classList.remove('swap');
    }, 350);
  }

  showPause(on, volume) {
    this.pauseEl.hidden = !on;
    document.body.classList.toggle('paused', on);
    if (!on) return;
    this.pauseSlider.value = String(volume);
    this._syncSlider(volume);
    this.pauseResume.focus({ preventScroll: true });
  }

  _syncSlider(v) {
    this.pauseSlider.style.setProperty('--fill', `${v}%`);
    this.pauseValue.textContent = String(v);
  }

  setTutorial(step, total, text) {
    if (step < 0) {
      this.tutorial.classList.remove('visible');
      this.tutorial.setAttribute('aria-hidden', 'true');
      return;
    }
    this.$('.tutorial-step').textContent = text;
    this.$('.tutorial-dots').innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i < step ? 'done' : i === step ? 'current' : ''}"></i>`).join('');
    this.tutorial.classList.add('visible');
    this.tutorial.setAttribute('aria-hidden', 'false');
  }

  loaderProgress(p, text) {
    this.loaderFill.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
    if (text) this.loaderText.textContent = text;
  }

  loaderReady() {
    performance.mark('mateo:ready');
    this.loader.classList.add('ready');
    this.startBtn.textContent = this.isTouch ? this.copy.startTouch : this.copy.start;
    this.startBtn.hidden = false;
    return new Promise((resolve) => {
      const go = (e) => {
        if (e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab')) return;
        window.removeEventListener('keydown', go, true);
        this.loader.removeEventListener('pointerdown', go);
        resolve(e);
      };
      window.addEventListener('keydown', go, true);
      this.loader.addEventListener('pointerdown', go);
    });
  }

  hideLoader() {
    this.loader.classList.add('gone');
    document.body.classList.add('started');
    setTimeout(() => this.loader.remove(), 900);
  }

  loaderError(text) {
    this.loader.classList.add('error');
    this.loaderText.textContent = text;
  }
}
