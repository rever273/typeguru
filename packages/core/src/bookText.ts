import { TYPING_PROFILES, type TypingKeyToken, type TypingLanguage } from "@typeguru/contracts";
import { LANGUAGE_RULES } from "./languages/index.js";
import type { Rng } from "./random.js";

/**
 * The Books kind of the Test mode: a coherent passage, a few sentences in a row, of a book in the public domain.
 *
 * The books are cleaned and cut into parts beforehand (private/scripts/books.ts). A part keeps its sentences with their own capitals and
 * marks; double quotes stay directed (“ ”) so that a passage which would open a quote and never close it can be told apart. What a person
 * types is made here, and nothing leaves this file unless every character of it is on the layout (see `typable`).
 */

export interface BookPart {
  title: string;
  author: string;
  /** sentences that follow each other in the book; a run ends where a chapter ends or a sentence was left out */
  runs: string[][];
  /** where the chapters begin: the first run of each and its name in the language of the book, "Chapter IV. The Heat-Ray" */
  chapters?: Array<[run: number, name: string]>;
}

/** books/index.json: per layout the books and how many parts each has (books/<lang>/<id>-<n>.json, n from 0) */
export type BookIndex = Partial<Record<TypingLanguage, Array<{ id: string; parts: number }>>>;

/** a passage as printed; every other form is made from it (`bookTokens`) */
export interface BookPassage {
  text: string;
  chapter?: string;
}

/** how the text is shown: with the book's capitals and with its punctuation, or without them; its numbers stay: a story is not clear without them (without numbers another passage is taken, `pickPassage`) */
export interface BookForm {
  capitals: boolean;
  punctuation: boolean;
}

/** marks that every supported layout types; the apostrophe and ¿¡ are added per layout */
const MARKS = ".,!?;:\"-()";
/** a sentence is cut only when the passage would be longer than wanted by more than this share */
const TOO_LONG = 1.35;
/** a shorter one is refused: a test of a few words would be an easy record */
const TOO_SHORT = 0.7;
/** random places looked at, until one is this near to the wanted length; else the nearest is taken */
const TRIES = 24;
const NEAR = 0.05;
const PRINTED: BookForm = { capitals: true, punctuation: true };
const PLAIN: BookForm = { capitals: false, punctuation: false };

const characters = new Map<string, ReadonlySet<string>>();
/** the characters a passage of this form may hold, besides the space between words */
export function bookCharacters(lang: TypingLanguage, form: BookForm): ReadonlySet<string> {
  const key = `${lang} ${form.capitals} ${form.punctuation}`;
  let set = characters.get(key);
  if (!set) characters.set(key, (set = makeCharacters(lang, form)));
  return set;
}
function makeCharacters(lang: TypingLanguage, form: BookForm): Set<string> {
  const profile = TYPING_PROFILES[lang];
  const letters = profile.alphabet + Object.keys(profile.aliases).join("");
  return new Set([
    ...letters,
    ..."0123456789",
    ...(form.capitals ? [...letters].filter((letter) => !(profile.noCapital as string).includes(letter)).join("").toUpperCase() : ""),
    ...(form.punctuation ? MARKS + profile.marks + (LANGUAGE_RULES[lang].notTyped.includes("'") ? "" : "'") : ""),
  ]);
}

/** quotes open before they close and none stays open */
function quotesClosed(text: string): boolean {
  let open = false;
  for (const ch of text) {
    if (ch === "“") {
      if (open) return false;
      open = true;
    } else if (ch === "”") {
      if (!open) return false;
      open = false;
    }
  }
  return !open;
}

