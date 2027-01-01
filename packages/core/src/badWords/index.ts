import { SIGN_TEXT_MAX } from "../world.js";
import { SIGN_PIECES, SIGN_WORDS } from "./words.js";

/**
 * D196: the check of a name board's text (Worker) and of the typing word lists (tests); the page never imports it, so the list stays out of
 * the browser bundle. Simple on purpose: a short text of
 * letters, digits and a little punctuation, no links, and none of the listed words, also when they are written with look-alike Latin letters,
 * digits for letters, stretched letters or separators between the letters. A refused text is not stored; nothing is masked.
 */

export type SignTextVerdict = { ok: true; text: string } | { ok: false; code: "SIGN_TEXT_INVALID" | "SIGN_TEXT_BLOCKED" };

/** letters, marks and digits of any script, spaces and a short list of punctuation */
const ALLOWED = /^[\p{L}\p{M}\p{N} .,!?'"’«»“”\-–—&:#()+/№]+$/u;
/** a web address or a domain: a board is not an advert */
const LINK = /(https?:|www\.|\.(com|net|org|ru|su|io|gg|xyz|me|info|top|site|online|tk|ly|to)\b|discord|t\.me)/iu;

/** Russian word stems: a word that starts with one is refused (ё is folded to е first) */
const RU_STEMS = [
  "хуе", "хуя", "хуи", "хуй", "пизд", "пезд", "бляд", "блят", "еб", "заеб", "выеб", "наеб", "отъеб", "отьеб", "уеб", "поеб", "съеб", "доеб", "разъеб", "разьеб",
  "проеб", "перееб", "недоеб", "охуе", "ахуе", "нихуя", "похуй", "нахуй", "долбоеб", "взъеб", "мудак", "мудил", "мудоз", "залуп", "пидор", "пидар", "пидр", "шлюх", "гандон", "гондон", "сучар", "сучк",
  "говн", "дерьм", "жоп", "дроч", "еблан", "мандавош", "ублюд", "шалав",
];
/** Russian words refused only as a whole word (as a stem they would catch a buckle, a tangerine or a surname) */
const RU_WORDS = new Set(["бля", "сука", "суки", "суке", "манда", "срать", "ссать", "нах", "педик", "педики", "педика", "педиков"]);
/** transliterated Russian stems and words */
const LATIN_STEMS = ["pizd", "pezd", "blyad", "blyat", "ebat", "zaeb", "mudak", "pidor", "pidar", "gandon", "zalup", "nahui", "nahuy", "dolboeb"];
const LATIN_WORDS = new Set(["xuy", "xui", "huj", "blya", "bljad"]);
/** pieces refused anywhere, even across separators ("f.u.c.k") and inside compounds */
const ANYWHERE = ["fuck", "fvck", "phuck", "fcuk", "motherfuck", "nigger", "nigga", "faggot", "пизд", "хуй", "бляд", "долбоеб", "मादरचोद", "बहनचोद", "भेनचोद", "भोसड", "चूत", "चुत", "रंडी", "लौड़", "लौडा", "गांड", "गाँड", "हरामज़ाद", "हरामजाद", "छिनाल"];
/** Hindi (Devanagari) words refused as a whole word */
const HI_WORDS = new Set(["लंड", "लुंड", "हरामी", "भड़वा", "भडवा", "कुत्ती", "चोद", "चोदू"]);

/** German, French and Portuguese stems and words. Compared with stretched letters shortened, never squeezed: "fodder" is not "foder". */
const EURO_STEMS = [
  "scheiß", "scheiss", "arschl", "arschg", "fotze", "hurens", "wichs", "schwuchtel", "verfick",
  "encule", "enculé", "connard", "connass", "emmerde", "emmerdé", "emmerdan", "bougnoul", "putain",
  "caralh", "buceta", "punhet", "xoxota",
];
const EURO_WORDS = new Set([
  "arsch", "ärsche", "fick", "ficke", "ficken", "fickt", "ficker", "gefickt", "nutte", "hure", "huren", "schlampe", "schlampen", "neger",
  "merde", "merdes", "salope", "salopes", "salopard", "couille", "couilles", "pédé", "pédés", "nègre", "nègres",
  "merda", "merdas", "foda", "fodas", "fodase", "foder", "fodido", "viado", "viados", "cuzão", "piroca", "putas",
]);
const EURO_PHRASES = ["fils de pute", "nique ta", "niquer ta"];

/** Latin letters (and digits) that look like Cyrillic ones, for a word written in Cyrillic with some Latin letters in it */
const TO_CYRILLIC: Record<string, string> = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у", u: "и", "3": "з", "0": "о", "6": "б", "@": "а" };
/** digits and signs written for Latin letters */
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

const WORDS = new Set(SIGN_WORDS.filter((w) => !w.includes(" ")));
const PHRASES = [...SIGN_WORDS.filter((w) => w.includes(" ")), ...EURO_PHRASES];
const STEMS = [...RU_STEMS, ...LATIN_STEMS];

/** spaces collapsed and trimmed; the text as it will be stored and shown */
export const tidySignText = (raw: string): string => raw.normalize("NFC").replace(/\s+/gu, " ").trim();

const fold = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/['`’]/gu, "");
const squeeze = (w: string): string => w.replace(/(.)\1+/gu, "$1");
const cyrillic = (w: string): string => (/\p{Script=Cyrillic}/u.test(w) ? [...w].map((ch) => TO_CYRILLIC[ch] ?? ch).join("") : w);
/** a plain number ("455") is not a word written with digits */
const leet = (w: string): string => (/^\p{N}+$/u.test(w) ? w : [...w].map((ch) => LEET[ch] ?? ch).join(""));
/** a letter three or more times in a row written twice, or once */
const shorten = (w: string): string => w.replace(/(.)\1{2,}/gu, "$1$1");
const once = (w: string): string => w.replace(/(.)\1{2,}/gu, "$1");

function badWord(w: string): boolean {
  if (!w) return false;
  if (WORDS.has(w) || RU_WORDS.has(w) || LATIN_WORDS.has(w) || HI_WORDS.has(w)) return true;
  return STEMS.some((s) => w.startsWith(s));
}

const euroWord = (w: string): boolean => EURO_WORDS.has(w) || EURO_STEMS.some((s) => w.startsWith(s));

/** true when the text holds a listed word in any of its spellings */
export function hasBadWords(text: string): boolean {
  const folded = fold(text);
  // words: letters, marks and digits (and @ $ ! that stand for letters); everything else separates them
  const raw = folded.split(/[^\p{L}\p{M}\p{N}@$!]+/u).filter(Boolean);
  const variants = new Set<string>();
  const euro = new Set<string>();
  for (const w of raw) {
    for (const v of [w, cyrillic(w), leet(w)]) {
      variants.add(v);
      variants.add(squeeze(v));
      variants.add(shorten(v));
      euro.add(v).add(shorten(v)).add(once(v));
    }
  }
  for (const v of variants) if (badWord(v.replace(/[@$!]/gu, ""))) return true;
  for (const v of euro) if (euroWord(v.replace(/[@$!]/gu, ""))) return true;
  // phrases on word boundaries, in the plain and the look-alike spelling
  for (const line of [raw, raw.map(cyrillic), raw.map(leet)].map((ws) => ` ${ws.join(" ")} `.replaceAll(" pique nique ", " "))) if (PHRASES.some((p) => line.includes(` ${p} `))) return true;
  // letters only (separators between letters ignored): the pieces refused anywhere and the Chinese terms
  // each word, and runs of one- or two-letter pieces glued together ("f.u.c.k", "п и з д а"); never across ordinary words
  const runs: string[][] = [];
  let run: string[] = [];
  for (const w of raw) {
    if ([...w].length <= 2) run.push(w);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
      runs.push([w]);
    }
  }
  if (run.length) runs.push(run);
  // (the German, French and Portuguese words only as a whole run of pieces: inside a longer word they would catch ordinary ones)
  for (const r of runs) if (r.length > 1 && [r.join(""), leet(r.join(""))].some(euroWord)) return true;
  const glued = runs.flatMap((r) => [r.join(""), leet(r.join("")), r.map(cyrillic).join("")]);
  for (const s of new Set([...glued, ...glued.map(squeeze), ...glued.map(shorten)])) {
    if (ANYWHERE.some((p) => s.includes(p))) return true;
    if (SIGN_PIECES.some((p) => s.includes(p))) return true;
  }
  return false;
}

/** the verdict on a text sent for a board: tidied, then checked; an empty result is the caller's "erase" */
export function checkSignText(raw: string): SignTextVerdict {
  const text = tidySignText(raw);
  if ([...text].length > SIGN_TEXT_MAX || (text && !ALLOWED.test(text)) || LINK.test(text)) return { ok: false, code: "SIGN_TEXT_INVALID" };
  if (text && hasBadWords(text)) return { ok: false, code: "SIGN_TEXT_BLOCKED" };
  return { ok: true, text };
}
