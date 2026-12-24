import { DEFAULT_MIN_ACCURACY, minKeyLessons } from '@typeguru/core';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { DEFAULT_DAILY_GOAL_MINUTES, TEST_TOP_MIN_ACCURACY, type TestTyped, type TypingLanguage } from '@typeguru/contracts';
import { TYPING_PROFILES, typingGoal } from '@typeguru/contracts';
import * as api from '../api';
import type { TypingKeysStartResponse, TypingKeyState, TypingKeyToken, TypingTestResult } from '../api';
import { type LessonPosition } from '../components/LessonTimeline';
import { LessonProgress } from '../components/LessonProgress';
import { focusReason } from '../components/focusReason';
import { BestMeter, ErrorMeter, SpeedMeter, fmtSpeed, useSpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';
import { readTypingTextSize } from '../components/typingTextSize';
import { readWordStyle, wordStyleVars } from '../components/typingWordStyle';
import { TypingKeyboard, readKeyboardView, isMark, keyFor, typedWithModifier, type KeyPeek } from '../components/TypingKeyboard';
import { judgePress } from '../components/judgePress';
import { NextLetterBar } from '../components/NextLetterBar';
import { TestClock } from '../components/TestClock';
import type { BookSource } from '../components/TestChoice';
import { LoadingRing } from '../components/PracticeLoading';
import { playSlip, playSound } from '../practiceSounds';
import { isRetryable, keepUnsaved } from '../queue/queueRuntime';
import { localSummary, type LocalSummary } from '../queue/resultQueue';
import { trackPracticeFunnel } from '../analytics';
import { isLayoutSwitching, markTypingStarted } from '../typingLanguageDefault';

import { cheerLesson } from '../components/cheers';
import {
    clearDeadKeyInput,
    focusDeadKeyInput,
    focusTouchInput,
    isTouchDevice,
    keepCursorVisible,
    setTouchHandler,
    typingInputTime,
    type TypingInputTime,
} from '../components/touchTyping';
import { KeyChips } from '../components/KeyChips';
import { barStats, pct, KeysResultView, ShowStatsToggle, type KeyPress, type KeyPresses, type KeysReport } from './KeysResult';
/** a short, unobtrusive message: `show()` displays it for `ms`, then it disappears by itself */
function useToast(ms = 3000): [boolean, () => void] {
    const [on, setOn] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    const show = useCallback(() => {
        setOn(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOn(false), ms);
    }, [ms]);
    useEffect(() => () => window.clearTimeout(timer.current), []);
    return [on, show];
}

/**
 * Focus mode: a click on the text hides everything but the text and the drawn keyboard (as a phone does while its keyboard is open); a
 * click outside the lesson brings the page back. It lasts from one lesson to the next, and ends when the page has no lesson any more.
 */
let focusModeOn = false;
const FOCUS_CLASS = 'typing-focus';
/** focus mode: how far the person moved the text and keyboard up or down, a share of the window height, kept in this browser */
const FOCUS_SHIFT_KEY = 'tg_focus_shift';
const readFocusShift = (): number => {
    try {
        const value = Number(localStorage.getItem(FOCUS_SHIFT_KEY));
        return Number.isFinite(value) && Math.abs(value) < 1 ? value : 0;
    } catch {
        return 0;
    }
};
/** a started lesson pauses when no key is pressed for this long */
const IDLE_PAUSE_MS = 30_000;
/** the practice milestones already counted per lesson: a lesson started again (Ctrl+Left) mounts the game anew but is the same lesson */
const funnelSeen = new Set<string>();
const funnelOnce = (lessonId: string, step: string): boolean => {
    const key = `${lessonId}:${step}`;
    if (funnelSeen.has(key)) return false;
    funnelSeen.add(key);
    return true;
};

/** a letter of another alphabet is not an error, only a reminder to switch the keyboard layout */
const isForeignLetter = (key: string, lang: TypingLanguage): boolean => /\p{L}/u.test(key) && !TYPING_PROFILES[lang].script.test(key);

/**
 * Key Builder: a short line of real words and pseudo-words made only of the open letters. A wrong key is not
 * accepted; it counts as a miss of the expected key. The time of a key is the interval since the previous correct key, only when the key
 * was hit at the first try and the interval is not a pause.
 */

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

interface Engine {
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
const newEngine = (): Engine => ({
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

/** a finished Test (D134): the server's figures and what the browser measured, for its own report */
export interface TestRun {
    result: TypingTestResult;
    tokens: TypingKeyToken[];
    presses: KeyPresses;
    timeline?: LessonPosition[];
    /** the personal best before this test (null: none yet) and the book of its text */
    bestWpm?: number | null;
    source?: BookSource;
}

/** every letter of a layout, for the Test mode's chips (all open) */

/** a finished lesson the server did not take (`unsaved`, kept for a retry) or one practised offline (never saved, no XP) */
export type LocalMode = 'unsaved' | 'offline';

const LessonWord = memo(function LessonWord({
    token,
    position,
    missed,
    current,
    last,
    title,
}: {
    token: TypingKeyToken;
    position: number;
    /** per character: 1 = a wrong key, 2 = only a wrong Shift, 0 = neither */
    missed: string;
    current: boolean;
    last: boolean;
    title?: string;
}) {
    const cls = (index: number) =>
        `keys-char${index === position ? ' cursor' : ''}${index < position ? (missed[index] === '1' ? ' typed missed' : missed[index] === '2' ? ' typed slip' : ' typed') : ''}`;
    return (
        <span className={`keys-token ${token.kind === 'pseudo' ? 'pseudo' : 'real'}${current ? ' current' : ''}`} title={title}>
            <span className="keys-word">
                <span className="keys-letters">
                    {[...token.text].map((char, index) => (
                        <span key={index} className={cls(index)}>
                            {char}
                        </span>
                    ))}
                </span>
                {!last && <span className={`${cls(token.text.length)} space`}>{'\u00a0'}</span>}
            </span>
        </span>
    );
});

export function KeysGame({
    plan,
    previousKeys,
    active = true,
    offline = false,
    onResult,
    onLocal,
    onExit,
    showStats,
    onShowStats,
    lastReport,
    autoReport = false,
    highlightReport = false,
    onReportOpened,
    onTestResult,
    testReport,
    onRestart,
    onNewText,
    testChoice,
    testBestCpm = null,
    testTyped,
    testSource,
}: {
    plan: TypingKeysStartResponse;
    previousKeys?: TypingKeyState[];
    active?: boolean;
    offline?: boolean;
    onResult: (report: KeysReport) => void;
    onLocal: (summary: LocalSummary, mode: LocalMode, tokens: TypingKeyToken[]) => void;
    onExit: () => void;
    showStats: boolean;
    onShowStats: (on: boolean) => void;
    lastReport: KeysReport | null;
    autoReport?: boolean;
    highlightReport?: boolean;
    onReportOpened?: () => void;
    /** the Test mode: every letter open, no focus or next letter, no history; the result goes here, never to the practice */
    onTestResult?: (run: TestRun) => void;
    /** the Test mode's last report, drawn over the test (which waits paused); absent before the first test */
    testReport?: (onClose: () => void) => ReactNode;
    /** Ctrl+Left: the same text again from its start */
    onRestart?: () => void;
    /** Ctrl+Right: a new text in place of this one */
    onNewText?: () => void;
    /** the Test mode: the choice of its text, between the head line and the figures */
    testChoice?: (finishing: () => boolean) => ReactNode;
    /** the Test mode: the personal best, characters per minute */
    testBestCpm?: number | null;
    /** the Test mode: which of the issued texts this is */
    testTyped?: TestTyped;
    /** the Test mode: the line under the progress that names the book */
    testSource?: ReactNode;
}) {
    const test = onTestResult != null;
    const { t } = useTranslation();
    const funnelStarted = useRef(false);
    useEffect(() => {
        if (active && !test && !offline && plan.lessonNumber === 1 && funnelOnce(plan.lessonId, 'shown')) trackPracticeFunnel('practice_shown');
    }, [active, test, offline, plan.lessonId, plan.lessonNumber]);
    const [introCompleted] = useState(() => {
        try {
            return localStorage.getItem('tg.firstLessonCompleted') === '1' || lastReport !== null;
        } catch {
            return lastReport !== null;
        }
    });
    const [dailySeconds, setDailySeconds] = useState<number | null>(null);
    // minutes from Settings; 0 = no daily goal, nothing is shown
    const [dailyGoal, setDailyGoal] = useState(DEFAULT_DAILY_GOAL_MINUTES);
    // the accuracy limit from Settings, until a report says it
    const [minAccuracy, setMinAccuracy] = useState(DEFAULT_MIN_ACCURACY);
    // the speed unit of the bar, the same choice as in the report
    const [unit] = useSpeedUnit();
    useEffect(() => {
        let cancelled = false;
        // a test does not count for the daily goal and does not show it
        if (!offline && !test)
            void api
                .fetchStats('7', plan.lang)
                .then(async (stats) => {
                    if (stats.rebuilding) return;
                    let seconds = stats.series.daily.at(-1)?.activeSeconds ?? 0;
                    for (const other of stats.languages ?? [])
                        if (other !== stats.language) seconds += (await api.fetchStats('7', other)).series.daily.at(-1)?.activeSeconds ?? 0;
                    if (!cancelled) setDailySeconds(seconds);
                })
                .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [offline, test, plan.lang]);
    // the last report is opened over the lesson, which waits (paused) until it is closed
    const lang: TypingLanguage = plan.lang ?? 'en';
    const [keyboardView] = useState(() => readKeyboardView(lang));
    // a click on a letter chip lights that letter's key for two seconds in place of the next key; typing ends it at once
    const [peek, setPeek] = useState<KeyPeek | null>(null);
    const pickLetter = useCallback((letter: string) => setPeek({ letter, at: Date.now() }), []);
    useEffect(() => {
        if (!peek) return;
        const timer = window.setTimeout(() => setPeek(null), 2000);
        const stop = () => setPeek(null);
        window.addEventListener('keydown', stop, true);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('keydown', stop, true);
        };
    }, [peek]);
    const [textSize] = useState(readTypingTextSize);
    const [wordStyle] = useState(readWordStyle);
    const [reportOpen, setReportOpen] = useState(autoReport);
    const reportOpenRef = useRef(autoReport);
    const text = useMemo(() => plan.tokens.map((t) => t.text).join(' '), [plan.tokens]);
    // token index of every character (spaces belong to the following token)
    const tokenAt = useMemo(() => {
        const out: number[] = [];
        plan.tokens.forEach((t, i) => {
            if (i > 0) out.push(i);
            for (let k = 0; k < t.text.length; k++) out.push(i);
        });
        return out;
    }, [plan.tokens]);
    const engine = useRef<Engine>(null!);
    // a test switches its text in place (words, a book, its capitals or marks): only the typing begins anew, the page around it stays
    const typedTokens = useRef<TypingKeyToken[] | null>(null);
    if (typedTokens.current !== plan.tokens) {
        typedTokens.current = plan.tokens;
        engine.current = newEngine();
    }
    const [, setTick] = useState(0);
    const [paused, setPaused] = useState(autoReport);
    const pausedRef = useRef(autoReport);
    const [wrongFlash, setWrongFlash] = useState<'wrong' | 'slip' | null>(null);
    const [layoutNotice, showLayoutNotice] = useToast();
    const finishing = useRef(false);
    const soundsRef = useRef(true);
    useEffect(() => {
        if (offline) return;
        void api
            .fetchSettings()
            .then((s) => {
                soundsRef.current = s.values.typingSoundsEnabled ?? true;
                setDailyGoal(s.values.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES);
                if (s.values.typingKeysMinAccuracy != null) setMinAccuracy(s.values.typingKeysMinAccuracy / 100);
            })
            .catch(() => {});
    }, []);

    const fact = (letter: string): Fact => {
        const f = engine.current.facts.get(letter) ?? { hits: 0, misses: 0, ms: 0, timed: 0 };
        engine.current.facts.set(letter, f);
        return f;
    };

    const pressesOf = (letter: string): KeyPress[] => {
        const m = engine.current.presses;
        return m.get(letter) ?? m.set(letter, []).get(letter)!;
    };

    const finish = useCallback(() => {
        if (finishing.current) return;
        finishing.current = true;
        const e = engine.current;
        playSound('complete', soundsRef.current);
        const body = {
            // a test's time includes its pauses: one left open for over an hour is sent at the API's limit rather than refused and lost
            activeMs: Math.min(3_600_000, Math.round(e.activeMs)),
            charsTyped: e.charsTyped,
            errors: e.errors,
            wordErrors: plan.tokens.map((_, i) => e.wordErrors[i] ?? 0),
            keys: [...e.facts]
                .filter(([l]) => typingGoal(lang, l) === l)
                .map(([letter, f]) => ({ letter, hits: f.hits, misses: f.misses, meanMs: f.timed > 0 ? Math.round(f.ms / f.timed) : 0 })),
            keyStats: [...e.pairs].filter(([, f]) => f.count > 0 || f.errors > 0).map(([pair, f]) => ({ pair, ...f })),
            bestCharStreak: e.bestCharStreak,
            timezone: api.browserTimeZone(),
        };
        if (onTestResult) {
            // the server answers a repeated request with the stored result, so a lost answer is simply asked again
            const save = (tries: number): Promise<void> =>
                api
                    .sendTestComplete(plan.lessonId, testTyped ? { ...body, typed: testTyped } : body)
                    .then((result) => onTestResult({ result, tokens: plan.tokens, presses: Object.fromEntries(e.presses), timeline: e.timeline }))
                    .catch((err) => (tries > 0 && isRetryable(err) ? new Promise((r) => window.setTimeout(r, 1500)).then(() => save(tries - 1)) : onExit()));
            void save(2);
            return;
        }
        try {
            localStorage.setItem('tg.firstLessonCompleted', '1');
        } catch {
            /* storage unavailable */
        }
        // offline practice never reaches the server and never enters the queue
        if (offline) {
            onLocal(localSummary(body), 'offline', plan.tokens);
            return;
        }
        api.sendComplete(plan.lessonId, body)
            .then((result) => {
                if (plan.lessonNumber === 1) trackPracticeFunnel('practice_completed');
                api.announceXp();
                void cheerLesson(result, { lang, owner: plan.ownerTag ?? '', dailyGoal });
                onResult({ result, tokens: plan.tokens, presses: Object.fromEntries(e.presses), timeline: e.timeline });
            })
            .catch(async (err) => {
                // the server could not take it now (network, timeout, 5xx, quota): keep it and say plainly that it is not saved
                if (!isRetryable(err)) {
                    onExit();
                    return;
                }
                const kept = await keepUnsaved(plan.lessonId, plan.ownerTag, body);
                onLocal(kept.summary, 'unsaved', plan.tokens);
            });
    }, [plan.lessonId, plan.ownerTag, plan.tokens, offline, onResult, onLocal, onExit, onTestResult, testTyped, dailyGoal, lang]);

    const press = useCallback(
        (key: string, time: TypingInputTime, shift: boolean) => {
            const e = engine.current;
            if (e.pos >= text.length) return;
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
            const pairFacts = (p: string) => e.pairs.get(p) ?? e.pairs.set(p, { count: 0, totalMs: 0, errors: 0 }).get(p)!;
            const verdict = judgePress(key, expected, shift, lang);
            if (verdict !== 'right') {
                e.errors++;
                e.positionErrors++;
                e.wordErrors[tokenAt[e.pos]!] = (e.wordErrors[tokenAt[e.pos]!] ?? 0) + 1;
                e.charStreak = 0;
                // a wrong Shift is a mistake of the lesson and its word, not of the letter: the finger found the right key
                if (verdict === 'slip') {
                    e.slipHere = true;
                    e.slips.add(e.pos);
                } else {
                    if (pair) pairFacts(pair).errors++;
                    if (!e.missedHere && expected !== ' ') {
                        fact(expectedGoal ?? expected).misses++;
                        pressesOf(expected).push({ ms: null, miss: true });
                    }
                    e.missedHere = true;
                    e.missed.add(e.pos);
                }
                if (verdict === 'slip') playSlip(soundsRef.current, time.at);
                else playSound('incorrect', soundsRef.current, undefined, time.at);
                setWrongFlash(verdict);
                window.setTimeout(() => setWrongFlash(null), 150);
                setTick((t) => t + 1);
                return;
            }
            playSound('shoot', soundsRef.current, 0.05, time.at); // the soft key sound
            e.charStreak++;
            e.bestCharStreak = Math.max(e.bestCharStreak, e.charStreak);
            if (pair && delta != null && delta <= MAX_PAIR_INTERVAL_MS) {
                const pf = pairFacts(pair);
                pf.count++;
                pf.totalMs += Math.round(delta);
            }
            if (expected !== ' ') {
                const f = fact(expectedGoal ?? expected);
                f.hits++;
                const timed = !e.missedHere && !e.slipHere && delta != null && e.pos > 0;
                if (timed) {
                    f.ms += delta;
                    f.timed++;
                }
                pressesOf(expected).push({ ms: timed ? Math.round(delta) : null, miss: false });
            }
            e.timeline.push({ ms: e.positionMs == null ? null : Math.round(e.positionMs), errors: e.positionErrors });
            e.positionMs = 0;
            e.positionErrors = 0;
            e.missedHere = false;
            e.slipHere = false;
            e.pos++;
            if (!test && !offline && plan.lessonNumber === 1 && e.pos >= Math.ceil(text.length / 2) && funnelOnce(plan.lessonId, 'halfway'))
                trackPracticeFunnel('practice_halfway');
            setTick((t) => t + 1);
            if (e.pos >= text.length) finish();
        },
        [text, tokenAt, finish, lang, test],
    );

    const togglePause = useCallback(
        () =>
            setPaused((p) => {
                pausedRef.current = !p;
                engine.current.lastKeyTime = null; // the interval across a pause is never key time
                return !p;
            }),
        [],
    );

    const resume = useCallback(() => {
        pausedRef.current = false;
        engine.current.lastKeyTime = null;
        setPaused(false);
    }, []);

    // a test's clock runs from its first key to its last, but not while the last test's report is open over it: the time it was open is
    // moved out of the test (its start moves on by as much)
    const reportOpenedAt = useRef<number | null>(null);
    /** the test's time so far: 0 before its first key, still while the report is open and after the last key */
    const testTime = useCallback(() => {
        const e = engine.current;
        if (e.testFrom == null) return 0;
        return finishing.current ? e.activeMs : Math.max(0, (reportOpenedAt.current ?? performance.now()) - e.testFrom);
    }, []);
    const openReport = useCallback(() => {
        onReportOpened?.();
        pausedRef.current = true;
        engine.current.lastKeyTime = null;
        if (engine.current.testFrom != null) reportOpenedAt.current = performance.now();
        setPaused(true);
        reportOpenRef.current = true;
        setReportOpen(true);
    }, [onReportOpened]);
    const closeReport = useCallback(() => {
        const e = engine.current;
        if (reportOpenedAt.current != null && e.testFrom != null) e.testFrom += performance.now() - reportOpenedAt.current;
        reportOpenedAt.current = null;
        reportOpenRef.current = false;
        setReportOpen(false);
        pausedRef.current = false;
        setPaused(false);
    }, []);

    useEffect(() => {
        clearDeadKeyInput();
    }, [plan.lessonId]);
    // the shortcut callbacks change on every render of the parent: read through refs, so the key listener is not set up again each time
    const restartRef = useRef(onRestart);
    const newTextRef = useRef(onNewText);
    restartRef.current = onRestart;
    newTextRef.current = onNewText;
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            // Ctrl+Left starts the text again, Ctrl+Right gives a new one, Ctrl+Up opens or closes the typing mode (the text alone)
            if (ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'ArrowUp')) {
                const field = (ev.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
                if (reportOpenRef.current || finishing.current || (field && !field.classList.contains('keys-touch-input'))) return;
                ev.preventDefault();
                if (ev.repeat) return;
                if (ev.key === 'ArrowLeft') restartRef.current?.();
                else if (ev.key === 'ArrowRight') newTextRef.current?.();
                else if (!isTouchDevice()) setFocusMode((on) => !on);
                return;
            }
            const altGraph = ev.getModifierState('AltGraph');
            const expected = text[engine.current.pos] ?? null;
            const modified = altGraph || ev.altKey;
            if (ev.metaKey || ev.isComposing || (ev.ctrlKey && !altGraph) || (modified && !typedWithModifier(ev.key, expected, altGraph, lang))) return;
            if (reportOpenRef.current) {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    closeReport();
                }
                return;
            }
            if (ev.key === 'Escape') {
                ev.preventDefault();
                if (ev.repeat) return;
                // the text opened to the whole screen: Esc leaves that mode (a pause would only hide it); in the normal page it pauses
                if (document.body.classList.contains(FOCUS_CLASS) && !pausedRef.current) setFocusMode(false);
                else if (!test) togglePause(); // a test has no pause: its time runs from the first key to the last
                return;
            }
            if (ev.key === 'Enter' && pausedRef.current) {
                ev.preventDefault();
                if (!ev.repeat) resume();
                return;
            }
            if (ev.key === 'Backspace') {
                ev.preventDefault();
                return;
            } // a wrong key is never accepted: nothing to delete
            // an accent, or a mark that some layouts compose (^, ~, ` and the quotes)
            if (ev.key === 'Dead' && (Object.keys(TYPING_PROFILES[lang].aliases).length || (expected && isMark(expected)))) {
                focusDeadKeyInput();
                return;
            }
            if (ev.key.length !== 1) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.repeat) return;
            clearDeadKeyInput();
            type(ev.key, typingInputTime(ev.timeStamp), ev.shiftKey);
        };
        // one typed character, from a key or from the on-screen keyboard of a phone
        const type = (char: string, time: TypingInputTime, shift = false) => {
            onAnyKey();
            if (reportOpenRef.current || finishing.current || (!test && isLayoutSwitching())) return;
            if (!test && !pausedRef.current && !funnelStarted.current) {
                funnelStarted.current = true;
                markTypingStarted();
                if (!offline && plan.lessonNumber <= 2 && funnelOnce(plan.lessonId, 'started'))
                    trackPracticeFunnel(plan.lessonNumber === 2 ? 'practice_second_started' : 'practice_typing_started');
            }
            if (isForeignLetter(char, lang)) {
                showLayoutNotice();
                return;
            }
            if (pausedRef.current) return;
            const typed = char.normalize('NFC');
            const expected = text[engine.current.pos];
            // a mark the drawn layout has no key for (№ on the phonetic Russian one): any other mark passes, so the lesson never stops at it
            press(expected && isMark(expected) && isMark(typed) && !keyFor(expected, lang) ? expected : typed, time, shift);
        };
        setTouchHandler(type);
        // before the first key of the lesson no time runs, so leaving the window does not need a pause
        const pauseNow = () => {
            engine.current.lastKeyTime = null;
            if (test) return; // a test does not pause: its time runs on anyway
            if (engine.current.charsTyped === 0 || pausedRef.current) return;
            pausedRef.current = true;
            setPaused(true);
        };
        // the window losing focus (the developer tools, another window) only drops the running interval; a hidden tab pauses
        const onBlur = () => {
            engine.current.lastKeyTime = null;
        };
        const onHide = () => {
            if (document.visibilityState === 'hidden') pauseNow();
        };
        // no key and no use of the page (mouse, wheel, zoom, resizing) for a while: pause
        let lastKeyAt = Date.now();
        const onAnyKey = () => {
            lastKeyAt = Date.now();
        };
        const activity = ['pointermove', 'pointerdown', 'wheel', 'resize'] as const;
        for (const name of activity) window.addEventListener(name, onAnyKey, { passive: true });
        const idleTimer = window.setInterval(() => {
            if (!reportOpenRef.current && !finishing.current && Date.now() - lastKeyAt > IDLE_PAUSE_MS) pauseNow();
        }, 1000);
        window.addEventListener('keydown', onAnyKey, { capture: true });
        window.addEventListener('keydown', onKey, { capture: true });
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onHide);
        return () => {
            setTouchHandler(null);
            window.clearInterval(idleTimer);
            for (const name of activity) window.removeEventListener(name, onAnyKey);
            window.removeEventListener('keydown', onAnyKey, { capture: true });
            window.removeEventListener('keydown', onKey, { capture: true });
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onHide);
        };
    }, [press, togglePause, resume, showLayoutNotice, closeReport, lang, test, text]);

    const [touch] = useState(isTouchDevice);
    const [focusMode, setFocusMode] = useState(() => focusModeOn && !isTouchDevice());
    const gameRef = useRef<HTMLDivElement>(null);
    const [focusShift, setFocusShift] = useState(readFocusShift);
    // a shift saved in a taller window must not push the lesson out of a smaller one: on entering focus mode it is pulled back in
    useLayoutEffect(() => {
        const game = gameRef.current;
        if (!focusMode || !focusShift || !game) return;
        const over = game.getBoundingClientRect().bottom - (window.innerHeight - 8);
        if (over > 0) setFocusShift(Math.max(0, focusShift * window.innerHeight - over) / window.innerHeight);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusMode]);
    // the handle above the text moves the whole lesson up or down; it never leaves the window
    const dragFocus = (down: React.PointerEvent<HTMLButtonElement>) => {
        const game = gameRef.current;
        if (!game || down.button !== 0) return;
        down.preventDefault();
        const handle = down.currentTarget;
        handle.setPointerCapture(down.pointerId);
        const rect = game.getBoundingClientRect();
        const startY = down.clientY;
        const startPx = focusShift * window.innerHeight;
        const margin = 8;
        const min = startPx - (rect.top - margin);
        const max = startPx + (window.innerHeight - rect.bottom - margin);
        let shift = focusShift;
        const move = (ev: PointerEvent) => {
            const px = Math.min(Math.max(startPx + ev.clientY - startY, Math.min(min, 0)), Math.max(max, 0));
            shift = px / window.innerHeight;
            setFocusShift(shift);
        };
        const up = () => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            try {
                localStorage.setItem(FOCUS_SHIFT_KEY, shift.toFixed(4));
            } catch {
                /* unavailable: for this visit only */
            }
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };
    // before the browser paints, so nothing that reacts to the class (the community strip) shows for a frame in the old layout
    useLayoutEffect(() => {
        document.body.classList.toggle(FOCUS_CLASS, focusMode);
    }, [focusMode]);
    useEffect(() => {
        focusModeOn = focusMode;
        document.body.classList.toggle(FOCUS_CLASS, focusMode);
        if (!focusMode) return;
        const leave = (ev: PointerEvent) => {
            if (!(ev.target as Element | null)?.closest?.('.typing-game')) setFocusMode(false);
        };
        document.addEventListener('pointerdown', leave);
        return () => document.removeEventListener('pointerdown', leave);
    }, [focusMode]);
    // between two lessons the next one keeps the mode; on a page without a lesson it ends
    useEffect(
        () => () => {
            window.setTimeout(() => {
                if (document.querySelector('.keys-game')) return;
                focusModeOn = false;
                document.body.classList.remove(FOCUS_CLASS);
            }, 1500);
        },
        [],
    );
    // the help of the lesson, behind the "?" of the bar: a click elsewhere closes it
    const [helpOpen, setHelpOpen] = useState(false);
    const toolsRef = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!helpOpen) return;
        const close = (ev: PointerEvent) => {
            if (!toolsRef.current?.contains(ev.target as Node)) setHelpOpen(false);
        };
        document.addEventListener('pointerdown', close);
        return () => document.removeEventListener('pointerdown', close);
    }, [helpOpen]);
    useEffect(keepCursorVisible, [engine.current.pos]);

    const currentIndex = tokenAt[Math.min(engine.current.pos, text.length - 1)] ?? 0;

    const e = engine.current;
    const correct = e.charsTyped - e.errors;
    const cpm = e.activeMs >= 3000 ? Math.round(correct / (e.activeMs / 60000)) : null;
    const focusKey = plan.keys.find((k) => k.focused);
    const focused = focusKey?.letter ?? null;
    const sp = (v: number) => fmtSpeed(v, unit);
    const bar = barStats(plan, lastReport?.result ?? null, minAccuracy);
    const next = e.pos < text.length ? text[e.pos]! : null;
    const openKeys = plan.keys.filter((k) => k.included);
    const why = focusReason(focusKey, plan.targetCpm, bar.limit, minKeyLessons(openKeys.length), focusKey ? plan.keys.indexOf(focusKey) : -1);
    // with every letter open there is no next letter: its tile goes, and the focus tile takes its height and says how many letters have reached the goal speed
    const atGoal =
        bar.nextLetter == null && openKeys.every((k) => k.speedReady !== undefined)
            ? { ready: openKeys.filter((k) => k.speedReady).length, total: openKeys.length }
            : null;
    const focusTip = atGoal ? `${t('game.focusTitle')} ${t('game.goalTitle')}` : t('game.focusTitle');
    let offset = 0;

    return (
        <div
            ref={gameRef}
            className={`typing-game keys-game${test ? '' : ' practice-layout'}`}
            data-no-word
            style={{ userSelect: 'none', top: focusMode && focusShift ? `${(focusShift * 100).toFixed(2)}vh` : undefined }}
        >
            {focusMode && (
                <button
                    type="button"
                    className="focus-move"
                    onPointerDown={dragFocus}
                    onDoubleClick={() => {
                        setFocusShift(0);
                        try {
                            localStorage.removeItem(FOCUS_SHIFT_KEY);
                        } catch {
                            /* unavailable */
                        }
                    }}
                    aria-label={t('game.moveText')}
                    title={t('game.moveText')}
                    tabIndex={-1}
                    data-testid="focus-move"
                >
                    <i className="pi pi-drag" aria-hidden="true" />
                </button>
            )}
            <div className="typing-game-bar">
                <div className="kbar-head">
                    <span className="kbar-lesson">
                        {test ? t('test.title') : t('game.currentLesson', { number: String(plan.lessonNumber).padStart(2, '0') })}
                    </span>
                    {!test && dailyGoal > 0 && (
                        <span className="typing-daily-goal muted small">
                            {dailySeconds === null
                                ? t('game.dailyUnavailable')
                                : t('game.dailyGoal', {
                                      minutes: Math.floor(dailySeconds / 60),
                                      goal: dailyGoal,
                                      percent: Math.round((dailySeconds / (dailyGoal * 60)) * 100),
                                  })}
                            <span className="typing-daily-goal-track" aria-hidden="true">
                                <span style={{ width: `${Math.min(100, ((dailySeconds ?? 0) / (dailyGoal * 60)) * 100)}%` }} />
                            </span>
                        </span>
                    )}
                    {offline && (
                        <span className="notice notice-warning small" role="status" data-testid="offline-banner">
                            {t('game.offlineBanner')}
                        </span>
                    )}
                    <span className="kbar-tools" ref={toolsRef}>
                        <button
                            type="button"
                            className={`kbar-tool${helpOpen ? ' on' : ''}`}
                            onClick={(ev) => {
                                setHelpOpen((open) => !open);
                                ev.currentTarget.blur();
                            }}
                            aria-expanded={helpOpen}
                            aria-label={t('game.helpTitle')}
                            title={t('game.helpTitle')}
                            data-testid="keys-help"
                        >
                            <i className="pi pi-question" aria-hidden="true" />
                        </button>
                        {!test && (
                            <button
                                type="button"
                                className={`kbar-tool${paused ? ' on' : ''}`}
                                onClick={(ev) => {
                                    togglePause();
                                    ev.currentTarget.blur(); // Enter or Space typed next must not press it again
                                }}
                                aria-label={paused ? t('game.resume') : t('game.pause')}
                                title={`${paused ? t('game.resume') : t('game.pause')} (Esc)`}
                                data-testid="keys-pause"
                            >
                                <i className={`pi ${paused ? 'pi-play' : 'pi-pause'}`} aria-hidden="true" />
                            </button>
                        )}
                        {helpOpen && (
                            <span className="kbar-help" role="note" style={wordStyleVars(wordStyle, lang) as CSSProperties} data-testid="keys-help-text">
                                {test ? (
                                    <>
                                        {t('test.help')}
                                        <span className="kbar-help-more">
                                            <Trans i18nKey="game.hotkeysTest" components={{ k: <kbd className="hotkey" /> }} />
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <Trans
                                            i18nKey={`game.help_${lang}`}
                                            components={{ real: <span className="keys-legend real" />, pseudo: <span className="keys-legend pseudo" /> }}
                                        />
                                        <span className="kbar-help-more">
                                            <Trans i18nKey="game.helpSettings" components={{ b: <b /> }} />
                                        </span>
                                        <span className="kbar-help-more">
                                            <Trans i18nKey="game.hotkeys" components={{ k: <kbd className="hotkey" /> }} />
                                        </span>
                                    </>
                                )}
                            </span>
                        )}
                    </span>
                </div>
                {testChoice?.(() => finishing.current)}
                {test ? (
                    <div className="kbar-grid kbar-grid-test">
                        <div className="kbar-tile" data-tip={t('test.tipTime')} aria-description={t('test.tipTime')} data-testid="kbar-test-time">
                            <span className="kbar-label">{t('common.time')}</span>
                            <TestClock read={testTime} />
                        </div>
                        <div className="kbar-tile kbar-speed" data-testid="kbar-test-speed">
                            <span className="kbar-label">
                                {t('test.speed')}
                                <SpeedUnitSwitch variant="bar" />
                            </span>
                            <span className={`kbar-value${testBestCpm !== null && cpm !== null && cpm > testBestCpm ? ' ok' : ''}`}>
                                {cpm === null ? '—' : sp(cpm)}
                            </span>
                            {/* also before the first best, empty: the tiles keep their height when the text is switched */}
                            <BestMeter cpm={cpm ?? 0} bestCpm={testBestCpm} unit={unit} label={t('test.speed')} />
                            <div className="kbar-foot" title={t('test.bestTip', { accuracy: TEST_TOP_MIN_ACCURACY })} data-testid="kbar-test-best">
                                <span className="kbar-sub kbar-now">
                                    {t('test.best')} <b>{testBestCpm === null ? '—' : sp(testBestCpm)}</b>
                                    {testBestCpm !== null && <i className="kmeter-key goal" />}
                                </span>
                            </div>
                        </div>
                        <div className="kbar-tile kbar-errors" data-testid="kbar-test-accuracy">
                            <span className="kbar-label">{t('common.accuracy')}</span>
                            <span className="kbar-value">{e.charsTyped > 0 ? pct(correct / e.charsTyped) : '—'}</span>
                            <span className="kbar-sub">{t('test.errors', { count: e.errors })}</span>
                        </div>
                        <div className="kbar-tile kbar-report">
                            <button
                                type="button"
                                className="kbar-report-open"
                                onClick={openReport}
                                disabled={!testReport || finishing.current}
                                title={testReport ? t('test.lastReportTitle') : t('test.noReportTitle')}
                                data-testid="test-last-report"
                            >
                                <i className="pi pi-chart-bar" aria-hidden="true" />
                                <span className="kbar-label">{t('game.lastReport')}</span>
                            </button>
                        </div>
                    </div>
                ) : plan.lessonNumber === 1 ? null : ( // before the first lesson there are no figures to show
                    <div className="kbar-grid">
                        <div className="kbar-letters">
                            <div
                                className={`kbar-tile kbar-letter ${bar.nextLetter != null ? 'kbar-mini' : 'kbar-whole'}`}
                                data-tip={focusTip}
                                aria-description={focusTip}
                                data-testid="kbar-focus"
                            >
                                <span className="kbar-label">{t('game.focusLabel')}</span>
                                <b className="kbar-big">{focused ?? '—'}</b>
                                {why && (
                                    <span className="kbar-sub" data-testid="kbar-focus-why">
                                        {why.newLetter && <span className="kbar-why">{t('game.focusNew')}</span>}
                                        {why.slowCpm !== null && (
                                            <span className="kbar-why">
                                                {t('game.focusSpeed', { speed: fmtSpeed(why.slowCpm, unit, false), target: sp(plan.targetCpm) })}
                                            </span>
                                        )}
                                        {why.moreLessons > 0 && <span className="kbar-why">{t('next.moreNeeded', { count: why.moreLessons })}</span>}
                                        {why.errorRate !== null && <span className="kbar-why">{t('game.focusErrors', { rate: pct(why.errorRate) })}</span>}
                                    </span>
                                )}
                                {atGoal && (
                                    <span className="kbar-sub" data-testid="kbar-at-goal">
                                        {t('game.goalLetters', atGoal)}
                                    </span>
                                )}
                            </div>
                            {bar.nextLetter != null && (
                                <div
                                    className="kbar-tile kbar-letter kbar-next kbar-mini"
                                    data-tip={t('game.nextTitle')}
                                    aria-description={t('game.nextTitle')}
                                    data-testid="kbar-next"
                                >
                                    <span className="kbar-label">{t('game.nextLetter')}</span>
                                    <b className="kbar-big">{bar.nextLetter}</b>
                                    <span className="kbar-sub">
                                        {bar.lessonsToNext != null
                                            ? t('game.aboutLessons', { count: Math.max(1, Math.round(bar.lessonsToNext)) })
                                            : bar.accuracyReached
                                              ? '\u00a0'
                                              : t('game.fewerErrors')}
                                    </span>
                                    {bar.lessonsToNext != null && <NextLetterBar lessons={bar.lessonsToNext} />}
                                </div>
                            )}
                        </div>
                        <div
                            className="kbar-tile kbar-speed"
                            data-tip={t('game.avgSpeedTitle')}
                            aria-description={t('game.avgSpeedTitle')}
                            data-testid="kbar-speed"
                        >
                            <span className="kbar-label">
                                {t('game.avgSpeed')}
                                <SpeedUnitSwitch variant="bar" />
                            </span>
                            <span className={`kbar-value${bar.avgCpm != null && bar.avgCpm >= plan.targetCpm ? ' ok' : ''}`}>
                                {bar.avgCpm == null ? <small>{t('game.noLessonsYet')}</small> : sp(bar.avgCpm)}
                            </span>
                            <SpeedMeter
                                cpm={bar.avgCpm ?? 0}
                                targetCpm={plan.targetCpm}
                                goalCpm={plan.goalCpm}
                                max={plan.goalCpm}
                                unit={unit}
                                label={t('game.avgSpeed')}
                                showTarget={bar.nextLetter != null}
                            />
                            <div className="kbar-foot">
                                <span className="kbar-sub kbar-now typing-live">
                                    <Trans i18nKey="game.thisLesson" values={{ value: cpm === null ? '—' : sp(cpm) }} components={{ b: <b /> }} />
                                </span>
                                <span className="kbar-hint kbar-marks">
                                    {bar.nextLetter != null && (
                                        <span>
                                            {t('game.targetShort', { speed: sp(plan.targetCpm) })} <i className="kmeter-key target" />
                                        </span>
                                    )}
                                    <span>
                                        {t('game.goalShort', { speed: sp(plan.goalCpm) })} <i className="kmeter-key goal" />
                                    </span>
                                </span>
                            </div>
                        </div>
                        <div
                            className="kbar-tile kbar-errors"
                            data-tip={t('game.errorsTitle', { limit: pct(bar.limit) })}
                            aria-description={t('game.errorsTitle', { limit: pct(bar.limit) })}
                            data-testid="kbar-errors"
                        >
                            <span className="kbar-label">{t('game.errorRate')}</span>
                            <span className={`kbar-value${bar.errorRate == null ? '' : bar.accuracyReached ? ' ok' : ' bad'}`}>
                                {bar.errorRate == null ? <small>{t('game.noLessonsYet')}</small> : pct(bar.errorRate)}{' '}
                                <small>{t('game.ofLimit', { limit: pct(bar.limit) })}</small>
                            </span>
                            <ErrorMeter rate={bar.errorRate ?? 0} limit={bar.limit} max={bar.limit * 2} label={t('game.errorRate')} />
                            <div className="kbar-foot">
                                <span className="kbar-sub kbar-now typing-live">
                                    <Trans
                                        i18nKey="game.thisLesson"
                                        values={{ value: e.charsTyped > 0 ? pct(e.errors / e.charsTyped) : '—' }}
                                        components={{ b: <b /> }}
                                    />
                                </span>
                            </div>
                        </div>
                        <div className={`kbar-tile kbar-report${highlightReport && lastReport ? ' keys-report-hint' : ''}`}>
                            <button
                                type="button"
                                className="kbar-report-open"
                                onClick={openReport}
                                disabled={!lastReport || finishing.current}
                                title={lastReport ? t('game.lastReportTitle') : t('game.noReportTitle')}
                                data-testid="keys-last-report"
                            >
                                <i className="pi pi-chart-bar" aria-hidden="true" />
                                <span className="kbar-label">{t('game.lastReport')}</span>
                            </button>
                            <ShowStatsToggle checked={showStats} onChange={onShowStats} label={t('report.autoOpen')} />
                        </div>
                    </div>
                )}
            </div>
            {!test && (
                <KeyChips
                    keys={plan.keys}
                    previousKeys={previousKeys}
                    targetCpm={plan.targetCpm}
                    goalCpm={plan.goalCpm}
                    unit={unit}
                    onPick={keyboardView !== 'none' && !touch ? pickLetter : undefined}
                />
            )}
            <div className={`typing-stage${!test && finishing.current ? ' practice-finishing' : ''}`}>
                <div
                    className={`keys-text${wrongFlash ? ` ${wrongFlash}` : ''}${!test && !introCompleted && plan.lessonNumber === 1 && e.pos === 0 && e.errors === 0 ? ' keys-text-intro' : ''}`}
                    style={{ '--typing-font-scale': textSize / 100, ...wordStyleVars(wordStyle, lang) } as CSSProperties}
                    aria-label={t('game.textLabel')}
                    data-cursor={wordStyle.cursor}
                    onClick={() => {
                        focusTouchInput();
                        if (!touch) setFocusMode(true);
                    }}
                >
                    {plan.tokens.map((tok, i) => {
                        const start = offset;
                        offset = start + tok.text.length + 1;
                        const last = i === plan.tokens.length - 1;
                        const length = tok.text.length + (last ? 0 : 1);
                        const position = Math.max(-1, Math.min(length, e.pos - start));
                        let missed = '';
                        for (let k = 0; k < length; k++) missed += e.missed.has(start + k) ? '1' : e.slips.has(start + k) ? '2' : '0';
                        return (
                            <LessonWord
                                key={i}
                                token={tok}
                                position={position}
                                missed={missed}
                                current={i === currentIndex}
                                last={last}
                                title={tok.kind === 'pseudo' && wordStyle.markPseudo ? t('game.pseudoTitle') : undefined}
                            />
                        );
                    })}
                </div>
                <LessonProgress position={e.pos} total={text.length} />
                {testSource}
                {!test && finishing.current && (
                    <div className="practice-transition" role="status">
                        <LoadingRing />
                        {t('practice.preparing')}
                    </div>
                )}
                {touch && (
                    <button type="button" className="btn btn-primary keys-tap" onClick={focusTouchInput} data-testid="keys-tap">
                        {t('game.tapToType')}
                    </button>
                )}
                {paused && !reportOpen && (
                    // the whole stage resumes on a click (or a tap, which also opens a phone's keyboard); Esc and Enter resume from the keyboard
                    <button
                        type="button"
                        className="typing-paused-layer"
                        onClick={() => {
                            resume();
                            if (touch) focusTouchInput(); // in the tap itself, so the phone opens its keyboard
                        }}
                        data-testid="keys-paused-resume"
                    >
                        <span className="typing-paused" role="status">
                            <i className="pi pi-play" aria-hidden="true" />
                            <span>{t(touch ? 'game.pausedTouch' : 'game.paused')}</span>
                        </span>
                    </button>
                )}
                {layoutNotice && (
                    <div className="typing-toast" role="status">
                        {t(`game.layoutHint_${lang}`)}
                    </div>
                )}
            </div>
            {!test && !introCompleted && plan.lessonNumber === 1 && e.pos === 0 && e.errors === 0 && <p className="keys-intro">{t('game.firstLessonHint')}</p>}
            {keyboardView !== 'none' && (
                <TypingKeyboard position={e.pos} next={paused ? null : next} text={text} prev={text[e.pos - 1] ?? null} lang={lang} geometry={keyboardView} peek={peek} />
            )}
            {reportOpen && test && testReport && (
                <div className="keys-report-backdrop" role="dialog" aria-modal="true" aria-label={t('game.previousReport')}>
                    {testReport(closeReport)}
                </div>
            )}
            {reportOpen && !test && lastReport && (
                <div className="keys-report-backdrop" role="dialog" aria-modal="true" aria-label={t('game.previousReport')}>
                    <KeysResultView {...lastReport} onNext={null} onDone={closeReport} showStats={showStats} onShowStats={onShowStats} />
                </div>
            )}
        </div>
    );
}
