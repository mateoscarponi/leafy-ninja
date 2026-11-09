import { makeCanvas, canvasTexture, roundRect } from '../world/textures.js';

const FW = 336;
const FH = 224;

// Cara del robot: una pantalla dibujada en canvas. Solo se redibuja cuando
// cambia la expresión, el parpadeo o hacia dónde mira.
export class BotFace {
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
    this._nextBlink = 1.5 + Math.random() * 2;
    this._key = '';
    this.draw();
  }

  update(dt) {
    this._nextBlink -= dt;
    if (this._nextBlink <= 0) {
      this._blinkT = 0.17;
      this._nextBlink = Math.random() < 0.2 ? 0.25 : 2.2 + Math.random() * 3.4;
    }
    if (this._blinkT > 0) {
      this._blinkT = Math.max(0, this._blinkT - dt);
      this.blink = 1 - Math.abs((this._blinkT / 0.17) * 2 - 1);
    } else this.blink = 0;

    const key = `${this.expr}|${Math.round(this.blink * 4)}|${Math.round(this.lookX * 4)}|${Math.round(this.lookY * 3)}`;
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
    ctx.fillStyle = p.botScreen;
    roundRect(ctx, 0, 0, FW, FH, 48);
    ctx.fill();
    const g = ctx.createLinearGradient(0, 0, FW * 0.4, FH);
    g.addColorStop(0, 'rgba(160,190,255,0.12)');
    g.addColorStop(0.55, 'rgba(160,190,255,0)');
    ctx.fillStyle = g;
    roundRect(ctx, 0, 0, FW, FH, 48);
    ctx.fill();

    const ox = this.lookX * 16;
    const oy = this.lookY * 10;
    const L = { x: FW / 2 - 64 + ox, y: FH / 2 - 8 + oy };
    const R = { x: FW / 2 + 64 + ox, y: FH / 2 - 8 + oy };
    const eye = p.botEye;
    ctx.fillStyle = eye;
    ctx.strokeStyle = eye;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = eye;
    ctx.shadowBlur = 18;

    const pill = (e) => {
      const h = Math.max(9, 66 * (1 - this.blink));
      roundRect(ctx, e.x - 20, e.y - h / 2, 40, h, Math.min(20, h / 2));
      ctx.fill();
    };
    const arc = (e) => {
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(e.x, e.y + 16, 26, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    };
    const ring = (e) => {
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 23, 0, Math.PI * 2);
      ctx.stroke();
    };
    const cross = (e) => {
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(e.x - 18, e.y - 18);
      ctx.lineTo(e.x + 18, e.y + 18);
      ctx.moveTo(e.x + 18, e.y - 18);
      ctx.lineTo(e.x - 18, e.y + 18);
      ctx.stroke();
    };
    const chevron = (e, dir) => {
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(e.x - 17 * dir, e.y - 22);
      ctx.lineTo(e.x + 17 * dir, e.y);
      ctx.lineTo(e.x - 17 * dir, e.y + 22);
      ctx.stroke();
    };
    const focus = (e, dir) => {
      const h = Math.max(9, 60 * (1 - this.blink));
      ctx.beginPath();
      ctx.moveTo(e.x - 20, e.y + h / 2);
      ctx.lineTo(e.x - 20, e.y - h / 2 + (dir > 0 ? 0 : 14));
      ctx.lineTo(e.x + 20, e.y - h / 2 + (dir > 0 ? 14 : 0));
      ctx.lineTo(e.x + 20, e.y + h / 2);
      ctx.closePath();
      ctx.lineWidth = 8;
      ctx.fill();
      ctx.stroke();
    };
    const heart = (e) => {
      const s = 25;
      ctx.fillStyle = p.botBlush;
      ctx.shadowColor = p.botBlush;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y + s * 0.9);
      ctx.bezierCurveTo(e.x - s * 1.6, e.y - s * 0.1, e.x - s * 0.7, e.y - s * 1.3, e.x, e.y - s * 0.42);
      ctx.bezierCurveTo(e.x + s * 0.7, e.y - s * 1.3, e.x + s * 1.6, e.y - s * 0.1, e.x, e.y + s * 0.9);
      ctx.fill();
      ctx.fillStyle = eye;
      ctx.shadowColor = eye;
    };
    const smile = () => {
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(FW / 2 + ox * 0.6, FH / 2 + 36 + oy, 15, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    };
    const mouthO = () => {
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(FW / 2 + ox * 0.6, FH / 2 + 46 + oy, 9, 0, Math.PI * 2);
      ctx.stroke();
    };
    const blush = () => {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.botBlush;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.ellipse(L.x - 36, L.y + 40, 19, 10, 0, 0, Math.PI * 2);
      ctx.ellipse(R.x + 36, R.y + 40, 19, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    switch (this.expr) {
      case 'happy':
        arc(L);
        arc(R);
        smile();
        blush();
        break;
      case 'wink':
        pill(L);
        arc(R);
        smile();
        blush();
        break;
      case 'squint':
        chevron(L, 1);
        chevron(R, -1);
        smile();
        break;
      case 'surprised':
        ring(L);
        ring(R);
        mouthO();
        break;
      case 'dizzy':
        cross(L);
        cross(R);
        mouthO();
        break;
      case 'love':
        heart(L);
        heart(R);
        smile();
        blush();
        break;
      case 'focus':
        focus(L, 1);
        focus(R, -1);
        break;
      default:
        pill(L);
        pill(R);
    }

    // Líneas de barrido de pantalla.
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < FH; y += 4) ctx.fillRect(0, y, FW, 1.5);
    ctx.restore();
  }
}
