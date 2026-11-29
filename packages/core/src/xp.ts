/**
 * curve-v3 (TG_006b, D92): a game-like curve, every level costs more than the one before. The step from level n to n + 1 costs
 * 100 + 10 * n * n XP (110, 140, 190, 260, 350, ... 1100 at level 10), so about 57 typical lessons reach level 10. The level is derived from the
 * ledger total, nothing is stored; a total earned under an older curve is read through this one.
 */
export const LEVEL_RULE_VERSION = "curve-v3";
export const XP_CURVE_BASE = 100;
export const XP_CURVE_SQUARE = 10;
/** levels are capped here, so no loop or search is unbounded */
export const MAX_LEVEL = 1000;

/** the cost of the step from `level` to `level + 1` (the width of that level) */
export const xpForLevel = (level: number): number => XP_CURVE_BASE + XP_CURVE_SQUARE * level * level;

/** XP needed to reach `level` from level 1: the sum of xpForLevel(1 .. level - 1), in closed form */
export const totalForLevel = (level: number): number => {
  const m = Math.max(0, level - 1);
  return XP_CURVE_BASE * m + (XP_CURVE_SQUARE * m * (m + 1) * (2 * m + 1)) / 6;
};

export function levelFromTotal(total: number): { level: number; withinLevel: number; threshold: number } {
  // the largest level whose entry total is not above `total` (binary search over a monotone function, at most 10 steps)
  let lo = 1, hi = MAX_LEVEL;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (totalForLevel(mid) <= total) lo = mid;
    else hi = mid - 1;
  }
  const threshold = xpForLevel(lo);
  // at the cap there is no next level, so the part of the bar never exceeds the width of the level (a badge cannot show more than 100%)
  return { level: lo, withinLevel: Math.min(total - totalForLevel(lo), threshold), threshold };
}

/** soft-linear-v1 (level 1 = 100 XP, step 25): kept as the reference of the old curve (the golden fixtures of the source app use it) */
export function levelFromTotalV1(total: number): { level: number; withinLevel: number; threshold: number } {
  const cost = (level: number) => 100 + 25 * (level - 1);
  let level = 1, rest = total;
  while (rest >= cost(level)) rest -= cost(level++);
  return { level, withinLevel: rest, threshold: cost(level) };
}

/** one XP per this many correct characters of the lesson text (typing-keys-xp-v1) */
export const XP_CHARS = 10;

/** typing-keys-xp-v1: XP of a lesson from the length of its text (never less than 1). Only the old ledger rows and the reference helpers (foldRecords, golden tests) know it: no new lesson is paid by it */
export const lessonXpV1 = (textLength: number): number => Math.max(1, Math.round(textLength / XP_CHARS));

/** typing-keys-xp-v2 per word of the lesson text: typed without a wrong key, with exactly one, with two or more */
export const XP_WORD_CLEAN = 3;
export const XP_WORD_ONE_ERROR = 1;
export const XP_WORD_MANY_ERRORS = -1;

export interface XpWords {
  clean: number;
  one: number;
  many: number;
}

/** the words of a lesson by the number of wrong keys pressed in them */
export function xpWordsOf(wordErrors: readonly number[]): XpWords {
  const w: XpWords = { clean: 0, one: 0, many: 0 };
  for (const n of wordErrors) {
    if (n === 0) w.clean++;
    else if (n === 1) w.one++;
    else w.many++;
  }
  return w;
}

/** typing-keys-xp-v2: +3 a clean word, +1 a word with one wrong key, -1 a word with two or more; the total of a lesson is never below 0 */
export const lessonXpV2 = (wordErrors: readonly number[]): number => {
  const w = xpWordsOf(wordErrors);
  return Math.max(0, w.clean * XP_WORD_CLEAN + w.one * XP_WORD_ONE_ERROR + w.many * XP_WORD_MANY_ERRORS);
};
