import type { TypingKeyState, TypingKeysCompleteRequest, TypingKeysResult, TypingKeysStartResponse, TypingKeyToken } from '@typeguru/contracts';
import { DEFAULT_GOAL_WPM, typingGoal, type TypingLanguage } from '@typeguru/contracts';
import type { KeyData } from './data.js';
import { localDateIn } from './calendar.js';
import { median } from './numbers.js';
import {
    accuracyOutlookOf,
    accuracyScore,
    confidence,
    DEFAULT_MIN_ACCURACY,
    emptyKeyAcc,
    goalForecast,
    keyStatsOf,
    keyTimingCpm,
    learningRate,
    lessonKeysOf,
    minKeyLessons,
    overallAccuracy,
    speedToTime,
    timeToSpeed,
    type KeyStats,
    type LessonKey,
} from './guided.js';
import { ownerLetterOrder } from './letterOrder.js';
import { isKeyLetter, mangleTokens } from './mangle.js';
import type { Rng } from './phonetic.js';
import { byEnd, emptyState, foldLesson, foldRecords, lessonCpm, type OwnerState } from './state.js';
import { FOCUS_WORD_SHARE, keyLessonText } from './text.js';
import { lessonXpV1, lessonXpV2, xpWordsOf, type XpWords } from './xp.js';

/**
 * Key Builder lessons, as pure functions. The raw facts are the finished lessons and their per-letter facts;
 * the open keys, the focused key and the forecast are derived from the owner's running state (state.ts: the fold of those facts), which
 * the caller (the Worker) keeps next to them. The functions taking `records` fold the lessons first and then do the same work, so there is
 * one implementation. Nothing here touches storage, the clock or a random source.
 */

/** a lesson is one short text of about this many characters */
export const LESSON_CHARS = 150;
/** tokens generated before the text is cut to LESSON_CHARS */
const GENERATED_TOKENS = 80;
/** the learner's goal (settings, WPM); missing means the shared default */
export { DEFAULT_GOAL_WPM } from '@typeguru/contracts';
/**
 * The learner sets a target speed with typingKeysTargetWpm. Every key is judged on its own speed, so the overall lesson
 * speed dropping when a new letter opens does not matter. The goal (typingKeysGoalWpm) is only the long-range aim of the forecast.
 */
export const DEFAULT_TARGET_WPM = 40;
/** the learner's current speed (median of the last RECENT_LESSONS lessons; before MIN_RECENT of them, BASELINE_WPM): shown, not judged */
export const RECENT_LESSONS = 10;
export const MIN_RECENT = 3;
/** the assumed speed of a learner who has finished fewer than MIN_RECENT lessons (the source app took it from its other typing modes) */
export const BASELINE_WPM = 25;
/** an interval of the active clock may run this far ahead of the wall clock since the lesson was issued */
export const ACTIVE_SLACK_MS = 2000;
/** the whole text typed faster than this many ms per character is not a human (2400 characters per minute) */
export const MIN_MS_PER_CHAR = 25;

/** the typing settings the lessons read (see TypingSettingsSchema); missing values mean the defaults */
export interface KeySettings {
    typingKeysTargetWpm?: number;
    typingKeysGoalWpm?: number;
    typingKeysMinAccuracy?: number;
    /** the share of words (percent) that get a capital letter / a punctuation character; missing means none */
    typingKeysCapitals?: number;
    typingKeysPunctuation?: number;
    /** the share of words (percent) followed by a number of 1–3 digits; missing means none */
    typingKeysNumbers?: number;
    typingKeysPseudoPercent?: number | null;
    /** percent added to the length of a lesson */
    typingKeysWords?: number;
    /** Reproduce the v4 opening policy for historical reference tests. */
    guidedRule?: 'keys-guided-v4';
}

export interface LetterFact {
    letter: string;
    hits: number;
    misses: number;
    /** mean time of the clean presses in ms; 0 = no clean press was timed */
    meanMs: number;
}

export interface PairFact {
    pair: string;
    count: number;
    totalMs: number;
    errors: number;
}

