import { PhoneticModel, TransitionTable, unscrambleWord } from './phonetic.js';
import { indexWords } from './text.js';
import { LETTER_ORDERS } from './letterOrder.js';

import { TYPING_PROFILES, typingGoal, layoutRecord, type TypingLanguage } from '@typeguru/contracts';
export type TypingLang = TypingLanguage;
/** The exact characters a word list can contain. */
export const ALPHABETS = layoutRecord((lang) => new RegExp('^[' + TYPING_PROFILES[lang].alphabet + Object.keys(TYPING_PROFILES[lang].aliases).join('') + ']$'));

export interface KeyData {
    lang?: TypingLang;
    model: PhoneticModel;
    /** the letters of the alphabet in the key br order (phonetic model); the order letters open in is letterOrder */
    lettersByFrequency: string[];
    /** the order Key Builder opens the letters in for a new learner (LETTER_ORDERS); a learner's own order is ownerLetterOrder */
    letterOrder: string[];
    /** real English words, most frequent first (content/typing/words-en.txt) */
    words: string[];
    wordSet: Set<string>;
}

/**
 * Builds the lesson data from its three sources: binary letter-transition table, its scrambled blacklist (a list of strings)
 * and the word list (one word per line). Pure: the caller reads the bytes (a file in tests, a bundled module in the Worker).
 * `plain` are further words the generator must never invent, written as they are.
 */
export function buildKeyData(
    model: Uint8Array,
    blacklist: readonly string[],
    wordsText: string,
    lang: TypingLang = 'en',
    plain: readonly string[] = [],
): KeyData {
    const blocked = [...blacklist.map(unscrambleWord), ...plain];
    if (Object.keys(TYPING_PROFILES[lang].aliases).length) {
        blocked.push(...blocked.map((word) => [...word].map((ch) => typingGoal(lang, ch) ?? ch).join('')));
    }
    const letterOrder = [...LETTER_ORDERS[lang]];
    if (letterOrder.length !== new Set(letterOrder).size || [...letterOrder].sort().join('') !== [...TYPING_PROFILES[lang].alphabet].sort().join('')) {
        throw new Error(`letter order of ${lang} is not a permutation of its alphabet`);
    }
    const phonetic = new PhoneticModel(TransitionTable.load(model), new Set(blocked));
    // a word with a character outside the alphabet could never be typed (and would confuse the word index)
    const words = wordsText
        .normalize('NFC')
        .split(/\r?\n/)
        .filter((w) => w !== '' && [...w].every((ch) => ALPHABETS[lang].test(ch)));
    // the word index is made here, at startup, not in the first request
    indexWords(words, (ch) => typingGoal(lang, ch), TYPING_PROFILES[lang].alphabet);
    return {
        lang,
        model: phonetic,
        lettersByFrequency: phonetic
            .letterFrequencies()
            .map((l) => l.letter)
            .filter((l) => TYPING_PROFILES[lang].alphabet.includes(l)),
        letterOrder,
        words,
        wordSet: new Set(words),
    };
}
