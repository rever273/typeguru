import { DEFAULT_MIN_ACCURACY, isKeyTiming, keyTimingCpm, lessonsToNextKey, minKeyLessons } from '@typeguru/core';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { DEFAULT_DAILY_GOAL_MINUTES, type TypingLanguage } from '@typeguru/contracts';
import { TYPING_PROFILES, typingGoal } from "@typeguru/contracts";
import * as api from '../api';
import { fmtDuration } from '../format';
import i18n, { currentLocale } from '../i18n';
import type { TypingKeysResult, TypingKeysStartResponse, TypingKeyState, TypingKeyToken, TypingTestResult } from '../api';
import { Chart } from '../components/Chart';
import { LessonTimeline, type LessonPosition } from '../components/LessonTimeline';
import { LessonProgress } from '../components/LessonProgress';
import { keyFillStyle } from '../components/keyFillStyle';
import { focusReason } from '../components/focusReason';
import { ErrorMeter, ProgressBar, SpeedMeter, fmtSpeed, useSpeedUnit, type SpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';
import { readTypingTextSize } from '../components/typingTextSize';
import { readWordStyle, wordStyleVars } from '../components/typingWordStyle';
import { TypingKeyboard, readKeyboardView, typedWithAltGraph, type KeyPeek } from '../components/TypingKeyboard';
import { LoadingRing } from '../components/PracticeLoading';
import { HOTKEYS, useEnterContinue } from '../components/hotkeys';
import { playSound } from '../practiceSounds';
import { isRetryable, keepUnsaved } from '../queue/queueRuntime';
import { localSummary, type LocalSummary } from '../queue/resultQueue';
import { trackPracticeFunnel } from '../analytics';
import { isLayoutSwitching, markTypingStarted } from '../typingLanguageDefault';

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

/** one press of an expected letter in a lesson: its time since the previous key (null = not timed) and whether it was a wrong key */
export interface KeyPress {
    ms: number | null;
    miss: boolean;
}
export type KeyPresses = Record<string, KeyPress[]>;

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
    lastKeyTime: TypingInputTime | null;
    missedHere: boolean;
    facts: Map<string, Fact>;
    /** positions typed with at least one miss */
    missed: Set<number>;
    /** letter pairs inside words, as in Words and Books */
    pairs: Map<string, { count: number; totalMs: number; errors: number }>;
    charStreak: number;
    bestCharStreak: number;
    /** wrong keys per word of the text (a space belongs to the word after it), for the XP of the lesson */
    wordErrors: number[];
}

// Keep white letters readable across the scale and reserve a distinct green for completion.
const chipPalette = [
    [0, '#d95361'], [35, '#da7040'], [60, '#c78c2a'], [75, '#91a137'],
    [85, '#6da43d'], [99, '#439e51'], [100, '#10b65c'],
] as const;

function chipTone(percent: number) {
    for (let i = 1; i < chipPalette.length; i++) {
        const [end, to] = chipPalette[i]!;
        if (percent > end) continue;
        if (percent === end) return to;
        const [start, from] = chipPalette[i - 1]!;
        return `color-mix(in srgb, ${from}, ${to} ${(percent - start) * 100 / (end - start)}%)`;
    }
    return chipPalette[0][1];
}

function chipPercent(key: TypingKeyState, target: number, goal: number) {
    const readiness = key.goalReadiness ?? ((key.confidence ?? 0) * target) / goal;
    return key.included && key.cpm !== null ? Math.round(Math.max(0, Math.min(1, readiness)) * 100) : 0;
}

export function KeyChips({
    keys,
    previousKeys,
    targetCpm,
    goalCpm,
    numbered = true,
    unit,
    onPick,
}: {
    keys: TypingKeyState[];
    previousKeys?: TypingKeyState[];
    targetCpm: number;
    goalCpm: number;
    numbered?: boolean;
    unit: SpeedUnit;
    /** a click on a chip: show where its letter is on the keyboard */
    onPick?: (letter: string) => void;
}) {
    const { t } = useTranslation();
    const minimumLessons = minKeyLessons(keys.filter((key) => key.included).length);
    const next = keys.findIndex(key => !key.included);
    const [hover, setHover] = useState<number | null>(null);
    useEffect(() => {
        if (hover === null) return;
        const hide = () => setHover(null);
        window.addEventListener('keydown', hide, true);
        window.addEventListener('pointerdown', hide);
        return () => {
            window.removeEventListener('keydown', hide, true);
            window.removeEventListener('pointerdown', hide);
        };
    }, [hover]);
    return (
        <div className={`keys-chips${numbered ? ' keys-chips-row' : ''}`} style={{ '--n': keys.length } as CSSProperties} aria-label={t('chips.label')} onPointerLeave={() => setHover(null)}>
            {keys.map((k, idx) => {
                const acc = k.errorRate == null ? null : Math.round((1 - k.errorRate) * 1000) / 10;
                let why = '';
                if (k.included && k.speedReady !== undefined) {
                    if (k.speedReady) why = t('chips.reached');
                    else if (k.lessons < minimumLessons) why = ` · ${t('next.moreNeeded', { count: minimumLessons - k.lessons })}`;
                    else why = t('chips.needsSpeed');
                }
                const title = k.included
                    ? `${t('chips.title', { letter: k.letter.toUpperCase(), speed: k.cpm == null ? t('chips.noData') : fmtSpeed(k.cpm, unit), accuracy: acc == null ? '—' : `${acc}%`, target: fmtSpeed(targetCpm, unit) })}${why}${k.focused ? t('chips.focused') : ''}`
                    : t('chips.later', { letter: k.letter.toUpperCase() });
                const percent = chipPercent(k, targetCpm, goalCpm);
                const previous = previousKeys?.[idx];
                const before = previous?.letter === k.letter ? chipPercent(previous, targetCpm, goalCpm) : percent;
                const opened = previous?.letter === k.letter && !previous.included && k.included;
                const style = numbered ? {
                    '--fill': `${percent}%`, '--before': `${before}%`,
                    '--tone': chipTone(percent),
                } as CSSProperties : keyFillStyle(percent / 100);
                const chip = (
                    <span
                        className={`keys-chip keys-heat-key${!k.included ? ' off' : k.cpm === null ? ' fresh' : ''}${k.focused ? ' focused' : ''}`}
                        style={style}
                        title={numbered ? undefined : title}
                        role="img"
                        aria-label={title}
                    >
                        {numbered && <span aria-hidden="true" className={`chip-face${percent === 100 ? ' complete' : ''}`} />}
                        {k.letter}
                    </span>
                );
                if (!numbered)
                    return (
                        <span key={k.letter} className={`keys-chip-solo${onPick ? ' pickable' : ''}`} onClick={onPick ? () => onPick(k.letter) : undefined}>
                            {chip}
                        </span>
                    );
                return (
                    <span key={k.letter}
                        className={`keys-chip-cell${onPick ? ' pickable' : ''}${idx === next ? ' is-next' : ''}${opened ? ' just-opened' : ''}${before !== percent ? ' changed' : ''}`}
                        onPointerEnter={e => { if (e.pointerType !== 'touch') setHover(idx); }}
                        onPointerUp={e => { if (e.pointerType === 'touch') setHover(idx); }}
                        onClick={onPick ? () => onPick(k.letter) : undefined}>
                        {chip}
                        <span className="keys-chip-num">{idx + 1}</span>
                        {hover === idx && (
                            <span className="chip-preview" aria-hidden="true" style={{ '--pos': (idx + 0.5) / keys.length } as CSSProperties}>
                                {!k.included ? (idx === next ? `${t('game.nextLetter')} · ${k.letter.toUpperCase()}` : title) : <>
                                    <strong>{k.letter.toUpperCase()}{k.focused && t('chips.focused')}<b>{k.cpm === null ? t('chips.noData') : `${percent}%`}</b></strong>
                                    <span>{t('keyboard.speed')}<b>{k.cpm === null ? '—' : fmtSpeed(k.cpm, unit)}</b></span>
                                    <span>{t('settings.goal')}<b>{fmtSpeed(goalCpm, unit)}</b></span>
                                    <span>{t('common.accuracy')}<b>{acc === null ? '—' : `${acc}%`}</b></span>
                                    <span><span className="chip-lessons">{t('activity.lessons')}</span><b>{k.lessons}</b></span>
                                    <span>{t('settings.target')}<b>{fmtSpeed(targetCpm, unit)}</b></span>
                                    <small>{why.replace(/^\s*·\s*/, '')}</small>
                                    <span className="chip-meter" style={style} />
                                </>}
                            </span>
                        )}
                    </span>
                );
            })}
        </div>
    );
}

