/**
 * Made-up words (TG_020, D250): TypeGuru's own method. A word is put together from three-letter pieces of real words, kept apart by place
 * (start, middle, end); neighbouring pieces share two letters. So every start, ending, letter pair and doubled letter of a made-up word is
 * one that enough real words have in the same place. For the open letters and the letter in focus the ways to finish a word are weighed
 * first, from its end backwards; the draw then never runs into a dead end, and "there is no such word" is known at once.
 * The data (content/typing/pieces-*.txt) is made by scripts/build-pieces.ts from the word lists.
 */
import { TYPING_PROFILES, typingGoal, type TypingLanguage } from "@typeguru/contracts";
import { LANGUAGE_RULES } from "./languages/index.js";
import type { Rng } from "./random.js";

/** the letters a text may use, and the one letter a word should contain */
export interface KeyFilter {
  readonly letters: ReadonlySet<string>;
  readonly focused: string | null;
  /** letter pairs the learner is slow at or often gets wrong, with how much more often they should come up (1 to MAX_PAIR_BOOST) */
  readonly weakPairs?: ReadonlyMap<string, number>;
}

export const MIN_PSEUDO_LEN = 3;
export const MAX_PSEUDO_LEN = 8;
export const MAX_PAIR_BOOST = 3;
/** the share of each length from 3 to 8 letters among made-up words, before the scarcity of short ones is counted */
const LENGTH_SHARE = [0, 0, 0, 0.1, 0.2, 0.25, 0.22, 0.14, 0.09];
/** a length with this many possible words gets half its share */
const SCARCE = 60;
/** a drawn word that is refused (a real word, a rude one, hard to read) is drawn again so many times */
const DRAWS = 200;
/** the longest run of consonants or of vowels */
const MAX_RUN = 3;
/** a made-up word may not be one of the first words of the list with two neighbouring letters swapped */
export const COMMON_WORDS = 5000;
const CACHED_PLANS = 16;

/** a word in the letters that are typed for it (Spanish accents dropped, ñ kept) */
export const baseLetters = (lang: TypingLanguage, word: string): string => [...word].map((ch) => typingGoal(lang, ch) ?? ch).join("");

/** a Latin word without any of its accents: "metre" reads as "mètre" also where è is a letter of its own */
const unaccentedForm = (word: string): string => (/\p{Script=Latin}/u.test(word) ? word.normalize("NFD").replace(/\p{M}/gu, "") : word);

/** why the form of a word is refused, whatever it means; "" when it is fine. The build of the data uses the same rule */
export function shapeFault(lang: TypingLanguage, word: string): "" | "vowel" | "run" | "doubles" | "echo" {
  const vowels = LANGUAGE_RULES[lang].vowels;
  let doubles = 0;
  let run = 0;
  let before: boolean | null = null;
  let voiced = false;
  for (let i = 0; i < word.length; i++) {
    const vowel = vowels.includes(word[i]!);
    run = vowel === before ? run + 1 : 1;
    before = vowel;
    voiced ||= vowel;
    if (run > MAX_RUN) return "run";
    if (i > 0 && word[i] === word[i - 1]) doubles++;
    if (i > 2 && word[i] === word[i - 2] && word[i - 1] === word[i - 3]) return "echo";
  }
  return !voiced ? "vowel" : doubles > 1 ? "doubles" : "";
}

/** one spelling for the ways a rude word is usually disguised: k, q = c; z = s; y = i; ph = f; a doubled letter = one */
export const foldSpelling = (word: string): string => word.replace(/ph/g, "f").replace(/[kq]/g, "c").replace(/z/g, "s").replace(/y/g, "i").replace(/(.)\1+/g, "$1");

const HASH_START = 0x811c9dc5;
const hashStep = (hash: number, code: number): number => Math.imul(hash ^ code, 0x01000193);
/** the number that stands for a rude root in the data, so that the page holds no readable list. "^" and "$" mark the ends of a word */
export function rootHash(root: string): number {
  let hash = HASH_START;
  for (let i = 0; i < root.length; i++) hash = hashStep(hash, root.charCodeAt(i));
  return hash >>> 0;
}
/** the folded spelling of a word or a root, marked with "~" so that it never meets a plain one by chance */
export const foldedRoot = (root: string): string => [...foldSpelling(root)].join("~");
/** true when any part of a marked word is one of the roots */
function hasRoot(roots: ReadonlySet<number>, marked: string): boolean {
  for (let from = 0; from < marked.length; from++) {
    let hash = HASH_START;
    for (let i = from; i < marked.length; i++) {
      hash = hashStep(hash, marked.charCodeAt(i));
      if (roots.has(hash >>> 0)) return true;
    }
  }
  return false;
}

