import { capitalized, TEST_MINUTES, TYPING_PROFILES, typingGoal, type TestBook, type TestMinutes, type TestTyped, type TestWord, type TypingLanguage, type TypingKeysCompleteRequest, type TypingKeyToken } from "@typeguru/contracts";
import { bookTokens } from "./bookText.js";
import type { KeyData } from "./data.js";
import { ACTIVE_SLACK_MS, lessonText, LessonRuleError, MIN_MS_PER_CHAR, validateCompletion, type LetterFact } from "./lessons.js";
import { isKeyLetter, numberText } from "./textExtras.js";
import type { Rng } from "./random.js";
import { lessonCpm } from "./state.js";
import { implausibleKeys, TOP_MAX_WPM } from "./leaderboard.js";

/**
 * The Test mode (D134): common real words, or passages of a book, with every letter allowed. It reads nothing of the Key Builder progress except
 * the owner's average speed (to size the text), and none of the lesson-text settings (D245): the test has its own switches. Its result is stored apart
 * and never touches XP, levels, the state, the statistics or Top.
 */

/** the speed a text is sized for when the owner has no practice yet */
export const TEST_BASE_WPM = 40;
const MINUTE_MIN_CHARS = 100;
/** a completion may report 1000 words: three minutes stay well under it */
const MINUTE_MAX_CHARS = TOP_MAX_WPM * 5;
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

/** the characters of a test of so many minutes at `avgCpm` (null = TEST_BASE_WPM) */
export function testLength(avgCpm: number | null, minutes: TestMinutes): number {
  const cpm = avgCpm != null && avgCpm > 0 ? avgCpm : TEST_BASE_WPM * 5;
  return minutes * Math.min(MINUTE_MAX_CHARS, Math.max(MINUTE_MIN_CHARS, Math.round(cpm)));
}

/**
 * What the words of the test get, measured against the books of the test (D245): there 10-13% of the words have a capital and 15-28% a mark (English
 * least, Russian most). Sentences of 6-14 words give the capitals and the marks at their ends, these shares the marks inside. Numbers are
 * far rarer in books (1 word in 2500), which would train nothing: here it is 1 in 25.
 */
const SENTENCE_MIN = 6;
const SENTENCE_MAX = 14;
const INNER_MARKS: ReadonlyArray<[share: number, before: string, after: string]> = [[0.06, "", ","], [0.01, '"', '"'], [0.004, "(", ")"], [0.004, "", ":"], [0.004, "", ";"]];
const NUMBER_SHARE = 0.04;

/** About `length` characters of random words in made-up sentences: where a capital, a mark or a number goes is drawn once, so a switch only shows or hides it. */
function wordBlock(pool: readonly string[], length: number, random: Rng, lang: TypingLanguage): TestWord[] {
  const out: TestWord[] = [];
  let chars = -1;
  let first = 0;
  let size = 0;
  while (chars < length && pool.length > 0) {
    let text = pool[Math.floor(random() * pool.length)]!;
    // the same word twice in a row reads like a mistake
    if (pool.length > 1 && text === out.at(-1)?.text) text = pool[(pool.indexOf(text) + 1) % pool.length]!;
    chars += text.length + 1;
    const word: TestWord = { text };
    out.push(word);
    if (size === 0) {
      size = SENTENCE_MIN + Math.floor(random() * (SENTENCE_MAX - SENTENCE_MIN + 1));
      first = out.length - 1;
      word.capital = true;
    }
    if (random() < NUMBER_SHARE) word.number = numberText(random);
    // no short sentence is left over at the end of the block
    if (chars >= length || (out.length - first >= size && length - chars > 35)) {
      const end = random();
      word.after = end < 0.84 ? "." : end < 0.92 ? "?" : "!";
      if (TYPING_PROFILES[lang].marks.includes("¿") && word.after !== ".") out[first]!.before = word.after === "?" ? "¿" : "¡";
      size = 0;
      continue;
    }
    let draw = random();
    const mark = INNER_MARKS.find(([share]) => (draw -= share) < 0);
    // the first word may still get the mark that opens a Spanish question
    if (!mark || (mark[1] && out.length - 1 === first)) continue;
    if (mark[1]) word.before = mark[1];
    word.after = mark[2];
  }
  // the switch of the numbers always shows something
  if (out.length > 0 && !out.some((word) => word.number)) out[Math.floor(random() * out.length)]!.number = numberText(random);
  return out;
}

/** The words of a test: a block for each minute at `avgCpm`. */
export function planTestWords(data: KeyData, avgCpm: number | null, random: Rng): TestWord[][] {
  return TEST_MINUTES.map(() => wordBlock(poolOf(data), testLength(avgCpm, 1), random, data.lang ?? "en"));
}

/** the passage on the screen: a story without its numbers would lose its sense, so switching them off shows another passage instead */
export function testPassage(books: readonly TestBook[], typed: TestTyped): Omit<TestBook, "numberless"> | undefined {
  const book = books[typed.minutes - 1];
  return typed.numbers ? book : (book?.numberless ?? book);
}

/** small letters alone; a text with a capital, a mark or a number has a personal best of its own */
export const isPlainText = (tokens: readonly TypingKeyToken[]): boolean => tokens.every((token) => /^\p{Ll}+$/u.test(token.text));

/** The text a person types: the page shows it and the server makes it again from what it issued. Null when it was not issued. */
export function testTokens(words: ReadonlyArray<readonly TestWord[]>, books: readonly TestBook[], typed: TestTyped, lang: TypingLanguage): TypingKeyToken[] | null {
  if (typed.kind === "books") {
    const passage = testPassage(books, typed);
    return passage ? bookTokens(passage.text, lang, typed) : null;
  }
  if (words.length < typed.minutes) return null;
  return words.slice(0, typed.minutes).flat().map((word) => {
    const text = typed.numbers && word.number ? word.number : typed.capitals && word.capital ? capitalized(lang, word.text) : word.text;
    return { text: typed.punctuation ? (word.before ?? "") + text + (word.after ?? "") : text, kind: "word" };
  });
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
