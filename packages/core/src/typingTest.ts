import { typingGoal, type TypingLanguage, type TypingKeysCompleteRequest, type TypingKeyToken } from "@typeguru/contracts";
import type { KeyData } from "./data.js";
import { ACTIVE_SLACK_MS, lessonText, LessonRuleError, MIN_MS_PER_CHAR, validateCompletion, type KeySettings, type LetterFact } from "./lessons.js";
import { isKeyLetter, mangleTokens } from "./mangle.js";
import type { Rng } from "./phonetic.js";
import { lessonCpm } from "./state.js";
import { implausibleKeys, TOP_MAX_WPM } from "./leaderboard.js";

/**
 * The Test mode (D134): about one minute of common real words with every letter allowed. It reads nothing of the Key Builder progress except
 * the owner's average speed (to size the text) and the lesson-text settings; its result is stored apart and never touches XP, levels, the
 * state, the statistics or Top.
 */

/** the speed a text is sized for when the owner has no practice yet */
export const TEST_BASE_WPM = 40;
export const TEST_MIN_CHARS = 100;
/** with numbers replacing short words it stays under the 1000 words a completion may report */
export const TEST_MAX_CHARS = 1200;
/** the test draws from this many most frequent words of the layout */
export const TEST_WORD_POOL = 1000;

/** the words a test draws from, made once per layout (the word list is long; a start should not walk it every time) */
const pools = new WeakMap<KeyData, string[]>();
function poolOf(data: KeyData): string[] {
  let pool = pools.get(data);
  if (!pool) {
    pool = [];
    for (const w of data.words) {
      if (w.length > 0 && [...w].every((ch) => data.lang ? typingGoal(data.lang, ch) !== null : isKeyLetter(ch))) pool.push(w);
      if (pool.length >= TEST_WORD_POOL) break;
    }
    pools.set(data, pool);
  }
  return pool;
}

/** The text of a test: words of about one minute at `avgCpm` (null = TEST_BASE_WPM), lengthened by "Add words" and mangled by capitals, punctuation and numbers. */
export function planTestTokens(data: KeyData, settings: KeySettings, avgCpm: number | null, random: Rng): TypingKeyToken[] {
  const cpm = avgCpm != null && avgCpm > 0 ? avgCpm : TEST_BASE_WPM * 5;
  const stretch = 1 + (settings.typingKeysWords ?? 0) / 100;
  const length = Math.min(TEST_MAX_CHARS, Math.max(TEST_MIN_CHARS, Math.round(cpm * stretch)));
  const pool = poolOf(data);
  const words: Array<{ text: string; kind: "word" }> = [];
  let chars = 0;
  while (chars < length && pool.length > 0) {
    let word = pool[Math.floor(random() * pool.length)]!;
    // the same word twice in a row reads like a mistake
    if (pool.length > 1 && word === words[words.length - 1]?.text) word = pool[(pool.indexOf(word) + 1) % pool.length]!;
    words.push({ text: word, kind: "word" });
    chars += word.length + (words.length > 1 ? 1 : 0);
  }
  return mangleTokens(words, (settings.typingKeysCapitals ?? 0) / 100, (settings.typingKeysPunctuation ?? 0) / 100, random, (settings.typingKeysNumbers ?? 0) / 100, data.lang).map((t) => ({ text: t.text, kind: "word" }));
}

export interface TestOutcome {
  activeMs: number;
  charsTyped: number;
  errors: number;
  bestCharStreak: number | null;
  cpm: number;
  wpm: number;
  /** 0..1 */
  accuracy: number;
  letters: LetterFact[];
  /** passes the anomaly guard of the Top boards (D72): not faster than TOP_MAX_WPM and keys not mostly faster than a human */
  plausible: boolean;
}

/** Checks a finished test against the issued text (the same rules as a lesson) and derives its figures; throws LessonRuleError. */
export function completeTest(tokens: readonly TypingKeyToken[], startedAt: string, req: TypingKeysCompleteRequest, nowMs: number, lang?: TypingLanguage): TestOutcome {
  validateCompletion(tokens, req, lang);
  const required = lessonText(tokens).length;
  const activeMs = Math.min(req.activeMs, Math.max(0, nowMs - Date.parse(startedAt)) + ACTIVE_SLACK_MS);
  if (activeMs < required * MIN_MS_PER_CHAR) throw new LessonRuleError("LESSON_INVALID", "The test time is too short");
  const cpm = lessonCpm(req.charsTyped, req.errors, activeMs);
  return {
    activeMs,
    charsTyped: req.charsTyped,
    errors: req.errors,
    bestCharStreak: req.bestCharStreak ?? null,
    cpm: Math.round(cpm),
    wpm: Math.round((cpm / 5) * 10) / 10,
    accuracy: req.charsTyped > 0 ? Math.round(((req.charsTyped - req.errors) / req.charsTyped) * 1000) / 1000 : 1,
    letters: req.keys.filter((k) => k.hits > 0 || k.misses > 0),
    plausible: cpm / 5 <= TOP_MAX_WPM && !implausibleKeys(req.keys),
  };
}
