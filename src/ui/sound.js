// Synthesized wooden clack etc. AudioContext is created on the first user gesture.
let ac = null, noiseBuf = null;
export const sound = { enabled: true };

function ensure() {
  if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return ac; }
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ac = new C();
    noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.06), ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  } catch (e) { ac = null; }
  return ac;
}
export function unlockAudio() { ensure(); }
export function installAudioUnlock() {
  const on = () => { ensure(); };
  window.addEventListener('pointerdown', on, { once: true, capture: true });
  window.addEventListener('keydown', on, { once: true, capture: true });
}
function tone(freq, dur, gain, type = 'sine', when = 0) {
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.6), t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
function clack(center, gain, lowHz) {
  const t = ac.currentTime;
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = center; bp.Q.value = 1.4;
  const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  src.connect(bp).connect(g).connect(ac.destination); src.start(t);
  tone(lowHz, 0.04, gain * 0.5);
}
export function play(kind) {
  if (!sound.enabled) return;
  const a = ensure(); if (!a || a.state === 'suspended') return;
  try {
    if (kind === 'move') clack(1100, 0.5, 150);
    else if (kind === 'capture') clack(800, 0.8, 110);
    else if (kind === 'good') { tone(520, 0.16, 0.05); tone(780, 0.22, 0.05, 'sine', 0.09); }
    else if (kind === 'bad') tone(150, 0.22, 0.12);
    else if (kind === 'trophy') { tone(523, 0.3, 0.05); tone(659, 0.3, 0.05, 'sine', 0.12); tone(784, 0.5, 0.05, 'sine', 0.24); }
  } catch (e) { /* ignore */ }
}
export function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } }
