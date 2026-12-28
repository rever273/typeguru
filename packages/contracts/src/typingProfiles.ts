interface TypingProfile {
    /** its own name, as the choices show it */
    name: string;
    flag: string;
    script: RegExp;
    /** the letters that open one by one, each with figures of its own; at most 32 (the word index of core/text.ts) */
    alphabet: string;
    /** a character written as such in the texts whose presses count for another letter (accents typed with a dead key) */
    aliases: Readonly<Record<string, string>>;
    /** marks of the language the books may have besides the common ones */
    marks: string;
    /** letters whose capital the usual system layouts cannot type: a text never asks for one */
    noCapital: string;
}

/** Stable training IDs. The interface locale and the physical layout are separate. How to add one: docs/typing-layouts.md. */
export const TYPING_PROFILES = {
    en: {
        name: 'English',
        flag: 'GB',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcdefghijklmnopqrstuvwxyz',
        aliases: {},
        marks: '',
        noCapital: '',
    },
    ru: {
        name: 'Русский',
        flag: 'RU',
        script: /\p{Script=Cyrillic}/u,
        alphabet: 'абвгдежзийклмнопрстуфхцчшщъыьэюя',
        aliases: {},
        marks: '',
        noCapital: '',
    },
    es: {
        name: 'Español',
        flag: 'ES',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcdefghijklmnñopqrstuvwxyz',
        aliases: { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u' },
        marks: '¿¡',
        noCapital: '',
    },
    de: {
        name: 'Deutsch',
        flag: 'DE',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcdefghijklmnopqrstuvwxyzäöüß',
        aliases: {},
        marks: '',
        noCapital: 'ß',
    },
    fr: {
        name: 'Français',
        flag: 'FR',
        script: /\p{Script=Latin}/u,
        // é è à ç have keys of their own in France and Belgium; ù has one too, but only "où" is written with it
        alphabet: 'abcdefghijklmnopqrstuvwxyzéèàç',
        aliases: { ê: 'e', ë: 'e', â: 'a', î: 'i', ï: 'i', ô: 'o', û: 'u', ù: 'u', ü: 'u', ÿ: 'y' },
        marks: '',
        noCapital: 'éèàçêëâîïôûùüÿ',
    },
    pt: {
        name: 'Português',
        flag: 'BR',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcçdefghijklmnopqrstuvwxyz',
        aliases: { á: 'a', à: 'a', â: 'a', ã: 'a', é: 'e', ê: 'e', í: 'i', ó: 'o', ô: 'o', õ: 'o', ú: 'u', ü: 'u' },
        marks: '',
        noCapital: '',
    },
} as const satisfies Record<string, TypingProfile>;

export type TypingLanguage = keyof typeof TYPING_PROFILES;
export const TYPING_LANGUAGES = Object.keys(TYPING_PROFILES) as [TypingLanguage, ...TypingLanguage[]];
export const isTypingLanguage = (code: unknown): code is TypingLanguage => TYPING_LANGUAGES.includes(code as TypingLanguage);

export function layoutRecord<T>(value: (lang: TypingLanguage) => T): Record<TypingLanguage, T> {
    return Object.fromEntries(TYPING_LANGUAGES.map((lang) => [lang, value(lang)])) as Record<TypingLanguage, T>;
}

/** Letter facts track the training key. The issued character still determines correctness. */
export function typingGoal(lang: TypingLanguage, character: string): string | null {
    if ([...character].length !== 1) return null;
    const profile = TYPING_PROFILES[lang];
    const aliases: Readonly<Record<string, string>> = profile.aliases;
    return aliases[character] ?? (profile.alphabet.includes(character) ? character : null);
}

/** the word with a capital at its start, where the keyboard can type one */
export function capitalized(lang: TypingLanguage, word: string): string {
    const first = word.charAt(0);
    return (TYPING_PROFILES[lang].noCapital as string).includes(first) ? word : first.toUpperCase() + word.slice(1);
}
