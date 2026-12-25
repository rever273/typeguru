/** What the report and the bar over a lesson read from it: the report's data, the bar's figures and the error limit. */
import type { TypingKeysResult, TypingKeysStartResponse, TypingKeyToken } from '../../api';
import type { LessonPosition } from '../../components/LessonTimeline';

/** one press of an expected letter in a lesson: its time since the previous key (null = not timed) and whether it was a wrong key */
export interface KeyPress {
    ms: number | null;
    miss: boolean;
}
export type KeyPresses = Record<string, KeyPress[]>;

export interface KeysReport {
    result: TypingKeysResult;
    tokens: TypingKeyToken[];
    presses: KeyPresses;
    timeline?: LessonPosition[];
}

/**
 * What the bar above the lesson shows: the plan's outlook (the server's figures before this lesson), or, in a plan without one (offline,
 * an older cache), the last report of the same layout.
 */
export function barStats(plan: TypingKeysStartResponse, report: TypingKeysResult | null, minAccuracy: number) {
    const nextLetter = plan.keys.find((k) => !k.included)?.letter ?? null;
    const o = plan.outlook;
    if (o) {
        return {
            avgCpm: o.currentCpm,
            errorRate: o.errorRate,
            accuracyReached: o.accuracyReached,
            limit: 1 - o.minAccuracy,
            nextLetter,
            lessonsToNext: o.lessonsToNext,
        };
    }
    const same =
        report != null &&
        report.progressPolicy === 'recover-current-v1' &&
        report.keys.length === plan.keys.length &&
        report.keys.every((k, i) => k.letter === plan.keys[i]?.letter);
    const next = same ? report.nextKey : null;
    return {
        avgCpm: same ? report.currentCpm : null,
        errorRate: next?.accuracy.errorBound ?? null,
        accuracyReached: next?.accuracy.reached ?? true,
        limit: next ? 1 - next.minAccuracy : 1 - minAccuracy,
        nextLetter,
        lessonsToNext: next?.lessonsToNext ?? null,
    };
}

export const pct = (v: number): string => `${Math.round(v * 1000) / 10}%`;
export const exceedsErrorLimit = (rate: number | null, limit: number): boolean => rate != null && rate > limit + 1e-9;
