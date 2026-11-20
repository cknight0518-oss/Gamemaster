// "Ask the coach" panel: a small chat on top of the artifact `sample` capability, with optional dictation (mic) and tts (read aloud).
// Every capability may be null; the panel then says so and the rest of the page keeps working.
//
//   coachAvailable() -> Promise<{sample, dictation, tts}>   (booleans)
//   createCoachPanel(host, { title, system, context, tools, starters, speakReplies }) -> { destroy(), ask(text), setContext(fn?) }
import { h, clear } from './util.js';

const MODEL = 'claude-sonnet-5-5';

// ---- capabilities ----
async function claudeUse(name) {
  const t0 = Date.now();
  while (!(typeof window !== 'undefined' && window.claude && window.claude.use)) {
    if (Date.now() - t0 >= 5000) return null;
    await new Promise(r => setTimeout(r, 100));
  }
  try { return (await window.claude.use(name)) || null; } catch (e) { return null; }
}

let capsP = null, capsAt = 0, capsFound = false;
async function loadCaps() {
  const [sample, dictation, tts] = await Promise.all([claudeUse('sample'), claudeUse('dictation'), claudeUse('tts')]);
  return { sample, dictation, tts };
}
function getCaps() {
  // cache a successful lookup for the page; re-check a miss after 10 s (window.claude can appear late)
  if (!capsP || (!capsFound && Date.now() - capsAt > 10000)) {
    capsAt = Date.now();
    capsP = loadCaps().then(c => { capsFound = !!(c.sample || c.dictation || c.tts); return c; });
  }
  return capsP;
}
export async function coachAvailable() {
  const c = await getCaps();
  return { sample: !!c.sample, dictation: !!c.dictation, tts: !!c.tts };
}

