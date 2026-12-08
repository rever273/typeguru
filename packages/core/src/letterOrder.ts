import type { TypingLanguage } from '@typeguru/contracts';

/**
 * The order Key Builder opens the letters in (decisions.md D160). It replaces the key br order (a letter's conditional probabilities
 * summed over every context of the phonetic model), which takes no account of hands or fingers. Computed offline from the word lists
 * on the standard touch-typing finger zones; the unit is a transition between two keys of real text, since typing speed is set by
 * digraphs. Rules:
 *  1. start (MIN_KEYS letters, learned at once): 3 per hand, a home-row key on each hand, at most one key per finger (two for an
 *     index finger), at least 2 vowels; among those, the most transitions, a same-finger transition not counted;
 *  2. every next letter: the most transitions gained, looking two letters ahead;
 *  3. never two new keys in a row on the same finger;
 *  4. every finger has a key by the time half the alphabet is open.
 * A new version gets a new name: letters already open stay open (ownerLetterOrder), so a change only moves the letters still closed.
 */
export const LETTER_ORDER_VERSION = 'touch-v1';

export const LETTER_ORDERS: Readonly<Record<TypingLanguage, string>> = {
    en: 'etinsharoudyplcgmwfkbjvxqz',
    ru: 'етанслоивмрпдыязкучьбгйжшхюэцщфъ',
    es: 'easnildorctupmqbhvygjfzñxkw',
};

/**
 * The order for one learner: the letters they have ever had open first (in the order they opened), then the rest in `order`.
 * So a learner who started on an older order keeps every key and only the closed letters follow the new one; with nothing open
 * yet it is `order` itself. Letters outside `order` are ignored.
 */
export function ownerLetterOrder(order: readonly string[], openEver: readonly string[]): string[] {
    const known = new Set(order);
    const first = [...new Set(openEver)].filter((letter) => known.has(letter));
    const taken = new Set(first);
    return [...first, ...order.filter((letter) => !taken.has(letter))];
}
