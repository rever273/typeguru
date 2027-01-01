/**
 * The typing of one lesson or test, apart from React: what a pressed key is for the text, the timing, the counters, the letter pairs and the
 * figures the finished lesson sends.
 */
import type { TypingLanguage } from '@typeguru/contracts';
import { typingGoal } from '@typeguru/contracts';
import { MAX_ERRORS_PER_CHAR } from '@typeguru/core';
import * as api from '../../api';
import type { TypingKeyToken } from '../../api';
import { judgePress, type PressVerdict } from '../../components/judgePress';
import type { LessonPosition } from '../../components/LessonTimeline';
import type { TypingInputTime } from '../../components/touchTyping';
import type { KeyPress } from '../report/lessonFigures';

/** an interval longer than this is a pause: it is neither key time nor active time */
const PAUSE_MS = 3000;
/** a letter-pair interval longer than this says nothing about the pair (as in Words and Drills) */
const MAX_PAIR_INTERVAL_MS = 2000;

interface Fact {
    hits: number;
    misses: number;
    ms: number;
    timed: number;
}

export interface Engine {
    /** every press of each letter in order, for the per-key chart of the report */
    presses: Map<string, KeyPress[]>;
    timeline: LessonPosition[];
    positionMs: number | null;
    positionErrors: number;
    pos: number;
    charsTyped: number;
    errors: number;
    activeMs: number;
    /** a test (D213): the time of its first key; its time runs without a break from there to the last key */
    testFrom: number | null;
    lastKeyTime: TypingInputTime | null;
    missedHere: boolean;
    /** the right key with the wrong Shift at this position (judgePress) */
    slipHere: boolean;
    facts: Map<string, Fact>;
    /** positions typed with at least one miss */
    missed: Set<number>;
    /** positions with nothing worse than a wrong Shift */
    slips: Set<number>;
    /** letter pairs inside words, as in Words and Books */
    pairs: Map<string, { count: number; totalMs: number; errors: number }>;
    charStreak: number;
    bestCharStreak: number;
    /** wrong keys per word of the text (a space belongs to the word after it), for the XP of the lesson */
    wordErrors: number[];
}

/** nothing typed yet */
export const newEngine = (): Engine => ({
    presses: new Map(),
    timeline: [],
    positionMs: null,
    positionErrors: 0,
    pos: 0,
    charsTyped: 0,
    errors: 0,
    activeMs: 0,
    testFrom: null,
    lastKeyTime: null,
    missedHere: false,
    slipHere: false,
    facts: new Map(),
    missed: new Set(),
    slips: new Set(),
    pairs: new Map(),
    charStreak: 0,
    bestCharStreak: 0,
    wordErrors: [],
});

export const textOf = (tokens: TypingKeyToken[]): string => tokens.map((t) => t.text).join(' ');

/** token index of every character (spaces belong to the following token) */
export const tokenIndexes = (tokens: TypingKeyToken[]): number[] => {
    const out: number[] = [];
    tokens.forEach((t, i) => {
        if (i > 0) out.push(i);
        for (let k = 0; k < t.text.length; k++) out.push(i);
    });
    return out;
};

const fact = (e: Engine, letter: string): Fact => {
    const f = e.facts.get(letter) ?? { hits: 0, misses: 0, ms: 0, timed: 0 };
    e.facts.set(letter, f);
    return f;
};

const pressesOf = (e: Engine, letter: string): KeyPress[] => {
    const m = e.presses;
    return m.get(letter) ?? m.set(letter, []).get(letter)!;
};

const pairFacts = (e: Engine, p: string) => e.pairs.get(p) ?? e.pairs.set(p, { count: 0, totalMs: 0, errors: 0 }).get(p)!;

/** one press read against the character the lesson waits for */
interface Press {
    verdict: PressVerdict;
    expected: string;
    expectedGoal: string | null;
    pair: string | null;
    /** the interval since the press before it; null when it is unknown or a pause */
    delta: number | null;
}

