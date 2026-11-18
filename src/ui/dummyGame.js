// Tiny second game, used to prove the shell is game-agnostic. Registered only when Settings > Advanced > Show test game is on.
export function createDummyGame() {
  const drills = [
    { id: 'cf:1', moduleId: 'cf1', type: 'flip', tags: ['coin'], difficulty: null, payload: { answer: 0, q: 'The coin landed heads. Which button says so?' } },
    { id: 'cf:2', moduleId: 'cf1', type: 'flip', tags: ['coin'], difficulty: null, payload: { answer: 1, q: 'The coin landed tails. Which button says so?' } },
  ];
  return {
    id: 'coinflip', name: 'Coin flip', version: 1, isTest: true,
    modules: [{ id: 'cf1', title: 'Heads or tails', level: 'adult', lessonCard: { title: 'Heads or tails', body: 'A test module with two drills. Pick the button that matches the coin.\n\nIt exists only to check that the shell can host a second game.', example: null }, drillIds: drills.map(d => d.id) }],
    drills, drillTypes: ['flip'],
    eligible: () => true,
    render(drill, container, onResult, ctx) {
      const t0 = Date.now(); let done = false;
      const mk = (label, i) => { const b = document.createElement('button'); b.className = 'btn big block'; b.style.marginTop = '10px'; b.textContent = label;
        b.addEventListener('click', () => { if (done) return; done = true; const ok = i === drill.payload.answer; ctx.sound && ctx.sound(ok ? 'good' : 'bad'); onResult({ correct: ok, timeMs: Date.now() - t0, detail: { choice: i } }); });
        return b; };
      const p = document.createElement('p'); p.textContent = drill.payload.q;
      container.append(p, mk('Heads', 0), mk('Tails', 1));
      ctx.onStatus && ctx.onStatus('Heads or tails');
      return { destroy() { container.textContent = ''; } };
    },
  };
}
