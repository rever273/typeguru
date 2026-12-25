/** Making the next lesson: its text, and what `start` answers with it. */
import type { TypingKeysStartResponse, TypingKeyToken } from '@typeguru/contracts';
import type { KeyData } from '../data.js';
import type { Rng } from '../random.js';
import { foldRecords, type OwnerState } from '../state.js';
import { keyLessonText } from '../text.js';
import { withExtras } from '../textExtras.js';
import { weakPairs } from '../weakPairs.js';
import { currentKeysOf, keyState } from './keysNow.js';
import { outlookOf } from './outlook.js';
import { LESSON_CHARS, type KeySettings, type LessonRecord } from './records.js';

/** tokens generated before the text is cut to LESSON_CHARS */
const GENERATED_TOKENS = 80;

export interface LessonPlan {
    /** the response of `start` without the lesson id */
    start: Omit<TypingKeysStartResponse, 'lessonId'>;
    /** what the database stores with the new active lesson */
    open: string[];
    focused: string | null;
    tokens: TypingKeyToken[];
    targetCpm: number;
}

/**
 * The next lesson: the open keys, the focused key and a text made of them. `random` is the only source of chance. The letter pairs of the
 * state steer the made-up words; without them (state.loaded.pairs is false) the words follow the language alone.
 */
export function planLessonFrom(data: KeyData, settings: KeySettings, state: OwnerState, random: Rng): LessonPlan {
    const now = currentKeysOf(data, settings, state);
    const { keys, target, goal, minAccuracy, lessons } = now;
    const open = keys.filter((k) => k.open).map((k) => k.letter);
    const focused = keys.find((k) => k.focused)?.letter ?? null;
    // Extra lesson words: up to four times the length; at 0 the text is the same as without the setting
    const stretch = 1 + (settings.typingKeysWords ?? 0) / 100;
    const letters = new Set(open);
    const filter = { letters, focused, weakPairs: weakPairs(state.pairs, data.lang ?? 'en', letters) };
    const generated = keyLessonText(data, filter, Math.round(GENERATED_TOKENS * stretch), random, { percent: settings.typingKeysPseudoPercent });
    const length = Math.round(LESSON_CHARS * stretch);
    const tokens: TypingKeyToken[] = [];
    let chars = 0;
    const extras = {
        capitals: (settings.typingKeysCapitals ?? 0) / 100,
        punctuation: (settings.typingKeysPunctuation ?? 0) / 100,
        numbers: (settings.typingKeysNumbers ?? 0) / 100,
    };
    for (const t of withExtras(generated, extras, random, data.lang)) {
        if (chars >= length) break;
        tokens.push({ text: t.text, kind: t.kind });
        chars += t.text.length + 1;
    }
    const start = {
        lessonNumber: lessons + 1,
        targetCpm: target,
        goalCpm: goal,
        keys: keys.map((key) => keyState(key, goal, minAccuracy)),
        tokens,
        outlook: outlookOf(now),
    };
    return { start, open, focused, tokens, targetCpm: target };
}

/**
 * The text of a practice lesson made in the browser when the server cannot be reached (TG_005): the last known open keys and focused key,
 * the same generator and the same length as a real lesson. Nothing here is stored or counted anywhere.
 */
export function offlineLessonTokens(data: KeyData, open: readonly string[], focused: string | null, random: Rng): TypingKeyToken[] {
    const generated = keyLessonText(data, { letters: new Set(open), focused }, GENERATED_TOKENS, random);
    const tokens: TypingKeyToken[] = [];
    let chars = 0;
    for (const g of generated) {
        if (chars >= LESSON_CHARS) break;
        tokens.push({ text: g.text, kind: g.kind });
        chars += g.text.length + 1;
    }
    return tokens;
}

export const planLesson = (data: KeyData, settings: KeySettings, records: readonly LessonRecord[], random: Rng): LessonPlan =>
    planLessonFrom(data, settings, foldRecords(records), random);