/** measures a press and judges it; `countMistake` or `acceptKey` then counts it */
export function readPress(e: Engine, text: string, key: string, time: TypingInputTime, shift: boolean, lang: TypingLanguage, test: boolean): Press {
    // Queued events can be handled together after a busy frame. Measure when they occurred.
    // Rebaseline if an unusable event timestamp forced us to use handler time.
    const previous = e.lastKeyTime;
    const elapsed = previous?.fromEvent === time.fromEvent ? time.at - previous.at : null;
    const delta = elapsed != null && elapsed > 0 && elapsed <= PAUSE_MS ? elapsed : null;
    if (test) {
        // a test counts every moment from its first key to its last, pauses included, as typing tests do; a lesson leaves pauses out
        e.testFrom ??= time.at;
        e.activeMs = Math.max(e.activeMs, time.at - e.testFrom);
    } else if (delta != null) e.activeMs += delta;
    // The timeline measures from one accepted character to the next, including correction time.
    e.positionMs = delta == null || e.positionMs == null ? null : e.positionMs + delta;
    if (elapsed == null || elapsed >= 0) e.lastKeyTime = time;
    e.charsTyped++;
    const expected = text[e.pos]!;
    const prev = e.pos > 0 ? text[e.pos - 1]! : ' ';
    const expectedGoal = typingGoal(lang, expected),
        previousGoal = typingGoal(lang, prev);
    const pair = previousGoal && expectedGoal ? previousGoal + expectedGoal : null;
    return { verdict: judgePress(key, expected, shift, lang), expected, expectedGoal, pair, delta };
}

/** a wrong key, or the right one with the wrong Shift: the cursor stays */
export function countMistake(e: Engine, { verdict, expected, expectedGoal, pair }: Press, tokenAt: number[]): void {
    // the server refuses a word with more wrong keys than this (validate.ts): further ones are not counted, so the lesson can still be saved
    const word = tokenAt[e.pos]!;
    const counted = (e.wordErrors[word] ?? 0) < MAX_ERRORS_PER_CHAR * tokenAt.filter((i) => i === word).length;
    if (counted) {
        e.errors++;
        e.positionErrors++;
        e.wordErrors[word] = (e.wordErrors[word] ?? 0) + 1;
    } else e.charsTyped--; // readPress has counted this press
    e.charStreak = 0;
    // a wrong Shift is a mistake of the lesson and its word, not of the letter: the finger found the right key
    if (verdict === 'slip') {
        e.slipHere = true;
        e.slips.add(e.pos);
    } else {
        if (pair && counted) pairFacts(e, pair).errors++;
        if (!e.missedHere && expected !== ' ') {
            fact(e, expectedGoal ?? expected).misses++;
            pressesOf(e, expectedGoal ?? expected).push({ ms: null, miss: true });
        }
        e.missedHere = true;
        e.missed.add(e.pos);
    }
}

/** the right key: its time, its letter pair, and the cursor moves on */
export function acceptKey(e: Engine, { expected, expectedGoal, pair, delta }: Press): void {
    e.charStreak++;
    e.bestCharStreak = Math.max(e.bestCharStreak, e.charStreak);
    if (pair && delta != null && delta <= MAX_PAIR_INTERVAL_MS) {
        const pf = pairFacts(e, pair);
        pf.count++;
        pf.totalMs += Math.round(delta);
    }
    if (expected !== ' ') {
        const f = fact(e, expectedGoal ?? expected);
        f.hits++;
        const timed = !e.missedHere && !e.slipHere && delta != null && e.pos > 0;
        if (timed) {
            f.ms += delta;
            f.timed++;
        }
        pressesOf(e, expectedGoal ?? expected).push({ ms: timed ? Math.round(delta) : null, miss: false });
    }
    e.timeline.push({ ms: e.positionMs == null ? null : Math.round(e.positionMs), errors: e.positionErrors });
    e.positionMs = 0;
    e.positionErrors = 0;
    e.missedHere = false;
    e.slipHere = false;
    e.pos++;
}

/** what the finished lesson or test sends */
export const completeBody = (e: Engine, tokens: TypingKeyToken[], lang: TypingLanguage) => ({
    // a test's time includes its pauses: one left open for over an hour is sent at the API's limit rather than refused and lost
    activeMs: Math.min(3_600_000, Math.round(e.activeMs)),
    charsTyped: e.charsTyped,
    errors: e.errors,
    wordErrors: tokens.map((_, i) => e.wordErrors[i] ?? 0),
    keys: [...e.facts]
        .filter(([l]) => typingGoal(lang, l) === l)
        .map(([letter, f]) => ({ letter, hits: f.hits, misses: f.misses, meanMs: f.timed > 0 ? Math.round(f.ms / f.timed) : 0 })),
    keyStats: [...e.pairs].filter(([, f]) => f.count > 0 || f.errors > 0).map(([pair, f]) => ({ pair, ...f })),
    bestCharStreak: e.bestCharStreak,
    timezone: api.browserTimeZone(),
});

/** the figures of the typing so far: correct characters and, from three seconds on, characters per minute */
export const liveFigures = (e: Engine): { correct: number; cpm: number | null } => {
    const correct = e.charsTyped - e.errors;
    const cpm = e.activeMs >= 3000 ? Math.round(correct / (e.activeMs / 60000)) : null;
    return { correct, cpm };
};
