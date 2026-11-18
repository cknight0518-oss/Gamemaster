// Small dependency-free helpers shared by the core files.

/** JSON with recursively sorted keys; undefined/function values skipped like JSON.stringify. */
export function stableStringify(v) {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number': return Number.isFinite(v) ? String(v) : 'null';
    case 'string': case 'boolean': return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) {
        let s = '[';
        for (let i = 0; i < v.length; i++) {
          const x = v[i];
          s += (i ? ',' : '') + (x === undefined || typeof x === 'function' ? 'null' : stableStringify(x));
        }
        return s + ']';
      }
      const keys = Object.keys(v).sort();
      let s = '{', first = true;
      for (const k of keys) {
        const x = v[k];
        if (x === undefined || typeof x === 'function') continue;
        s += (first ? '' : ',') + JSON.stringify(k) + ':' + stableStringify(x);
        first = false;
      }
      return s + '}';
    }
    default: return 'null';
  }
}

/** Deep clone via JSON (records are plain JSON by design). */
export function clone(v) {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

/** FNV-1a 32-bit string hash -> unsigned int. Used for shard assignment and seeds. */
export function hash32(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Numeric or string seed -> uint32. */
export function seedFrom(x) {
  if (typeof x === 'number' && Number.isFinite(x)) return (Math.floor(x) ^ Math.floor(x / 4294967296)) >>> 0;
  return hash32(x === undefined ? 'default' : String(x));
}

/** mulberry32 PRNG: deterministic given the seed. Returns () => float in [0,1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** In-place Fisher-Yates shuffle with the given rng; returns the array. */
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

/** Local-midnight timestamp for the day containing ts, shifted by `days` calendar days (DST-safe). */
export function dayStart(ts, days = 0) {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
}

export function withTimeout(promise, ms, label = 'timeout') {
  let t;
  const timer = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label)), ms); });
  return Promise.race([Promise.resolve(promise), timer]).finally(() => clearTimeout(t));
}

export const randomId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
