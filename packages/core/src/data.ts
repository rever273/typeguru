import { PseudoWords } from './pseudoWords.js';
import { indexWords } from './text.js';
import { LETTER_ORDERS } from './letterOrder.js';

import { TYPING_PROFILES, typingGoal, layoutRecord, type TypingLanguage } from '@typeguru/contracts';
export type TypingLang = TypingLanguage;
/** The exact characters a word list can contain. */
export const ALPHABETS = layoutRecord((lang) => new RegExp('^[' + TYPING_PROFILES[lang].alphabet + Object.keys(TYPING_PROFILES[lang].aliases).join('') + ']$'));

export interface KeyData {
    lang?: TypingLang;
    /** the generator of made-up words */
    pseudo: PseudoWords;
    /** the order Key Builder opens the letters in for a new learner (LETTER_ORDERS), all of the alphabet; a learner's own order is ownerLetterOrder */
    letterOrder: string[];
    /** real words, most frequent first (content/typing/words-*.txt) */
    words: string[];
    wordSet: Set<string>;
}

/**
 * Builds the lesson data from its two sources: the pieces of made-up words (content/typing/pieces-*.txt) and the word list (one word per
 * line). Pure: the caller reads the texts (a file in tests, a bundled module in the Worker).
 */
export function buildKeyData(pieces: string, wordsText: string, lang: TypingLang = 'en'): KeyData {
    const letterOrder = [...LETTER_ORDERS[lang]];
    if (letterOrder.length !== new Set(letterOrder).size || [...letterOrder].sort().join('') !== [...TYPING_PROFILES[lang].alphabet].sort().join('')) {
        throw new Error(`letter order of ${lang} is not a permutation of its alphabet`);
    }
    // a word with a character outside the alphabet could never be typed (and would confuse the word index)
    const words = wordsText
        .normalize('NFC')
        .split(/\r?\n/)
        .filter((w) => w !== '' && [...w].every((ch) => ALPHABETS[lang].test(ch)));
    // the word index is made here, at startup, not in the first request
    indexWords(words, (ch) => typingGoal(lang, ch), TYPING_PROFILES[lang].alphabet);
    const wordSet = new Set(words);
    return { lang, pseudo: new PseudoWords(lang, pieces, words, wordSet), letterOrder, words, wordSet };
}