/** a lesson that is not active any more, as stored (interrupted lessons keep their counters and no key facts) */
export interface LessonRecord {
    id: string;
    status: 'completed' | 'interrupted';
    startedAt: string;
    /** ISO UTC time the lesson ended */
    endedAt: string;
    targetCpm: number;
    /** the letters open when the lesson was made, and the focused one */
    open: string[];
    focused: string | null;
    activeMs: number;
    charsTyped: number;
    errors: number;
    bestCharStreak: number | null;
    letters: LetterFact[];
    pairs: PairFact[];
    practiceConfig?: string;
    opened?: string[];
}

/** the lesson that is being typed: what the server issued and the counters it has so far */
export interface ActiveLesson {
    id: string;
    targetCpm: number;
    open: string[];
    focused: string | null;
    tokens: Array<{ text: string; kind: 'word' | 'pseudo' }>;
    startedAt: string;
    activeMs: number;
    charsTyped: number;
    errors: number;
    practiceConfig?: string;
}

/** a rule of the lesson was broken; `code` becomes the API error code */
export class LessonRuleError extends Error {
    constructor(
        readonly code: 'LESSON_INCOMPLETE' | 'LESSON_INVALID' | 'VALIDATION_ERROR',
        message: string,
    ) {
        super(message);
        this.name = 'LessonRuleError';
    }
}

/** the state of a list of finished lessons, the learner's day taken in `timeZone` */
export const stateOf = (records: readonly LessonRecord[], timeZone: string, settings: KeySettings = {}): OwnerState =>
    foldRecords(records, (r) => localDateIn(timeZone, new Date(r.endedAt)), replayState(settings));

/** the empty state a history is folded into: recorded v4 lessons keep the speed smoothing of their time */
const replayState = (settings: KeySettings): OwnerState => ({ ...emptyState(), ...(settings.guidedRule === 'keys-guided-v4' ? { plainSpeed: true } : {}) });

const recordsState = (records: readonly LessonRecord[], settings: KeySettings): OwnerState => foldRecords(records, undefined, replayState(settings));


export interface KeysNow {
    keys: LessonKey[];
    /** the speed the keys are judged against now */
    target: number;
    goal: number;
    /** the learner's current speed the target is made from, CPM */
    current: number;
    /** a key counts as reached only with at least this accuracy (0..1) */
    minAccuracy: number;
    /** completed lessons so far */
    lessons: number;
    state: OwnerState;
    minimumLessons: number;
    recoverKeys: boolean;
}

/** the figures of one key from the owner's state */
export const keyStatsFrom = (state: OwnerState, letter: string): KeyStats => keyStatsOf(letter, state.keys[letter] ?? emptyKeyAcc(), state.mostOpen);

/** the order letters open in: the source app's under its own rule, which the golden replays use; else LETTER_ORDERS (D160) */
export const letterOrderOf = (data: KeyData, settings: KeySettings): readonly string[] =>
    settings.guidedRule === 'keys-guided-v4' ? data.lettersByFrequency : data.letterOrder;

/**
 * The keys now, in the learner's own order (ownerLetterOrder). `alsoOpen`: letters known to be open though not yet in openEver
 * (the open letters of the lesson being folded, which may come from an older order).
 */