/** the places of a word in the filter of known words (a Bloom filter: it never misses a word it holds and refuses some others by chance) */
export function filterBits(word: string, size: number, count: number): number[] {
  let a = HASH_START;
  let b = 0x9e3779b9;
  for (let i = 0; i < word.length; i++) {
    a = hashStep(a, word.charCodeAt(i));
    b = Math.imul(b ^ (word.charCodeAt(i) + (b >>> 13)), 0x5bd1e995);
  }
  a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
  b = (b ^ (b >>> 15)) | 1;
  return Array.from({ length: count }, (_, i) => ((a + Math.imul(i, b)) >>> 0) % size);
}

/** weights are kept as one digit: 2 to the power of minus the digit */
const weightOf = Array.from({ length: 11 }, (_, i) => (i === 0 ? 0 : 2 ** (1 - i)));

/** all the ways to make a word of some letters, weighed */
interface Plan {
  /** the open letters as places in the alphabet; the letters of a plan are places in this list */
  open: number[];
  focus: number;
  /** ways[r][pair * 2 + seen]: the weight of all endings of r more letters after a pair, the focus already used or not */
  ways: Float64Array[];
  lengths: number[];
  /** the starting pieces, and per length the weight of the words that begin with each */
  starts: number[];
  startWays: Float64Array[];
  boost: Float64Array | null;
}

const sum = (list: ArrayLike<number>): number => {
  let total = 0;
  for (let i = 0; i < list.length; i++) total += list[i]!;
  return total;
};
/** a place in a list of weights, each as likely as its weight */
function pickPlace(weights: ArrayLike<number>, total: number, random: Rng): number {
  let left = random() * total;
  let last = -1;
  for (let i = 0; i < weights.length; i++) {
    if (!weights[i]) continue;
    last = i;
    if ((left -= weights[i]!) < 0) break;
  }
  return last;
}

export class PseudoWords {
  private readonly size: number;
  private readonly alphabet: string;
  /** start, middle, end: per three letters the weight digit + 1, or 0 when too few real words have the piece there */
  private readonly pieces: readonly [Uint8Array, Uint8Array, Uint8Array];
  private readonly roots: ReadonlySet<number>;
  private readonly known: { bits: Uint8Array; size: number; count: number };
  private readonly common: ReadonlySet<string>;
  /** the base letters of the words that are written with accents */
  private readonly unaccented = new Set<string>();
  private readonly plans = new Map<string, Plan | null>();
  private readonly boosted = new WeakMap<KeyFilter, { max: number; plan: Plan | null }>();

  /** `data`: the text of pieces-*.txt; `words`: the word list, most frequent first */
  constructor(private readonly lang: TypingLanguage, data: string, words: readonly string[], private readonly wordSet: ReadonlySet<string>) {
    this.alphabet = TYPING_PROFILES[lang].alphabet;
    const n = (this.size = this.alphabet.length);
    const lines = data.trimEnd().split(/\r?\n/);
    if (lines.length !== 5) throw new Error(`pieces of ${lang}: five lines expected`);
    this.pieces = [this.readPieces(lines[0]!, n), this.readPieces(lines[1]!, n), this.readPieces(lines[2]!, n)];
    this.roots = new Set(lines[3]!.split(" ").map((x) => parseInt(x, 36)));
    const [count, bits] = lines[4]!.split(" ");
    const bytes = Uint8Array.from(atob(bits!), (ch) => ch.charCodeAt(0));
    this.known = { bits: bytes, size: bytes.length * 8, count: Number(count) };
    // only words with an accent have other base letters (none in English and Russian)
    const accented = new RegExp(`[${Object.keys(TYPING_PROFILES[lang].aliases).join("")}]`);
    const plain = Object.keys(TYPING_PROFILES[lang].aliases).length ? (word: string) => (accented.test(word) ? baseLetters(lang, word) : word) : (word: string) => word;
    this.common = new Set(words.slice(0, COMMON_WORDS).map(plain));
    for (const word of words) {
      const base = plain(word);
      if (base !== word) this.unaccented.add(base);
      const bare = unaccentedForm(word);
      if (bare !== word) this.unaccented.add(bare);
    }
  }

  /** a line of records: two letters, then every third letter with its weight digit; two letters in a row begin the next record */
  private readPieces(line: string, n: number): Uint8Array {
    const table = new Uint8Array(n * n * n);
    const place = new Map([...this.alphabet].map((ch, i) => [ch, i]));
    let pair = 0;
    for (let i = 0; i < line.length; i += 2) {
      const a = place.get(line[i]!)!;
      const b = place.get(line[i + 1]!);
      if (b !== undefined) pair = (a * n + b) * n;
      else table[pair + a] = line.charCodeAt(i + 1) - 47;
    }
    return table;
  }

