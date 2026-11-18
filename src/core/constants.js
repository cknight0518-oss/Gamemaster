// Tunable constants for the scheduler, queue builder, stats and session runner.
// Everything reads SCHED at call time, so tests (or a future settings screen) can tweak values.
export const SCHED = {
  startEase: 2.5,
  minEase: 1.3,
  missEaseDrop: 0.2,
  firstInterval: 1, // days after the first correct answer
  secondInterval: 3, // days after the second
  // queue mix (shares use round(); the "fresh" share is whatever is left of the length)
  mix: { due: 0.5, weak: 0.3, fresh: 0.2 },
  maxRun: 5, // max consecutive items sharing a primary tag
  requeueMin: 3, // a missed item comes back 3..5 positions later
  requeueMax: 5,
  tagWindow: 50, // tag accuracy: each tag's last 50 attempts
  tagMinAttempts: 5, // a tag is ranked "weakest" only with >= 5 attempts
  weakTagCount: 3,
  missedTagsWindow: 200,
  mastery: { window: 40, accuracy: 0.85, distinct: 40 },
  newBestMinStreak: 3, // record() reports newBest only for streaks of at least this length
  maxAttempts: 5000,
  maxSessions: 300,
  // drills the user made (e.g. from mistakes in their own games): live ones beyond `max` are dropped oldest first
  // when two devices' lists merge; deletion markers (tombstones) are kept for the newest `maxTombstones` deletions.
  userDrills: { max: 300, maxTombstones: 1000 },
  defaultLength: { quick: 10, learning: 20 },
  defaultBand: { min: 1000, max: 1600 },
  placement: { count: 15, lo: 800, hi: 2000, bandPad: 300, bandFloor: 800, bandCeil: 2200, roundTo: 50, modules: 2 },
  rush: { durationMs: 180000, maxMisses: 3, queueLength: 60 },
  fatigue: { block: 10, minItems: 20, drop: 0.25 },
};