export function currentKeysOf(data: KeyData, settings: KeySettings, state: OwnerState, alsoOpen: readonly string[] = []): KeysNow {
    const goal = Math.round((settings.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM) * 5);
    const minAccuracy = (settings.typingKeysMinAccuracy ?? DEFAULT_MIN_ACCURACY * 100) / 100;
    const recent = state.forecast.slice(-RECENT_LESSONS).map((l) => l.cpm);
    const current = Math.round(recent.length >= MIN_RECENT ? median(recent) : BASELINE_WPM * 5);
    const unlock = Math.round((settings.typingKeysTargetWpm ?? DEFAULT_TARGET_WPM) * 5);
    // keys opened by earlier lessons stay open, also after the learner raises the target
    const alreadyOpen = new Set(state.openEver);
    const stats = (letter: string) => keyStatsFrom(state, letter);
    const opts = {
        targetCpm: unlock,
        alreadyOpen,
        minAccuracy,
        legacyMinimum: settings.guidedRule === 'keys-guided-v4',
        recoverKeys: settings.guidedRule !== 'keys-guided-v4',
        focusV8: settings.guidedRule !== 'keys-guided-v4',
    };
    const order = ownerLetterOrder(letterOrderOf(data, settings), [...state.openEver, ...alsoOpen]);
    const acquiring = lessonKeysOf(order, stats, opts);
    const complete = !opts.legacyMinimum && acquiring.every((key) => key.included);
    const target = complete ? goal : unlock;
    const keys = complete ? lessonKeysOf(order, stats, { ...opts, targetCpm: goal, alreadyOpen: new Set(order), focusLetterAccuracy: true }) : acquiring;
    return {
        keys,
        target,
        goal,
        current,
        minAccuracy,
        lessons: state.lessonsDone,
        state,
        recoverKeys: opts.recoverKeys,
        minimumLessons: settings.guidedRule === 'keys-guided-v4' ? 3 : minKeyLessons(keys.filter((key) => key.included).length),
    };
}

const round2 = (v: number | null): number | null => (v == null ? null : Math.round(v * 100) / 100);

export function keyState(k: LessonKey, goalCpm?: number, minAccuracy = DEFAULT_MIN_ACCURACY): TypingKeyState {
    return {
        letter: k.letter,
        included: k.included,
        focused: k.focused,
        confidence: round2(k.confidence),
        bestConfidence: round2(k.bestConfidence),
        cpm: k.stats.timeToType == null ? null : Math.round(timeToSpeed(k.stats.timeToType)),
        lessons: k.stats.sampleCount,
        errorRate: k.stats.errorRate == null ? null : Math.round(k.stats.errorRate * 1000) / 1000,
        readiness: round2(k.readiness) ?? 0,
        ...(goalCpm === undefined
            ? {}
            : {
                  speedReady: k.readiness >= 1,
                  goalReadiness: round2(Math.min(confidence(k.stats.timeToType, goalCpm) ?? 0, accuracyScore(k.stats.errorBound, minAccuracy))) ?? 0,
              }),
    };
}

export function keysOverviewFrom(data: KeyData, settings: KeySettings, state: OwnerState): { nextLesson: number; openKeys: number; focused: string | null } {
    const { keys, lessons } = currentKeysOf(data, settings, state);
    return { nextLesson: lessons + 1, openKeys: keys.filter((k) => k.included).length, focused: keys.find((k) => k.focused)?.letter ?? null };
}

export const keysOverview = (data: KeyData, settings: KeySettings, records: readonly LessonRecord[]) => keysOverviewFrom(data, settings, recordsState(records, settings));

export interface LessonPlan {
    /** the response of `start` without the lesson id */
    start: Omit<import('@typeguru/contracts').TypingKeysStartResponse, 'lessonId'>;
    /** what the database stores with the new active lesson */
    open: string[];
    focused: string | null;
    tokens: TypingKeyToken[];
    targetCpm: number;
}

/** The next lesson: the open keys, the focused key and a text made of them. `random` is the only source of chance. */
export function planLessonFrom(data: KeyData, settings: KeySettings, state: OwnerState, random: Rng): LessonPlan {
    const now = currentKeysOf(data, settings, state);
    const { keys, target, goal, minAccuracy, lessons } = now;
    const open = keys.filter((k) => k.included).map((k) => k.letter);
    const focused = keys.find((k) => k.focused)?.letter ?? null;
    // Extra lesson words: up to four times the length; at 0 the text is the same as without the setting
    const stretch = 1 + (settings.typingKeysWords ?? 0) / 100;
    const generated = keyLessonText(
        data.words,
        data.wordSet,
        data.model,
        { letters: new Set(open), focused },
        Math.round(GENERATED_TOKENS * stretch),
        random,
        settings.typingKeysPseudoPercent,
        settings.guidedRule === 'keys-guided-v4',
        settings.guidedRule === 'keys-guided-v4' ? 1 : FOCUS_WORD_SHARE,
    );
    const length = Math.round(LESSON_CHARS * stretch);
    const tokens: TypingKeyToken[] = [];
    let chars = 0;
    for (const t of mangleTokens(
        generated,
        (settings.typingKeysCapitals ?? 0) / 100,
        (settings.typingKeysPunctuation ?? 0) / 100,
        random,
        (settings.typingKeysNumbers ?? 0) / 100,
        data.lang,
    )) {
        if (chars >= length) break;
        tokens.push({ text: t.text, kind: t.kind });
        chars += t.text.length + 1;
    }
    const start = {
        lessonNumber: lessons + 1,
        targetCpm: target,
        goalCpm: goal,
        keys: keys.map((key) => keyState(key, settings.guidedRule === 'keys-guided-v4' ? undefined : goal, minAccuracy)),
        tokens,
        outlook: outlookOf(now),
    };
    return { start, open, focused, tokens, targetCpm: target };
}

