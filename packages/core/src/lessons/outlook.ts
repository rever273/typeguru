/** What stands between the learner and the next letter and the goal, before a lesson and in its report. Explanations only. */
import type { TypingKeysResult, TypingKeysStartResponse } from '@typeguru/contracts';
import { accuracyOutlook, accuracyScore, cpmAt, emptyTally, goalForecast, keyTimingCpm, lessonsToOpen, overallAccuracy, withinLimit } from '../guided.js';
import { median } from '../numbers.js';
import type { KeysNow } from './keysNow.js';
import { RECENT_LESSONS, type LetterFact } from './records.js';

/**
 * Where the learner stands before a lesson, for the bar over it: the median speed of the recent lessons (of as many as there are; null
 * before the first), the open keys' errors against the limit, and rough counts of lessons to the next letter and to the goal speed.
 */
export function outlookOf(now: KeysNow): NonNullable<TypingKeysStartResponse['outlook']> {
    const recent = now.state.forecast.slice(-RECENT_LESSONS).map((l) => l.cpm);
    const next = nextKeyOutlook(now, []);
    return {
        currentCpm: recent.length > 0 ? Math.round(median(recent)) : null,
        minAccuracy: now.minAccuracy,
        // the figure the next letter is judged by (and the report shows), not the raw measured share: one number everywhere
        errorRate: next.accuracy.errorBound,
        accuracyReached: next.accuracy.reached,
        lessonsToNext: lessonsToNextOf(now),
        lessonsToGoal: goalForecast(now.state.forecast, now.goal)?.lessonsToGoal ?? null,
    };
}

/** lessons until the next letter opens (lessonsToOpen, one decimal); null when every letter is open or nothing was typed yet */
function lessonsToNextOf(now: KeysNow): number | null {
    const open = now.keys.filter((k) => k.open);
    if (open.length === now.keys.length || now.lessons === 0) return null;
    const lessons = lessonsToOpen(open, {
        minAccuracy: now.minAccuracy,
        minimumLessons: now.minimumLessons,
        lessons: now.lessons,
        board: now.state.board,
    });
    return Math.round(lessons * 10) / 10;
}

/**
 * What stands between the learner and the next letter: every open key's current speed and accuracy against the stage target, this
 * lesson's own numbers for the key, and how many lessons without a mistake would bring its errors within the limit. Explanation only; the open keys are decided by lessonKeys.
 */
export function nextKeyOutlook(now: KeysNow, lesson: readonly LetterFact[]): TypingKeysResult['nextKey'] {
    const thisLesson = new Map(lesson.map((k) => [k.letter, k]));
    const keys = now.keys
        .filter((k) => k.open)
        .map((k) => {
            const speedReached = k.readiness >= 1;
            const accuracyReached = withinLimit(k.stats.errorBound, now.minAccuracy);
            const acc = accuracyOutlook(now.state.keys[k.letter] ?? emptyTally(), now.minAccuracy);
            const l = thisLesson.get(k.letter);
            const speedProgress = Math.min(1, k.speed ?? 0);
            const accuracyProgress = Math.max(0, Math.min(1, accuracyScore(k.stats.errorBound, now.minAccuracy)));
            return {
                letter: k.letter,
                lessons: k.stats.timedLessons,
                lessonsNeeded: Math.max(0, now.minimumLessons - k.stats.timedLessons),
                speedProgress: Math.round(speedProgress * 100) / 100,
                accuracyProgress: Math.round(accuracyProgress * 100) / 100,
                cpm: k.stats.pressMs == null ? null : Math.round(cpmAt(k.stats.pressMs)),
                bestCpm: k.stats.bestPressMs == null ? null : Math.round(cpmAt(k.stats.bestPressMs)),
                errorRate: k.stats.errorRate == null ? null : Math.round(k.stats.errorRate * 1000) / 1000,
                errorBound: k.stats.errorBound == null ? null : Math.round(k.stats.errorBound * 1000) / 1000,
                recentErrorRate: acc.recentErrorRate == null ? null : Math.round(acc.recentErrorRate * 1000) / 1000,
                speedReached,
                accuracyReached,
                cleanLessonsLeft: accuracyReached ? 0 : acc.cleanLessons,
                lesson: l ? { cpm: keyTimingCpm(l.meanMs), hits: l.hits, misses: l.misses } : null,
            };
        });
    const overall = overallAccuracy(now.state.errors, now.minAccuracy);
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
        letter: now.keys.find((k) => !k.open)?.letter ?? null,
        targetCpm: now.target,
        minAccuracy: now.minAccuracy,
        progress: Math.round(progress * 100) / 100,
        lessonsToNext: lessonsToNextOf(now),
        accuracy,
        keys,
    };
}
