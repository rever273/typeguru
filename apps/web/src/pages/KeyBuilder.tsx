import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TestTyped, TypingLanguage } from '@typeguru/contracts';
import * as api from '../api';
import type { TypingKeysStartResponse, TypingKeyState, TypingKeyToken, TypingTestResult } from '../api';
import { type LessonPosition } from '../components/LessonTimeline';
import { lessonMeter } from '../components/lessonMeter';
import { LessonProgress } from '../components/LessonProgress';
import { useSpeedUnit } from '../components/KeyMeters';
import { readTypingTextSize } from '../components/typingTextSize';
import { readWordStyle } from '../components/typingWordStyle';
import { TypingKeyboard, readKeyboardView } from '../components/TypingKeyboard';
import { toggleKeyboardView } from '../components/keyboardGeometry';
import { keyHeatOf, useKeyboardHeat } from '../components/keyboardHeat';
import { useOutsideClose } from '../components/outside';
import type { BookSource } from '../components/TestChoice';
import { LoadingRing } from '../components/PracticeLoading';
import { playSlip, playSound } from '../practiceSounds';
import { isRetryable, keepUnsaved } from '../queue/queueRuntime';
import { localSummary, type LocalSummary } from '../queue/resultQueue';
import { trackPracticeFunnel } from '../analytics';

import { cheerLesson } from '../components/cheers';
import { PHONE_QUERY, TOUCH_QUERY, useMedia, useRealKeys } from '../components/phone';
import { focusTouchInput, keepCursorVisible, type TypingInputTime } from '../components/touchTyping';
import { KeyChips } from '../components/KeyChips';
import { KeysResultView } from './KeysResult';
import { LessonBarHead } from './lesson/LessonBarHead';
import { LessonText } from './lesson/LessonText';
import { PracticeTiles } from './lesson/PracticeTiles';
import { funnelOnce } from './lesson/practiceFunnel';
import { TestTiles } from './lesson/TestTiles';
import { useKeyPeek, useToast } from './lesson/timedStates';
import { acceptKey, completeBody, countMistake, newEngine, readPress, textOf, tokenIndexes, type Engine } from './lesson/typingEngine';
import { startsInFocusMode, useFocusMode } from './lesson/useFocusMode';
import { useLessonKeys } from './lesson/useLessonKeys';
import { useLessonPause } from './lesson/useLessonPause';
import { useLessonSettings } from './lesson/useLessonSettings';
import type { KeyPresses, KeysReport } from './report/lessonFigures';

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

const noFocusMode = (): void => {};

/** a finished lesson the server did not take (`unsaved`, kept for a retry) or one practised offline (never saved, no XP) */
export type LocalMode = 'unsaved' | 'offline';

