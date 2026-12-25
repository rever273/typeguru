/** The facts of a lesson as they are issued and stored, the settings lessons read, and the state a history folds into. */
import { localDateIn } from '../calendar.js';
import { foldRecords, type OwnerState } from '../state.js';

/** a lesson is one short text of about this many characters */
export const LESSON_CHARS = 150;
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
/** the assumed speed of a learner who has finished fewer than MIN_RECENT lessons */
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
export const stateOf = (records: readonly LessonRecord[], timeZone: string): OwnerState =>
    foldRecords(records, (r) => localDateIn(timeZone, new Date(r.endedAt)));
