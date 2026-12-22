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
 * A real word is drawn with weight 1 / (rank + RANK_OFFSET), its rank in the whole frequency-ordered list (roughly Zipf's law, flattened
 * at the top so the same few words do not fill a lesson). A rare form ("колесе", "кресел") then comes about as often as in real text,
 * instead of as often as a common word that fits the same letters.
 */
export const RANK_OFFSET = 1000;
/** the historical rule (keys-guided-v4 replays): COMMON_SHARE of the real words from the COMMON_TOP first fitting words, the rest from all */
export const COMMON_SHARE = 0.7;
export const COMMON_TOP = 3000;
/** words past this rank are mostly rare forms; they stay out of a pool that has at least MIN_COMMON_POOL words before it */
export const RARE_RANK = 20000;
export const MIN_COMMON_POOL = 50;
/** pseudo-words take this share of the text while only a few real words fit, down to MIN_PSEUDO_SHARE once many do */
export const MAX_PSEUDO_SHARE = 0.5;
export const MIN_PSEUDO_SHARE = 0.2;
/** with pseudo-words switched off (0 %), this many different real words are enough on their own; with fewer, pseudo-words fill in */
export const MIN_POOL_WITHOUT_PSEUDO = 8;
/** real words that fit the open letters at which the pseudo share reaches its minimum */
export const RICH_POOL = 1500;
export const MIN_WORD_LEN = 3;
/** a pseudo-word trains letter transitions; a long one adds nothing but strain */
export const MAX_PSEUDO_LEN = 7;

/** longest real word allowed: short words while few letters are open, then longer */
export const maxWordLength = (openKeys: number): number => Math.min(14, 4 + Math.floor(openKeys / 3));
/** longest pseudo-word: never longer than a real word at the same stage, and never above MAX_PSEUDO_LEN */
export const maxPseudoLength = (openKeys: number): number => Math.min(MAX_PSEUDO_LEN, maxWordLength(openKeys));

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
/** per pool: the ranks of its words in the word list */
const poolRanks = new WeakMap<readonly string[], number[]>();
/** per pool: its words without the rare tail, and their cumulative weights (see RANK_OFFSET, RARE_RANK) */
const lessonPools = new WeakMap<readonly string[], { words: readonly string[]; cumulative: Float64Array }>();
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
  const ranks: number[] = [];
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
      ranks.push(i);
    }
  } else {
    // letters outside a-z: the plain scan
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (w.length < MIN_WORD_LEN || w.length > maxLen) continue;
      if (filter.focused && ![...w].some((ch) => index.goal(ch) === filter.focused)) continue;
      let ok = true;
      for (const ch of w) if (!filter.letters.has(index.goal(ch) ?? ch)) { ok = false; break; }
      if (ok) {
        pool.push(w);
        ranks.push(i);
      }
    }
  }
  if (byFilter.size >= MAX_CACHED_POOLS) byFilter.clear();
  byFilter.set(key, pool);
  poolRanks.set(pool, ranks);
  return pool;
}

/** the words a lesson draws from: the pool without its rare tail when enough words come before it (the pool is in rank order) */
function lessonPool(pool: readonly string[]): { words: readonly string[]; cumulative: Float64Array } {
  let hit = lessonPools.get(pool);
  if (hit) return hit;
  const ranks = poolRanks.get(pool) ?? pool.map((_, i) => i);
  const rare = ranks.findIndex((r) => r >= RARE_RANK);
  const n = rare >= MIN_COMMON_POOL ? rare : pool.length;
  const cumulative = new Float64Array(n);
  let sum = 0;
  for (let k = 0; k < n; k++) cumulative[k] = sum += 1 / (ranks[k]! + RANK_OFFSET);
  lessonPools.set(pool, (hit = { words: n === pool.length ? pool : pool.slice(0, n), cumulative }));
  return hit;
}

/** one word of a lesson pool, frequent words more often (see RANK_OFFSET) */
function pickWord({ words, cumulative }: { words: readonly string[]; cumulative: Float64Array }, random: Rng): string {
  const target = random() * cumulative[cumulative.length - 1]!;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid]! <= target) lo = mid + 1;
    else hi = mid;
  }
  return words[lo]!;
}

/** the share of words that carry the focused letter (keys-guided-v8); the others are made of the open letters only, like any word */
export const FOCUS_WORD_SHARE = 0.75;

/**
 * `count` tokens; never the same text twice in a row. `historical`: the rule of the recorded keys-guided-v4 lessons (uniform picks, long pseudo-words).
 * `focusShare`: the share of tokens that must contain the focused letter (1 = every token, as before keys-guided-v8); the rest are drawn without
 * the focus, from the same open letters. At 1 (or without a focused letter) the draws of `random` are exactly those of the older rule.
 */
export function keyLessonText(words: readonly string[], wordSet: ReadonlySet<string>, model: PhoneticModel, filter: KeyFilter, count: number, random: Rng, requestedPercent?: number | null, historical = false, focusShare = 1): KeyToken[] {
  const source = (f: KeyFilter) => {
    const fitting = realWordPool(words, f);
    // the pseudo-word share follows every fitting word, as before the rare tail was cut
    const size = fitting.length;
    const lesson = lessonPool(fitting);
    const common = fitting.slice(0, COMMON_TOP);
    return {
      filter: f,
      pool: historical ? fitting : lesson.words,
      pick: (): string => (historical ? randomSample(random() < COMMON_SHARE ? common : fitting, random) : pickWord(lesson, random)),
      // Use mostly pseudo-words when the pool has fewer than 15 real words.
      share: requestedPercent == null ? (size < 15 ? Math.max(pseudoShare(size), 1 - size / 15) : pseudoShare(size))
        : requestedPercent === 0 && !historical ? Math.max(0, 1 - lesson.words.length / MIN_POOL_WITHOUT_PSEUDO) : requestedPercent / 100,
    };
  };
  const focused = source(filter);
  const mixed = filter.focused != null && focusShare < 1;
  const free = mixed ? source({ letters: filter.letters, focused: null }) : focused;
  // the focus decision is drawn only when the text mixes, so a text with the focus in every word draws exactly as before
  const next = () => (mixed && random() >= focusShare ? free : focused);
  const maxPseudo = historical ? undefined : maxPseudoLength(filter.letters.size);
  const out: KeyToken[] = [];
  let last = "";
  if (requestedPercent != null) {
    for (let guard = 0; out.length < count && guard < count * 20; guard++) {
      const { filter: f, pool, pick, share } = next();
      const pseudo = pool.length === 0 || (pool.length === 1 && last === pool[0]) || random() < share;
      let text = "";
      if (pseudo) {
        for (let tries = 0; tries < 30; tries++) {
          const candidate = model.nextWord(f, random, maxPseudo);
          if (candidate && candidate !== last && (!wordSet.has(candidate) || pool.length < 2)) { text = candidate; break; }
        }
      }
      if (!text && pool.length) text = pick();
      if (!text || text === last) continue;
      last = text;
      out.push({ text, kind: wordSet.has(text) ? "word" : "pseudo" });
    }
    return out;
  }
  for (let guard = 0; out.length < count && guard < count * 20; guard++) {
    const { filter: f, pool, pick, share } = next();
    const pseudo = pool.length === 0 || random() < share;
    const text = pseudo ? model.nextWord(f, random, maxPseudo) || (pool.length && !historical ? pick() : "") : pick();
    if (!text || text === last) continue;
    last = text;
    // a generated string that happens to be a real word is a real word
    out.push({ text, kind: pseudo && !wordSet.has(text) ? "pseudo" : "word" });
  }
  return out;
}