/**
 * Where the learner stands before a lesson, for the bar over it: the median speed of the recent lessons (of as many as there are; null
 * before the first), the open keys' errors against the limit, and rough counts of lessons to the next letter and to the goal speed.
 */
function outlookOf(now: KeysNow): NonNullable<TypingKeysStartResponse['outlook']> {
    const recent = now.state.forecast.slice(-RECENT_LESSONS).map((l) => l.cpm);
    const next = nextKeyOutlook(now, []);
    return {
        currentCpm: recent.length > 0 ? Math.round(median(recent)) : null,
        minAccuracy: now.minAccuracy,
        // the figure the next letter is judged by (and the report shows), not the raw measured share: one number everywhere
        errorRate: next.accuracy.errorBound,
        accuracyReached: next.accuracy.reached,
        lessonsToNext: lessonsToNextKey(next),
        lessonsToGoal: goalForecast(now.state.forecast, now.goal)?.lessonsToGoal ?? null,
    };
}

/**
 * A rough count of lessons until the next letter opens: the slowest open key by speed (using the learning rate), the stage's minimum of
 * lessons per key, and the clean lessons the accuracy still needs. Null when every letter is open or a part has no honest estimate.
 */
export function lessonsToNextKey(next: TypingKeysResult['nextKey']): number | null {
    if (next.letter == null) return null;
    let most = 1;
    for (const k of next.keys) {
        const speed = k.speedReached ? 0 : k.lessonsLeft;
        if (speed == null) return null;
        most = Math.max(most, speed, k.lessonsNeeded);
    }
    if (!next.accuracy.reached) {
        const clean = next.keys.filter((k) => !k.accuracyReached).map((k) => k.cleanLessonsLeft);
        if (clean.length === 0 || clean.some((c) => c == null)) return null;
        most = Math.max(most, ...(clean as number[]));
    }
    return most;
}

/**
 * The text of a practice lesson made in the browser when the server cannot be reached (TG_005): the last known open keys and focused key,
 * the same generator and the same length as a real lesson. Nothing here is stored or counted anywhere.
 */
