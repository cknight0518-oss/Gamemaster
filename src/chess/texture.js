// Wood-grain board image, generated once per theme (and per "subtle" setting) with a canvas, cached as a
// data URL and used as the board's CSS background. cm-chessboard's squares are transparent, so the grain
// shows through. a1 is dark, so the image is symmetric under a 180 degree turn and works for both orientations.
// Without canvas (e.g. jsdom) a flat two-colour checkerboard SVG is used instead.

import { TOKENS } from './css.js';
import { seededRng } from './drills.js';

const cache = new Map();
const SIZE = 1024;

function flatBoard(t) {
  const q = 10;
  let rects = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    rects += '<rect x="' + f * q + '" y="' + r * q + '" width="' + q + '" height="' + q + '" fill="' + ((f + r) % 2 === 1 ? t.sqDark : t.sqLight) + '"/>';
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" preserveAspectRatio="none">' + rects + '</svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function renderTexture(theme, subtle) {
  const t = TOKENS[theme];
  let ctx = null, cv = null;
  try {
    cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (cv) { cv.width = SIZE; cv.height = SIZE; ctx = cv.getContext && cv.getContext('2d'); }
  } catch (e) { ctx = null; }
  if (!ctx) return flatBoard(t);

  const k = subtle ? 0.4 : 1;                 // grain contrast
  const rng = seededRng('gm-board-' + theme);
  const q = SIZE / 8;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const dark = (f + r) % 2 === 1;         // image coordinates, white at the bottom: a8 (0,0) is light
      const x = f * q, y = r * q;
      ctx.fillStyle = dark ? t.sqDark : t.sqLight;
      ctx.fillRect(x, y, q, q);
      const shift = (rng() - 0.5) * 0.12 * k;  // tiny tone difference between boards of the same colour
      ctx.fillStyle = shift > 0 ? 'rgba(255,240,210,' + shift + ')' : 'rgba(30,14,4,' + (-shift) + ')';
      ctx.fillRect(x, y, q, q);

      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, q, q); ctx.clip();
      ctx.translate(x + q / 2, y + q / 2);
      ctx.rotate((dark ? 0 : Math.PI / 2) + (rng() - 0.5) * 0.14);   // grain direction alternates
      ctx.lineCap = 'round';
      const streaks = 52;
      for (let i = 0; i < streaks; i++) {
        const yy = (rng() - 0.5) * q * 1.5;
        const amp = 1 + rng() * 6;
        const freq = 0.006 + rng() * 0.02;
        const ph = rng() * 6.283;
        const lw = 0.6 + rng() * 2.4;
        const lightStreak = rng() < 0.38;
        const a = (0.035 + rng() * 0.08) * k * (dark ? 1.15 : 0.85);
        ctx.strokeStyle = lightStreak ? 'rgba(255,236,200,' + a + ')' : 'rgba(44,22,6,' + a + ')';
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let xx = -q * 0.8; xx <= q * 0.8; xx += q / 12) {
          const py = yy + Math.sin(xx * freq + ph) * amp + Math.sin(xx * freq * 3.1 + ph * 2) * amp * 0.3;
          if (xx === -q * 0.8) ctx.moveTo(xx, py); else ctx.lineTo(xx, py);
        }
        ctx.stroke();
      }
      // a few darker pore lines
      for (let i = 0; i < 7; i++) {
        const yy = (rng() - 0.5) * q * 1.4;
        ctx.strokeStyle = 'rgba(30,12,2,' + (0.05 + rng() * 0.07) * k + ')';
        ctx.lineWidth = 0.5 + rng() * 0.7;
        ctx.beginPath(); ctx.moveTo(-q * 0.8, yy); ctx.lineTo(q * 0.8, yy + (rng() - 0.5) * 6); ctx.stroke();
      }
      ctx.restore();
    }
  }
  // fine speckle
  for (let i = 0; i < 9000; i++) {
    const px = rng() * SIZE, py = rng() * SIZE;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,240,210,' + 0.05 * k + ')' : 'rgba(30,14,4,' + 0.06 * k + ')';
    ctx.fillRect(px, py, 1.4, 1.4);
  }
  // soft sheen across the whole board
  const g = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  g.addColorStop(0, 'rgba(255,248,230,' + 0.08 * k + ')');
  g.addColorStop(0.5, 'rgba(255,248,230,0)');
  g.addColorStop(1, 'rgba(20,8,0,' + 0.09 * k + ')');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  try { return cv.toDataURL('image/jpeg', 0.88); } catch (e) { return flatBoard(t); }
}

/** Data URL of the board image for a theme ('light' | 'dark'); generated on first use, then cached. */
export function boardTexture(theme, subtle) {
  const th = theme === 'dark' ? 'dark' : 'light';
  const key = th + (subtle ? ':subtle' : '');
  let v = cache.get(key);
  if (!v) { v = renderTexture(th, !!subtle); cache.set(key, v); }
  return v;
}
