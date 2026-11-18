// Game registry. The shell never imports a game directly; games register themselves.
const games = new Map();
const indexes = new WeakMap();

/** Register (or replace) a game object. Validates the parts the core relies on. */
export function registerGame(game) {
  if (!game || typeof game.id !== 'string' || !game.id) throw new Error('registerGame: game.id is required');
  if (!Array.isArray(game.modules) || !Array.isArray(game.drills)) throw new Error('registerGame: modules[] and drills[] are required');
  const ids = new Set();
  for (const d of game.drills) {
    if (!d || typeof d.id !== 'string') throw new Error('registerGame: every drill needs a string id');
    if (ids.has(d.id)) throw new Error('registerGame: duplicate drill id ' + d.id);
    ids.add(d.id);
    if (!Array.isArray(d.tags)) d.tags = [];
  }
  const mods = new Set();
  for (const m of game.modules) {
    if (!m || typeof m.id !== 'string') throw new Error('registerGame: every module needs a string id');
    if (mods.has(m.id)) throw new Error('registerGame: duplicate module id ' + m.id);
    mods.add(m.id);
  }
  games.set(game.id, game);
  indexes.delete(game);
  return game;
}

export function unregisterGame(id) { return games.delete(id); } // internal/test helper, not part of the shell API
export const getGames = () => [...games.values()];
export const getGame = (id) => games.get(id) || null;

/**
 * Cached lookups for a game: drills by id, drills by module (in drill order), module index by id.
 * Rebuilt when game.drills changes length or the game bumps game.drillsVersion (user drills added or removed).
 */
export function gameIndex(game) {
  let ix = indexes.get(game);
  if (ix && ix.n === game.drills.length && ix.v === (game.drillsVersion || 0)) return ix;
  ix = { n: game.drills.length, v: game.drillsVersion || 0, byId: new Map(), byModule: new Map(), moduleIndex: new Map() };
  game.modules.forEach((m, i) => { ix.moduleIndex.set(m.id, i); ix.byModule.set(m.id, []); });
  for (const d of game.drills) {
    ix.byId.set(d.id, d);
    if (!ix.byModule.has(d.moduleId)) ix.byModule.set(d.moduleId, []);
    ix.byModule.get(d.moduleId).push(d);
  }
  indexes.set(game, ix);
  return ix;
}
