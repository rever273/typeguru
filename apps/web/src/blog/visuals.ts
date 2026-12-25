/**
 * The interactive figures of the blog's guides, as data: a guide names one and gives its settings, BlogVisuals.tsx draws it. Pure
 * functions here (no React, no storage) so the worked examples the articles quote can be tested.
 */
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
  | { readonly kind: "fingers"; readonly layout: string; readonly letters: string }
  /** one or more letter layouts on the same board: light a set of keys or trace a word, optionally hide the letters */
  | {
      readonly kind: "keys";
      readonly layouts: readonly string[];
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
  | { readonly kind: "return"; readonly sentence: string }
  /** two counters the reader keeps by hand (a browser cannot see fingers or eyes) */
  | { readonly kind: "tally"; readonly text: string; readonly letter: string }
  /** step through key presses on a short word: the cursor, the attempts and the accuracy */
  | { readonly kind: "attempts"; readonly target: string; readonly scenarios: readonly (readonly string[])[] }
  /** a blank keyboard grid: guess a letter's box, then reveal it */
  | { readonly kind: "recall"; readonly letters: string };

export const BACKSPACE = "Backspace";

/** The first different character, counting from one. A correct prefix is still in progress. */
export function copyProgress(sample: string, text: string): number | "complete" | "partial" {
  const expected = [...sample.normalize("NFC")];
  let index = 0;
  for (const ch of text.normalize("NFC")) {
    if (ch !== expected[index]) return index + 1;
    index++;
  }
  return index === expected.length ? "complete" : "partial";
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
const letterRows = (layout = "standard"): string[] => {
  const { rows } = resolveLayout("en", layout).layout;
  return [rows.top, rows.home, rows.bottom];
};

/**
 * What a line becomes when the right hand rests one key left (-1) or right (+1) of its home keys while the left hand stays put: every
 * character typed by a right-hand finger comes from the neighbouring key of its row. Capitals keep their case.
 */
export function shiftRightHand(sentence: string, offset: number, layout = "standard"): string {
  const rows = letterRows(layout);
  return [...sentence].map((ch) => {
    const lower = ch.toLowerCase();
    const finger = fingersFor(lower, "en", layout, "ansi", "standard", defaultAngleMod("en", layout))[0];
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
export function traceWord(word: string, layout: string, geometry: "ansi" | "iso" = "ansi"): { ch: string; key: string; finger: Finger | null; shift: boolean }[] {
  return [...word].flatMap((ch) => {
    if (ch === " ") return [];
    const hit = keyFor(ch, "en", layout);
    if (!hit) return [];
    return [{ ch, key: hit.key, finger: fingersFor(ch, "en", layout, geometry, "standard", defaultAngleMod("en", layout))[0] ?? null, shift: !!hit.shift }];
  });
}

/** how often the hand changes between consecutive letters of a word */
/** the characters each key gives with Shift on a layout, by key id: letters in capitals, symbols from the layout's own table */
export function shiftedLabels(layout: string): Map<string, string> {
  const labels = new Map<string, string>();
  for (const [ch, key] of Object.entries(resolveLayout("en", layout).layout.shifted ?? {})) if (!labels.has(key)) labels.set(key, ch);
  return labels;
}

/** how often consecutive letters of a word move to another letter row (top, home, bottom); keys off the three rows do not count */
export function rowChanges(trace: { key: string }[], layout: string): number {
  const rows = letterRows(layout);
  const rowOf = (key: string) => rows.findIndex((row) => row.includes(key));
  let changes = 0;
  trace.forEach((step, i) => {
    if (!i) return;
    const a = rowOf(trace[i - 1]!.key), b = rowOf(step.key);
    if (a >= 0 && b >= 0 && a !== b) changes++;
  });
  return changes;
}

export const handChanges = (trace: { finger: Finger | null }[]): number =>
  trace.reduce((n, step, i) => (i && step.finger && trace[i - 1]!.finger && step.finger[0] !== trace[i - 1]!.finger![0] ? n + 1 : n), 0);

/** the letter keys of the three rows on a blank grid of 10, 9 and 7 boxes (US QWERTY) */
export const RECALL_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"] as const;
export const recallPlace = (letter: string): { row: number; index: number } | null => {
  for (const [row, keys] of RECALL_ROWS.entries()) {
    const index = keys.indexOf(letter.toLowerCase());
    if (index >= 0) return { row, index };
  }
  return null;
};

export const FINGERS: readonly Finger[] = ["lp", "lr", "lm", "li", "ri", "rm", "rr", "rp"];
