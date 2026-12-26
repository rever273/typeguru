/**
 * The interactive figures of the blog's guides, as data: a guide names one and gives its settings, BlogVisuals.tsx draws it. Pure
 * functions here (no React, no storage) so the worked examples the articles quote can be tested.
 */
import type { TypingLanguage } from "@typeguru/contracts";
import { defaultAngleMod, fingersFor, keyFor, resolveLayout, type Finger } from "../components/keyboardGeometry";

/** a set of keys a reader can light up, with its label in the article's language */
export type KeySet = {
  readonly keys: string;
  readonly label: string;
  /** characters per layout, when the set is a position rather than letters (the middle columns) */
  readonly perLayout?: Readonly<Record<string, string>>;
};

export type BlogVisual =
  /** predict the finger for a few keys, then reveal it on the keyboard with hands; a colour legend of the finger zones */
  | { readonly kind: "fingers"; readonly layout: string; readonly letters: string; readonly typing?: TypingLanguage }
  /** one or more letter layouts on the same board: light a set of keys or trace a word, optionally hide the letters */
  | {
      readonly kind: "keys";
      readonly layouts: readonly string[];
      /** the typing language of each layout, or one for all (English when absent) */
      readonly typing?: TypingLanguage | readonly TypingLanguage[];
      readonly geometry?: "ansi" | "iso";
      /** one geometry per layout, when they differ (US ANSI against UK ISO) */
      readonly geometries?: readonly ("ansi" | "iso")[];
      readonly sets?: readonly KeySet[];
      readonly words?: readonly string[];
      /** offer to hide the letters (finding keys by position) */
      readonly blank?: boolean;
      /** offer to show the Shift layer (the character each key gives with Shift) */
      readonly shift?: boolean;
    }
  /** the right hand lands one key off after using the mouse: what the sentence turns into */
  | { readonly kind: "return"; readonly sentence: string; readonly layout?: string; readonly typing?: TypingLanguage }
  /** a line to type: a bar for the pause before every press of one letter shows whether the finger knows its way */
  | { readonly kind: "pauses"; readonly text: string; readonly letter: string }
  /** step through key presses on a short word: the cursor, the attempts and the accuracy */
  | { readonly kind: "attempts"; readonly target: string; readonly scenarios: readonly (readonly string[])[] }
  /** a blank keyboard grid: guess a letter's box, then reveal it */
  | { readonly kind: "recall"; readonly letters: string; readonly layout?: string; readonly typing?: TypingLanguage };

export const BACKSPACE = "Backspace";

/** the board a layout is drawn on when the figure does not say: ANSI where the layout has it */
export const boardOf = (layout: string, typing: TypingLanguage): "ansi" | "iso" => (resolveLayout(typing, layout).layout.geometries.includes("ansi") ? "ansi" : "iso");

