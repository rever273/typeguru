/**
 * The text of a lesson: real words and made-up words (pseudoWords.ts) of the open letters, most of them with the letter in focus.
 * Made-up words train letter sequences and are marked separately from real words.
 */
import type { KeyData } from "./data.js";
import { MAX_PSEUDO_LEN, type KeyFilter } from "./pseudoWords.js";
import type { Rng } from "./random.js";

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
/** words past this rank are mostly rare forms; they stay out of a pool that has at least MIN_COMMON_POOL words before it */
export const RARE_RANK = 20000;
export const MIN_COMMON_POOL = 50;
/** without a share chosen in the settings, made-up words are at most this part of a text (owner, D250), down to MIN_PSEUDO_SHARE once many real words fit */
export const MAX_PSEUDO_SHARE = 0.35;
export const MIN_PSEUDO_SHARE = 0.2;
/** this many different real words are enough to stay within the share; with fewer, also with made-up words switched off, made-up ones fill in */
export const MIN_POOL_WITHOUT_PSEUDO = 8;
/** real words that fit the open letters at which the pseudo share reaches its minimum */
export const RICH_POOL = 1500;
export const MIN_WORD_LEN = 3;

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

/** the share of words that carry the focused letter; the others are made of the open letters only, like any word */
export const FOCUS_WORD_SHARE = 0.75;
/** the same share for a letter that has no made-up words and too few real ones (w in Spanish): the few would come up again and again */
export const THIN_FOCUS_SHARE = 0.4;
/** draws spent on finding a word that is not in the text yet */
const FRESH_DRAWS = 12;

/** where the words of a text come from, for one filter */
interface Source {
  /** a real word, or "" when none fits */
  real: () => string;
  /** a made-up word, one the text does not have yet while there are any; or "" */
  made: () => string;
  /** the wanted part of made-up words */
  share: number;
  /** too few real words fit, so the share may be exceeded */
  filled: boolean;
}

export interface TextOptions {
  /** the share of made-up words the learner chose, in percent; null or missing: by the words at hand, at most MAX_PSEUDO_SHARE */
  percent?: number | null;
  /** the share of words that must have the focused letter; the rest are drawn from the same open letters without the focus */
  focusShare?: number;
}

/**
 * `count` words; never the same one twice in a row, and no made-up word twice while there are others. The letters decide what is possible:
 * a letter without made-up words gets real ones, and a letter with neither gets words of the other open letters.
 */
export function keyLessonText(data: Pick<KeyData, "words" | "pseudo">, filter: KeyFilter, count: number, random: Rng, { percent = null, focusShare = FOCUS_WORD_SHARE }: TextOptions = {}): KeyToken[] {
  const longest = maxPseudoLength(filter.letters.size);
  const used = new Set<string>();
  let last = "";
  const source = (f: KeyFilter): Source & { thin: boolean } => {
    const fitting = realWordPool(data.words, f);
    const lesson = lessonPool(fitting);
    const missing = Math.max(0, 1 - lesson.words.length / MIN_POOL_WITHOUT_PSEUDO);
    const real = (): string => {
      if (!lesson.words.length) return "";
      let word = pickWord(lesson, random);
      for (let i = 0; word === last && lesson.words.length > 1 && i < FRESH_DRAWS; i++) word = pickWord(lesson, random);
      return word;
    };
    const made = (): string => {
      let word = "";
      for (let i = 0; i < FRESH_DRAWS; i++) {
        word = data.pseudo.nextWord(f, random, longest);
        if (!word || !used.has(word)) return word;
      }
      // all of them used: a share the learner chose is kept, by itself the text goes on with real words
      return percent == null ? "" : word;
    };
    return {
      real, made,
      share: percent == null ? Math.max(pseudoShare(fitting.length), missing) : percent === 0 ? missing : percent / 100,
      filled: missing > 0,
      thin: missing > 0 && !data.pseudo.canMake(f, longest),
    };
  };
  const focused = source(filter);
  const free = filter.focused == null ? focused : source({ ...filter, focused: null });
  const withFocus = focused.thin ? Math.min(focusShare, THIN_FOCUS_SHARE) : focusShare;
  const out: KeyToken[] = [];
  /** the made-up words so far, and how many the shares asked for */
  let made = 0;
  let wanted = 0;
  while (out.length < count) {
    const from = free === focused || random() < withFocus ? focused : free;
    // a share that has fallen behind, or run ahead, is made up for: a short lesson keeps close to it too
    const chance = from.share + (wanted - made) / 2;
    wanted += from.share;
    const within = percent != null || from.filled || made + 1 <= MAX_PSEUDO_SHARE * (out.length + 1);
    const pseudo = random() < chance && within;
    let text = pseudo ? from.made() : from.real();
    let kind: KeyToken["kind"] = pseudo ? "pseudo" : "word";
    if (!text || text === last) {
      // the other kind, then any word of the open letters
      const others: Array<[KeyToken["kind"], () => string]> = [pseudo ? ["word", from.real] : ["pseudo", from.made], ["word", free.real], ["pseudo", free.made], ["pseudo", () => data.pseudo.nextWord({ ...filter, focused: null }, random, longest)]];
      for (const [otherKind, draw] of others) {
        const other = draw();
        if (!other || (other === last && text)) continue;
        text = other;
        kind = otherKind;
        if (text !== last) break;
      }
    }
    // no word of any kind can be made of these letters
    if (!text) break;
    if (kind === "pseudo") made++;
    used.add(text);
    last = text;
    out.push({ text, kind });
  }
  return out;
}
