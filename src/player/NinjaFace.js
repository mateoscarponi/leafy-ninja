import { makeCanvas, canvasTexture, roundRect } from '../world/textures.js';

const FW = 512;
const FH = 176;

// Rostro del mini ninja: la franja de piel que deja ver la capucha, dibujada en
// canvas. Solo se redibuja cuando cambia la expresión, el parpadeo o la mirada.
export class NinjaFace {
  constructor(palette) {
    this.p = palette;
    this.canvas = makeCanvas(FW, FH);
    this.ctx = this.canvas.getContext('2d');
    this.texture = canvasTexture(this.canvas, { anisotropy: 4 });
    this.expr = 'neutral';
    this.lookX = 0;
    this.lookY = 0;
    this.blink = 0;
    this._blinkT = 0;
    this._nextBlink = 1.4 + Math.random() * 2;
    this._key = '';
    this.draw();
  }

  update(dt) {
    this._nextBlink -= dt;
    if (this._nextBlink <= 0) {
      this._blinkT = 0.16;
      this._nextBlink = Math.random() < 0.2 ? 0.26 : 2.2 + Math.random() * 3.2;
    }
    if (this._blinkT > 0) {
      this._blinkT = Math.max(0, this._blinkT - dt);
      this.blink = 1 - Math.abs((this._blinkT / 0.16) * 2 - 1);
    } else this.blink = 0;

    const key = `${this.expr}|${Math.round(this.blink * 3)}|${Math.round(this.lookX * 4)}|${Math.round(this.lookY * 3)}`;
    if (key !== this._key) {
      this._key = key;
      this.draw();
      this.texture.needsUpdate = true;
    }
  }

  draw() {
    const ctx = this.ctx;
    const p = this.p;
    ctx.save();
    ctx.clearRect(0, 0, FW, FH);

    // Piel, con esquinas redondeadas (lo de afuera es transparente).
    ctx.fillStyle = p.ninjaSkin;
    roundRect(ctx, 34, 12, FW - 68, FH - 24, 62);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-atop';
    const shade = ctx.createLinearGradient(0, 12, 0, 62);
    shade.addColorStop(0, 'rgba(70,40,20,0.55)');
    shade.addColorStop(1, 'rgba(70,40,20,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, FW, FH);
    ctx.globalCompositeOperation = 'source-over';

    const ox = this.lookX * 16;
    const oy = this.lookY * 7;
    const L = { x: FW / 2 - 84 + ox, y: FH / 2 + 4 + oy };
    const R = { x: FW / 2 + 84 + ox, y: FH / 2 + 4 + oy };
    const ink = p.ninjaEye;
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const shine = (e, s = 1) => {
      ctx.save();
      ctx.fillStyle = '#FFFDF6';
      ctx.beginPath();
      ctx.ellipse(e.x - 9 * s, e.y - 15 * s, 9 * s, 11 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(e.x + 9 * s, e.y + 13 * s, 4.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const round = (e) => {
      const h = Math.max(7, 42 * (1 - this.blink));
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, 26, h, 0, 0, Math.PI * 2);
      ctx.fill();
      if (this.blink < 0.6) shine(e);
    };
    const arc = (e) => {
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(e.x, e.y + 15, 27, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    };
    const wide = (e) => {
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, 30, 44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.fillStyle = '#FFFDF6';
      ctx.beginPath();
      ctx.arc(e.x, e.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const cross = (e) => {
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(e.x - 21, e.y - 21);
      ctx.lineTo(e.x + 21, e.y + 21);
      ctx.moveTo(e.x + 21, e.y - 21);
      ctx.lineTo(e.x - 21, e.y + 21);
      ctx.stroke();
    };
    const chevron = (e, dir) => {
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(e.x - 20 * dir, e.y - 24);
      ctx.lineTo(e.x + 20 * dir, e.y);
      ctx.lineTo(e.x - 20 * dir, e.y + 24);
      ctx.stroke();
    };
    const focus = (e, dir) => {
      const h = Math.max(7, 34 * (1 - this.blink));
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + 6, 25, h, 0, 0, Math.PI * 2);
      ctx.fill();
      if (this.blink < 0.6) shine({ x: e.x, y: e.y + 8 }, 0.8);
      // Ceja seria.
      ctx.save();
      ctx.fillStyle = p.ninjaSkin;
      ctx.beginPath();
      ctx.moveTo(e.x - 36, e.y - 46 + (dir > 0 ? 0 : 20));
      ctx.lineTo(e.x + 36, e.y - 46 + (dir > 0 ? 20 : 0));
      ctx.lineTo(e.x + 36, e.y - 20 + (dir > 0 ? 18 : 0));
      ctx.lineTo(e.x - 36, e.y - 20 + (dir > 0 ? 0 : 18));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(e.x - 32, e.y - 26 + (dir > 0 ? 0 : 18));
      ctx.lineTo(e.x + 32, e.y - 26 + (dir > 0 ? 18 : 0));
      ctx.stroke();
    };
    const heart = (e) => {
      const s = 27;
      ctx.save();
      ctx.fillStyle = p.rust;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y + s * 0.95);
      ctx.bezierCurveTo(e.x - s * 1.7, e.y - s * 0.1, e.x - s * 0.72, e.y - s * 1.35, e.x, e.y - s * 0.42);
      ctx.bezierCurveTo(e.x + s * 0.72, e.y - s * 1.35, e.x + s * 1.7, e.y - s * 0.1, e.x, e.y + s * 0.95);
      ctx.fill();
      ctx.restore();
    };
    const blush = () => {
      ctx.save();
      ctx.fillStyle = p.ninjaBlush;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.ellipse(L.x - 46, L.y + 34, 25, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(R.x + 46, R.y + 34, 25, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    switch (this.expr) {
      case 'happy':
        arc(L);
        arc(R);
        blush();
        break;
      case 'wink':
        round(L);
        arc(R);
        blush();
        break;
      case 'squint':
        chevron(L, 1);
        chevron(R, -1);
        break;
      case 'surprised':
        wide(L);
        wide(R);
        break;
      case 'dizzy':
        cross(L);
        cross(R);
        break;
      case 'love':
        heart(L);
        heart(R);
        blush();
        break;
      case 'focus':
        focus(L, 1);
        focus(R, -1);
        break;
      default:
        round(L);
        round(R);
    }
    ctx.restore();
  }
}
