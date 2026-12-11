import { MAX_TRAINING_WPM, MIN_UNLOCK_WPM, TYPING_LANGUAGES, type TypingLanguage } from '@typeguru/contracts';
import type { TypingSettings } from '@typeguru/contracts';

/** the lesson settings a link can carry; each one is checked and rounded to the step of its slider, anything else in the link is ignored */
export type SharedSettings = {
    lang?: TypingLanguage;
    words?: number;
    capitals?: number;
    punctuation?: number;
    numbers?: number;
    target?: number;
    goal?: number;
    accuracy?: number;
};

const NUMBERS: Array<{ param: string; field: Exclude<keyof SharedSettings, 'lang'>; min: number; max: number; step: number }> = [
    { param: 'words', field: 'words', min: 0, max: 300, step: 10 },
    { param: 'caps', field: 'capitals', min: 0, max: 100, step: 5 },
    { param: 'punct', field: 'punctuation', min: 0, max: 100, step: 5 },
    { param: 'nums', field: 'numbers', min: 0, max: 100, step: 5 },
    { param: 'target', field: 'target', min: MIN_UNLOCK_WPM, max: MAX_TRAINING_WPM, step: 1 },
    { param: 'goal', field: 'goal', min: 20, max: MAX_TRAINING_WPM, step: 1 },
    { param: 'acc', field: 'accuracy', min: 80, max: 100, step: 1 },
];

/** the settings in a query string, or null when it carries none (or only values that are not numbers) */
export function parseSharedSettings(search: string): SharedSettings | null {
    const params = new URLSearchParams(search);
    const out: SharedSettings = {};
    const lang = params.get('lang');
    if (lang && (TYPING_LANGUAGES as readonly string[]).includes(lang)) out.lang = lang as TypingLanguage;
    for (const { param, field, min, max, step } of NUMBERS) {
        const raw = params.get(param);
        if (raw === null || !/^\d{1,3}$/.test(raw)) continue;
        out[field] = Math.min(max, Math.max(min, Math.round(Number(raw) / step) * step));
    }
    return Object.keys(out).length ? out : null;
}

/** an address of the page (`/` or `/test`) that carries the lesson text settings of the sender */
export function sharedSettingsPath(path: '/' | '/test', text: { words: number; capitals: number; punctuation: number; numbers: number }): string {
    const params = new URLSearchParams({ words: String(text.words), caps: String(text.capitals), punct: String(text.punctuation), nums: String(text.numbers) });
    return `${path}?${params}`;
}

/** the part of the settings to save: the layout and the text settings, and the speed targets of the layout they are meant for */
export function sharedSettingsPatch(shared: SharedSettings, currentLang: TypingLanguage): TypingSettings {
    const patch: TypingSettings = {};
    if (shared.lang) Object.assign(patch, { typingLanguage: shared.lang, typingLanguageAuto: false });
    if (shared.words !== undefined) patch.typingKeysWords = shared.words;
    if (shared.capitals !== undefined) patch.typingKeysCapitals = shared.capitals;
    if (shared.punctuation !== undefined) patch.typingKeysPunctuation = shared.punctuation;
    if (shared.numbers !== undefined) patch.typingKeysNumbers = shared.numbers;
    const targets = {
        ...(shared.target !== undefined && { typingKeysTargetWpm: shared.target }),
        ...(shared.goal !== undefined && { typingKeysGoalWpm: shared.goal }),
        ...(shared.accuracy !== undefined && { typingKeysMinAccuracy: shared.accuracy }),
    };
    if (Object.keys(targets).length) patch.trainingTargets = { [shared.lang ?? currentLang]: targets };
    return patch;
}
