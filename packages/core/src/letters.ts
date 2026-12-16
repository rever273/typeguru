/**
 * TG_014: the letter album. Practice makes letters appear around the owner's finished home; the owner picks them up into an album with one
 * page per typing language. Every tunable lives here. The rules read only the append-only lesson facts (per-letter hits and misses).
 */

/** bump when the earning rules change (a stored carry is then read with the new rules from the next lesson on) */
export const LETTER_RULES_VERSION = 1;
/** clean hits of ONE letter (in lessons where that letter was typed at LETTER_MIN_ACCURACY or better) that make one such letter */
export const LETTER_EVERY = 200;
export const LETTER_MIN_ACCURACY = 0.9;
/** at most this many letters lie around one home; while they all lie there, practice makes no new ones (nothing is queued) */
export const LETTER_SPOTS = 15;
/** a letter not picked up within this time disappears */
export const LETTER_TTL_MS = 3 * 86_400_000;

export type LetterLang = "en" | "ru" | "es";
/** the album's pages: the letters the lesson facts can carry, in alphabet order (each page lays them out in fixed places) */
export const LETTER_ALPHABETS: Record<LetterLang, readonly string[]> = {
  en: [..."abcdefghijklmnopqrstuvwxyz"],
  ru: [..."абвгдежзийклмнопрстуфхцчшщъыьэюя"],
  // ñ is not in the stored lesson facts (they carry a-z and а-я only), so it can never be earned and is not a slot
  es: [..."abcdefghijklmnopqrstuvwxyz"],
};
export const LETTER_LANGS = Object.keys(LETTER_ALPHABETS) as LetterLang[];
export const isLetterLang = (v: unknown): v is LetterLang => typeof v === "string" && (LETTER_LANGS as string[]).includes(v);

export interface LetterTally {
  letter: string;
  hits: number;
  misses: number;
}

/**
 * Folds one lesson's letter facts into the per-letter carry of its language. Returns the new carry and the letters earned, in the order of
 * the facts. A letter outside the page's alphabet, or typed below the accuracy bar, adds nothing; the carry never goes negative.
 */
export function foldLetters(carry: Readonly<Record<string, number>>, facts: readonly LetterTally[], lang: LetterLang): { carry: Record<string, number>; earned: string[] } {
  const alphabet = LETTER_ALPHABETS[lang];
  const next: Record<string, number> = { ...carry };
  const earned: string[] = [];
  for (const f of facts) {
    if (!alphabet.includes(f.letter) || f.hits <= 0) continue;
    if (f.hits / (f.hits + Math.max(0, f.misses)) < LETTER_MIN_ACCURACY) continue;
    let total = (next[f.letter] ?? 0) + f.hits;
    while (total >= LETTER_EVERY) {
      earned.push(f.letter);
      total -= LETTER_EVERY;
    }
    next[f.letter] = total;
  }
  return { carry: next, earned };
}

/** a rare piece's price: `total` letters of any kinds, at least `kinds` of them different (a letter is a language and a character) */
export interface LetterPrice {
  total: number;
  kinds: number;
}

/**
 * What paying a price takes from an album, or null when it cannot be paid. One of each of the `kinds` most plentiful letters first, then
 * the rest always from the most plentiful one left, so rare letters are kept as long as possible. `album` is "lang:letter" -> count.
 */
export function letterPayment(album: Readonly<Record<string, number>>, price: LetterPrice): Record<string, number> | null {
  const left = new Map(Object.entries(album).filter(([, n]) => n > 0));
  const have = [...left.values()].reduce((a, b) => a + b, 0);
  if (have < price.total || left.size < price.kinds || price.kinds > price.total) return null;
  const take: Record<string, number> = {};
  const pick = (key: string) => {
    take[key] = (take[key] ?? 0) + 1;
    const n = left.get(key)! - 1;
    if (n) left.set(key, n);
    else left.delete(key);
  };
  const most = () => [...left.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
  const firsts = [...left.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, price.kinds).map(([k]) => k);
  for (const key of firsts) pick(key);
  for (let i = price.kinds; i < price.total; i++) pick(most());
  return take;
}
