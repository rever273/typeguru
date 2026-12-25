/** What a lesson can add to its words: capitals, punctuation, the other symbols of the keyboard, numbers. They count for speed, accuracy and XP. */
import { layoutRecord, type TypingLanguage } from "@typeguru/contracts";
import type { Rng } from "./random.js";
import type { KeyToken } from "./text.js";

/** a press that counts for the figures of a key: a lower-case letter of a typing alphabet (a–z, а–я without ё) */
export const isKeyLetter = (ch: string): boolean => /^[a-zñа-я]$/.test(ch);

/** where a mark goes: after the word, before it, around it, or between it and the next word */
type Place = "after" | "before" | "around" | "between";
interface Mark {
  /** one character, or the two that stand around a word */
  text: string;
  place: Place;
  weight: number;
}

/**
 * How often a mark comes in 1000 words of the public-domain books of the Test mode: 10 books and 350,000 to 500,000 words a language, counted by
 * private/scripts/count-marks.mjs on 2026-12-25 (D252). Quotes and brackets are counted by the pair. Spanish writes ¡ and ¿ before what ! and ?
 * end, so there a word that is a sentence of its own gets both: ¡casa!, ¿casa?
 */
const IN_BOOKS: Readonly<Record<TypingLanguage, Readonly<Record<string, number>>>> = {
  en: { ",": 64.1, ".": 57.8, '""': 14.6, "-": 9.3, ";": 4.2, "?": 4, "!": 3.3, ":": 0.7, "()": 0.2 },
  ru: { ",": 133.7, ".": 100.9, "-": 36.9, "!": 12.5, "?": 10.4, ":": 7.7, '""': 5.5, ";": 2.9, "()": 0.3 },
  es: { ".": 84.4, ",": 74, "¡!": 8.6, "¿?": 6.4, ";": 6, "-": 5.7, ":": 3.9, '""': 3, "()": 0.2 },
};
/** the weight of all punctuation together, against the weights of SYMBOLS */
const PUNCTUATION_WEIGHT = 67;
/**
 * One rule raises the rare marks: the weight is the square root of the count, and a mark met less than once in 1000 words counts as met once.
 * By the counts alone brackets would come once in some 190 English lessons with five marks each; so it is one lesson in seven.
 */
const practiceWeight = (perThousandWords: number): number => Math.sqrt(Math.max(1, perThousandWords));

/**
 * The other characters of the keyboard, the commoner ones more often: together about one mark in six, the rarest once in several lessons. The
 * single quotes are here because the books have none (their sentences with an apostrophe were left out).
 */
const SYMBOLS: readonly Mark[] = ([
  ["between", { "/": 1.5, "&": 0.8, "_": 0.8, "+": 0.6, "=": 0.6, "\\": 0.3, "|": 0.3 }],
  ["before", { "@": 1, "$": 0.8, "№": 0.8, "#": 0.6, "~": 0.3, "^": 0.3 }],
  ["after", { "%": 1, "*": 0.6 }],
  ["around", { "''": 1.5, "[]": 0.5, "<>": 0.3, "{}": 0.3, "``": 0.3 }],
] as const).flatMap(([place, weights]) => Object.entries(weights).map(([text, weight]) => ({ text, place, weight })));

/**
 * What the system layouts of a language do not type: the Russian one has no apostrophe and no Latin-only symbols, and on the Spanish ones
 * (Spain, Latin America) the circumflex, the grave accent and the tilde are dead keys or missing.
 */
const NOT_TYPED: Readonly<Record<TypingLanguage, string>> = { en: "№", ru: "'[]{}<>`|&@#$~^", es: "`~^№" };

const placeOf = (text: string): Place => (text.length === 2 ? "around" : text === "-" ? "between" : "after");
const marksOf = layoutRecord((lang): readonly Mark[] => {
  const punctuation = Object.entries(IN_BOOKS[lang]).map(([text, count]) => ({ text, place: placeOf(text), weight: practiceWeight(count) }));
  const scale = PUNCTUATION_WEIGHT / punctuation.reduce((sum, mark) => sum + mark.weight, 0);
  return [...punctuation.map((mark) => ({ ...mark, weight: mark.weight * scale })), ...SYMBOLS.filter((mark) => !NOT_TYPED[lang].includes(mark.text[0]!))];
});
/** every punctuation character and symbol the lessons of a language may ask for */
export const lessonMarks = (lang: TypingLanguage): string[] => [...new Set(marksOf[lang].flatMap((mark) => [...mark.text]))];

function drawMark(lang: TypingLanguage, random: Rng): Mark {
  const marks = marksOf[lang];
  let left = random() * marks.reduce((sum, mark) => sum + mark.weight, 0);
  return marks.find((mark) => (left -= mark.weight) < 0) ?? marks[0]!;
}

/** a number of 1, 2 or 3 digits, equally likely; only a one-digit number may be 0 */
export function numberText(random: Rng): string {
  const digits = 1 + Math.floor(random() * 3);
  const low = digits === 1 ? 0 : 10 ** (digits - 1);
  return String(low + Math.floor(random() * (10 ** digits - low)));
}

/** numbers in the place of a word, together at least as many characters as it */
function numbersFor(word: string, random: Rng): KeyToken[] {
  const numbers: KeyToken[] = [];
  for (let chars = 0; chars <= word.length; chars += numbers.at(-1)!.text.length + 1) numbers.push({ text: numberText(random), kind: "word" });
  return numbers;
}

/** the shares (0 to 1) of the words that get a capital, that get a mark, and that numbers replace */
export interface TextExtras {
  capitals: number;
  punctuation: number;
  numbers?: number;
}

/**
 * The words with the extras of the settings. A share of 0 draws nothing from `random`, so a text without extras is the text as it was. At
 * `numbers` 1 the text is numbers only. Capitals and marks go to the words that remain, never to a number, so numbers can be practised apart
 * from letters and marks. A hyphen, a slash and the like join a word with the next one into one token (one token fewer).
 */
export function withExtras(words: readonly KeyToken[], { capitals, punctuation, numbers = 0 }: TextExtras, random: Rng, lang: TypingLanguage = "en"): KeyToken[] {
  const happens = (share: number): boolean => share > 0 && (share >= 1 || random() < share);
  const out: KeyToken[] = [];
  /** a mark that waits for the next word: the text before it, and whether that was made up */
  let joined: KeyToken | null = null;
  words.forEach(({ text, kind }, i) => {
    if (joined) {
      out.push({ text: joined.text + text, kind: joined.kind === "pseudo" ? "pseudo" : kind });
      joined = null;
      return;
    }
    if (happens(numbers)) {
      out.push(...numbersFor(text, random));
      return;
    }
    const word = happens(capitals) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    if (!happens(punctuation)) {
      out.push({ text: word, kind });
      return;
    }
    const mark = drawMark(lang, random);
    if (mark.place === "between") {
      if (i + 1 < words.length) joined = { text: word + mark.text, kind };
      else out.push({ text: word, kind });
    } else if (mark.place === "around") out.push({ text: mark.text[0]! + word + mark.text[1]!, kind });
    else out.push({ text: mark.place === "before" ? mark.text + word : word + mark.text, kind });
  });
  return out;
}
