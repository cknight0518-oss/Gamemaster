// Small DOM + formatting helpers (no framework).
/** The eye button that turns board help on and off (the Settings switch, from beside the board). onChange(on) after a flip. */
export function helpToggle(app, onChange) {
  const b = h('button', { class: 'iconbtn flat helptoggle', 'aria-label': 'Board help', onClick: () => { const on = !app.prefs().boardHelp; app.setPref('boardHelp', on); draw(); app.toast(on ? 'Board help on: threats and captures are ringed.' : 'Board help off.', 1800); onChange && onChange(on); } });
  const draw = () => { b.innerHTML = app.icon.eye; b.setAttribute('aria-pressed', String(!!app.prefs().boardHelp)); };
  draw();
  return b;
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(k.nodeType ? k : document.createTextNode(String(k)));
  }
}
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function humanize(tag) {
  if (!tag) return '';
  const s = String(tag).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function pct(x) { return Math.round((x || 0) * (x > 1 ? 1 : 100)); }
export function pct01(x) { return Math.round((x || 0) * 100); }
export function greeting(now = new Date()) {
  const hr = now.getHours();
  return hr < 5 ? 'Good evening' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}
export function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
export function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
export function fmtSeconds(ms) { return (ms / 1000).toFixed(1) + ' s'; }
export function dayLabel(ts, now = Date.now()) {
  const d = new Date(ts), n = new Date(now);
  const mid = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((mid(d) - mid(n)) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
export function dateLabel(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
export function shuffleSeed() { return (Date.now() ^ (Math.random() * 1e9)) >>> 0; }
export function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
export function paragraphs(text) { return String(text || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean); }

export async function copyText(text, fallbackTextarea) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* fall through */ }
  try {
    const ta = fallbackTextarea || h('textarea', { style: { position: 'fixed', opacity: 0 } });
    if (!fallbackTextarea) document.body.appendChild(ta);
    ta.value = text; ta.focus(); ta.select();
    const ok = document.execCommand('copy');
    if (!fallbackTextarea) ta.remove();
    return ok;
  } catch (e) { return false; }
}
/** Short module name for headers and cards: the module's `short` if set, else the first word of its title. */
export function moduleShort(m) { return m ? (m.short || String(m.title || '').split(/[ :]/)[0]) : ''; }
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
/** "seven" for 7, up to twenty; digits after that. */
export function numberWord(n) { return NUMBER_WORDS[n] || String(n); }
/** First letter in capitals. */
export function cap(s) { s = String(s == null ? '' : s); return s.charAt(0).toUpperCase() + s.slice(1); }
