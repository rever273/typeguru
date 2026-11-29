import { PhoneticModel, TransitionTable, unscrambleWord } from "./phonetic.js";
import { indexWords } from "./text.js";

export type TypingLang = "en" | "ru";
/** the letters of each typing alphabet (ё is not a key of the lessons: words write е) */
export const ALPHABETS: Record<TypingLang, RegExp> = { en: /^[a-z]$/, ru: /^[а-я]$/ };

export interface KeyData {
  model: PhoneticModel;
  /** the letters of the alphabet, most frequent first in the language */
  lettersByFrequency: string[];
  /** real English words, most frequent first (content/typing/words-en.txt) */
  words: string[];
  wordSet: Set<string>;
}

/**
 * Builds the lesson data from its three sources: keybr's binary letter-transition table, its scrambled blacklist (a list of strings)
 * and the word list (one word per line). Pure: the caller reads the bytes (a file in tests, a bundled module in the Worker).
 * `plain` are further words the generator must never invent, written as they are.
 */
export function buildKeyData(model: Uint8Array, blacklist: readonly string[], wordsText: string, lang: TypingLang = "en", plain: readonly string[] = []): KeyData {
  const phonetic = new PhoneticModel(TransitionTable.load(model), new Set([...blacklist.map(unscrambleWord), ...plain]));
  // a word with a character outside the alphabet could never be typed (and would confuse the word index)
  const words = wordsText.split(/\r?\n/).filter((w) => w !== "" && [...w].every((ch) => ALPHABETS[lang].test(ch)));
  // the word index is made here, at startup, not in the first request
  indexWords(words);
  return {
    model: phonetic,
    lettersByFrequency: phonetic.letterFrequencies().map((l) => l.letter).filter((l) => ALPHABETS[lang].test(l)),
    words,
    wordSet: new Set(words),
  };
}
