import { Emitter } from './emitter.js';

// ─────────────────────────────────────────────────────────────────────────────
//  CRONÓMETRO DE ZONA — mide cada zona por separado para los récords.
//
//  · Zona 1: arranca al pisar su primera plataforma (desde el pasto de la isla).
//  · Zona N: arranca al bajarse de la plataforma con bandera de la zona N-1.
//  · Para al pisar la plataforma con la bandera de esa zona.
//  · Caerse lo reinicia: volvés al punto de partida con el reloj en cero.
//    (Si reaparecés en un farol a mitad de zona, esa vuelta ya no cuenta: el
//    reloj espera a que salgas de nuevo desde el comienzo.)
//  · La pausa lo congela (el bucle no lo actualiza) y viajar o irse a otra
//    sección lo cancela.
//  · Sirve igual para zonas ya completadas: siempre se puede ir por el récord.
//
//  Eventos: 'start' (z), 'finish' (z, ms), 'cancel' (z).
// ─────────────────────────────────────────────────────────────────────────────
export class RunClock extends Emitter {
  constructor(zones) {
    super();
    this.zones = zones;
    this.state = 'idle'; // 'idle' | 'armed' | 'running'
    this.zone = 0;
    this.pad = null; // plataforma de largada (zonas 2+)
    this.t = 0; // segundos
  }

  get ms() {
    return Math.round(this.t * 1000);
  }

  /**
   * Una vez por cuadro (no en pausa).
   * surf: plataforma pisada (null en el aire o en el piso común).
   * ground: true si está parado en el pasto de la isla de juego.
   */
  update(dt, { grounded, surf, ground, feet }) {
    if (grounded && surf && surf.goal) {
      const z = surf.level - 1; // zona cuya bandera es esta plataforma
      if (this.state === 'running' && this.zone === z) this._finish();
      if (surf.level <= this.zones) this._arm(surf.level, surf);
      else this.cancel();
      return;
    }
    if (grounded && !surf && ground) {
      this._arm(1, null);
      return;
    }
    if (this.state === 'armed') {
      // Zona 2+: saltar en el lugar no lo arranca; cuenta recién al salir de
      // encima de la plataforma de largada (o al pisar otra cosa).
      if (this.zone === 1) {
        if (grounded && surf && surf.level === 1 && surf.first) this._start();
      } else if ((grounded && surf !== this.pad) || !this._over(this.pad, feet)) this._start();
    }
    if (this.state === 'running') this.t += dt;
  }

  // ¿Los pies están encima (en planta) de la plataforma?
  _over(pad, feet) {
    if (!pad || !feet) return false;
    return Math.abs(feet.x - pad.x) <= pad.hx + 0.3 && Math.abs(feet.z - pad.z) <= pad.hz + 0.3 && feet.y > pad.top - 1.5;
  }

  _arm(z, pad) {
    if (this.state === 'armed' && this.zone === z && this.pad === pad) return;
    if (this.state === 'running') this.emit('cancel', this.zone);
    this.state = 'armed';
    this.zone = z;
    this.pad = pad;
    this.t = 0;
  }

  _start() {
    this.state = 'running';
    this.t = 0;
    this.emit('start', this.zone);
  }

  _finish() {
    const z = this.zone;
    const ms = this.ms;
    this.state = 'idle';
    this.emit('finish', z, ms);
  }

  // Caída, viaje o cambio de sección: la vuelta en curso no cuenta.
  cancel() {
    if (this.state === 'running') this.emit('cancel', this.zone);
    this.state = 'idle';
    this.pad = null;
    this.t = 0;
  }
}