  /** a word that must not be given out as made up: it is real, rude or hard to read. "" when it is fine */
  refusal(word: string): string {
    const bare = unaccentedForm(word);
    if (this.wordSet.has(word) || this.unaccented.has(word) || this.unaccented.has(bare)) return "real";
    const shape = shapeFault(this.lang, word);
    if (shape) return shape;
    const { bits, size, count } = this.known;
    if (filterBits(word, size, count).every((bit) => bits[bit >> 3]! & (1 << (bit & 7)))) return "known";
    // the rude roots are written without accents
    if ([word, bare].some((w) => hasRoot(this.roots, `^${w}$`) || hasRoot(this.roots, foldedRoot(`^${w}$`)))) return "rude";
    for (let i = 1; i < word.length; i++) {
      if (word[i] !== word[i - 1] && this.common.has(word.slice(0, i - 1) + word[i] + word[i - 1] + word.slice(i + 1))) return "slip";
    }
    return "";
  }

  /** true when the pieces can spell a word of 3 to 8 letters */
  canSpell(word: string): boolean {
    if (word.length < MIN_PSEUDO_LEN || word.length > MAX_PSEUDO_LEN) return false;
    const n = this.size;
    const at = [...word].map((ch) => this.alphabet.indexOf(ch));
    if (at.includes(-1)) return false;
    const last = at.length - 3;
    for (let i = 0; i <= last; i++) {
      const piece = (at[i]! * n + at[i + 1]!) * n + at[i + 2]!;
      if (i === 0 && !this.pieces[0][piece]) return false;
      if (i === last && !this.pieces[2][piece]) return false;
      if (i > 0 && i < last && !this.pieces[1][piece]) return false;
    }
    return true;
  }

  /** a made-up word of 3 to `maxLength` of the open letters with the letter in focus; "" when the language has none (k and w in Spanish) */
  nextWord(filter: KeyFilter, random: Rng, maxLength = MAX_PSEUDO_LEN): string {
    const plan = this.planOf(filter, Math.max(MIN_PSEUDO_LEN, Math.min(MAX_PSEUDO_LEN, maxLength)));
    if (!plan) return "";
    for (let i = 0; i < DRAWS; i++) {
      const word = this.draw(plan, random);
      if (!this.refusal(word)) return word;
    }
    return "";
  }

  /** true when some word fits, before the refusals: the letters, the focus and the length allow one */
  canMake(filter: KeyFilter, maxLength = MAX_PSEUDO_LEN): boolean {
    return this.planOf(filter, Math.max(MIN_PSEUDO_LEN, Math.min(MAX_PSEUDO_LEN, maxLength))) !== null;
  }

  private planOf(filter: KeyFilter, max: number): Plan | null {
    if (filter.weakPairs?.size) {
      const hit = this.boosted.get(filter);
      if (hit?.max === max) return hit.plan;
      const plan = this.weigh(filter, max);
      this.boosted.set(filter, { max, plan });
      return plan;
    }
    const key = `${[...filter.letters].sort().join("")}|${filter.focused ?? ""}|${max}`;
    let plan = this.plans.get(key);
    if (plan === undefined) {
      if (this.plans.size >= CACHED_PLANS) this.plans.delete(this.plans.keys().next().value!);
      this.plans.set(key, (plan = this.weigh(filter, max)));
    }
    return plan;
  }