/** curly quotes and unbreakable spaces, as a phone or a word processor puts them, count as the plain ones, and so does the Russian ё typed as е */
export const plainText = (text: string): string => text.normalize("NFC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u00a0\u202f]/g, " ").replace(/ё/g, "е").replace(/Ё/g, "Е");

/** what is typed so far against the text: which characters are right, and how many new ones of this change were wrong */
export function drillState(sample: string, before: string, now: string): { marks: boolean[]; pressed: number; wrong: number } {
  const expected = [...plainText(sample)], typed = [...plainText(now)], earlier = [...plainText(before)];
  const marks = typed.map((ch, i) => ch === expected[i]);
  let same = 0;
  while (same < earlier.length && same < typed.length && earlier[same] === typed[same]) same++;
  const added = typed.length > earlier.length ? marks.slice(same) : [];
  return { marks, pressed: added.length, wrong: added.filter((right) => !right).length };
}

/** the pauses before one letter, in ms: the shortest, the longest, and whether they are alike (none lasts twice the middle one) */
export function pauseSummary(pauses: readonly number[]): { min: number; max: number; even: boolean } | null {
  if (!pauses.length) return null;
  const sorted = [...pauses].sort((a, b) => a - b);
  const min = sorted[0]!, max = sorted.at(-1)!, middle = sorted[Math.floor(sorted.length / 2)]!;
  return { min: Math.round(min), max: Math.round(max), even: max <= middle * 2 };
}

/** words a minute (five characters each) and characters a minute */
export function drillSpeed(characters: number, ms: number): { wpm: number; cpm: number } {
  const cpm = ms > 0 ? characters / (ms / 60_000) : 0;
  return { wpm: Math.round(cpm / 5), cpm: Math.round(cpm) };
}

/** one press of an accuracy walk-through and the state after it */
interface AttemptStep {
  key: string;
  result: "correct" | "miss" | "ignored";
  /** characters of the target accepted so far */
  done: number;
  attempts: number;
  correct: number;
}

/**
 * The lesson's rule (KeyBuilder): a character press is an attempt; the right one moves the cursor on, a wrong one is counted and leaves it
 * waiting; Backspace has nothing to erase and is not an attempt.
 */
export function attemptSteps(target: string, presses: readonly string[]): AttemptStep[] {
  const steps: AttemptStep[] = [];
  let done = 0, attempts = 0, correct = 0;
  for (const key of presses) {
    let result: AttemptStep["result"] = "ignored";
    if (key !== BACKSPACE && done < target.length) {
      attempts++;
      if (key === target[done]) { correct++; done++; result = "correct"; } else result = "miss";
    }
    steps.push({ key, result, done, attempts, correct });
  }
  return steps;
}

export const accuracyOf = (step: Pick<AttemptStep, "attempts" | "correct"> | undefined): number | null => (step && step.attempts ? (step.correct / step.attempts) * 100 : null);

const isRight = (finger: Finger | undefined) => !!finger && finger.startsWith("r");

/** the letter rows (top, home, bottom) of a layout on its staggered board */
export const letterRows = (layout = "standard", typing: TypingLanguage = "en"): string[] => {
  const { rows } = resolveLayout(typing, layout).layout;
  return [rows.top, rows.home, rows.bottom];
};

/**
 * What a line becomes when the right hand rests one key left (-1) or right (+1) of its home keys while the left hand stays put: every
 * character typed by a right-hand finger comes from the neighbouring key of its row. Capitals keep their case.
 */
export function shiftRightHand(sentence: string, offset: number, layout = "standard", typing: TypingLanguage = "en"): string {
  const rows = letterRows(layout, typing);
  const board = boardOf(layout, typing);
  return [...sentence].map((ch) => {
    const lower = ch.toLowerCase();
    const finger = fingersFor(lower, typing, layout, board, "standard", defaultAngleMod(typing, layout))[0];
    if (!isRight(finger)) return ch;
    for (const row of rows) {
      const at = row.indexOf(lower);
      if (at < 0) continue;
      const moved = row[at + offset];
      if (!moved) return ch;
      return ch === lower ? moved : moved.toUpperCase();
    }
    return ch;
  }).join("");
}

/** the keys a word is typed with, in order, with the finger of each (spaces and characters the layout lacks are skipped) */
export function traceWord(word: string, layout: string, geometry: "ansi" | "iso" = "ansi", typing: TypingLanguage = "en"): { ch: string; key: string; finger: Finger | null; shift: boolean }[] {
  return [...word].flatMap((ch) => {
    if (ch === " ") return [];
    const hit = keyFor(ch, typing, layout);
    if (!hit) return [];
    return [{ ch, key: hit.key, finger: fingersFor(ch, typing, layout, geometry, "standard", defaultAngleMod(typing, layout))[0] ?? null, shift: !!hit.shift }];
  });
}

/** the characters each key gives with Shift on a layout, by key id: letters in capitals, symbols from the layout's own table */
export function shiftedLabels(layout: string, typing: TypingLanguage = "en"): Map<string, string> {
  const labels = new Map<string, string>();
  for (const [ch, key] of Object.entries(resolveLayout(typing, layout).layout.shifted ?? {})) if (!labels.has(key)) labels.set(key, ch);
  return labels;
}

/** how often consecutive letters of a word move to another letter row (top, home, bottom); keys off the three rows do not count */
export function rowChanges(trace: { key: string }[], layout: string, typing: TypingLanguage = "en"): number {
  const rows = letterRows(layout, typing);
  const rowOf = (key: string) => rows.findIndex((row) => row.includes(key));
  let changes = 0;
  trace.forEach((step, i) => {
    if (!i) return;
    const a = rowOf(trace[i - 1]!.key), b = rowOf(step.key);
    if (a >= 0 && b >= 0 && a !== b) changes++;
  });
  return changes;
}

/** how often the hand changes between consecutive letters of a word */
export const handChanges = (trace: { finger: Finger | null }[]): number =>
  trace.reduce((n, step, i) => (i && step.finger && trace[i - 1]!.finger && step.finger[0] !== trace[i - 1]!.finger![0] ? n + 1 : n), 0);

/** the letter keys of the three rows as a blank grid */
export const recallRows = (layout = "standard", typing: TypingLanguage = "en"): string[][] => letterRows(layout, typing).map((row) => [...row].filter((key) => /\p{L}/u.test(key)));
export const recallPlace = (letter: string, layout?: string, typing?: TypingLanguage): { row: number; index: number } | null => {
  for (const [row, keys] of recallRows(layout, typing).entries()) {
    const index = keys.indexOf(letter.toLowerCase());
    if (index >= 0) return { row, index };
  }
  return null;
};

export const FINGERS: readonly Finger[] = ["lp", "lr", "lm", "li", "ri", "rm", "rr", "rp"];
