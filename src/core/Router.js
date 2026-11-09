import { Emitter } from './emitter.js';

// Router mínimo con History API: "/", "/works", "/works/:id", "/about" y "/coffee".
export class Router extends Emitter {
  constructor() {
    super();
    window.addEventListener('popstate', () => this.emit('change', this.current));
  }

  get current() {
    return Router.parse(location.pathname);
  }

  static parse(pathname) {
    const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    if (parts[0] === 'works') return { name: 'works', id: parts[1] || null, path: pathname };
    if (parts[0] === 'about') return { name: 'about', id: null, path: pathname };
    if (parts[0] === 'coffee') return { name: 'coffee', id: null, path: pathname };
    return { name: 'explore', id: null, path: '/' };
  }

  go(path, { replace = false } = {}) {
    if (path !== location.pathname) {
      if (replace) history.replaceState({}, '', path);
      else history.pushState({}, '', path);
    }
    this.emit('change', this.current);
  }
}
