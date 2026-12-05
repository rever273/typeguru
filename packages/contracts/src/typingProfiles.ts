/** Stable training IDs. The interface locale and the physical layout are separate. */
export const TYPING_PROFILES = {
    en: {
        name: 'English',
        flag: 'GB',
        language: 'en',
        layout: 'en-us',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcdefghijklmnopqrstuvwxyz',
        aliases: {},
        marks: '',
    },
    ru: {
        name: 'Русский',
        flag: 'RU',
        language: 'ru',
        layout: 'ru-ru',
        script: /\p{Script=Cyrillic}/u,
        alphabet: 'абвгдежзийклмнопрстуфхцчшщъыьэюя',
        aliases: {},
        marks: '',
    },
    es: {
        name: 'Español',
        flag: 'ES',
        language: 'es',
        layout: 'es-es',
        script: /\p{Script=Latin}/u,
        alphabet: 'abcdefghijklmnñopqrstuvwxyz',
        aliases: { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u' },
        marks: '¿¡',
    },
} as const;

export type TypingLanguage = keyof typeof TYPING_PROFILES;
export const TYPING_LANGUAGES = Object.keys(TYPING_PROFILES) as [TypingLanguage, ...TypingLanguage[]];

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