/**
 * Key Builder: a short line of real words and pseudo-words made only of the open letters. A wrong key is not
 * accepted; it counts as a miss of the expected key. The time of a key is the interval since the previous correct key, only when the key
 * was hit at the first try and the interval is not a pause.
 * The parts of the lesson are in ./lesson: the typing itself (typingEngine), the keys, the pause, the focus mode, the tiles and the text.
 */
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
    bare = false,
    onLeave,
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
    /** the shortcut (Ctrl+Left): the same text again from its start */
    onRestart?: () => void;
    /** the shortcut (Ctrl+Right): a new text in place of this one */
    onNewText?: () => void;
    /** the Test mode: the choice of its text, between the head line and the figures */
    testChoice?: (finishing: () => boolean) => ReactNode;
    /** the Test mode: the personal best, characters per minute */
    testBestCpm?: number | null;
    /** the Test mode: which of the issued texts this is */
    testTyped?: TestTyped;
    /** the Test mode: the line under the progress that names the book */
    testSource?: ReactNode;
    /** the lesson over TypeWorld: only the words, their progress and the drawn keyboard; no focus mode (the window is one already) */
    bare?: boolean;
    /** with `bare`: closes that window (its shortcuts are in useLessonKeys) */
    onLeave?: () => void;
}) {
    const test = onTestResult != null;
    const { t } = useTranslation();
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
    // the speed unit of the bar, the same choice as in the report
    const [unit] = useSpeedUnit();
    const { dailySeconds, dailyGoal, minAccuracy, soundsRef } = useLessonSettings(plan.lang, offline, test, plan.ownerTag);
    const lang: TypingLanguage = plan.lang ?? 'en';
    const [keyboardView, setKeyboardView] = useState(() => readKeyboardView(lang));
    const [peek, pickLetter] = useKeyPeek();
    // the drawn keyboard by the person's progress: practice only, once there is something to show
    const heatOn = useKeyboardHeat();
    const heat = useMemo(() => (test ? null : keyHeatOf(plan, lang)), [test, plan, lang]);
    const [textSize] = useState(readTypingTextSize);
    const [wordStyle] = useState(readWordStyle);
    const text = useMemo(() => textOf(plan.tokens), [plan.tokens]);
    const tokenAt = useMemo(() => tokenIndexes(plan.tokens), [plan.tokens]);
    const engine = useRef<Engine>(null!);
    // a test switches its text in place (words, a book, its capitals or marks): only the typing begins anew, the page around it stays
    const typedTokens = useRef<TypingKeyToken[] | null>(null);
    if (typedTokens.current !== plan.tokens) {
        typedTokens.current = plan.tokens;
        engine.current = newEngine();
    }
    const [, setTick] = useState(0);
    const [wrongFlash, setWrongFlash] = useState<'wrong' | 'slip' | null>(null);
    const [layoutNotice, showLayoutNotice] = useToast();
    const finishing = useRef(false);

    const finish = useCallback(() => {
        if (finishing.current) return;
        finishing.current = true;
        const e = engine.current;
        playSound('complete', soundsRef.current);
        const body = completeBody(e, plan.tokens, lang);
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
        lessonMeter.finish(text.length);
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
    }, [plan.lessonId, plan.ownerTag, plan.tokens, offline, onResult, onLocal, onExit, onTestResult, testTyped, dailyGoal, lang, text]);

    // the lesson pays for the community build key by key; an unfinished one gives its characters back
    const paying = !test && !offline;
    useEffect(() => {
        if (!paying) return;
        return () => lessonMeter.at(0);
    }, [paying]);

    const press = useCallback(
        (key: string, time: TypingInputTime, shift: boolean) => {
            const e = engine.current;
            if (e.pos >= text.length) return;
            const taken = readPress(e, text, key, time, shift, lang, test);
            if (taken.verdict !== 'right') {
                countMistake(e, taken, tokenAt);
                if (taken.verdict === 'slip') playSlip(soundsRef.current, time.at);
                else playSound('incorrect', soundsRef.current, undefined, time.at);
                setWrongFlash(taken.verdict);
                window.setTimeout(() => setWrongFlash(null), 150);
                setTick((t) => t + 1);
                return;
            }
            playSound('shoot', soundsRef.current, 0.05, time.at); // the soft key sound
            acceptKey(e, taken);
            if (paying && e.pos < text.length) lessonMeter.at(e.pos);
            if (!test && !offline && plan.lessonNumber === 1 && e.pos >= Math.ceil(text.length / 2) && funnelOnce(plan.lessonId, 'halfway'))
                trackPracticeFunnel('practice_halfway');
            setTick((t) => t + 1);
            if (e.pos >= text.length) finish();
        },
        [text, tokenAt, finish, lang, test, paying],
    );

    // the last report is opened over the lesson, which waits (paused) until it is closed
    const pause = useLessonPause(engine, finishing, autoReport, onReportOpened);
    const { paused, togglePause, resume, reportOpen, openReport, closeReport, testTime } = pause;
    const outside = useOutsideClose(closeReport);
    const [focusMode, setFocusMode] = useState(() => !bare && startsInFocusMode());
    useLessonKeys({ plan, lang, text, test, offline, engine, finishing, pause, press, showLayoutNotice, setFocusMode: bare ? noFocusMode : setFocusMode, onToggleKeyboard: () => setKeyboardView(toggleKeyboardView(lang, keyboardView)), onRestart, onNewText, onLeave });
    const touch = useMedia(TOUCH_QUERY);
    const phone = useMedia(PHONE_QUERY);
    const realKeys = useRealKeys();
    const { gameRef, focusShift, dragFocus, resetShift } = useFocusMode(focusMode, setFocusMode);
    useEffect(keepCursorVisible, [engine.current.pos, focusMode]);

    const currentIndex = tokenAt[Math.min(engine.current.pos, text.length - 1)] ?? 0;

    const e = engine.current;
    const next = e.pos < text.length ? text[e.pos]! : null;
    // the very first lesson, before its first key
    const intro = !test && !introCompleted && plan.lessonNumber === 1 && e.pos === 0 && e.errors === 0;

    const tiles = bare ? null : test ? (
        <TestTiles
            engine={e}
            unit={unit}
            testTime={testTime}
            testBestCpm={testBestCpm}
            hasReport={Boolean(testReport)}
            finishing={finishing.current}
            onOpenReport={openReport}
        />
    ) : plan.lessonNumber === 1 ? null : ( // before the first lesson there are no figures to show
        <PracticeTiles
            plan={plan}
            engine={e}
            unit={unit}
            minAccuracy={minAccuracy}
            lastReport={lastReport}
            highlightReport={highlightReport}
            finishing={finishing.current}
            onOpenReport={openReport}
            showStats={showStats}
            onShowStats={onShowStats}
        />
    );

    return (
        <div
            ref={gameRef}
            className={`typing-game keys-game${test || bare ? '' : ' practice-layout'}`}
            data-no-word
            style={{ userSelect: 'none', top: focusMode && focusShift ? `${(focusShift * 100).toFixed(2)}vh` : undefined }}
        >
            {focusMode && (
                <button
                    type="button"
                    className="focus-move"
                    onPointerDown={dragFocus}
                    onDoubleClick={resetShift}
                    aria-label={t('game.moveText')}
                    title={t('game.moveText')}
                    tabIndex={-1}
                    data-testid="focus-move"
                >
                    <i className="pi pi-drag" aria-hidden="true" />
                </button>
            )}
            {!bare && <div className="typing-game-bar">
                <LessonBarHead
                    test={test}
                    lessonNumber={plan.lessonNumber}
                    offline={offline}
                    dailySeconds={dailySeconds}
                    dailyGoal={dailyGoal}
                    lang={lang}
                    wordStyle={wordStyle}
                    paused={paused}
                    onTogglePause={togglePause}
                />
                {testChoice?.(() => finishing.current)}
                {!phone && tiles}
            </div>}
            {!test && !bare && (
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
                <LessonText
                    tokens={plan.tokens}
                    engine={e}
                    currentIndex={currentIndex}
                    wrongFlash={wrongFlash}
                    intro={intro}
                    textSize={textSize}
                    wordStyle={wordStyle}
                    lang={lang}
                    onClick={() => {
                        focusTouchInput();
                        if (!touch && !bare) setFocusMode(true);
                    }}
                />
                <LessonProgress position={e.pos} total={text.length} />
                {testSource}
                {!test && finishing.current && (
                    <div className="practice-transition" role="status">
                        <LoadingRing />
                        {!bare && t('practice.preparing')}
                    </div>
                )}
                {touch && !realKeys && (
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
            {intro && <p className="keys-intro">{t('game.firstLessonHint')}</p>}
            {keyboardView !== 'none' && (
                <TypingKeyboard position={e.pos} next={paused ? null : next} text={text} prev={text[e.pos - 1] ?? null} lang={lang} geometry={keyboardView} peek={peek} heat={heatOn ? heat : null} heatSwitch={heat !== null} />
            )}
            {/* a phone shows the words first: the figures wait under them */}
            {phone && tiles && <div className="kbar-below">{tiles}</div>}
            {reportOpen && test && testReport && (
                <div className="keys-report-backdrop" {...outside} role="dialog" aria-modal="true" aria-label={t('game.previousReport')}>
                    {testReport(closeReport)}
                </div>
            )}
            {reportOpen && !test && lastReport && (
                <div className="keys-report-backdrop" {...outside} role="dialog" aria-modal="true" aria-label={t('game.previousReport')}>
                    <KeysResultView {...lastReport} onNext={null} onDone={closeReport} showStats={showStats} onShowStats={onShowStats} />
                </div>
            )}
        </div>
    );
}
