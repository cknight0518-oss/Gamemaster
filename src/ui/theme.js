// Theme resolution. Park table (light) and park at night (dark); the colours live in styles.css and src/chess/css.js.
export function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { return 'light'; }
}
export function applyTheme(prefs) {
  const t = resolveTheme(prefs.theme || 'system');
  const r = document.documentElement;
  r.dataset.theme = t;
  r.dataset.calm = prefs.calm ? '1' : '0';
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', t === 'dark' ? '#1C2724' : '#E6E4DE');
  return t;
}
