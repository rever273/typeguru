/**
 * "Add capital letters" and "Add punctuation characters", taken from keybr.com (keybr-lesson/lib/text/words.ts mangledWords and the
 * punctuator weights of keybr-phonetic-model/lib/letter.ts, AGPL-3.0). Each setting is the chance of a word to get one. Capitals and
 * punctuation are typed and counted in speed, accuracy and XP, but they are not presses of a letter key: per-key facts are a–z only.
 * "Add numbers" is TypeGuru's own (keybr trains digits in a separate lesson type): a word may be followed by a number of 1–3 digits,
 * counted the same way as punctuation.
 */
import type { Rng } from "./phonetic.js";
import type { KeyToken } from "./text.js";

/** a press that counts for the figures of a key: a lower-case letter of a typing alphabet (a–z, а–я without ё) */
export const isKeyLetter = (ch: string): boolean => /^[a-zа-я]$/.test(ch);

/** keybr's punctuation characters and their relative frequencies */
const PUNCTUATORS: ReadonlyArray<readonly [string, number]> = [[",", 9], [".", 8], ["!", 2], ["?", 2], [";", 1], [":", 1], ["'", 1], ['"', 1], ["-", 1]];
/** the Russian layout has no apostrophe */
const CYRILLIC_PUNCTUATORS = PUNCTUATORS.filter(([ch]) => ch !== "'");

function punctuator(word: string, random: Rng): string {
  const marks = /[а-я]/i.test(word) ? CYRILLIC_PUNCTUATORS : PUNCTUATORS;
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
 * exactly the text made before these settings existed. A hyphen joins a word with the next one into one token (so there is one token
 * fewer); a number is a token of its own after the word.
 */
export function mangleTokens(tokens: readonly KeyToken[], capitals: number, punctuation: number, random: Rng, numbers = 0): KeyToken[] {
  const out: KeyToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let { text, kind } = tokens[i]!;
    if (capitals > 0 && random() < capitals) text = text.charAt(0).toUpperCase() + text.slice(1);
    if (punctuation > 0 && random() < punctuation) {
      const mark = punctuator(text, random);
      if (mark === "-") {
        const next = tokens[i + 1];
        if (next) {
          text = `${text}-${next.text}`;
          if (next.kind === "pseudo") kind = "pseudo";
          i++;
        }
      } else if (mark === "'" || mark === '"') text = `${mark}${text}${mark}`;
      else text = `${text}${mark}`;
    }
    out.push({ text, kind });
    if (numbers > 0 && random() < numbers) out.push({ text: numberText(random), kind: "word" });
  }
  return out;
}
