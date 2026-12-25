import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { typingGoal, type TypingLanguage } from "@typeguru/contracts";
import { abortCounters, buildKeyData, emptyTally, foldKey, keyFiguresOf, type ActiveLesson, type KeyData, type KeyFigures, type LessonRecord } from "../src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "..", "..", "..");

/** the same linear congruential generator the recorded scenarios use */
export const seeded = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const cached: Partial<Record<TypingLanguage, KeyData>> = {};
/** the lesson data the site ships (content/typing), read once per language */
export function loadData(lang: TypingLanguage = "en"): KeyData {
  const read = (name: string) => readFileSync(path.join(repoRoot, "content", "typing", `${name}-${lang}.txt`), "utf8");
  return (cached[lang] ??= buildKeyData(read("pieces"), read("words"), lang));
}

export const fixture = <T = any>(name: string): T => JSON.parse(readFileSync(path.join(here, "fixtures", name), "utf8")) as T;

/** JSON with sorted keys, so two equal values always give the same text (and hash) */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
export const hash = (v: unknown): string => createHash("sha256").update(stable(v)).digest("hex").slice(0, 16);
/** the report without the lesson id, and tokens reduced to text and kind (the new product has no translation field) */
export const withoutId = (v: any): any => {
  const { lessonId: _l, ...rest } = v;
  return rest.tokens ? { ...rest, tokens: rest.tokens.map((t: any) => ({ text: t.text, kind: t.kind })) } : rest;
};

/** every field of `want` must be in `got`, numbers within `tol` (relative): sums made in another order differ by rounding */
export function expectClose(got: unknown, want: unknown, tol = 1e-9, path = "$"): void {
  if (typeof want === "number" && typeof got === "number") {
    const d = Math.abs(got - want);
    if (!(d <= tol * Math.max(1, Math.abs(want)))) throw new Error(`${path}: ${got} differs from ${want}`);
  } else if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) throw new Error(`${path}: array length ${Array.isArray(got) ? got.length : typeof got} differs from ${want.length}`);
    want.forEach((w, i) => expectClose(got[i], w, tol, `${path}[${i}]`));
  } else if (want && typeof want === "object") {
    for (const k of Object.keys(want)) expectClose((got as Record<string, unknown>)?.[k], (want as Record<string, unknown>)[k], tol, `${path}.${k}`);
  } else if (got !== want) throw new Error(`${path}: ${String(got)} differs from ${String(want)}`);
}

/**
 * The wrong keys per word an HONEST client would report for a request: every missed letter is put in the first word that still has that letter
 * (one wrong key per miss) and the wrong keys that are not letter misses (repeats at one position, wrong keys on a space) go to the second word
 * (the space before it). Used to run the recorded scenarios through the XP v2 validation.
 */
export function honestWordErrors(tokens: ReadonlyArray<{ text: string }>, req: { errors: number; keys: ReadonlyArray<{ letter: string; misses: number }> }, lang: TypingLanguage = "en"): number[] {
  const out = tokens.map(() => 0);
  const left = new Map(req.keys.map((k) => [k.letter, k.misses]));
  let placed = 0;
  tokens.forEach((t, i) => {
    for (const typed of t.text) {
      const ch = typingGoal(lang, typed);
      const n = ch == null ? 0 : left.get(ch) ?? 0;
      if (n > 0) {
        out[i]!++;
        placed++;
        left.set(ch!, n - 1);
      }
    }
  });
  out[tokens.length > 1 ? 1 : 0]! += req.errors - placed;
  return out;
}

/** an order that is not the one of the site (plain letter frequency): learners may have opened letters in another order (D160) */
export const otherOrder: string[] = [..."etaoinshrdlucmfwypvbgkjqxz"];

/** lessons of one letter, [hits, misses, mean ms] each, folded into the figures the rules read; `from` is the number of the first lesson */
export function figuresOf(letter: string, lessons: ReadonlyArray<readonly [hits: number, misses: number, meanMs: number]>, from = 0): KeyFigures {
  const tally = emptyTally();
  lessons.forEach(([hits, misses, meanMs], i) => foldKey(tally, { index: from + i, at: (from + i) * 60_000, hits, misses, meanMs }));
  return keyFiguresOf(letter, tally);
}

/** an active lesson given up at `at`, as it is stored */
export const abortedRecord = (active: ActiveLesson, counters: { activeMs: number; charsTyped: number; errors: number }, at: string): LessonRecord => ({
  id: active.id, status: "interrupted", startedAt: active.startedAt, endedAt: at, targetCpm: active.targetCpm, open: active.open, focused: active.focused,
  ...abortCounters(active, counters, Date.parse(at)), bestCharStreak: null, letters: [], pairs: [],
});
