/** The figures of one key, kept as a tally that takes one finished lesson at a time (foldKey) and is read with keyFiguresOf. */
import { BEST_FROM_LESSONS, isKeyTiming, KEY_WINDOW, wilsonLower, type PressWindow } from "./rules.js";

/** what a finished lesson says about one key */
export interface KeyFacts {
  /** the lesson's number among the completed ones, from 0 */
  index: number;
  /** its end, epoch ms */
  at: number;
  /** correct and wrong presses */
  hits: number;
  misses: number;
  /** mean time of the clean presses, ms (0 = none timed) */
  meanMs: number;
}

/** a timed lesson of a key: its own mean time and the key's time after it */
export interface KeySample {
  index: number;
  at: number;
  lessonMs: number;
  keyMs: number;
}

/** a lesson of a key, or of all letters together: [index, hits, misses, mean ms (0 = none timed)] */
export type KeyLesson = readonly [index: number, hits: number, misses: number, meanMs: number];

/** timed lessons kept per key: the learning curve of the statistics shows as many */
export const SAMPLE_RING = 60;
/** lessons the usual error rate and presses per lesson are read from (forecast.ts) */
export const RECENT_LESSONS_OF_KEY = 10;

/** the running state of one key; `lessons` is all that the next lesson needs of the past, the rest is the answer so far */
export interface KeyTally {
  timedLessons: number;
  /** the key's time and the best it ever was, ms */
  pressMs: number | null;
  bestPressMs: number | null;
  /** the wrong presses and all presses among the latest ones, weighed (KEY_WINDOW) */
  wrong: number;
  tried: number;
  /** presses of all lessons */
  hits: number;
  misses: number;
  /** the latest timed lessons, at most SAMPLE_RING, oldest first */
  samples: KeySample[];
  /** the latest lessons with the key, oldest first: as many as the window and RECENT_LESSONS_OF_KEY reach */
  lessons: KeyLesson[];
}

export const emptyTally = (): KeyTally => ({ timedLessons: 0, pressMs: null, bestPressMs: null, wrong: 0, tried: 0, hits: 0, misses: 0, samples: [], lessons: [] });

/** the clean presses of a key in a lesson: the correct ones without a wrong key before them (each missed position is one of the hits) */
export const cleanPresses = (hits: number, misses: number): number => Math.max(1, hits - misses);
const timedPresses = ([, hits, misses, meanMs]: KeyLesson): number => (isKeyTiming(meanMs) ? cleanPresses(hits, misses) : 0);
const allPresses = ([, hits, misses]: KeyLesson): number => hits + misses;

/**
 * The weighed sum of a value of the presses in a window, and the weight behind it: `presses` of a lesson, each worth `value`. The lessons are
 * oldest first.
 */
export function overWindow(lessons: readonly KeyLesson[], { full, fading, fade }: PressWindow, presses: (lesson: KeyLesson) => number, value: (lesson: KeyLesson) => number): { sum: number; weight: number } {
  let sum = 0;
  let weight = 0;
  /** presses of the two parts still to be filled, and the lesson where the full part ended */
  let fullLeft = full;
  let fadingLeft = fading;
  let edge = 0;
  for (let i = lessons.length - 1; i >= 0 && fullLeft + fadingLeft > 0; i--) {
    const lesson = lessons[i]!;
    const count = presses(lesson);
    if (count <= 0) continue;
    const inFull = Math.min(count, fullLeft);
    const inFading = Math.min(count - inFull, fadingLeft);
    if (inFading > 0 && fadingLeft === fading) edge = lesson[0];
    const share = inFull + (inFading > 0 ? inFading * fade ** (edge - lesson[0] + 1) : 0);
    sum += share * value(lesson);
    weight += share;
    fullLeft -= inFull;
    fadingLeft -= inFading;
  }
  return { sum, weight };
}