// ---- css ----
const CSS = `
.gm-coach{margin-top:18px;padding:14px;border:1px solid var(--line);border-radius:var(--r,18px);background:var(--surface)}
.gm-coach-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.gm-coach-head h3{margin:0}
.gm-coach button{font:inherit}
.gm-coach-btn{min-height:44px;min-width:44px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-weight:600;cursor:pointer}
.gm-coach-btn.on{background:var(--btnBg,var(--accent));color:var(--btnInk,#fff);border-color:transparent}
.gm-coach-btn.primary{background:var(--btnBg,var(--accent));color:var(--btnInk,#fff);border-color:transparent}
.gm-coach-btn:disabled{opacity:.45;cursor:default}
.gm-coach-chips{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 10px}
.gm-coach-chip{min-height:44px;padding:6px 14px;border-radius:22px;border:1px solid var(--line);background:var(--pillBg,var(--surface));color:var(--ink);cursor:pointer;font-size:14px}
.gm-coach-log{display:flex;flex-direction:column;gap:10px;max-height:340px;overflow:auto;margin:6px 0}
.gm-coach-msg{padding:10px 12px;border-radius:12px;font-size:15px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
.gm-coach-msg.user{align-self:flex-end;background:var(--pillBg,var(--track));max-width:90%}
.gm-coach-msg.coach{align-self:flex-start;border:1px solid var(--line);max-width:100%}
.gm-coach-msg.err{border-color:var(--badLine,var(--bad));color:var(--bad)}
.gm-coach-meta{display:flex;gap:10px;align-items:center;margin-top:6px;font-size:12px;color:var(--muted)}
.gm-coach-meta button{min-height:36px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--muted);cursor:pointer}
.gm-coach-form{display:flex;gap:8px;align-items:flex-end;margin-top:8px}
.gm-coach-form textarea{flex:1;min-width:0;min-height:48px;max-height:140px;padding:10px 12px;border-radius:12px;border:1.5px solid var(--line);background:var(--surface);color:var(--ink);font:15px/1.4 var(--sans,system-ui,sans-serif);resize:vertical}
.gm-coach-note{font-size:14px;color:var(--muted);margin:4px 0}
`;
function injectCss() {
  if (document.getElementById('gm-coach-css')) return;
  const s = document.createElement('style');
  s.id = 'gm-coach-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function plainForSpeech(text) {
  return String(text).replace(/[*_`#>]/g, '').replace(/\s+\n/g, '\n').slice(0, 1990);
}

export function createCoachPanel(host, opts = {}) {
  injectCss();
  const o = Object.assign({ title: 'Ask the coach', system: '', context: () => '', tools: [], starters: [], speakReplies: false }, opts);
  let getContext = o.context;
  let dead = false, busy = false, abort = null;
  let caps = null;
  let speakOn = !!o.speakReplies;
  const history = [];    // completed turns: [{role:'user'|'assistant', content}]

  const root = h('section', { class: 'gm-coach', 'aria-label': o.title });
  const titleEl = h('h3', { text: o.title });
  const headRight = h('div', { style: { display: 'flex', gap: '8px' } });
  root.append(h('div', { class: 'gm-coach-head' }, titleEl, headRight));
  const body = h('div');
  root.append(body);
  host.appendChild(root);
  body.append(h('div', { class: 'gm-coach-note', text: 'Checking whether the coach is available…' }));

  let log, input, sendBtn, stopBtn, micBtn, speakBtn, chips;
  let dict = null, tts = null, sample = null;

  const scrollDown = () => { if (log) log.scrollTop = log.scrollHeight; };
  // opts.formatReply(text) -> Node: how a coach reply is drawn (plain text without it); opts.speechText(text) -> text to read aloud
  const showReply = (el, text) => {
    if (o.formatReply) { try { clear(el); el.append(o.formatReply(text)); return; } catch (e) { /* fall back to plain text */ } }
    el.textContent = text;
  };

  function unavailable(msg) {
    clear(body); clear(headRight);
    body.append(h('div', { class: 'gm-coach-note', role: 'status', text: msg || 'Coach unavailable here.' }));
  }

  function build() {
    clear(body);
    if (o.starters && o.starters.length) {
      chips = h('div', { class: 'gm-coach-chips', role: 'group', 'aria-label': 'Suggested questions' },
        o.starters.map(s => h('button', { type: 'button', class: 'gm-coach-chip', text: s, onclick: () => ask(s) })));
      body.append(chips);
    }
    log = h('div', { class: 'gm-coach-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation with the coach' });
    body.append(log);
    input = h('textarea', { 'aria-label': 'Your question for the coach', placeholder: 'Ask about this game…', rows: 2,
      onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); } } });
    sendBtn = h('button', { type: 'button', class: 'gm-coach-btn primary', text: 'Send', onclick: () => ask() });
    stopBtn = h('button', { type: 'button', class: 'gm-coach-btn', text: 'Stop', hidden: true, onclick: () => { if (abort) abort.abort(); } });
    stopBtn.hidden = true;
    const form = h('div', { class: 'gm-coach-form' }, input);
    if (dict) {
      micBtn = h('button', { type: 'button', class: 'gm-coach-btn', 'aria-label': 'Dictate your question', 'aria-pressed': 'false', text: 'Mic', onclick: () => toggleMic() });
      form.append(micBtn);
    }
    form.append(sendBtn, stopBtn);
    body.append(form);
    if (tts) {
      speakBtn = h('button', { type: 'button', class: 'gm-coach-btn' + (speakOn ? ' on' : ''), 'aria-pressed': String(speakOn), text: 'Read replies aloud',
        onclick: () => {
          speakOn = !speakOn;
          speakBtn.classList.toggle('on', speakOn); speakBtn.setAttribute('aria-pressed', String(speakOn));
          if (!speakOn) { try { tts.stop(); } catch (e) { /* ignore */ } }
        } });
      headRight.append(speakBtn);
    }
  }

  // ---- dictation ----
  let listening = false, dictBase = '', dictFinal = '';
  function showDictation(partial) {
    input.value = (dictBase + (dictFinal ? (dictBase ? ' ' : '') + dictFinal : '') + (partial ? ' ' + partial : '')).replace(/^\s+/, '');
  }
  function toggleMic() {
    if (!dict) return;
    if (listening) { Promise.resolve().then(() => dict.stop()).catch(() => {}); return; }
    dictBase = input.value.trim(); dictFinal = '';
    try {
      const p = dict.start();             // called directly in the click handler
      if (p && p.catch) p.catch(err => micError(err));
    } catch (err) { micError(err); }
  }
  function micError(err) {
    const code = err && err.code;
    if (code === 'not_granted') { if (micBtn) micBtn.hidden = true; dict = null; }
    else addMsg('coach', 'Dictation could not start' + (code === 'busy' ? ' (the voice is speaking)' : '') + '. You can still type.', { err: true });
  }
  function wireDictation() {
    try {
      dict.onPartial(({ text }) => { if (!dead) showDictation(text); });
      dict.onFinal(({ text }) => { if (dead) return; dictFinal += (dictFinal ? ' ' : '') + String(text || '').trim(); showDictation(''); });
      dict.onState(({ state }) => {
        listening = state === 'listening';
        if (micBtn) { micBtn.classList.toggle('on', listening); micBtn.setAttribute('aria-pressed', String(listening)); micBtn.textContent = listening ? 'Stop mic' : 'Mic'; }
      });
    } catch (e) { /* ignore */ }
  }

  // ---- messages ----
  function addMsg(who, text, { err = false } = {}) {
    const el = h('div', { class: 'gm-coach-msg ' + (who === 'user' ? 'user' : 'coach') + (err ? ' err' : '') });
    const t = h('div', { class: 'gm-coach-text', text });
    el.append(t);
    log.append(el); scrollDown();
    return { el, t };
  }

  async function speak(text) {
    if (!tts) return;
    let t = text;
    if (o.speechText) { try { t = o.speechText(text); } catch (e) { t = text; } }
    try { await tts.speak(plainForSpeech(t)); } catch (e) { if (e && e.code === 'not_granted' && speakBtn) { speakBtn.hidden = true; tts = null; } }
  }

  function setBusy(b) {
    busy = b;
    if (sendBtn) { sendBtn.disabled = b; stopBtn.hidden = !b; }
    if (input) input.disabled = b;
    if (chips) chips.querySelectorAll('button').forEach(x => { x.disabled = b; });
  }

  async function ask(text) {
    if (dead || busy || !sample) return;
    const q = String(text != null ? text : (input ? input.value : '')).trim();
    if (!q) return;
    if (input) input.value = '';
    if (listening) { try { dict.stop(); } catch (e) { /* ignore */ } }
    addMsg('user', q);
    const reply = addMsg('coach', '…');
    setBusy(true);
    abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let ctxText = '';
    try { ctxText = String(getContext() || ''); } catch (e) { ctxText = ''; }
    const sys = typeof o.system === 'function' ? o.system() : o.system;
    const last = sys + '\n\n=== Current data (fresh for this question) ===\n' + ctxText + '\n=== End of data ===\n\nChris asks: ' + q;
    const input_ = history.concat([{ role: 'user', content: last }]);
    const sampleOpts = { onText: ev => { if (ev && typeof ev.text === 'string') { showReply(reply.t, ev.text); scrollDown(); } }, model: MODEL, modelTier: 'default', cache: false };
    if (abort) sampleOpts.signal = abort.signal;
    if (o.tools && o.tools.length) sampleOpts.tools = o.tools;
    try {
      const res = await sample(input_, sampleOpts);
      if (dead) return;
      const out = String((res && res.text) || reply.t.textContent || '').trim();
      if (out) showReply(reply.t, out); else reply.t.textContent = 'The coach sent an empty reply. Try asking again.';
      if (out) {
        history.push({ role: 'user', content: q }, { role: 'assistant', content: out });
        // earlier turns carry only the bare question; the instructions and data ride on the latest one
        const meta = h('div', { class: 'gm-coach-meta' });
        const model = res && (res.modelApplied || res.model);
        if (model) meta.append(h('span', { text: 'Answered by ' + model }));
        if (tts) meta.append(h('button', { type: 'button', text: 'Listen', 'aria-label': 'Read this reply aloud', onclick: () => speak(out) }));
        reply.el.append(meta);
        if (speakOn) speak(out);
      }
    } catch (err) {
      if (dead) return;
      const code = err && err.code;
      if (abort && abort.signal.aborted) {
        reply.t.textContent = (reply.t.textContent && reply.t.textContent !== '…' ? reply.t.textContent + '\n' : '') + '(stopped)';
      } else if (code === 'not_granted') {
        unavailable('Coach unavailable here: access was not granted.');
        return;
      } else if (code === 'rate_limited') {
        reply.el.classList.add('err'); reply.t.textContent = 'The coach is busy right now. Try again in a minute.';
      } else {
        reply.el.classList.add('err'); reply.t.textContent = 'The coach could not answer. Try again in a moment.';
      }
    } finally {
      abort = null;
      if (!dead) setBusy(false);
    }
  }

  getCaps().then(c => {
    if (dead) return;
    sample = c.sample; dict = c.dictation; tts = c.tts;
    if (!sample) { unavailable(o.unavailableText || 'Coach unavailable here. It works when this page is open in the Claude app or on claude.ai.'); return; }
    build();
    if (dict) wireDictation();
  });

  return {
    destroy() {
      if (dead) return;
      dead = true;
      if (abort) { try { abort.abort(); } catch (e) { /* ignore */ } }
      try { tts && tts.stop(); } catch (e) { /* ignore */ }
      try { listening && dict && dict.stop(); } catch (e) { /* ignore */ }
      if (root.parentNode) root.parentNode.removeChild(root);
    },
    ask(text) { return ask(text); },
    setContext(fn) { if (typeof fn === 'function') getContext = fn; },
  };
}
