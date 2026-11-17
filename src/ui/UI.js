import { Emitter } from '../core/emitter.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad2 = (n) => String(n).padStart(2, '0');
const modeOf = (route) => (route.startsWith('/works') ? 'works' : route.startsWith('/about') ? 'about' : 'explore');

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

    // Encabezado: "mateo.dev ©26’".
    $('.logo-name').textContent = site.name;
    $('.logo-year').textContent = site.year;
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
    this.starsValue = $('.stars-value');
    this.starsBox = $('.stars-counter');
    this.coinsValue = $('.coins-value');
    this.coinsBox = $('.coins-counter');
    this.homeBtn = $('.home-btn');
    this.homeBtn.addEventListener('click', (e) => {
      this.emit('home');
      e.currentTarget.blur();
    });
    this.flashEl = $('.flash');
  }

  setMode(mode) {
    document.body.dataset.mode = mode;
    for (const b of this.navButtons) {
      if (!b.classList.contains('pill')) continue;
      const active = modeOf(b.dataset.route) === mode;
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

  setStars(n, total) {
    this.starsValue.textContent = `${n}/${total}`;
    this.starsBox.classList.remove('bump');
    void this.starsBox.offsetWidth;
    this.starsBox.classList.add('bump');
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
  setTrack(track) {
    const text = track ? `${track.title} - ${track.artist}` : '';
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
