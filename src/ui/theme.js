// Theme resolution. Study book, light and dark; every colour lives in src/ui/styles.css.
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
  if (m) m.setAttribute('content', t === 'dark' ? '#1B1F24' : '#EEF0EC');
  return t;
}
