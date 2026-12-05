/**
 * Add capitals, punctuation and numbers to lesson words. These count towards speed, accuracy and XP.
 * See THIRD_PARTY_NOTICES.md for attribution of the text rules and punctuation weights.
 */
import { TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";
import type { Rng } from "./phonetic.js";
import type { KeyToken } from "./text.js";

/** a press that counts for the figures of a key: a lower-case letter of a typing alphabet (a–z, а–я without ё) */
export const isKeyLetter = (ch: string): boolean => /^[a-zñа-я]$/.test(ch);

/** punctuation characters and their relative frequencies */
const PUNCTUATORS: ReadonlyArray<readonly [string, number]> = [[",", 9], [".", 8], ["!", 2], ["?", 2], [";", 1], [":", 1], ["'", 1], ['"', 1], ["-", 1]];
/** the Russian layout has no apostrophe */
const CYRILLIC_PUNCTUATORS = PUNCTUATORS.filter(([ch]) => ch !== "'");

function punctuator(word: string, random: Rng, lang?: TypingLanguage): string {
  const base = /[а-я]/i.test(word) ? CYRILLIC_PUNCTUATORS : PUNCTUATORS;
  const marks = lang && TYPING_PROFILES[lang].marks ? [...base, ...[...TYPING_PROFILES[lang].marks].map((mark) => [mark, 1] as const)] : base;
  let at = random() * marks.reduce((a, [, w]) => a + w, 0);
  for (const [ch, weight] of marks) if ((at -= weight) < 0) return ch;
  return ",";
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
 * numbers can be practised apart from letters and marks. A hyphen joins a word with the next one into one token (one token fewer).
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
      const mark = punctuator(text, random, lang);
      if (mark === "-") {
        const next = tokens[i + 1];
        if (next) {
          text = `${text}-${next.text}`;
          if (next.kind === "pseudo") kind = "pseudo";
          i++;
        }
      } else if (mark === "'" || mark === '"') text = `${mark}${text}${mark}`;
      else if (lang && TYPING_PROFILES[lang].marks.includes(mark)) text = mark + text;
      else text = `${text}${mark}`;
    }
    out.push({ text, kind });
  }
  return out;
}