  private weigh(filter: KeyFilter, max: number): Plan | null {
    const n = this.size;
    const open = [...filter.letters].map((ch) => this.alphabet.indexOf(ch)).filter((i) => i >= 0);
    const o = open.length;
    const focus = filter.focused ? open.indexOf(this.alphabet.indexOf(filter.focused)) : -1;
    if (filter.focused && focus < 0) return null;
    let boost: Float64Array | null = null;
    if (filter.weakPairs?.size) {
      boost = new Float64Array(o * o).fill(1);
      for (const [pair, times] of filter.weakPairs) {
        const a = open.indexOf(this.alphabet.indexOf(pair[0]!));
        const b = open.indexOf(this.alphabet.indexOf(pair[1]!));
        if (a >= 0 && b >= 0) boost[a * o + b] = Math.max(1, Math.min(MAX_PAIR_BOOST, times));
      }
    }
    const [start, middle, end] = this.pieces;
    // every piece of the open letters as a step from one pair to the next: [pair, next pair, is the new letter the focus] and its weight
    const stepsOf = (table: Uint8Array) => {
      const steps: number[] = [];
      const weights: number[] = [];
      for (let a = 0; a < o; a++) for (let b = 0; b < o; b++) {
        const row = (open[a]! * n + open[b]!) * n;
        for (let c = 0; c < o; c++) {
          const digit = table[row + open[c]!]!;
          if (!digit) continue;
          steps.push((a * o + b) * 2, (b * o + c) * 2, focus < 0 || c === focus ? 1 : 0);
          weights.push(weightOf[digit]! * (boost ? boost[b * o + c]! : 1));
        }
      }
      return { steps, weights };
    };
    const inner = stepsOf(middle);
    const closing = stepsOf(end);
    const ways: Float64Array[] = [new Float64Array(o * o * 2)];
    // the same sums with every weight 1: how many words there are
    const counts: Float64Array[] = [new Float64Array(o * o * 2)];
    // nothing left to add: a word is good when the focus has been used
    for (let i = 1; i < o * o * 2; i += 2) ways[0]![i] = counts[0]![i] = 1;
    for (let r = 1; r <= max - MIN_PSEUDO_LEN; r++) {
      const { steps, weights } = r === 1 ? closing : inner;
      const way = new Float64Array(o * o * 2);
      const many = new Float64Array(o * o * 2);
      const nextWay = ways[r - 1]!;
      const nextMany = counts[r - 1]!;
      for (let i = 0; i < weights.length; i++) {
        const at = steps[i * 3]!;
        const next = steps[i * 3 + 1]!;
        const used = steps[i * 3 + 2]!;
        way[at]! += weights[i]! * nextWay[next + used]!;
        way[at + 1]! += weights[i]! * nextWay[next + 1]!;
        many[at]! += nextMany[next + used]!;
        many[at + 1]! += nextMany[next + 1]!;
      }
      ways.push(way);
      counts.push(many);
    }
    const starts: number[] = [];
    const first: number[] = [];
    for (let a = 0; a < o; a++) for (let b = 0; b < o; b++) for (let c = 0; c < o; c++) {
      const digit = start[(open[a]! * n + open[b]!) * n + open[c]!]!;
      if (!digit) continue;
      starts.push((a * o + b) * o + c);
      first.push(weightOf[digit]! * (boost ? boost[a * o + b]! * boost[b * o + c]! : 1));
    }
    const startWays: Float64Array[] = [];
    const lengths = LENGTH_SHARE.map((share, length) => {
      const weights = new Float64Array(length < MIN_PSEUDO_LEN || length > max ? 0 : starts.length);
      let possible = 0;
      for (let i = 0; i < weights.length; i++) {
        const c = starts[i]! % o;
        const b = Math.floor(starts[i]! / o) % o;
        const a = Math.floor(starts[i]! / o / o);
        const seen = focus < 0 || a === focus || b === focus || c === focus ? 1 : 0;
        const whole = length === MIN_PSEUDO_LEN;
        const fits = whole ? (seen && end[(open[a]! * n + open[b]!) * n + open[c]!] ? 1 : 0) : 0;
        const at = (b * o + c) * 2 + seen;
        weights[i] = first[i]! * (whole ? fits : ways[length - MIN_PSEUDO_LEN]![at]!);
        possible += whole ? fits : counts[length - MIN_PSEUDO_LEN]![at]!;
      }
      startWays.push(weights);
      return possible ? (share * possible) / (possible + SCARCE) : 0;
    });
    return sum(lengths) > 0 ? { open, focus, ways, lengths, starts, startWays, boost } : null;
  }

  private draw(plan: Plan, random: Rng): string {
    const { open, focus, boost } = plan;
    const n = this.size;
    const o = open.length;
    const length = pickPlace(plan.lengths, sum(plan.lengths), random);
    const startWays = plan.startWays[length]!;
    const start = plan.starts[pickPlace(startWays, sum(startWays), random)]!;
    const word = [Math.floor(start / o / o), Math.floor(start / o) % o, start % o];
    let seen = focus < 0 || word.includes(focus) ? 1 : 0;
    const weights = new Float64Array(o);
    for (let left = length - MIN_PSEUDO_LEN; left > 0; left--) {
      const a = word[word.length - 2]!;
      const b = word[word.length - 1]!;
      const row = (open[a]! * n + open[b]!) * n;
      const table = this.pieces[left === 1 ? 2 : 1];
      for (let c = 0; c < o; c++) {
        const digit = table[row + open[c]!]!;
        const after = seen || c === focus ? 1 : 0;
        weights[c] = digit ? weightOf[digit]! * (boost ? boost[b * o + c]! : 1) * plan.ways[left - 1]![(b * o + c) * 2 + after]! : 0;
      }
      const c = pickPlace(weights, plan.ways[left]![(a * o + b) * 2 + seen]!, random);
      word.push(c);
      if (c === focus) seen = 1;
    }
    return word.map((i) => this.alphabet[open[i]!]).join("");
  }
}
