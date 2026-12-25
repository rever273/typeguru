/** Which letter pairs made-up words should bring up more often: those the learner is slow at or often gets wrong (D250). */
import { TYPING_PROFILES, typingGoal, type TypingLanguage } from '@typeguru/contracts';
import { MAX_PAIR_BOOST } from './pseudoWords.js';

/** pairs seen fewer times than this say nothing yet */
export const PAIR_MIN_COUNT = 8;
/** a pair hardly weaker than the others is left at its usual frequency */
const MIN_BOOST = 1.15;
/** how much an error counts beside the time: at 10 % errors a pair weighs 1.4 times as much */
const ERROR_WEIGHT = 4;

/**
 * Pairs with their factor, from [count, total ms, errors] per pair over all lessons: the square of "how many times slower than the learner's
 * mean pair", raised by the errors, at most MAX_PAIR_BOOST. Only pairs of open letters.
 */
export function weakPairs(pairs: Readonly<Record<string, readonly [number, number, number]>>, lang: TypingLanguage, open: ReadonlySet<string>): Map<string, number> {
    const seen = new Map<string, [number, number, number]>();
    for (const [pair, [count, ms, errors]] of Object.entries(pairs)) {
        const letters = [...pair].map((ch) => typingGoal(lang, ch));
        if (letters.length !== 2 || !letters.every((ch) => ch != null && open.has(ch) && TYPING_PROFILES[lang].alphabet.includes(ch))) continue;
        const at = seen.get(letters.join('')) ?? [0, 0, 0];
        seen.set(letters.join(''), [at[0] + count, at[1] + ms, at[2] + errors]);
    }
    let presses = 0;
    let time = 0;
    for (const [pair, [count, ms]] of seen) {
        if (count < PAIR_MIN_COUNT || ms <= 0) seen.delete(pair);
        else {
            presses += count;
            time += ms;
        }
    }
    const out = new Map<string, number>();
    for (const [pair, [count, ms, errors]] of seen) {
        const slowness = ms / count / (time / presses);
        const factor = slowness ** 2 * (1 + (ERROR_WEIGHT * errors) / (count + errors));
        if (factor >= MIN_BOOST) out.set(pair, Math.min(MAX_PAIR_BOOST, factor));
    }
    return out;
}
