/**
 * Which letters are open and which is in focus. The rules in words:
 *  - the first MIN_KEYS letters of the learner's order are open from the start, and a letter that has ever been open stays open;
 *  - the next letter opens when every open key types at the target speed, has the timed lessons its stage asks for (minKeyLessons), and the
 *    presses of all letters together are accurate enough; a key's own errors never hold the next letter back alone;
 *  - a new letter is in focus for its first lessons; otherwise the key that is weakest in speed (four fifths) and errors (one fifth) is, as long
 *    as any key or the accuracy still falls short.
 */
import type { KeyFigures } from "./keyStats.js";
import { DEFAULT_MIN_ACCURACY, MIN_KEYS, minKeyLessons, NEW_KEY_FOCUS_LESSONS, pressMsAt, wilsonLower } from "./rules.js";

/** comparisons with the error limit forgive a rounding error */
const ROUNDING = 1e-9;
/** what a key that is fast enough but too rarely seen shows at most: just short of reached */
const NOT_SEEN_ENOUGH = 0.99;
/** the part of the speed in the choice of the focus; and of the errors */
const FOCUS_SPEED_PART = 0.8;
const FOCUS_ERROR_PART = 0.2;
/** timed lessons before a key's own errors can put it in focus once every letter is open */
const ERROR_FOCUS_LESSONS = 2;

/** speed against the target: 1 or more = as fast as asked; null before the key is timed */
export const speedAgainst = (pressMs: number | null, targetCpm: number): number | null => (pressMs == null ? null : pressMsAt(targetCpm) / pressMs);

/** a key as the rules see it now */
export interface LessonKey {
  letter: string;
  stats: KeyFigures;
  /** the key's speed and its best against the target */
  speed: number | null;
  bestSpeed: number | null;
  /** 1 or more = the key has reached the target: its speed, held just under 1 while it has too few lessons */
  readiness: number;
  open: boolean;
  focused: boolean;
}

/** wrong presses and all presses, weighed (errorsOf) */
export interface Errors {
  wrong: number;
  tried: number;
}

/** the errors of all letters together: one unlucky key is carried by the others, a keyboard that is sloppy overall is not */
export function overallAccuracy({ wrong, tried }: Errors, minAccuracy: number): { errorRate: number | null; errorBound: number | null; reached: boolean } {
  if (tried <= 0) return { errorRate: null, errorBound: null, reached: true };
  const errorRate = wrong / tried;
  const errorBound = wilsonLower(errorRate, tried);
  return { errorRate, errorBound, reached: withinLimit(errorBound, minAccuracy) };
}

/** an error rate against the limit; no presses, no errors */
export const withinLimit = (errorRate: number | null, minAccuracy: number): boolean => errorRate == null || errorRate <= 1 - minAccuracy + ROUNDING;

/** how full a bar of accuracy is: 1 at the limit, a quarter less for every 5 points of errors above it, a little more below it */
export const accuracyScore = (errorRate: number | null, minAccuracy: number): number => (errorRate == null ? 1 : Math.min(1.5, 1 - 5 * (errorRate - (1 - minAccuracy))));

export interface OpeningRules {
  targetCpm: number;
  /** the errors of the whole keyboard; missing means none */
  errors?: Errors;
  /** 0 to 1; missing means DEFAULT_MIN_ACCURACY */
  minAccuracy?: number;
  /** the letters that have ever been open: they stay open, also when the target has risen since */
  everOpen?: ReadonlySet<string>;
  /** every letter is open: from here on a key's own errors are enough to put it in focus */
  allOpen?: boolean;
  /** only the letters of `everOpen` (and the first MIN_KEYS) are open: the history behind the figures is not complete yet */
  settled?: boolean;
}

/** the keys in the learner's order, judged by the rules above */
export function lessonKeysOf(order: readonly string[], statsOf: (letter: string) => KeyFigures, { targetCpm, errors = { wrong: 0, tried: 0 }, minAccuracy = DEFAULT_MIN_ACCURACY, everOpen, allOpen = false, settled = false }: OpeningRules): LessonKey[] {
  const keys = order.map((letter): LessonKey => {
    const stats = statsOf(letter);
    const speed = speedAgainst(stats.pressMs, targetCpm);
    return { letter, stats, speed, bestSpeed: speedAgainst(stats.bestPressMs, targetCpm), readiness: speed ?? 0, open: false, focused: false };
  });
  const readyAt = (key: LessonKey, openKeys: number): number => {
    const speed = key.speed ?? 0;
    return key.stats.timedLessons < minKeyLessons(openKeys) ? Math.min(speed, NOT_SEEN_ENOUGH) : speed;
  };
  const accurate = overallAccuracy(errors, minAccuracy).reached;

  const open: LessonKey[] = [];
  for (const key of keys) {
    const count = open.length;
    const stays = count < MIN_KEYS || allOpen || everOpen?.has(key.letter) === true;
    // a letter that is fast enough by itself (typed in a lesson that has not been folded into everOpen yet) waits for nothing
    if (stays || (!settled && readyAt(key, count) >= 1) || (!settled && open.every((other) => readyAt(other, count) >= 1) && accurate)) open.push(key);
  }
  for (const key of open) key.open = true;
  for (const key of keys) key.readiness = readyAt(key, open.length);
  const focus = focusOf(open);
  if (focus) focus.focused = true;
  return keys;

  function focusOf(among: readonly LessonKey[]): LessonKey | undefined {
    const newest = among.findLast((key, i) => i >= MIN_KEYS && key.stats.timedLessons < NEW_KEY_FOCUS_LESSONS);
    if (newest) return newest;
    const oftenWrong = (key: LessonKey): boolean => allOpen && key.stats.timedLessons >= ERROR_FOCUS_LESSONS && !withinLimit(key.stats.errorBound, minAccuracy);
    if (among.every((key) => key.readiness >= 1 && !oftenWrong(key)) && accurate) return undefined;
    // speed above the target does not make up for errors
    const strength = (key: LessonKey): number => FOCUS_SPEED_PART * Math.min(1, key.readiness) + FOCUS_ERROR_PART * (1 - (key.stats.errorBound ?? 0));
    return among.reduce((weakest, key) => (strength(key) < strength(weakest) ? key : weakest));
  }
}
