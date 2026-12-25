/** Finishing a lesson: the stored record, its XP, the state after it and the report. */
import type { TypingKeysCompleteRequest, TypingKeysResult } from '@typeguru/contracts';
import { localDateIn } from '../calendar.js';
import type { KeyData } from '../data.js';
import { goalForecast, keyTimingCpm, pressMsAt } from '../guided.js';
import { byEnd, foldLesson, lessonCpm, type OwnerState } from '../state.js';
import { lessonXpV1, lessonXpV2, xpWordsOf, type XpWords } from '../xp.js';
import { currentKeysOf, keyState } from './keysNow.js';
import { nextKeyOutlook } from './outlook.js';
import { ACTIVE_SLACK_MS, LessonRuleError, MIN_MS_PER_CHAR, stateOf, type ActiveLesson, type KeySettings, type LessonRecord, type LetterFact } from './records.js';
import { lessonText, validateCompletion } from './validate.js';

export interface Completion {
    /** the finished lesson as it is stored (and added to the history) */
    record: LessonRecord;
    xp: number;
    result: TypingKeysResult;
    /** the learner's calendar day the lesson belongs to (in the time zone sent with the request) */
    localDay: string;
}

/**
 * Finishes the active lesson: validates the claim, caps the time by the wall clock, derives XP, folds the lesson into `state` (which is
 * CHANGED: it becomes the state after the lesson) and builds the report. `nowMs` is the server's clock; `timeZone` decides which
 * calendar day "lessons today" counts.
 */
export function completeLessonFrom(
    data: KeyData,
    settings: KeySettings,
    state: OwnerState,
    active: ActiveLesson,
    req: TypingKeysCompleteRequest,
    nowMs: number,
    timeZone: string,
): Completion {
    validateCompletion(active.tokens, req, data.lang);
    const required = lessonText(active.tokens).length;
    // active time cannot exceed the time the lesson was open
    const activeMs = Math.min(Math.max(active.activeMs, req.activeMs), Math.max(0, nowMs - Date.parse(active.startedAt)) + ACTIVE_SLACK_MS);
    if (activeMs < required * MIN_MS_PER_CHAR) throw new LessonRuleError('LESSON_INVALID', 'The lesson time is too short');
    const record: LessonRecord = {
        id: active.id,
        status: 'completed',
        startedAt: active.startedAt,
        endedAt: new Date(nowMs).toISOString(),
        targetCpm: active.targetCpm,
        open: active.open,
        focused: active.focused,
        activeMs,
        charsTyped: Math.max(active.charsTyped, req.charsTyped),
        errors: Math.max(active.errors, req.errors),
        bestCharStreak: req.bestCharStreak ?? null,
        letters: req.keys.filter((k) => k.hits > 0 || k.misses > 0),
        pairs: (req.keyStats ?? []).filter((p) => p.count > 0 || p.errors > 0),
        ...(active.practiceConfig ? { practiceConfig: active.practiceConfig } : {}),
    };
    const localDay = localDateIn(timeZone, new Date(nowMs));
    // the server computes the XP; a number sent by the client is never read
    const wordErrors = xpWordErrors(active.tokens, req.wordErrors);
    const xp = lessonXpV2(wordErrors);
    const xpWords = xpWordsOf(wordErrors);
    return { record, xp, localDay, result: foldAndReport(data, settings, state, record, req.keys, localDay, xp, xpWords) };
}

/** numbers in a row pay as one word for every this many characters (spaces included): about the length of a lesson word */
export const NUMBER_WORD_CHARS = 6;

/**
 * The wrong keys of each word for XP. Numbers ("Add numbers") replace words with about as many characters, so numbers in a row are
 * counted as words of at least NUMBER_WORD_CHARS characters: a short number never pays as much as a word, a lesson of numbers only pays
 * about as much as one of words, and the setting cannot raise the XP of a lesson.
 */
export function xpWordErrors(tokens: ReadonlyArray<{ text: string }>, wordErrors: readonly number[]): number[] {
    const out: number[] = [];
    // the characters of the number word being filled; a full one (or a letter word) makes the next number start a new word
    let numberChars = NUMBER_WORD_CHARS;
    tokens.forEach((t, i) => {
        const errors = wordErrors[i] ?? 0;
        if (!/^\d+$/.test(t.text)) {
            out.push(errors);
            numberChars = NUMBER_WORD_CHARS;
        } else if (numberChars < NUMBER_WORD_CHARS) {
            out[out.length - 1]! += errors;
            numberChars += t.text.length + 1;
        } else {
            out.push(errors);
            numberChars = t.text.length + 1;
        }
    });
    return out;
}

