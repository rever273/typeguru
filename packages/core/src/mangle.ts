/**
 * Add capitals, punctuation, symbols and numbers to lesson words. These count towards speed, accuracy and XP.
 * See THIRD_PARTY_NOTICES.md for attribution of the text rules and punctuation weights.
 */
import { layoutRecord, TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";
import type { Rng } from "./phonetic.js";
import type { KeyToken } from "./text.js";

/** a press that counts for the figures of a key: a lower-case letter of a typing alphabet (a–z, а–я without ё) */
export const isKeyLetter = (ch: string): boolean => /^[a-zñа-я]$/.test(ch);

/** where a mark goes: after the word, before it, around it, or between it and the next word */
type Place = "after" | "before" | "around" | "between";
type Mark = readonly [mark: string, weight: number, place: Place];

/** punctuation characters and their relative frequencies, close to ordinary writing; the marks of a pair are written together */
const PUNCTUATION: readonly Mark[] = [
  [",", 18, "after"], [".", 16, "after"], ["?", 5, "after"], ["!", 5, "after"], [":", 3, "after"], [";", 2, "after"],
  ['""', 5, "around"], ["''", 4, "around"], ["-", 5, "between"], ["()", 4, "around"],
];
/** the other characters of the keyboard, the commoner ones more often: together about one mark in seven, the rarest once in several lessons */
const SYMBOLS: readonly Mark[] = [
  ["/", 1.5, "between"], ["%", 1, "after"], ["@", 1, "before"],
  ["&", 0.8, "between"], ["_", 0.8, "between"], ["$", 0.8, "before"], ["№", 0.8, "before"],
  ["#", 0.6, "before"], ["+", 0.6, "between"], ["=", 0.6, "between"], ["*", 0.6, "after"], ["[]", 0.5, "around"],
  ["<>", 0.3, "around"], ["{}", 0.3, "around"], ["``", 0.3, "around"], ["\\", 0.3, "between"], ["|", 0.3, "between"], ["~", 0.3, "before"], ["^", 0.3, "before"],
];
/**
 * What the system layouts of a language do not type: the Russian one has no apostrophe and no Latin-only symbols, and on the Spanish ones
 * (Spain, Latin America) the circumflex, the grave accent and the tilde are dead keys or missing.
 */
const NOT_TYPED: Record<TypingLanguage, string> = { en: "№", ru: "'[]{}<>`|&@#$~^", es: "`~^№" };
const marksOf = layoutRecord((lang): readonly Mark[] => [
  ...[...PUNCTUATION, ...SYMBOLS].filter(([mark]) => !NOT_TYPED[lang].includes(mark[0]!)),
  ...[...TYPING_PROFILES[lang].marks].map((mark): Mark => [mark, 3, "before"]),
]);
/** every punctuation character and symbol the lessons of a language may ask for */
export const lessonMarks = (lang: TypingLanguage): string[] => [...new Set(marksOf[lang].flatMap(([mark]) => [...mark]))];

function drawMark(word: string, random: Rng, lang?: TypingLanguage): Mark {
  const marks = marksOf[lang ?? (/[а-я]/i.test(word) ? "ru" : "en")];
  let at = random() * marks.reduce((a, [, w]) => a + w, 0);
  for (const mark of marks) if ((at -= mark[1]) < 0) return mark;
  return marks[0]!;
}

/** a number of 1, 2 or 3 digits, equally likely; only a one-digit number may be 0 */
export function numberText(random: Rng): string {
  const digits = 1 + Math.floor(random() * 3);
  const low = digits === 1 ? 0 : 10 ** (digits - 1);
  return String(low + Math.floor(random() * (10 ** digits - low)));
}

/**
 * `capitals`, `punctuation` and `numbers` are shares from 0 to 1. A share of 0 draws nothing from `random`, so a text without them is
 * exactly the text made before these settings existed. `numbers` is the share of the words that numbers replace, with about as many
 * characters as the word: at 1 the text is numbers only. Capitals and punctuation apply to the words that remain, never to a number, so
 * numbers can be practised apart from letters and marks. A hyphen, a slash
 * and the like join a word with the next one into one token (one token fewer).
 */
export function mangleTokens(tokens: readonly KeyToken[], capitals: number, punctuation: number, random: Rng, numbers = 0, lang?: TypingLanguage): KeyToken[] {
  const out: KeyToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let { text, kind } = tokens[i]!;
    if (numbers > 0 && (numbers >= 1 || random() < numbers)) {
      let chars = 0;
      do {
        const number = numberText(random);
        out.push({ text: number, kind: "word" });
        chars += number.length + 1;
      } while (chars < text.length + 1);
      continue;
    }
    if (capitals > 0 && random() < capitals) text = text.charAt(0).toUpperCase() + text.slice(1);
    if (punctuation > 0 && random() < punctuation) {
      const [mark, , place] = drawMark(text, random, lang);
      if (place === "after") text = `${text}${mark}`;
      else if (place === "before") text = `${mark}${text}`;
      else if (place === "around") text = `${mark[0]}${text}${mark[1]}`;
      else {
        const next = tokens[i + 1];
        if (next) {
          text = `${text}${mark}${next.text}`;
          if (next.kind === "pseudo") kind = "pseudo";
          i++;
        }
      }
    }
    out.push({ text, kind });
  }
  return out;
}