/** the key's time over its latest clean presses; null before any */
export function pressTime(lessons: readonly KeyLesson[]): number | null {
  const { sum, weight } = overWindow(lessons, KEY_WINDOW, timedPresses, ([, , , meanMs]) => meanMs);
  return weight > 0 ? sum / weight : null;
}

/** the wrong presses and all presses among the latest ones, weighed: of a key, or of the keyboard with BOARD_WINDOW */
export function errorsOf(lessons: readonly KeyLesson[], window: PressWindow = KEY_WINDOW): { wrong: number; tried: number } {
  const { sum, weight } = overWindow(lessons, window, allPresses, ([, hits, misses]) => misses / (hits + misses));
  return { wrong: sum, tried: weight };
}

/** the most lessons kept: a window needs fewer unless lessons without a usable time come between, and a state must not grow without end */
export const MOST_LESSONS_KEPT = 250;

/** adds a lesson and drops the oldest ones that neither the window nor RECENT_LESSONS_OF_KEY reach any more; `presses` says what the window counts */
export function keepLesson(lessons: KeyLesson[], lesson: KeyLesson, { full, fading }: PressWindow, presses: (lesson: KeyLesson) => number = allPresses): void {
  lessons.push(lesson);
  if (lessons.length > MOST_LESSONS_KEPT) lessons.shift();
  let reached = 0;
  for (let i = lessons.length - 1; i > 0; i--) {
    reached += presses(lessons[i]!);
    if (reached >= full + fading && lessons.length - i >= RECENT_LESSONS_OF_KEY) {
      lessons.splice(0, i);
      return;
    }
  }
}

/**
 * Takes one finished lesson into the tally (changes and returns it). The figures are worked out from `lessons` each time, never carried on from
 * the last ones, so a tally folded lesson by lesson, stored in between or not, equals the one made from the raw lessons to the last digit.
 */
export function foldKey(tally: KeyTally, { index, at, hits, misses, meanMs }: KeyFacts): KeyTally {
  const timed = isKeyTiming(meanMs);
  if (hits + misses <= 0 && !timed) return tally;
  tally.hits += hits;
  tally.misses += misses;
  // the clean timed presses are the fewer ones, so what reaches over them reaches over all presses too
  keepLesson(tally.lessons, [index, hits, misses, meanMs], KEY_WINDOW, timedPresses);
  Object.assign(tally, errorsOf(tally.lessons));
  if (timed) {
    const keyMs = pressTime(tally.lessons)!;
    tally.timedLessons += 1;
    tally.pressMs = keyMs;
    if (tally.timedLessons >= BEST_FROM_LESSONS) tally.bestPressMs = Math.min(tally.bestPressMs ?? Infinity, keyMs);
    tally.samples.push({ index, at, lessonMs: meanMs, keyMs });
    if (tally.samples.length > SAMPLE_RING) tally.samples.shift();
  }
  return tally;
}

/** a key as it is judged and shown */
export interface KeyFigures {
  letter: string;
  samples: readonly KeySample[];
  timedLessons: number;
  hits: number;
  misses: number;
  /** the key's time, ms; null before a timed lesson. The best falls back on it until BEST_FROM_LESSONS lessons */
  pressMs: number | null;
  bestPressMs: number | null;
  /** share of wrong presses among the latest ones, null before any press; the presses behind it and the wrong ones, weighed */
  errorRate: number | null;
  errorPresses: number;
  errorMisses: number;
  /** the error rate allowing for chance (wilsonLower): what is judged */
  errorBound: number | null;
}

export function keyFiguresOf(letter: string, tally: KeyTally): KeyFigures {
  const { samples, timedLessons, hits, misses, pressMs, bestPressMs, wrong, tried } = tally;
  const errorRate = tried > 0 ? wrong / tried : null;
  return {
    letter,
    samples,
    timedLessons,
    hits,
    misses,
    pressMs,
    bestPressMs: bestPressMs ?? pressMs,
    errorRate,
    errorPresses: tried,
    errorMisses: wrong,
    errorBound: errorRate == null ? null : wilsonLower(errorRate, tried),
  };
}
