// Tiny DOM helpers shared by the renderer, lesson and review code.

/** h('div', {class:'x', onclick: fn, 'aria-label': 'y'}, child, 'text', ...) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

/** Timer bag: everything scheduled through it is cancelled together. */
export class Timers {
  constructor() { this.ids = new Set(); this.dead = false; }
  later(fn, ms) {
    if (this.dead) return 0;
    const id = setTimeout(() => { this.ids.delete(id); if (!this.dead) fn(); }, ms);
    this.ids.add(id);
    return id;
  }
  cancel(id) { clearTimeout(id); this.ids.delete(id); }
  cancelAll() { for (const id of this.ids) clearTimeout(id); this.ids.clear(); }
  destroy() { this.dead = true; this.cancelAll(); }
}

export function prefersReducedMotion() {
  try { return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
}

/** Never let a feedback hook (sound, vibration) break a drill. */
export function safe(fn) {
  return (...args) => { try { return fn && fn(...args); } catch (e) { return undefined; } };
}