/** the same for a history given as lessons */
export function completeLesson(
    data: KeyData,
    settings: KeySettings,
    before: readonly LessonRecord[],
    active: ActiveLesson,
    req: TypingKeysCompleteRequest,
    nowMs: number,
    timeZone: string,
): Completion {
    return completeLessonFrom(data, settings, stateOf(before, timeZone), active, req, nowMs, timeZone);
}

/** keys before the lesson, the lesson folded in, then the report from both */
function foldAndReport(
    data: KeyData,
    settings: KeySettings,
    state: OwnerState,
    record: LessonRecord,
    facts: readonly LetterFact[],
    localDay: string,
    xp: number,
    xpWords: XpWords | null = null,
): TypingKeysResult {
    const before = currentKeysOf(data, settings, state, record.open);
    const prev = state.forecast[state.forecast.length - 1];
    const { bestWpm, bestAccuracy, charsCorrectTotal } = state;
    foldLesson(state, record, localDay, xp);
    const highlights = {
        speedRecord: bestWpm != null && state.bestWpm! > bestWpm,
        accuracyRecord: bestAccuracy != null && state.bestAccuracy! > bestAccuracy,
        charsBefore: charsCorrectTotal,
        charsTotal: state.charsCorrectTotal,
        ...(state.activeMsTotal > 0 ? { averageWpm: Math.round((state.charsCorrectTotal * 12000 * 10) / state.activeMsTotal) / 10 } : {}),
        ...(state.charsTotal > 0 ? { averageAccuracy: Math.floor((state.charsCorrectTotal / state.charsTotal) * 1000) / 10 } : {}),
    };
    const after = currentKeysOf(data, settings, state);
    if (record.practiceConfig) {
        record.opened = after.keys.filter((key) => key.open && !state.openEver.includes(key.letter)).map((key) => key.letter);
        state.openEver.push(...record.opened);
    }
    const openBefore = new Set(before.keys.filter((k) => k.open).map((k) => k.letter));
    const cpm = lessonCpm(record.charsTyped, record.errors, record.activeMs);
    return {
        progressPolicy: 'recover-current-v1',
        lessonId: record.id,
        lessonNumber: after.lessons,
        targetCpm: after.target,
        goalCpm: after.goal,
        currentCpm: after.current,
        goalForecast: goalForecast(state.forecast, after.goal),
        cpm: Math.round(cpm),
        wpm: Math.round(cpm / 5),
        accuracy: record.charsTyped > 0 ? Math.round(((record.charsTyped - record.errors) / record.charsTyped) * 1000) / 1000 : 1,
        activeMs: record.activeMs,
        errors: record.errors,
        previousCpm: prev ? Math.round(prev.cpm) : null,
        xpAwarded: xp,
        ...(xpWords ? { xpWords } : {}),
        keys: after.keys.map((key) => keyState(key, after.goal, after.minAccuracy)),
        newKeys: after.keys.filter((k) => k.open && !openBefore.has(k.letter)).map((k) => k.letter),
        nextKey: nextKeyOutlook(after, facts),
        lessonsToday: state.today?.[1] ?? 1,
        highlights,
    };
}

/**
 * The report of a completed lesson, derived from the history up to and including it (`records` contain the lesson). It is a pure function
 * of the stored facts and the settings; the Worker does not use it (it keeps the report of the latest lesson), tests compare with it.
 */
export function lessonResult(
    data: KeyData,
    settings: KeySettings,
    records: readonly LessonRecord[],
    lessonId: string,
    lessonKeysFacts: readonly LetterFact[],
    timeZone: string,
): TypingKeysResult {
    const done = records.filter((r) => r.status === 'completed').sort(byEnd);
    const at = done.findIndex((r) => r.id === lessonId);
    const record = done[at]!;
    const state = stateOf(done.slice(0, at), timeZone);
    return foldAndReport(
        data,
        settings,
        state,
        record,
        lessonKeysFacts,
        localDateIn(timeZone, new Date(record.endedAt)),
        lessonXpV1(lessonTextLengthOf(record)),
    );
}

/** the text length of a finished lesson: every letter press is a hit and the spaces between words are the rest, so it is charsTyped - errors */
const lessonTextLengthOf = (r: Pick<LessonRecord, 'charsTyped' | 'errors'>): number => r.charsTyped - r.errors;

/** Stored reports from older versions may contain a speed outside the timing bounds. */
export function filterReportKeySpeeds(result: TypingKeysResult): TypingKeysResult {
    for (const key of result.nextKey.keys) {
        if (key.lesson?.cpm != null) key.lesson.cpm = keyTimingCpm(pressMsAt(key.lesson.cpm));
    }
    return result;
}
