// Theme resolution + generated felt texture (rendered once, reused).
let feltUrl = null;
function makeFelt() {
  if (feltUrl) return feltUrl;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const im = g.createImageData(128, 128);
    for (let i = 0; i < im.data.length; i += 4) {
      const v = 128 + (Math.random() * 2 - 1) * 70;
      im.data[i] = v; im.data[i + 1] = v; im.data[i + 2] = v; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    feltUrl = c.toDataURL('image/png');
  } catch (e) { feltUrl = ''; }
  return feltUrl;
}
export function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { return 'light'; }
}
export function applyTheme(prefs) {
  const t = resolveTheme(prefs.theme || 'system');
  const r = document.documentElement;
  r.dataset.theme = t;
  r.dataset.calm = prefs.calm ? '1' : '0';
  r.dataset.subtle = prefs.subtleTexture ? '1' : '0';
  const url = t === 'dark' ? makeFelt() : '';
  r.style.setProperty('--felt', url ? `url(${url})` : 'none');
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', t === 'dark' ? '#102019' : '#F2EDE3');
  return t;
}
