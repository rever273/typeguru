/** Who may place a special piece: the groups of learned letters (D167) and the achievements of practice (D172). */
import { LETTER_ORDERS } from "../letterOrder.js";
import type { BlockType } from "./blockTypes.js";

/**
 * D167: special pieces open in groups as a typist opens Key Builder letters: one group every 5 letters after the 6 everybody starts
 * with, and about 3 completed practice lessons per letter opened (so lowering the target speed alone opens nothing). Speed never gates
 * a block. Letters: the most opened in any layout; lessons: practice lessons of all layouts (the Test mode counts for neither).
 */
export type UnlockGroup = 1 | 2 | 3 | 4;
export const UNLOCK = { startLetters: 6, lettersPerGroup: 5, lessonsPerLetter: 3, groups: 4 } as const;
export interface UnlockProgress {
  letters: number;
  lessons: number;
  /** D172 (the achievements; missing = 0): the best speed and accuracy of one practice lesson, its longest run of correct characters,
   * the practice characters typed in all, and 1 once every letter of a layout is open */
  bestWpm?: number;
  bestAccuracy?: number;
  bestStreak?: number;
  chars?: number;
  alphabet?: number;
}
export const unlockNeed = (group: UnlockGroup): UnlockProgress => ({
  letters: UNLOCK.startLetters + UNLOCK.lettersPerGroup * group,
  lessons: UNLOCK.lessonsPerLetter * UNLOCK.lettersPerGroup * group,
});
/** the highest group open with this progress (0 = none) */
export function unlockedGroup(p: UnlockProgress): number {
  let g = 0;
  while (g < UNLOCK.groups) {
    const need = unlockNeed((g + 1) as UnlockGroup);
    if (p.letters < need.letters || p.lessons < need.lessons) break;
    g++;
  }
  return g;
}

/**
 * D172 (owner, 2026-12-14): achievement pieces, each opened by one achievement of practice (Key Builder lessons of any layout; the Test
 * mode counts for none, as in D167). An achievement only ever grows: a best of one lesson or a total.
 */
export type AchievementStat = "bestWpm" | "bestAccuracy" | "bestStreak" | "lessons" | "chars" | "alphabet";
export type Achievement = "speed30" | "speed50" | "speed70" | "speed100" | "flawless" | "streak300" | "lessons100" | "lessons1000" | "chars1m" | "alphabet";
export const ACHIEVEMENTS: Readonly<Record<Achievement, { stat: AchievementStat; need: number }>> = {
  speed30: { stat: "bestWpm", need: 30 },
  speed50: { stat: "bestWpm", need: 50 },
  speed70: { stat: "bestWpm", need: 70 },
  speed100: { stat: "bestWpm", need: 100 },
  flawless: { stat: "bestAccuracy", need: 100 },
  // D288: 150 is one whole lesson at default settings; the id keeps its first number, as it is part of the catalogue fingerprint
  streak300: { stat: "bestStreak", need: 150 },
  lessons100: { stat: "lessons", need: 100 },
  lessons1000: { stat: "lessons", need: 1000 },
  chars1m: { stat: "chars", need: 1_000_000 },
  alphabet: { stat: "alphabet", need: 1 },
};
/** how far a person is with an achievement's measure */
export const achievementHave = (a: Achievement, p: UnlockProgress): number => {
  const stat = ACHIEVEMENTS[a].stat;
  return (stat === "lessons" ? p.lessons : p[stat]) ?? 0;
};
/** an accuracy of 100% may come out as 99.99999… after division */
export const achieved = (a: Achievement, p: UnlockProgress): boolean => achievementHave(a, p) >= ACHIEVEMENTS[a].need - 1e-6;
/** (a rare piece, D191, opens for everybody: its gate is the letters paid for each placement) */
export const isUnlocked = (t: BlockType, p: UnlockProgress): boolean =>
  t.achievement ? achieved(t.achievement, p) : !t.unlock || unlockedGroup(p) >= t.unlock;
/** D167/D172: one owner_state row (one layout) as the unlock check reads it */
export interface ProgressRow {
  lang: string;
  letters: number;
  lessons: number;
  bestWpm: number;
  bestAccuracy: number;
  bestStreak: number;
  chars: number;
}
/** the progress over all layouts: the most letters and the bests of any, the lessons and characters of all; the alphabet once one
 * layout has every letter of its language open */
export function unlockProgress(rows: readonly ProgressRow[]): UnlockProgress {
  const p: Required<UnlockProgress> = { letters: 0, lessons: 0, bestWpm: 0, bestAccuracy: 0, bestStreak: 0, chars: 0, alphabet: 0 };
  for (const r of rows) {
    p.letters = Math.max(p.letters, r.letters);
    p.lessons += r.lessons;
    p.bestWpm = Math.max(p.bestWpm, r.bestWpm);
    p.bestAccuracy = Math.max(p.bestAccuracy, r.bestAccuracy);
    p.bestStreak = Math.max(p.bestStreak, r.bestStreak);
    p.chars += r.chars;
    const order = (LETTER_ORDERS as Readonly<Record<string, string>>)[r.lang];
    if (order && r.letters >= [...order].length) p.alphabet = 1;
  }
  return p;
}
/** a piece that not everybody may place (a group of letters or an achievement), or one paid with album letters (D191): none of them
 * goes into a home plan or a community build */
export const isSpecial = (t: BlockType): boolean => !!t.unlock || !!t.achievement || !!t.letters;
