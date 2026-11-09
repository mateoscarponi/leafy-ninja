import { Ninja } from './Ninja.js';
import { Bot } from './Bot.js';

// ─────────────────────────────────────────────────────────────────────────────
//  PERSONAJES — registro de personajes jugables.
//  Para sumar uno nuevo, agregalo acá: cualquier clase con la misma API sirve
//  (root, update(dt, t, state), express(), startWave(), snap(); cheer() es
//  opcional). Después se puede armar un selector leyendo esta lista.
// ─────────────────────────────────────────────────────────────────────────────

export const CHARACTERS = {
  ninja: { label: 'Mini Ninja', create: (palette) => new Ninja(palette) },
  bot: { label: 'Bit', create: (palette) => new Bot(palette) },
};

export const DEFAULT_CHARACTER = 'ninja';
const KEY = 'mateo.character';

// Prioridad: ?character=bot en la URL, después lo guardado, después el default.
export function selectedCharacter() {
  const fromUrl = new URLSearchParams(location.search).get('character');
  if (fromUrl && CHARACTERS[fromUrl]) return fromUrl;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && CHARACTERS[saved]) return saved;
  } catch {
    /* almacenamiento bloqueado */
  }
  return DEFAULT_CHARACTER;
}

export function createCharacter(palette, id = selectedCharacter()) {
  return CHARACTERS[id].create(palette);
}

export function saveCharacter(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* noop */
  }
}