import { cheer, dailyGoalCheer } from '../components/cheers';
import { clearDeadKeyInput, focusDeadKeyInput, focusTouchInput, isTouchDevice, keepCursorVisible, setTouchHandler, typingInputTime, type TypingInputTime } from '../components/touchTyping';

export interface KeysReport {
    result: TypingKeysResult;
    tokens: TypingKeyToken[];
    presses: KeyPresses;
    timeline?: LessonPosition[];
}

/** a finished Test (D134): the server's figures and what the browser measured, for its own report */
export interface TestRun {
    result: TypingTestResult;
    tokens: TypingKeyToken[];
    presses: KeyPresses;
    timeline?: LessonPosition[];
}

/** every letter of a layout, for the Test mode's chips (all open) */

/** a finished lesson the server did not take (`unsaved`, kept for a retry) or one practised offline (never saved, no XP) */
export type LocalMode = 'unsaved' | 'offline';

const LessonWord = memo(function LessonWord({ token, position, missed, current, last, title }: {
    token: TypingKeyToken; position: number; missed: string; current: boolean; last: boolean; title?: string;
}) {
    const cls = (index: number) => `keys-char${index === position ? ' cursor' : ''}${index < position ? (missed[index] === '1' ? ' typed missed' : ' typed') : ''}`;
    return (
        <span className={`keys-token ${token.kind === 'pseudo' ? 'pseudo' : 'real'}${current ? ' current' : ''}`} title={title}>
            <span className="keys-word">
                <span className="keys-letters">
                    {[...token.text].map((char, index) => <span key={index} className={cls(index)}>{char}</span>)}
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
}) {
    const test = onTestResult != null;
    const { t } = useTranslation();
    const funnelStarted = useRef(false);
    const funnelHalfway = useRef(false);
    const funnelShown = useRef(false);
    useEffect(() => { if (active && !test && !offline && plan.lessonNumber === 1 && !funnelShown.current) { funnelShown.current = true; trackPracticeFunnel('practice_shown'); } }, [active, test, offline, plan.lessonId, plan.lessonNumber]);
    const [introCompleted] = useState(() => {
        try { return localStorage.getItem('tg.firstLessonCompleted') === '1' || lastReport !== null; }
        catch { return lastReport !== null; }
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
        if (!offline)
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
    }, [offline, plan.lang]);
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
    const engine = useRef<Engine>({
        presses: new Map(),
        timeline: [],
        positionMs: null,
        positionErrors: 0,
        pos: 0,
        charsTyped: 0,
        errors: 0,
        activeMs: 0,
        lastKeyTime: null,
        missedHere: false,
        facts: new Map(),
        missed: new Set(),
        pairs: new Map(),
        charStreak: 0,
        bestCharStreak: 0,
        wordErrors: [],
    });
    const [, setTick] = useState(0);
    const [paused, setPaused] = useState(autoReport);
    const pausedRef = useRef(autoReport);
    const [wrongFlash, setWrongFlash] = useState(false);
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
            activeMs: Math.round(e.activeMs),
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
                    .sendTestComplete(plan.lessonId, body)
                    .then((result) => onTestResult({ result, tokens: plan.tokens, presses: Object.fromEntries(e.presses), timeline: e.timeline }))
                    .catch((err) => (tries > 0 && isRetryable(err) ? new Promise((r) => window.setTimeout(r, 1500)).then(() => save(tries - 1)) : onExit()));
            void save(2);
            return;
        }
        try { localStorage.setItem('tg.firstLessonCompleted', '1'); } catch { /* storage unavailable */ }
        // offline practice never reaches the server and never enters the queue
        if (offline) {
            onLocal(localSummary(body), 'offline', plan.tokens);
            return;
        }
        api.sendComplete(plan.lessonId, body)
            .then((result) => {
                if (plan.lessonNumber === 1) trackPracticeFunnel('practice_completed');
                api.announceXp();
                cheer(dailyGoalCheer(dailySeconds, body.activeMs, dailyGoal));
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
    }, [plan.lessonId, plan.ownerTag, plan.tokens, offline, onResult, onLocal, onExit, onTestResult, dailySeconds, dailyGoal, lang]);

    const press = useCallback(
        (key: string, time: TypingInputTime) => {
            const e = engine.current;
            if (e.pos >= text.length) return;
            // Queued events can be handled together after a busy frame. Measure when they occurred.
            // Rebaseline if an unusable event timestamp forced us to use handler time.
            const previous = e.lastKeyTime;
            const elapsed = previous?.fromEvent === time.fromEvent ? time.at - previous.at : null;
            const delta = elapsed != null && elapsed > 0 && elapsed <= PAUSE_MS ? elapsed : null;
            if (delta != null) e.activeMs += delta;
            // The timeline measures from one accepted character to the next, including correction time.
            e.positionMs = delta == null || e.positionMs == null ? null : e.positionMs + delta;
            if (elapsed == null || elapsed >= 0) e.lastKeyTime = time;
            e.charsTyped++;
            const expected = text[e.pos]!;
            const prev = e.pos > 0 ? text[e.pos - 1]! : ' ';
            const expectedGoal = typingGoal(lang, expected), previousGoal = typingGoal(lang, prev);
            const pair = previousGoal && expectedGoal ? previousGoal + expectedGoal : null;
            const pairFacts = (p: string) => e.pairs.get(p) ?? e.pairs.set(p, { count: 0, totalMs: 0, errors: 0 }).get(p)!;
            // a capital must be typed as a capital; a small letter is accepted also with Caps Lock on
            if (key !== expected && key.toLowerCase() !== expected) {
                e.errors++;
                e.positionErrors++;
                e.wordErrors[tokenAt[e.pos]!] = (e.wordErrors[tokenAt[e.pos]!] ?? 0) + 1;
                e.charStreak = 0;
                if (pair) pairFacts(pair).errors++;
                if (!e.missedHere && expected !== ' ') {
                    fact(expectedGoal ?? expected).misses++;
                    pressesOf(expected).push({ ms: null, miss: true });
                }
                e.missedHere = true;
                e.missed.add(e.pos);
                playSound('incorrect', soundsRef.current, undefined, time.at);
                setWrongFlash(true);
                window.setTimeout(() => setWrongFlash(false), 150);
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
                const timed = !e.missedHere && delta != null && e.pos > 0;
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
            e.pos++;
            if (!test && !offline && plan.lessonNumber === 1 && !funnelHalfway.current && e.pos >= Math.ceil(text.length / 2)) {
                funnelHalfway.current = true;
                trackPracticeFunnel('practice_halfway');
            }
            setTick((t) => t + 1);
            if (e.pos >= text.length) finish();
        },
        [text, tokenAt, finish, lang],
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

    const openReport = useCallback(() => {
        onReportOpened?.();
        pausedRef.current = true;
        engine.current.lastKeyTime = null;
        setPaused(true);
        reportOpenRef.current = true;
        setReportOpen(true);
    }, [onReportOpened]);
    const closeReport = useCallback(() => {
        reportOpenRef.current = false;
        setReportOpen(false);
        pausedRef.current = false;
        setPaused(false);
    }, []);

    useEffect(() => { clearDeadKeyInput(); }, [plan.lessonId]);
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            const altGraph = ev.getModifierState('AltGraph');
            if (ev.metaKey || ev.isComposing || (altGraph ? !typedWithAltGraph(ev.key, lang) : ev.ctrlKey || ev.altKey)) return;
            if (reportOpenRef.current) {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    closeReport();
                }
                return;
            }
            if (ev.key === 'Escape' || ev.key === HOTKEYS.pause) {
                ev.preventDefault();
                if (!ev.repeat) togglePause();
                return;
            }
            if (ev.key === 'Backspace') {
                ev.preventDefault();
                return;
            } // a wrong key is never accepted: nothing to delete
            if (ev.key === 'Dead' && Object.keys(TYPING_PROFILES[lang].aliases).length) {
                focusDeadKeyInput();
                return;
            }
            if (ev.key.length !== 1) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.repeat) return;
            clearDeadKeyInput();
            type(ev.key, typingInputTime(ev.timeStamp));
        };
        // one typed character, from a key or from the on-screen keyboard of a phone
        const type = (char: string, time: TypingInputTime) => {
            if (reportOpenRef.current || finishing.current || (!test && isLayoutSwitching())) return;
            if (!test && !pausedRef.current && !funnelStarted.current) {
                funnelStarted.current = true;
                markTypingStarted();
                if (!offline && plan.lessonNumber <= 2) trackPracticeFunnel(plan.lessonNumber === 2 ? 'practice_second_started' : 'practice_typing_started');
            }
            if (isForeignLetter(char, lang)) {
                showLayoutNotice();
                return;
            }
            if (pausedRef.current) return;
            press(char.normalize('NFC'), time);
        };
        setTouchHandler(type);
        // before the first key of the lesson no time runs, so leaving the window does not need a pause
        const onBlur = () => {
            engine.current.lastKeyTime = null;
            if (engine.current.charsTyped === 0) return;
            pausedRef.current = true;
            setPaused(true);
        };
        const onHide = () => {
            if (document.visibilityState === 'hidden') onBlur();
        };
        window.addEventListener('keydown', onKey, { capture: true });
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onHide);
        return () => {
            setTouchHandler(null);
            window.removeEventListener('keydown', onKey, { capture: true });
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onHide);
        };
    }, [press, togglePause, showLayoutNotice, closeReport, lang]);

    const [touch] = useState(isTouchDevice);
    const [focusMode, setFocusMode] = useState(() => focusModeOn && !isTouchDevice());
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
    // with every letter open: how many letters have reached the goal speed (plans without a verdict keep the older estimate)
    const atGoal = bar.nextLetter == null && openKeys.every((k) => k.speedReady !== undefined) ? { ready: openKeys.filter((k) => k.speedReady).length, total: openKeys.length } : null;
    let offset = 0;

    return (
        <div className={`typing-game keys-game${test ? '' : ' practice-layout'}`} data-no-word style={{ userSelect: 'none' }}>
            <div className="typing-game-bar">
                <div className="kbar-head">
                    <span className="kbar-lesson">
                        {test ? t('test.title') : t('game.currentLesson', { number: String(plan.lessonNumber).padStart(2, '0') })}
                    </span>
                    {dailyGoal > 0 && (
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
                        <button
                            type="button"
                            className={`kbar-tool${paused ? ' on' : ''}`}
                            onClick={(ev) => {
                                togglePause();
                                ev.currentTarget.blur(); // Enter or Space typed next must not press it again
                            }}
                            aria-label={paused ? t('game.resume') : t('game.pause')}
                            title={`${paused ? t('game.resume') : t('game.pause')} (F2)`}
                            data-testid="keys-pause"
                        >
                            <i className={`pi ${paused ? 'pi-play' : 'pi-pause'}`} aria-hidden="true" />
                        </button>
                        {helpOpen && (
                            <span className="kbar-help" role="note" style={wordStyleVars(wordStyle) as CSSProperties} data-testid="keys-help-text">
                                {test ? (
                                    t('test.help')
                                ) : (
                                    <>
                                        <Trans
                                            i18nKey={`game.help_${lang}`}
                                            components={{ real: <span className="keys-legend real" />, pseudo: <span className="keys-legend pseudo" /> }}
                                        />
                                        <span className="kbar-help-more">
                                            <Trans i18nKey="game.helpSettings" components={{ b: <b /> }} />
                                        </span>
                                    </>
                                )}
                            </span>
                        )}
                    </span>
                </div>
                {test ? (
                    <div className="kbar-grid kbar-grid-test">
                        <div className="kbar-tile kbar-speed" data-testid="kbar-test-speed">
                            <span className="kbar-label">
                                {t('test.speed')}
                                <SpeedUnitSwitch variant="bar" />
                            </span>
                            <span className="kbar-value">{cpm === null ? '—' : sp(cpm)}</span>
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
                            <div className="kbar-tile kbar-letter kbar-mini" data-tip={t('game.focusTitle')} aria-description={t('game.focusTitle')} data-testid="kbar-focus">
                                <span className="kbar-label">{t('game.focusLabel')}</span>
                                <b className="kbar-big">{focused ?? '—'}</b>
                                {why && (
                                    <span className="kbar-sub" data-testid="kbar-focus-why">
                                        {why.newLetter && <span className="kbar-why">{t('game.focusNew')}</span>}
                                        {why.slowCpm !== null && <span className="kbar-why">{t('game.focusSpeed', { speed: fmtSpeed(why.slowCpm, unit, false), target: sp(plan.targetCpm) })}</span>}
                                        {why.moreLessons > 0 && <span className="kbar-why">{t('next.moreNeeded', { count: why.moreLessons })}</span>}
                                        {why.errorRate !== null && <span className="kbar-why">{t('game.focusErrors', { rate: pct(why.errorRate) })}</span>}
                                    </span>
                                )}
                            </div>
                            {bar.nextLetter != null ? (
                                <div className="kbar-tile kbar-letter kbar-next kbar-mini" data-tip={t('game.nextTitle')} aria-description={t('game.nextTitle')} data-testid="kbar-next">
                                    <span className="kbar-label">{t('game.nextLetter')}</span>
                                    <b className="kbar-big">{bar.nextLetter}</b>
                                    <span className="kbar-sub">
                                        {bar.lessonsToNext != null
                                            ? t('game.aboutLessons', { count: bar.lessonsToNext })
                                            : bar.accuracyReached
                                              ? '\u00a0'
                                              : t('game.fewerErrors')}
                                    </span>
                                </div>
                            ) : (
                                <div className="kbar-tile kbar-letter kbar-next kbar-mini" data-tip={t(atGoal ? 'game.goalTitle' : 'game.goalTitleEstimate')} aria-description={t(atGoal ? 'game.goalTitle' : 'game.goalTitleEstimate')} data-testid="kbar-next">
                                    <span className="kbar-label">{t('game.goalLabel')}</span>
                                    <b className="kbar-big kbar-big-speed">{fmtSpeed(plan.goalCpm, unit, false)}</b>
                                    <span className="kbar-sub">
                                        {unit.toUpperCase()}
                                        {atGoal
                                            ? ` · ${t('game.goalLetters', atGoal)}`
                                            : bar.lessonsToGoal === 0
                                              ? ` · ${t('game.reached')}`
                                              : bar.lessonsToGoal != null
                                                ? ` · ${t('game.aboutLessons', { count: bar.lessonsToGoal })}`
                                                : ''}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className="kbar-tile kbar-speed" data-tip={t('game.avgSpeedTitle')} aria-description={t('game.avgSpeedTitle')} data-testid="kbar-speed">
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
                            <span className="kbar-sub">
                                {bar.nextLetter != null && (
                                    <>
                                        <i className="kmeter-key target" /> {t('game.targetShort', { speed: sp(plan.targetCpm) })}{' '}
                                    </>
                                )}
                                <i className="kmeter-key goal" /> {t('game.goalShort', { speed: sp(plan.goalCpm) })}
                            </span>
                            <span className="kbar-sub typing-live">{t('game.thisLesson', { value: cpm === null ? '—' : sp(cpm) })}</span>
                        </div>
                        <div className="kbar-tile kbar-errors" data-tip={t('game.errorsTitle', { limit: pct(bar.limit) })} aria-description={t('game.errorsTitle', { limit: pct(bar.limit) })} data-testid="kbar-errors">
                            <span className="kbar-label">{t('game.errorRate')}</span>
                            <span className={`kbar-value${bar.errorRate == null ? '' : bar.accuracyReached ? ' ok' : ' bad'}`}>
                                {bar.errorRate == null ? <small>{t('game.noLessonsYet')}</small> : pct(bar.errorRate)}{' '}
                                <small>{t('game.ofLimit', { limit: pct(bar.limit) })}</small>
                            </span>
                            <ErrorMeter rate={bar.errorRate ?? 0} limit={bar.limit} max={bar.limit * 2} label={t('game.errorRate')} />
                            <span className="kbar-sub typing-live">
                                {t('game.thisLesson', { value: e.charsTyped > 0 ? pct(e.errors / e.charsTyped) : '—' })}
                            </span>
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
            {!test && <KeyChips keys={plan.keys} previousKeys={previousKeys} targetCpm={plan.targetCpm} goalCpm={plan.goalCpm} unit={unit} onPick={keyboardView !== 'none' && !touch ? pickLetter : undefined} />}
            <div className={`typing-stage${!test && finishing.current ? ' practice-finishing' : ''}`}>
                <div
                    className={`keys-text${wrongFlash ? ' wrong' : ''}${!test && !introCompleted && plan.lessonNumber === 1 && e.pos === 0 && e.errors === 0 ? ' keys-text-intro' : ''}`}
                    style={{ '--typing-font-scale': textSize / 100, ...wordStyleVars(wordStyle) } as CSSProperties}
                    aria-label={t('game.textLabel')}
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
                        for (let k = 0; k < length; k++) missed += e.missed.has(start + k) ? '1' : '0';
                        return <LessonWord key={i} token={tok} position={position} missed={missed} current={i === currentIndex} last={last}
                            title={tok.kind === 'pseudo' && wordStyle.markPseudo ? t('game.pseudoTitle') : undefined} />;
                    })}
                </div>
                <LessonProgress position={e.pos} total={text.length} />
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
                {paused && !touch && (
                    <div className="typing-paused" role="status">
                        <i className="pi pi-pause" aria-hidden="true" />
                        <span>{t('game.paused')}</span>
                    </div>
                )}
                {paused && touch && !reportOpen && (
                    <button
                        type="button"
                        className="typing-paused"
                        onClick={() => {
                            resume();
                            focusTouchInput(); // in the tap itself, so the phone opens its keyboard
                        }}
                        data-testid="keys-paused-resume"
                    >
                        <i className="pi pi-play" aria-hidden="true" />
                        <span>{t('game.pausedTouch')}</span>
                    </button>
                )}
                {layoutNotice && (
                    <div className="typing-toast" role="status">
                        {t(`game.layoutHint_${lang}`)}
                    </div>
                )}
            </div>
            {!test && !introCompleted && plan.lessonNumber === 1 && e.pos === 0 && e.errors === 0 && <p className="keys-intro">{t('game.firstLessonHint')}</p>}
            {keyboardView !== 'none' && <TypingKeyboard next={paused ? null : next} prev={text[e.pos - 1] ?? null} lang={lang} geometry={keyboardView} peek={peek} />}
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

/**
 * What the bar above the lesson shows: the plan's outlook (the server's figures before this lesson), or, in a plan without one (offline,
 * an older cache), the last report of the same layout.
 */
function barStats(plan: TypingKeysStartResponse, report: TypingKeysResult | null, minAccuracy: number) {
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
            lessonsToGoal: o.lessonsToGoal,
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
        lessonsToNext: next ? lessonsToNextKey(next) : null,
        lessonsToGoal: same ? (report.goalForecast?.lessonsToGoal ?? null) : null,
    };
}

export function Stat({ label, value, tip }: { label: string; value: string; tip: string }) {
    return (
        <div className="stat typing-stat" tabIndex={0} role="group" aria-label={`${label}: ${value}. ${tip.replace(/\n/g, ' ')}`} data-tip={tip}>
            <span className="stat-num">{value}</span>
            <span className="stat-label">{label}</span>
        </div>
    );
}

const pct = (v: number): string => `${Math.round(v * 1000) / 10}%`;
const exceedsErrorLimit = (rate: number | null, limit: number): boolean => rate != null && rate > limit + 1e-9;

function UnlockSummary({ next, unit }: { next: TypingKeysResult['nextKey']; unit: SpeedUnit }) {
    const { t } = useTranslation();
    if (next.letter == null)
        return (
            <section className="keys-unlock">
                <h3>{t('lessonReport.allOpen')}</h3>
            </section>
        );
    // At the rounded boundary use the server's unrounded decision; otherwise current speed also corrects older cached reports.
    const waiting = next.keys.filter((k) => !k.speedReached);
    const { accuracy } = next;
    const limit = 1 - next.minAccuracy;
    const target = fmtSpeed(next.targetCpm, unit);
    const troubleKeys = next.keys.filter((k) => exceedsErrorLimit(k.errorRate, limit)).sort((a, b) => (b.errorRate ?? 0) - (a.errorRate ?? 0));
    const gap = accuracy.errorBound == null ? 0 : Math.round((accuracy.errorBound - limit) * 1000) / 10;
    const number = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 });
    const ready = waiting.length === 0 && accuracy.reached;
    const advice = ready
        ? t('next.allReached')
        : waiting.length > 0 && !accuracy.reached
          ? t('lessonReport.improveBoth')
          : waiting.length > 0
            ? t('lessonReport.improveKeys')
            : t('lessonReport.improveAccuracy');
    return (
        <section className="keys-unlock" data-testid="keys-unlock">
            <div className="keys-unlock-heading">
                <h3>
                    {t('report.nextKey')} <span className="keys-letter">{next.letter.toUpperCase()}</span>
                </h3>
                <p>{advice}</p>
            </div>
            <div className="keys-unlock-checks">
                <div className={`keys-task ${waiting.length === 0 ? 'passed' : 'pending'}`}>
                    <div className="keys-task-head">
                        <span className="keys-task-icon" aria-hidden="true">
                            <i className="pi pi-bolt" />
                        </span>
                        <strong>{t('lessonReport.speedAndPractice')}</strong>
                        <i className={`pi ${waiting.length === 0 ? 'pi-check-circle' : 'pi-exclamation-circle'} keys-task-state`} aria-hidden="true" />
                    </div>
                    {waiting.length === 0 ? (
                        <p className="keys-task-ok">{t('lessonReport.speedPassed', { target })}</p>
                    ) : (
                        <ul className="keys-task-keys">
                            {waiting.map((k) => (
                                <li key={k.letter}>
                                    <span className="keys-task-key">{k.letter.toUpperCase()}</span>
                                    <span className="keys-task-why">
                                        <span className="keys-task-text">
                                            {k.lessonsNeeded > 0 && t('next.moreNeeded', { count: k.lessonsNeeded })}
                                            {k.lessonsNeeded > 0 && k.cpm != null && k.cpm < next.targetCpm && ' · '}
                                            {(k.lessonsNeeded === 0 || (k.cpm != null && k.cpm < next.targetCpm)) &&
                                                t('lessonReport.keyPace', {
                                                    speed: k.cpm == null ? '—' : fmtSpeed(k.cpm, unit, false),
                                                    target,
                                                })}
                                        </span>
                                        {k.cpm != null && k.cpm < next.targetCpm && (
                                            <span className="keys-task-bar" aria-hidden="true">
                                                <span style={{ width: `${Math.max(4, Math.min(100, (k.cpm / next.targetCpm) * 100))}%` }} />
                                            </span>
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <div className={`keys-task ${accuracy.reached ? 'passed' : 'pending'}`}>
                    <div className="keys-task-head">
                        <span className="keys-task-icon" aria-hidden="true">
                            <i className="pi pi-bullseye" />
                        </span>
                        <strong>{t('lessonReport.unlockAccuracy')}</strong>
                        <i className={`pi ${accuracy.reached ? 'pi-check-circle' : 'pi-exclamation-circle'} keys-task-state`} aria-hidden="true" />
                    </div>
                    {accuracy.errorBound == null ? (
                        <p className="keys-task-ok">{t('lessonReport.noAccuracyBlocker')}</p>
                    ) : (
                        <>
                            <p className={accuracy.reached ? 'keys-task-ok' : undefined}>{t('lessonReport.unlockRate', { value: pct(accuracy.errorBound), limit: pct(limit) })}</p>
                            {/* the measured rate against the limit: the tick in the middle is the limit */}
                            <span className="keys-task-meter" aria-hidden="true">
                                <span style={{ width: `${Math.max(3, Math.min(100, (accuracy.errorBound / (2 * limit)) * 100))}%` }} />
                            </span>
                        </>
                    )}
                    {!accuracy.reached && (
                        <>
                            {accuracy.errorBound != null && (
                                <b className="keys-accuracy-gap">
                                    {t('lessonReport.unlockGap', { points: gap > 0 ? number.format(gap) : `<${number.format(0.1)}` })}
                                </b>
                            )}
                            {troubleKeys.length > 0 ? (
                                <div className="keys-task-culprits">
                                    <span>{t('lessonReport.keysAboveLimit')}</span>
                                    {troubleKeys.slice(0, 5).map((k) => (
                                        <span key={k.letter} className="keys-task-culprit">
                                            <span className="keys-task-key">{k.letter.toUpperCase()}</span>
                                            {k.errorRate != null && pct(k.errorRate)}
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <span>{t('lessonReport.accuracySpread')}</span>
                            )}
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}

/** one key in one lesson: the speed of each press (line), its running average (thick line) and the wrong presses (red bars) */
export function KeyPressChart({ letter, presses, targetCpm, unit }: { letter: string; presses: KeyPress[]; targetCpm: number; unit: SpeedUnit }) {
    const { t } = useTranslation();
    const upper = letter.toUpperCase();
    if (presses.length === 0) return <p className="muted small">{t('press.notTyped', { letter: upper })}</p>;
    let sum = 0;
    let count = 0;
    const points = presses.map((p, i) => {
        const cpm = p.ms != null ? keyTimingCpm(p.ms) : null;
        if (p.ms != null && isKeyTiming(p.ms)) {
            sum += p.ms;
            count++;
        }
        const avg = count > 0 ? keyTimingCpm(sum / count) : null;
        return {
            key: String(i),
            label: String(i + 1),
            bar: p.miss ? 1 : null,
            line: cpm,
            line2: targetCpm,
            line3: avg,
            tip: [
                t('press.tip', { number: i + 1, letter: upper }),
                p.miss ? t('press.wrongFirst') : cpm == null ? t('press.notTimed') : fmtSpeed(cpm, unit),
                avg == null ? t('press.averageNone') : t('press.average', { speed: fmtSpeed(avg, unit) }),
            ],
        };
    });
    const top = Math.max(targetCpm, ...points.map((p) => p.line ?? 0)) * 1.1;
    return (
        <div className="keys-press-chart" onClick={(e) => e.stopPropagation()}>
            <h4 className="chart-title">{t('press.title', { letter: upper })}</h4>
            <Chart
                ariaLabel={t('press.aria', { letter })}
                height={220}
                bars={{ color: 'var(--tone-red)', format: (v) => (v >= 1 ? t('press.wrong') : v === 0 ? '0' : ''), max: 1 }}
                line={{ color: 'var(--tone-blue)', format: (v) => fmtSpeed(v, unit), max: top }}
                line2={{ color: 'var(--tone-gold)', format: (v) => fmtSpeed(v, unit) }}
                line3={{ color: 'var(--tone-deep-blue)' }}
                connectGaps
                points={points}
                legend={t('press.legend', { target: fmtSpeed(targetCpm, unit) })}
            />
        </div>
    );
}

/** how to read the bars of the table */
function MeterLegend() {
    return (
        <p className="muted small keys-meter-legend">
            <Trans
                i18nKey="next.legend"
                components={{
                    b: <b />,
                    target: <span className="kmeter-key target" />,
                    goal: <span className="kmeter-key goal" />,
                    limit: <span className="kmeter-key limit" />,
                }}
            />
        </p>
    );
}

/** what the next letter waits for: each open key's speed and accuracy against the stage, this lesson's numbers and an outlook */
function NextKeyPanel({
    next,
    presses,
    goalCpm,
    unit,
    currentPolicy,
}: {
    next: TypingKeysResult['nextKey'];
    presses: KeyPresses;
    goalCpm: number;
    unit: SpeedUnit;
    currentPolicy: boolean;
}) {
    const { t } = useTranslation();
    const [openKey, setOpenKey] = useState<string | null>(null);
    const sp = (cpm: number) => fmtSpeed(cpm, unit);
    const target = next.targetCpm;
    const limit = 1 - next.minAccuracy;
    const lessonRateOf = (k: (typeof next.keys)[number]) =>
        k.lesson && k.lesson.hits + k.lesson.misses > 0 ? k.lesson.misses / (k.lesson.hits + k.lesson.misses) : null;
    // one scale for all the speed bars, and one for each kind of error bars: the biggest value of the table fills its bar
    const speedMax = Math.max(goalCpm, ...next.keys.flatMap((k) => [k.cpm ?? 0, k.lesson?.cpm ?? 0]));
    const judgedErrMax = Math.max(limit, ...next.keys.map((k) => k.errorRate ?? 0));
    const lessonErrMax = Math.max(limit, ...next.keys.map((k) => lessonRateOf(k) ?? 0));
    return (
        <div className="keys-next" data-testid="keys-next-key">
            <h3>{t('lessonReport.keyStats')}</h3>
            <div className="table-wrap">
                <table className="data-table small keys-next-table">
                    <thead>
                        <tr>
                            <th rowSpan={2}>{t('next.key')}</th>
                            <th colSpan={2} className="keys-th-group keys-lesson-column">
                                {t('next.thisLesson')}
                            </th>
                            <th colSpan={2} className="keys-th-group">
                                {t('lessonReport.history')}
                            </th>
                        </tr>
                        <tr>
                            <th className="keys-lesson-column" title={t('lessonReport.lessonSpeedTip')}>
                                {t('next.speed')}
                            </th>
                            <th className="keys-lesson-column" title={t('lessonReport.lessonErrorsTip')}>
                                {t('next.wrong')}
                            </th>
                            <th title={t('next.avgSpeedTitle')}>{t('next.avgSpeed')}</th>
                            <th title={t('next.avgWrongTitle')}>{t('next.avgWrong')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {next.keys.flatMap((k) => {
                            const l = k.lesson;
                            const lessonRate = lessonRateOf(k);
                            const accuracyBelowTarget = exceedsErrorLimit(k.errorRate, limit);
                            const speedBelowTarget =
                                k.cpm != null && (k.cpm === target ? currentPolicy && !k.speedReached && k.lessonsNeeded === 0 : k.cpm < target);
                            const keyColour =
                                speedBelowTarget && accuracyBelowTarget
                                    ? ' keys-key-critical'
                                    : speedBelowTarget || accuracyBelowTarget
                                      ? ' keys-key-warning'
                                      : '';
                            const historyWarning = !next.accuracy.reached && accuracyBelowTarget;
                            const lessonWarning = exceedsErrorLimit(lessonRate, limit);
                            const row = (
                                <tr
                                    key={k.letter}
                                    className={`keys-row-click${openKey === k.letter ? ' open' : ''}`}
                                    onClick={() => setOpenKey(openKey === k.letter ? null : k.letter)}
                                    title={t('next.rowTitle')}
                                >
                                    <td>
                                        <button
                                            type="button"
                                            className={`keys-letter keys-key-toggle${keyColour}`}
                                            aria-expanded={openKey === k.letter}
                                            aria-label={t('lessonReport.inspectKey', { key: k.letter.toUpperCase() })}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setOpenKey(openKey === k.letter ? null : k.letter);
                                            }}
                                        >
                                            {k.letter.toUpperCase()}
                                        </button>
                                    </td>
                                    <td className="keys-lesson-column">
                                        {l?.cpm != null ? sp(l.cpm) : '—'}
                                        {l?.cpm != null && (
                                            <SpeedMeter
                                                cpm={l.cpm}
                                                targetCpm={target}
                                                goalCpm={goalCpm}
                                                max={speedMax}
                                                unit={unit}
                                                label={t('next.lessonSpeedLabel', { letter: k.letter })}
                                            />
                                        )}
                                    </td>
                                    <td className={`keys-lesson-column${lessonWarning ? ' keys-error-lesson' : ''}`}>
                                        {l
                                            ? `${t('next.missesOf', { misses: l.misses, total: l.hits + l.misses })}${lessonRate != null ? ` (${pct(lessonRate)})` : ''}`
                                            : t('next.notInText')}
                                        {lessonRate != null && (
                                            <ErrorMeter
                                                rate={lessonRate}
                                                limit={limit}
                                                max={lessonErrMax}
                                                label={t('next.lessonWrongLabel', { letter: k.letter })}
                                            />
                                        )}
                                    </td>
                                    <td>
                                        <strong>{k.cpm == null ? '—' : fmtSpeed(k.cpm, unit)}</strong>
                                        {k.cpm != null && (
                                            <SpeedMeter
                                                cpm={k.cpm}
                                                targetCpm={target}
                                                goalCpm={goalCpm}
                                                max={speedMax}
                                                unit={unit}
                                                label={t('next.bestAverage', { letter: k.letter })}
                                            />
                                        )}
                                    </td>
                                    <td className={historyWarning ? 'keys-error-history' : undefined}>
                                        {historyWarning && <i className="pi pi-exclamation-circle" aria-hidden="true" />}
                                        {k.errorRate == null ? '—' : pct(k.errorRate)}
                                        {k.errorRate != null && (
                                            <ErrorMeter
                                                rate={k.errorRate}
                                                limit={limit}
                                                max={judgedErrMax}
                                                label={t('next.avgWrongLabel', { letter: k.letter })}
                                            />
                                        )}
                                    </td>
                                </tr>
                            );
                            return openKey === k.letter
                                ? [
                                      row,
                                      <tr key={`${k.letter}-chart`} className="keys-press-row">
                                          <td colSpan={5}>
                                              <KeyPressChart letter={k.letter} presses={presses[k.letter] ?? []} targetCpm={target} unit={unit} />
                                          </td>
                                      </tr>,
                                  ]
                                : [row];
                        })}
                    </tbody>
                </table>
            </div>
            {currentPolicy && next.letter !== null && <p className="muted small">{t('next.speedExplanation')}</p>}
        </div>
    );
}

/** whether the report opens after each lesson; kept in this browser. Off: the next lesson starts at once and the last report stays one click away */
const STATS_KEY = 'tg_keys_show_stats';
export const readShowStats = (): boolean => {
    try {
        return localStorage.getItem(STATS_KEY) === '1';
    } catch {
        return false;
    }
};
export const saveShowStats = (on: boolean): void => {
    try {
        localStorage.setItem(STATS_KEY, on ? '1' : '0');
    } catch {
        /* unavailable */
    }
};

export function ShowStatsToggle({
    checked,
    onChange,
    showIcon = false,
    label,
}: {
    checked: boolean;
    onChange: (on: boolean) => void;
    showIcon?: boolean;
    /** a shorter text, where the room is small */
    label?: string;
}) {
    const { t } = useTranslation();
    return (
        <label className="keys-show-stats" title={t('report.showReportTitle')}>
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="keys-show-stats" />{' '}
            {showIcon && <i className="pi pi-chart-bar" aria-hidden="true" />} {label ?? (showIcon ? t('report.showReport') : t('report.showReportShort'))}
        </label>
    );
}

/** `onNext` null = the report is only being looked at (the last one, opened during a lesson): it has a Close button and no next lesson */
export function KeysResultView({
    result,
    tokens,
    presses,
    timeline,
    onNext,
    onDone,
    showStats,
    onShowStats,
}: KeysReport & {
    onNext: (() => void) | null;
    onDone: () => void;
    showStats: boolean;
    onShowStats: (on: boolean) => void;
}) {
    const { t } = useTranslation();
    useEnterContinue(onNext);
    useEffect(() => {
        const trap = (event: KeyboardEvent) => {
            if (event.key !== 'Tab') return;
            const dialog = document.querySelector<HTMLElement>('.keys-report-backdrop');
            const items = dialog?.querySelectorAll<HTMLElement>(
                'button:not([disabled]), input:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])',
            );
            if (!items?.length) return;
            const first = items[0]!;
            const last = items[items.length - 1]!;
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        window.addEventListener('keydown', trap, true);
        return () => window.removeEventListener('keydown', trap, true);
    }, []);
    const [unit] = useSpeedUnit();
    const diff = result.previousCpm != null ? result.cpm - result.previousCpm : null;
    const g = result.goalForecast;
    const open = result.keys.filter((k) => k.included).length;
    const focus = result.keys.find((k) => k.focused)?.letter ?? null;
    const stats = [
        { label: unit.toUpperCase(), value: String(unit === 'wpm' ? result.wpm : result.cpm), tip: t(unit === 'wpm' ? 'report.tips.wpm' : 'report.tips.cpm') },
        { label: t('common.accuracy'), value: `${Math.round(result.accuracy * 1000) / 10}%`, tip: t('report.tips.accuracy') },
        { label: t('common.errors'), value: String(result.errors), tip: t('report.tips.errors') },
    ];
    const details = [
        { label: t('common.time'), value: fmtDuration(result.activeMs), tip: t('report.tips.time') },
        { label: t('report.yourSpeed'), value: fmtSpeed(result.currentCpm, unit), tip: t('report.tips.current') },
        { label: t('report.lessonsToday'), value: String(result.lessonsToday), tip: t('report.tips.today') },
    ];
    return (
        <div className="card typing-result keys-result-card">
            {
                <button type="button" className="keys-report-x" onClick={onDone} aria-label={t('report.close')} title={t('report.closeTitle')} autoFocus>
                    <i className="pi pi-times" aria-hidden="true" />
                </button>
            }
            <div className="keys-report-heading">
                <h2>{t('lessonReport.title', { number: result.lessonNumber })}</h2>
                <p className="muted">{t('lessonReport.openKeys', { open, total: result.keys.length })}</p>
            </div>
            {result.newKeys.length > 0 && (
                <p className="keys-report-new" data-testid="keys-new">
                    <i className="pi pi-unlock" aria-hidden="true" /> {t('lessonReport.unlocked', { keys: result.newKeys.map((k) => k.toUpperCase()).join(', ') })}
                </p>
            )}
            {result.progressPolicy === 'recover-current-v1' ? (
                <UnlockSummary next={result.nextKey} unit={unit} />
            ) : (
                <p className="muted small">{t('lessonReport.legacyPolicy')}</p>
            )}
            <div className="keys-report-overview">
                <div className="stat-grid">
                    {stats.map((st) => (
                        <Stat key={st.label} label={st.label} value={st.value} tip={st.tip} />
                    ))}
                </div>
                <SpeedUnitSwitch variant="buttons" />
            </div>
            <LessonTimeline positions={timeline} text={tokens.map((token) => token.text).join(' ')} unit={unit} />
            <NextKeyPanel
                next={result.nextKey}
                presses={presses}
                goalCpm={result.goalCpm}
                unit={unit}
                currentPolicy={result.progressPolicy === 'recover-current-v1'}
            />
            <details className="keys-report-details">
                <summary>{t('lessonReport.details')}</summary>
                <div className="keys-report-detail-body">
                    <dl>
                        {details.map((stat) => (
                            <div key={stat.label} title={stat.tip}>
                                <dt>{stat.label}</dt>
                                <dd>{stat.value}</dd>
                            </div>
                        ))}
                    </dl>
                    {focus && <p>{t('lessonReport.focus', { key: focus.toUpperCase() })}</p>}
                    {diff != null && <p>{t('report.compare', { diff: `${diff >= 0 ? '+' : '−'}${fmtSpeed(Math.abs(diff), unit)}` })}</p>}
                    <p>
                        {result.nextKey.letter === null
                            ? t('game.goalShort', { speed: fmtSpeed(result.goalCpm, unit) })
                            : t('lessonReport.targets', { target: fmtSpeed(result.targetCpm, unit), goal: fmtSpeed(result.goalCpm, unit) })}
                    </p>
                    {g && (
                        <p>
                            {g.lessonsToGoal === 0
                                ? t('report.goalReached')
                                : g.lessonsToGoal != null
                                  ? t('report.goalPace', { lessons: g.lessonsToGoal, hours: g.hoursToGoal, speed: fmtSpeed(result.goalCpm, unit) })
                                  : t('report.noTrend')}
                        </p>
                    )}
                    {result.nextKey.accuracy.errorRate != null && <p>{t('lessonReport.measuredRate', { value: pct(result.nextKey.accuracy.errorRate) })}</p>}
                    <MeterLegend />
                    {result.progressPolicy === 'recover-current-v1' && result.nextKey.letter !== null && (
                        <p className="muted small">{t('next.explanation', { limit: pct(1 - result.nextKey.minAccuracy), min: minKeyLessons(open) })}</p>
                    )}
                    <p className="muted small">{t('lessonReport.timelineHelp')}</p>
                </div>
            </details>
            <div className="keys-report-xp">
                <div>
                    <i className="pi pi-bolt" aria-hidden="true" /> <strong>{t('lessonReport.earnedXp', { xp: result.xpAwarded })}</strong>
                </div>
                {result.xpWords && (
                    <details>
                        <summary>{t('lessonReport.xpDetails')}</summary>
                        <p data-testid="keys-xp-words">
                            {t('report.xpWords', { clean: result.xpWords.clean, one: result.xpWords.one, many: result.xpWords.many })}
                        </p>
                    </details>
                )}
            </div>
            <div className="actions">
                {onNext ? (
                    <>
                        <button className="btn btn-primary" onClick={onNext} data-testid="keys-next" autoFocus>
                            {t('report.nextLesson')}
                        </button>
                        <button className="btn" onClick={onDone} data-testid="typing-done">
                            {t('report.backToPractice')}
                        </button>
                    </>
                ) : (
                    <button className="btn btn-primary" onClick={onDone} data-testid="keys-report-close">
                        {t('report.close')}
                    </button>
                )}
                <ShowStatsToggle checked={showStats} onChange={onShowStats} />
            </div>
        </div>
    );
}
