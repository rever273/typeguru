/** The numbers the Key Builder rules are made of: the presses a key is judged on, the limits, and speed against time. */

/**
 * Speed and errors are taken over the latest presses, each counted once whatever lesson it was in. The newest `full` presses count in full, the
 * `fading` ones before them `fade` for every lesson they are older than the lesson where the full part ends, anything older not at all. So a
 * figure is that of the presses themselves, whether a letter comes once in a lesson or thirty times, and one slow or wrong press moves it by its
 * share of the presses. A lesson reports a key's mean time and its wrong presses, not each press, so its presses count as equal.
 */
export interface PressWindow {
  full: number;
  fading: number;
  fade: number;
}
/** a key: its time over the clean presses (keys-guided-v9, D175), its errors over all presses (D252) */
export const KEY_WINDOW: PressWindow = { full: 100, fading: 100, fade: 0.9 };
/**
 * The keyboard: the errors that decide whether a next letter opens, over the presses of all letters together (D252). A lesson has some 125 of
 * them, so these are about the latest eight lessons in full and eight more fading. The sizes come from simulated learners (ten kinds, three
 * languages): smaller ones let careless typists through on a lucky stretch, larger ones keep old mistakes of somebody who has improved.
 */
export const BOARD_WINDOW: PressWindow = { full: 1000, fading: 1000, fade: 0.9 };
/** the best speed of a key counts from this many timed lessons on: one lucky first lesson is not the best ever */
export const BEST_FROM_LESSONS = 3;

/** default: the keys count as accurate with at most 5% wrong presses */
export const DEFAULT_MIN_ACCURACY = 0.95;
/**
 * A few wrong presses can be chance. Errors are held against the learner only when they are above the limit beyond it: the lower Wilson bound at
 * z = 1 (about 84%, one-sided) of the error rate over the presses it was measured on.
 */
export const ERROR_Z = 1;
/** lower Wilson score bound of a share p observed over n trials */
export function wilsonLower(p: number, n: number, z = ERROR_Z): number {
  if (n <= 0) return 0;
  const z2 = z * z;
  return Math.max(0, (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n));
}

/** letters open from the start (D160: three for each hand) */
export const MIN_KEYS = 6;
/** a letter opened by progress stays in focus until it has this many timed lessons (D175) */
export const NEW_KEY_FOCUS_LESSONS = 3;
/** timed lessons every open key needs before the next letter opens, by how many are open */
export const minKeyLessons = (openKeys: number): number => (openKeys <= 8 ? 1 : openKeys <= 10 ? 2 : 3);

/**
 * A mean time of a key outside this range is not typing. Under 40 ms a press (1500 a minute, faster than any record) it is a rollover or a script;
 * TOP_MIN_KEY_MS says the same of a whole lesson. The page times no pause over 3 s (PAUSE_MS of typingEngine.ts), so a longer mean can only come
 * from lessons before that rule.
 */
export const MIN_KEY_MS = 40;
export const MAX_KEY_MS = 3000;
export const isKeyTiming = (ms: number): boolean => ms >= MIN_KEY_MS && ms <= MAX_KEY_MS;

/** characters per minute and milliseconds per press */
export const pressMsAt = (cpm: number): number => 60000 / cpm;
export const cpmAt = (pressMs: number): number => 60000 / pressMs;
export const keyTimingCpm = (ms: number): number | null => (isKeyTiming(ms) ? Math.round(cpmAt(ms)) : null);