/** The words to type, or null when this text cannot be shown in this form without a mistake or an untypable character. */
export function bookTokens(text: string, lang: TypingLanguage, form: BookForm): TypingKeyToken[] | null {
  let out = text;
  if (form.punctuation) {
    if (!quotesClosed(out)) return null;
    out = out.replace(/[“”]/gu, '"');
  } else {
    // "I'll" and "we're" without the apostrophe are other words, and so is a number without the mark inside it (1,000 or 12-го): not used in this
    // form. Where nearly every sentence has an elision (l'homme), the apostrophe becomes a space
    if (LANGUAGE_RULES[lang].elision) out = out.replaceAll("'", " ");
    if (out.includes("'") || /\d[^\p{L}\d\s]+[\p{L}\d]|\p{L}[^\p{L}\d\s]+\d/u.test(out)) return null;
    out = out.replace(/[^\p{L}\d\s]/gu, " ");
  }
  if (!form.capitals) out = out.toLowerCase();
  const allowed = bookCharacters(lang, form);
  for (const ch of out) if (!allowed.has(ch) && !/\s/u.test(ch)) return null;
  const words = out.split(/\s+/u).filter(Boolean);
  if (words.length === 0) return null;
  return words.map((word) => ({ text: word, kind: "word" }));
}

/** as printed, or null when it could not be shown in every form: the person switches the form of the text on the screen */
function printedTokens(text: string, lang: TypingLanguage): TypingKeyToken[] | null {
  const tokens = bookTokens(text, lang, PRINTED);
  return tokens && bookTokens(text, lang, PLAIN) ? tokens : null;
}

const textOf = (tokens: readonly TypingKeyToken[]): string => tokens.map((token) => token.text).join(" ");
const lengthOf = (tokens: readonly TypingKeyToken[]): number => tokens.reduce((sum, token) => sum + token.text.length + 1, -1);

/** A random passage of about `length` characters, on request one without numbers; null when the part has none (the caller looks at another part). */
export function pickPassage(part: BookPart, lang: TypingLanguage, length: number, random: Rng, numbers = true): BookPassage | null {
  // only the places with enough text after them
  const starts: Array<[run: number, from: number]> = [];
  part.runs.forEach((run, r) => {
    let left = -1;
    for (let from = run.length - 1; from >= 0; from--) {
      // a sentence with a number ends what can be taken
      left = !numbers && /\d/u.test(run[from]!) ? -1 : left + run[from]!.length + 1;
      if (left >= length * TOO_SHORT) starts.push([r, from]);
    }
  });
  let best: { tokens: TypingKeyToken[]; run: number; sentences: string[]; off: number } | null = null;
  for (let i = 0; i < TRIES && starts.length > 0; i++) {
    const [r, from] = starts[Math.floor(random() * starts.length)]!;
    const run = part.runs[r]!;
    let raw = -1;
    for (let to = from + 1; to <= run.length; to++) {
      raw += run[to - 1]!.length + 1;
      // far too short: not worth the work, unless the run ends here
      if (raw < length * 0.8 && to < run.length) continue;
      const sentences = run.slice(from, to);
      if (!numbers && /\d/u.test(sentences.at(-1)!)) break;
      const tokens = printedTokens(sentences.join(" "), lang);
      // null may only mean that a quote is still open: the next sentence can close it, but not once the text is far too long
      const size = tokens ? lengthOf(tokens) : raw;
      const off = Math.abs(size - length);
      if (tokens && (!best || off < best.off)) best = { tokens, run: r, sentences, off };
      if (size >= length) break;
    }
    if (best && best.off <= length * NEAR) break;
  }
  if (!best || lengthOf(best.tokens) < length * TOO_SHORT) return null;
  let { tokens } = best;
  if (lengthOf(tokens) > length * TOO_LONG && best.sentences.length === 1) {
    // cut after a whole word; a mark left hanging at the end goes, and so do the quotes and brackets that lost their pair
    const sentence = best.sentences[0]!;
    const cut = sentence.slice(0, Math.max(0, sentence.lastIndexOf(" ", Math.max(1, Math.round(length))))).replace(/["“”()]/gu, "").replace(/[\s,;:-]+$/u, "");
    const shorter = printedTokens(cut, lang);
    if (shorter && lengthOf(shorter) >= length * TOO_SHORT) tokens = shorter;
  }
  const chapter = part.chapters?.findLast(([from]) => from <= best.run)?.[1];
  return { text: textOf(tokens), ...(chapter ? { chapter } : {}) };
}
