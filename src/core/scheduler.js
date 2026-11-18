// Simplified SM-2. All functions are pure; "now" is always passed in.
import { SCHED } from './constants.js';
import { dayStart } from './util.js';

/** A brand-new item: never seen, not due. */
export const newItem = () => ({ interval: 0, ease: SCHED.startEase, due: 0, seen: 0 });

/** Local midnight that starts the day `days` days after today (days=1: tomorrow 00:00 local). */
export const nextMidnight = (now, days = 1) => dayStart(now, days);

const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Apply one answer to an item and return the NEW item (input untouched).
 * Correct: interval 0->1, 1->3, otherwise round(interval*ease); due = local midnight `interval` days out.
 * Miss: ease = max(1.3, ease-0.2), interval 0, due = tomorrow's local midnight. seen++ either way.
 */
export function applyResult(item, correct, now) {
  const it = { ...newItem(), ...(item || {}) };
  if (correct) {
    it.interval = it.interval <= 0 ? SCHED.firstInterval
      : it.interval === SCHED.firstInterval ? SCHED.secondInterval
      : Math.round(it.interval * it.ease);
    it.due = nextMidnight(now, it.interval);
  } else {
    it.ease = round2(Math.max(SCHED.minEase, it.ease - SCHED.missEaseDrop));
    it.interval = 0;
    it.due = nextMidnight(now, 1);
  }
  it.seen += 1;
  it.updatedAt = now;
  return it;
}

/** Due for review: it has been seen and its due time has passed. */
export const isDue = (item, now) => !!item && item.seen > 0 && item.due <= now;
