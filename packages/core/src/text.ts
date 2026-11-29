/**
 * Key Builder text: keybr's guided text (only open letters, every word with the focused letter; keybr-lesson/lib/guided.ts
 * generate()) made of real English words from content/typing/words-en.txt mixed with keybr pseudo-words. Pseudo-words train
 * letter sequences; they are marked as such (real words are `word`, invented ones `pseudo`).
 */
import { randomSample, type KeyFilter, type PhoneticModel, type Rng } from "./phonetic.js";

export interface KeyToken {
  text: string;
  kind: "word" | "pseudo";
}

/**
 * keybr takes only the first 1000 dictionary words that fit; here every word of the list may come. COMMON_SHARE of the real words are
 * picked from the COMMON_TOP most frequent fitting words (the words worth knowing), the rest from all fitting words.
 */
export const COMMON_SHARE = 0.7;
export const COMMON_TOP = 3000;
/** pseudo-words take this share of the text while only a few real words fit, down to MIN_PSEUDO_SHARE once many do */
export const MAX_PSEUDO_SHARE = 0.5;
export const MIN_PSEUDO_SHARE = 0.2;
/** real words that fit the open letters at which the pseudo share reaches its minimum */
export const RICH_POOL = 1500;
export const MIN_WORD_LEN = 3;

/** longest real word allowed: short words while few letters are open, then longer */
export const maxWordLength = (openKeys: number): number => Math.min(14, 4 + Math.floor(openKeys / 3));

export function pseudoShare(poolSize: number): number {
  const t = Math.min(1, poolSize / RICH_POOL);
  return Math.round((MAX_PSEUDO_SHARE - (MAX_PSEUDO_SHARE - MIN_PSEUDO_SHARE) * t) * 100) / 100;
}

/**
 * the position of a letter in its alphabet (a–z: 0–25; а–я: 0–31), or -1. A word list is of one language, so the two never mix. A Latin
 * list marks any other character with bit 26; a Cyrillic list uses all 32 bits (its words are checked against the alphabet when loaded).
 */
const bitOf = (code: number): number => (code >= 97 && code <= 122 ? code - 97 : code >= 0x430 && code <= 0x44f ? code - 0x430 : -1);

/** the letters of every word as a bit set, made once per word list: a filter is then one AND per word */
const masks = new WeakMap<readonly string[], Uint32Array>();
export function indexWords(words: readonly string[]): Uint32Array {
  const m = new Uint32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let bits = 0;
    for (let k = 0; k < w.length; k++) {
      const c = bitOf(w.charCodeAt(k));
      bits |= 1 << (c >= 0 ? c : 26);
    }
    m[i] = bits;
  }
  masks.set(words, m);
  return m;
}

/** the pools already found, per word list and filter (a pool is a pure function of both); a learner uses one filter for several lessons */
const pools = new WeakMap<readonly string[], Map<string, string[]>>();
const MAX_CACHED_POOLS = 64;

/**
 * real words (most frequent first) made only of open letters and containing the focused one, within the length limit. Scanning the whole
 * word list costs several ms, so the pool of a filter is kept per isolate; the returned array is shared and must not be changed.
 */
export function realWordPool(words: readonly string[], filter: KeyFilter): string[] {
  const maxLen = maxWordLength(filter.letters.size);
  const key = `${[...filter.letters].sort().join("")}|${filter.focused ?? ""}`;
  let byFilter = pools.get(words);
  if (!byFilter) pools.set(words, (byFilter = new Map()));
  const hit = byFilter.get(key);
  if (hit) return hit;
  const pool: string[] = [];
  const known = [...filter.letters, ...(filter.focused ? [filter.focused] : [])].every((ch) => ch.length === 1 && bitOf(ch.charCodeAt(0)) >= 0);
  const bit = (ch: string): number => 1 << bitOf(ch.charCodeAt(0));
  const allowed = known ? [...filter.letters].reduce((a, ch) => a | bit(ch), 0) : 0;
  const need = known && filter.focused ? bit(filter.focused) : 0;
  if (known) {
    const m = masks.get(words) ?? indexWords(words);
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (w.length < MIN_WORD_LEN || w.length > maxLen) continue;
      if ((m[i]! & ~allowed) !== 0 || (m[i]! & need) !== need) continue;
      pool.push(w);
    }
  } else {
    // letters outside a-z: the plain scan
    for (const w of words) {
      if (w.length < MIN_WORD_LEN || w.length > maxLen) continue;
      if (filter.focused && !w.includes(filter.focused)) continue;
      let ok = true;
      for (const ch of w) if (!filter.letters.has(ch)) { ok = false; break; }
      if (ok) pool.push(w);
    }
  }
  if (byFilter.size >= MAX_CACHED_POOLS) byFilter.clear();
  byFilter.set(key, pool);
  return pool;
}

/** `count` tokens; never the same text twice in a row (keybr uniqueWords) */
export function keyLessonText(words: readonly string[], wordSet: ReadonlySet<string>, model: PhoneticModel, filter: KeyFilter, count: number, random: Rng): KeyToken[] {
  const pool = realWordPool(words, filter);
  const common = pool.slice(0, COMMON_TOP);
  // keybr pads a pool of fewer than 15 real words with pseudo-words; here a small pool simply means mostly pseudo-words
  const share = pool.length < 15 ? Math.max(pseudoShare(pool.length), 1 - pool.length / 15) : pseudoShare(pool.length);
  const out: KeyToken[] = [];
  let last = "";
  for (let guard = 0; out.length < count && guard < count * 20; guard++) {
    const pseudo = pool.length === 0 || random() < share;
    const text = pseudo ? model.nextWord(filter, random) : randomSample(random() < COMMON_SHARE ? common : pool, random);
    if (!text || text === last) continue;
    last = text;
    // a generated string that happens to be a real word is a real word
    out.push({ text, kind: pseudo && !wordSet.has(text) ? "pseudo" : "word" });
  }
  return out;
}
