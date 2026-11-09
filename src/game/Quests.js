import { Emitter } from '../core/emitter.js';

const KEY = 'mateo.quests';
export const QUEST_IDS = ['tutorial', 'sections', 'works', 'stars', 'summit', 'bounce', 'zones'];

// Pequeño sistema de logros guardado en localStorage.
export class Quests extends Emitter {
  constructor() {
    super();
    try {
      this.done = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      this.done = {};
    }
    this.visited = new Set();
    this.seenWorks = new Set();
  }

  has(id) {
    return !!this.done[id];
  }

  complete(id) {
    if (this.done[id]) return false;
    this.done[id] = true;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.done));
    } catch {
      /* noop */
    }
    this.emit('complete', id, this.count, this.total);
    return true;
  }

  get count() {
    return QUEST_IDS.filter((id) => this.done[id]).length;
  }

  get total() {
    return QUEST_IDS.length;
  }
}
