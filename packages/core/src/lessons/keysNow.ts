/** The keys as they stand now: open, focused and judged against the target, from the owner's state. */
import { DEFAULT_GOAL_WPM, type TypingKeyState } from '@typeguru/contracts';
import type { KeyData } from '../data.js';
import { accuracyScore, cpmAt, DEFAULT_MIN_ACCURACY, emptyTally, keyFiguresOf, lessonKeysOf, minKeyLessons, speedAgainst, type KeyFigures, type LessonKey } from '../guided.js';
import { ownerLetterOrder } from '../letterOrder.js';
import { median } from '../numbers.js';
import { foldRecords, type OwnerState } from '../state.js';
import { BASELINE_WPM, DEFAULT_TARGET_WPM, MIN_RECENT, RECENT_LESSONS, type KeySettings, type LessonRecord } from './records.js';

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
}

/** the figures of one key from the owner's state */
export const keyStatsFrom = (state: OwnerState, letter: string): KeyFigures => keyFiguresOf(letter, state.keys[letter] ?? emptyTally());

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
    const stats = (letter: string) => keyStatsFrom(state, letter);
    const order = ownerLetterOrder(data.letterOrder, [...state.openEver, ...alsoOpen]);
    const opening = lessonKeysOf(order, stats, { targetCpm: unlock, errors: state.errors, minAccuracy, everOpen: new Set(state.before ? [...state.openEver, ...alsoOpen] : state.openEver), settled: state.before !== undefined });
    // with the whole alphabet open the keys are judged against the goal instead
    const complete = opening.every((key) => key.open);
    const target = complete ? goal : unlock;
    const keys = complete ? lessonKeysOf(order, stats, { targetCpm: goal, errors: state.errors, minAccuracy, allOpen: true }) : opening;
    return {
        keys,
        target,
        goal,
        current,
        minAccuracy,
        lessons: state.lessonsDone,
        state,
        minimumLessons: minKeyLessons(keys.filter((key) => key.open).length),
    };
}

const round2 = (v: number | null): number | null => (v == null ? null : Math.round(v * 100) / 100);

/** a key as the API gives it; `goalCpm` is the long-range goal the colours of the keyboard show */
export function keyState(k: LessonKey, goalCpm: number, minAccuracy = DEFAULT_MIN_ACCURACY): TypingKeyState {
    return {
        letter: k.letter,
        included: k.open,
        focused: k.focused,
        confidence: round2(k.speed),
        bestConfidence: round2(k.bestSpeed),
        cpm: k.stats.pressMs == null ? null : Math.round(cpmAt(k.stats.pressMs)),
        lessons: k.stats.timedLessons,
        errorRate: k.stats.errorRate == null ? null : Math.round(k.stats.errorRate * 1000) / 1000,
        readiness: round2(k.readiness) ?? 0,
        speedReady: k.readiness >= 1,
        goalReadiness: round2(Math.min(speedAgainst(k.stats.pressMs, goalCpm) ?? 0, accuracyScore(k.stats.errorBound, minAccuracy))) ?? 0,
    };
}

export function keysOverviewFrom(data: KeyData, settings: KeySettings, state: OwnerState): { nextLesson: number; openKeys: number; focused: string | null } {
    const { keys, lessons } = currentKeysOf(data, settings, state);
    return { nextLesson: lessons + 1, openKeys: keys.filter((k) => k.open).length, focused: keys.find((k) => k.focused)?.letter ?? null };
}

export const keysOverview = (data: KeyData, settings: KeySettings, records: readonly LessonRecord[]) => keysOverviewFrom(data, settings, foldRecords(records));