export function offlineLessonTokens(data: KeyData, open: readonly string[], focused: string | null, random: Rng): TypingKeyToken[] {
    const generated = keyLessonText(data.words, data.wordSet, data.model, { letters: new Set(open), focused }, GENERATED_TOKENS, random, undefined, false, FOCUS_WORD_SHARE);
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
    planLessonFrom(data, settings, recordsState(records, settings), random);

/** The counters kept when an active lesson is abandoned: they only grow, and the time cannot exceed the time the lesson was open. */
export function abortCounters(
    row: Pick<ActiveLesson, 'startedAt' | 'activeMs' | 'charsTyped' | 'errors'> & { tokens?: ActiveLesson['tokens'] },
    c: { activeMs?: number; charsTyped?: number; errors?: number },
    nowMs: number,
): { activeMs: number; charsTyped: number; errors: number } {
    if (row.tokens) {
        const length = lessonText(row.tokens).length;
        // nobody types more than a few mistakes per character of the text
        if ((c.errors ?? 0) > MAX_ERRORS_PER_CHAR * length || (c.charsTyped ?? 0) > (MAX_ERRORS_PER_CHAR + 1) * length)
            throw new LessonRuleError('VALIDATION_ERROR', 'The counters do not fit the text');
    }
    return {
        activeMs: Math.max(row.activeMs, Math.min(c.activeMs ?? 0, Math.max(0, nowMs - Date.parse(row.startedAt)) + ACTIVE_SLACK_MS)),
        charsTyped: Math.max(row.charsTyped, c.charsTyped ?? 0),
        errors: Math.max(row.errors, c.errors ?? 0),
    };
}

/** the most wrong keys per character of the text that a lesson may report */
export const MAX_ERRORS_PER_CHAR = 10;

/** The text of a lesson as it is typed: words separated by one space. */
export const lessonText = (tokens: ReadonlyArray<{ text: string }>): string => tokens.map((t) => t.text).join(' ');

/**
 * Checks a completion request against the text the server issued; throws LessonRuleError. Everything the client sends is a claim:
 * the counters must fit the text, every letter of the text must be reported exactly once with the number of presses the text has, and
 * the pair facts must be pairs of the text. The client can never report a key it did not have to type.
 */
export function validateCompletion(tokens: ReadonlyArray<{ text: string }>, req: TypingKeysCompleteRequest, lang?: TypingLanguage): void {
    const goal = (ch: string) => (lang ? typingGoal(lang, ch) : isKeyLetter(ch) ? ch : null);
    const text = lessonText(tokens);
    const required = text.length;
    // a wrong key is never accepted, so a whole text is exactly its length in correct presses
    if (req.charsTyped - req.errors !== required) throw new LessonRuleError('LESSON_INCOMPLETE', 'The whole text must be typed to complete the lesson');
    if (req.errors > MAX_ERRORS_PER_CHAR * required) throw new LessonRuleError('VALIDATION_ERROR', 'Too many wrong keys for this text');
    if (req.activeMs < 1000) throw new LessonRuleError('LESSON_INVALID', 'The lesson time is too short');
    const occurrences = new Map<string, number>();
    // capitals, punctuation and numbers are typed but are not presses of a letter key (mangle.ts)
    for (const ch of text) {
        const key = goal(ch);
        if (key) occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
    }
    const seen = new Set<string>();
    let misses = 0;
    // key facts are permanent and open keys for good: every letter of the text exactly once, hit as often as the text has it
    for (const k of req.keys) {
        if (seen.has(k.letter)) throw new LessonRuleError('VALIDATION_ERROR', `Key ${k.letter} is reported twice`);
        seen.add(k.letter);
        if (k.hits !== (occurrences.get(k.letter) ?? 0) || k.hits === 0)
            throw new LessonRuleError('VALIDATION_ERROR', `Key ${k.letter} does not match the text`);
        misses += k.misses;
    }
    if (seen.size !== occurrences.size) throw new LessonRuleError('VALIDATION_ERROR', 'Every letter of the text must be reported');
    if (misses > req.errors) throw new LessonRuleError('VALIDATION_ERROR', 'More key misses than wrong keys');
    // letter pairs inside the words of the text: never more correct pairs than the text has, never more pair errors than wrong keys
    const pairsInText = new Map<string, number>();
    for (const t of tokens) {
        for (let i = 1; i < t.text.length; i++) {
            const a = goal(t.text[i - 1]!),
                b = goal(t.text[i]!);
            if (!a || !b) continue;
            const pair = a + b;
            pairsInText.set(pair, (pairsInText.get(pair) ?? 0) + 1);
        }
    }
    let pairErrors = 0;
    const pairs = new Set<string>();
    for (const p of req.keyStats ?? []) {
        if (pairs.has(p.pair) || !pairsInText.has(p.pair) || p.count > pairsInText.get(p.pair)!)
            throw new LessonRuleError('VALIDATION_ERROR', `Pair ${p.pair} does not match the text`);
        pairs.add(p.pair);
        pairErrors += p.errors;
    }
    if (pairErrors > req.errors) throw new LessonRuleError('VALIDATION_ERROR', 'More pair errors than wrong keys');
    if ((req.bestCharStreak ?? 0) > required) throw new LessonRuleError('VALIDATION_ERROR', 'The streak is longer than the text');
    validateWordErrors(tokens, req.wordErrors, req.errors);
    validateWordMisses(tokens, req.wordErrors, req.keys, goal);
}

/**
 * The wrong keys per word of the issued text (typing-keys-xp-v2). One number per word in order; a space belongs to the word that follows it
 * (as in the typing view), so the words hold every wrong key of the lesson: each number is 0..MAX_ERRORS_PER_CHAR times the characters of its
 * word (its space included) and the sum is exactly the lesson's wrong keys.
 */
export function validateWordErrors(tokens: ReadonlyArray<{ text: string }>, wordErrors: readonly number[], errors: number): void {
    if (wordErrors.length !== tokens.length) throw new LessonRuleError('VALIDATION_ERROR', 'wordErrors must have one number per word of the text');
    let sum = 0;
    tokens.forEach((t, i) => {
        const n = wordErrors[i]!;
        if (!Number.isInteger(n) || n < 0 || n > MAX_ERRORS_PER_CHAR * (t.text.length + (i > 0 ? 1 : 0)))
            throw new LessonRuleError('VALIDATION_ERROR', 'A word has an impossible number of wrong keys');
        sum += n;
    });
    if (sum !== errors) throw new LessonRuleError('VALIDATION_ERROR', "The wrong keys of the words do not add up to the lesson's wrong keys");
}

/**
 * A cross-check of where the wrong keys were put (D77). The browser records a miss of a letter once per position (however many wrong keys that
 * position took), so the misses of a letter are the number of its positions that had a wrong key, and every such position lies in a word that has
 * wrong keys. Hence for every letter: its misses cannot exceed the occurrences of that letter in the words that report wrong keys. An honest lesson
 * always satisfies it (a wrong key on a space is not a miss of any letter and is only allowed as extra); a client that crams its wrong keys into
 * one word to lose less XP is refused, because the letters it missed are not in that word.
 */
export function validateWordMisses(
    tokens: ReadonlyArray<{ text: string }>,
    wordErrors: readonly number[],
    keys: ReadonlyArray<{ letter: string; misses: number }>,
    goal: (ch: string) => string | null = (ch) => ch,
): void {
    const room = new Map<string, number>();
    tokens.forEach((t, i) => {
        if (wordErrors[i]! > 0)
            for (const ch of t.text) {
                const key = goal(ch);
                if (key) room.set(key, (room.get(key) ?? 0) + 1);
            }
    });
    for (const k of keys)
        if (k.misses > (room.get(k.letter) ?? 0)) throw new LessonRuleError('VALIDATION_ERROR', 'The wrong keys of the words do not match the missed letters');
}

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
    return completeLessonFrom(data, settings, stateOf(before, timeZone, settings), active, req, nowMs, timeZone);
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
        record.opened = after.keys.filter((key) => key.included && !state.openEver.includes(key.letter)).map((key) => key.letter);
        state.openEver.push(...record.opened);
    }
    const openBefore = new Set(before.keys.filter((k) => k.included).map((k) => k.letter));
    const focusKey = after.keys.find((k) => k.letter === record.focused);
    const lr = focusKey ? learningRate(focusKey.stats.samples, record.targetCpm) : null;
    const cpm = lessonCpm(record.charsTyped, record.errors, record.activeMs);
    return {
        ...(settings.guidedRule === 'keys-guided-v4' ? {} : { progressPolicy: 'recover-current-v1' as const }),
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
        keys: after.keys.map((key) => keyState(key, settings.guidedRule === 'keys-guided-v4' ? undefined : after.goal, after.minAccuracy)),
        newKeys: after.keys.filter((k) => k.included && !openBefore.has(k.letter)).map((k) => k.letter),
        nextKey: nextKeyOutlook(after, facts),
        forecast:
            lr && record.focused
                ? {
                      letter: record.focused,
                      cpmPerLesson: Math.round(lr.cpmPerLesson * 10) / 10,
                      remainingLessons: lr.remainingLessons,
                      certainty: Math.round(lr.certainty * 100) / 100,
                  }
                : null,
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
    const state = stateOf(done.slice(0, at), timeZone, settings);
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

/**
 * What stands between the learner and the next letter: every open key's current speed and smoothed accuracy against the stage target,
 * this lesson's own numbers for the key, and a rough count of lessons until it is reached (speed by the learning rate, accuracy by
 * running the error smoothing forward). Explanation only; the open keys are decided by lessonKeys.
 */
function nextKeyOutlook(now: KeysNow, lesson: readonly LetterFact[]): TypingKeysResult['nextKey'] {
    const limit = 1 - now.minAccuracy + 1e-9;
    const thisLesson = new Map(lesson.map((k) => [k.letter, k]));
    const keys = now.keys
        .filter((k) => k.included)
        .map((k) => {
            const speedReached = k.readiness >= 1;
            const accuracyReached = k.stats.errorBound == null || k.stats.errorBound <= limit;
            const acc = accuracyOutlookOf(now.state.keys[k.letter] ?? emptyKeyAcc(), k.stats, now.minAccuracy);
            const speedLessons = speedReached ? 0 : (learningRate(k.stats.samples, now.target)?.remainingLessons ?? null);
            const l = thisLesson.get(k.letter);
            const speedProgress = Math.min(1, (now.recoverKeys ? k.confidence : k.bestConfidence) ?? 0);
            const accuracyProgress = Math.max(0, Math.min(1, accuracyScore(k.stats.errorBound, now.minAccuracy)));
            return {
                letter: k.letter,
                lessons: k.stats.sampleCount,
                lessonsNeeded: Math.max(0, now.minimumLessons - k.stats.sampleCount),
                speedProgress: Math.round(speedProgress * 100) / 100,
                accuracyProgress: Math.round(accuracyProgress * 100) / 100,
                cpm: k.stats.timeToType == null ? null : Math.round(timeToSpeed(k.stats.timeToType)),
                bestCpm: k.stats.bestTimeToType == null ? null : Math.round(timeToSpeed(k.stats.bestTimeToType)),
                errorRate: k.stats.errorRate == null ? null : Math.round(k.stats.errorRate * 1000) / 1000,
                errorBound: k.stats.errorBound == null ? null : Math.round(k.stats.errorBound * 1000) / 1000,
                recentErrorRate: acc.recentErrorRate == null ? null : Math.round(acc.recentErrorRate * 1000) / 1000,
                speedReached,
                accuracyReached,
                lessonsLeft: speedLessons,
                cleanLessonsLeft: accuracyReached ? 0 : acc.cleanLessons,
                lesson: l ? { cpm: keyTimingCpm(l.meanMs), hits: l.hits, misses: l.misses } : null,
            };
        });
    const overall = overallAccuracy(
        now.keys.filter((k) => k.included).map((k) => k.stats),
        now.minAccuracy,
    );
    const accuracyProgress = overall.errorBound == null ? 1 : Math.max(0, Math.min(1, accuracyScore(overall.errorBound, now.minAccuracy)));
    const speedMean = keys.length > 0 ? keys.reduce((a, k) => a + k.speedProgress, 0) / keys.length : 0;
    const progress = Math.min(speedMean, accuracyProgress);
    const accuracy = {
        errorRate: overall.errorRate == null ? null : Math.round(overall.errorRate * 1000) / 1000,
        errorBound: overall.errorBound == null ? null : Math.round(overall.errorBound * 1000) / 1000,
        reached: overall.reached,
        progress: Math.round(accuracyProgress * 100) / 100,
    };
    return {
        letter: now.keys.find((k) => !k.included)?.letter ?? null,
        targetCpm: now.target,
        minAccuracy: now.minAccuracy,
        progress: Math.round(progress * 100) / 100,
        accuracy,
        keys,
    };
}

/** Stored reports from older versions may contain a speed outside the timing bounds. */
export function filterReportKeySpeeds(result: TypingKeysResult): TypingKeysResult {
    for (const key of result.nextKey.keys) {
        if (key.lesson?.cpm != null) key.lesson.cpm = keyTimingCpm(speedToTime(key.lesson.cpm));
    }
    return result;
}
