// Public surface of the game-agnostic core (see BRIEF.md "Core API"). No DOM code anywhere in src/core.
export { createStore } from './storage.js';
export { migrate, SCHEMA, defaultRecord } from './schema.js';
export { merge } from './merge.js';
export { registerGame, getGames, getGame } from './registry.js';
export { SCHED } from './constants.js';
export { newItem, applyResult, isDue, nextMidnight } from './scheduler.js';
export { buildQueue, placementQueue, estimatePlacement, rushQueue, dueCount } from './queue.js';
export { tagAccuracy, mostMissedTags, moduleMastery, updateUnlocks, unlockManually, moduleStatus, dayStreak } from './stats.js';
export { isTaught, markTaught, drillReady, seedTaughtFromHistory } from './concepts.js';
export { createSession, resumeSession } from './session.js';
export { liveUserDrills, addUserDrill, deleteUserDrill, syncUserDrills } from './userdrills.js';
