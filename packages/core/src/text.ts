/**
 * Generate words and pseudo-words from open letters, with the focused letter in each token.
 * Pseudo-words train letter sequences and are marked separately from dictionary words.
 * See THIRD_PARTY_NOTICES.md for attribution.
 */
import { randomSample, type KeyFilter, type PhoneticModel, type Rng } from "./phonetic.js";

export interface KeyToken {
  text: string;
  kind: "word" | "pseudo";
}

/**
 * COMMON_SHARE of the real words are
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
const masks = new WeakMap<readonly string[], { masks: Uint32Array; bitOfLetter: (letter: string) => number; goal: (letter: string) => string | null }>();
export function indexWords(words: readonly string[], goal: (letter: string) => string | null = (letter) => letter, alphabet?: string): Uint32Array {
  const bitOfLetter = alphabet ? (letter: string) => letter.length === 1 ? alphabet.indexOf(letter) : -1 : (letter: string) => bitOf(letter.charCodeAt(0));
  const m = new Uint32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let bits = 0;
    for (let k = 0; k < w.length; k++) {
      const c = bitOfLetter(goal(w[k]!) ?? "");
      bits |= 1 << (c >= 0 ? c : 26);
    }
    m[i] = bits;
  }
  masks.set(words, { masks: m, bitOfLetter, goal });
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
  if (!masks.has(words)) indexWords(words);
  const index = masks.get(words)!;
  const known = [...filter.letters, ...(filter.focused ? [filter.focused] : [])].every((ch) => ch.length === 1 && index.bitOfLetter(ch) >= 0);
  const bit = (ch: string): number => 1 << index.bitOfLetter(ch);
  const allowed = known ? [...filter.letters].reduce((a, ch) => a | bit(ch), 0) : 0;
  const need = known && filter.focused ? bit(filter.focused) : 0;
  if (known) {
    const m = index.masks;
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
      if (filter.focused && ![...w].some((ch) => index.goal(ch) === filter.focused)) continue;
      let ok = true;
      for (const ch of w) if (!filter.letters.has(index.goal(ch) ?? ch)) { ok = false; break; }
      if (ok) pool.push(w);
    }
  }
  if (byFilter.size >= MAX_CACHED_POOLS) byFilter.clear();
  byFilter.set(key, pool);
  return pool;
}

/** `count` tokens; never the same text twice in a row */
export function keyLessonText(words: readonly string[], wordSet: ReadonlySet<string>, model: PhoneticModel, filter: KeyFilter, count: number, random: Rng, requestedPercent?: number | null): KeyToken[] {
  const pool = realWordPool(words, filter);
  const common = pool.slice(0, COMMON_TOP);
  // Use mostly pseudo-words when the pool has fewer than 15 real words.
  const share = requestedPercent == null ? (pool.length < 15 ? Math.max(pseudoShare(pool.length), 1 - pool.length / 15) : pseudoShare(pool.length)) : requestedPercent / 100;
  const out: KeyToken[] = [];
  let last = "";
  if (requestedPercent != null) {
    for (let guard = 0; out.length < count && guard < count * 20; guard++) {
      const pseudo = pool.length === 0 || (pool.length === 1 && last === pool[0]) || random() < share;
      let text = "";
      if (pseudo) {
        for (let tries = 0; tries < 30; tries++) {
          const candidate = model.nextWord(filter, random);
          if (candidate && candidate !== last && (!wordSet.has(candidate) || pool.length < 2)) { text = candidate; break; }
        }
      }
      if (!text && pool.length) text = randomSample(random() < COMMON_SHARE ? common : pool, random);
      if (!text || text === last) continue;
      last = text;
      out.push({ text, kind: wordSet.has(text) ? "word" : "pseudo" });
    }
    return out;
  }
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
