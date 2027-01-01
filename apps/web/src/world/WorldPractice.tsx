/**
 * A lesson over TypeWorld: the words and the drawn keyboard in a window over the dimmed map, so points are earned without leaving the build.
 * They are ordinary lessons of the Key Builder, one after another until the person goes back. The map stands still and takes no clicks; a
 * click beside the window does not close it, so a lesson is not dropped by accident.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TypingKeysStartResponse } from '../api';
import { CommunityStrip } from '../components/CommunityStrip';
import { readLastReport, saveLastReport } from '../components/lastReport';
import { useMedia, TOUCH_QUERY } from '../components/phone';
import { LoadingRing } from '../components/PracticeLoading';
import { focusTouchInput, TouchInput } from '../components/touchTyping';
import { UnsavedNotice } from '../components/UnsavedNotice';
import { hotkeyAction, useHotkeys } from '../hotkeys';
import i18n from '../i18n';
import { errorNote, note, type Note } from '../i18n/errors';
import { KeysGame } from '../pages/KeyBuilder';
import { textOf } from '../pages/lesson/typingEngine';
import { requestLesson } from '../pages/practice/requestLesson';
import { SignInReminder } from '../pages/practice/SignInReminder';
import { followInterfaceLanguage } from '../typingLanguageDefault';

type Step =
    | { kind: 'loading' }
    | { kind: 'lesson'; plan: TypingKeysStartResponse; round: number }
    /** `error` null: the server has not taken the lesson yet, it waits in the queue */
    | { kind: 'failed'; error: Note | null };

/** where a button of the dimmed page stands: the page below takes no clicks, so a clear button is laid over it */
function usePlaceOf(button: RefObject<HTMLButtonElement | null>) {
    const [place, setPlace] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
    useLayoutEffect(() => {
        const el = button.current;
        if (!el) return;
        const measure = () => {
            const { left, top, width, height } = el.getBoundingClientRect();
            setPlace({ left, top, width, height });
        };
        measure();
        window.addEventListener('scroll', measure, { passive: true });
        window.addEventListener('resize', measure);
        return () => {
            window.removeEventListener('scroll', measure);
            window.removeEventListener('resize', measure);
        };
    }, [button]);
    return place;
}

/** how long the points of a finished lesson stand beside the balance */
const EARNED_MS = 4000;

export function WorldPractice({ button, balance, fmt, onClose, onLook, onNavigate }: {
    /** the button of the world's bar that opened the lesson: dimmed with the page, a press of it closes the window */
    button: RefObject<HTMLButtonElement | null>;
    balance: number;
    fmt: (n: number) => string;
    onClose: () => void;
    /** closes the window and shows this place of the map (with `y`: a block of the person) */
    onLook: (at: { x: number; z: number; y?: number }) => void;
    onNavigate: (path: string) => void;
}) {
    const { t } = useTranslation();
    const [step, setStep] = useState<Step>({ kind: 'loading' });
    const touch = useMedia(TOUCH_QUERY);
    const box = useRef<HTMLDivElement>(null);
    const asked = useRef(0);
    const [earned, setEarned] = useState<{ points: number; lesson: string } | null>(null);
    const [remind, setRemind] = useState(false);
    const { name } = useHotkeys();
    const closeKey = name('world', 'practice');
    useEffect(() => {
        if (!earned) return;
        const timer = window.setTimeout(() => setEarned(null), EARNED_MS);
        return () => window.clearTimeout(timer);
    }, [earned]);
    const toggle = usePlaceOf(button);
    const closed = useRef(false);
    /** `after` a finished lesson its words stay until the next ones come, so the window does not jump */
    const start = useCallback((after = false) => {
        // a result answered after the window is closed asks for nothing: the request would interrupt a lesson started since
        if (closed.current) return;
        const ticket = ++asked.current;
        if (!after) setStep({ kind: 'loading' });
        requestLesson(() => followInterfaceLanguage(i18n.language)).then(
            (plan) => { if (ticket === asked.current) setStep({ kind: 'lesson', plan, round: 0 }); },
            (e: unknown) => { if (ticket === asked.current) setStep({ kind: 'failed', error: errorNote(e) }); },
        );
    }, []);
    useEffect(() => {
        closed.current = false;
        start();
        // the button that opened the window must not take the space bar
        box.current?.focus({ preventScroll: true });
        return () => {
            asked.current++;
            closed.current = true;
        };
    }, [start]);

    const lesson = step.kind === 'lesson';
    useEffect(() => {
        if (lesson) return; // the lesson has its own keys (useLessonKeys)
        const onKey = (e: KeyboardEvent) => {
            if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
            if (hotkeyAction('world', e) === 'practice') onClose();
            else if (e.key === 'Enter' && step.kind === 'failed' && !(e.target as Element | null)?.closest?.('button, a')) start();
            else return;
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener('keydown', onKey, { capture: true });
        return () => window.removeEventListener('keydown', onKey, { capture: true });
    }, [lesson, step.kind, start, onClose]);

    const again = () => {
        start();
        if (touch) focusTouchInput(); // in the tap itself, so the phone opens its keyboard
    };

    return createPortal(
        <div className="world-practice" data-testid="world-practice">
            {toggle && (
                <button type="button" className="world-practice-toggle" style={toggle} onClick={onClose} aria-label={t('world.close')} title={`${t('world.close')} (${closeKey})`} />
            )}
            <div className="world-practice-box typing-page" role="dialog" aria-modal="true" aria-label={t('world.practice')} ref={box} tabIndex={-1}>
                <TouchInput label={t('game.textLabel')} />
                <header className="world-practice-head">
                    <span className="world-practice-points">
                        <i className="pi pi-star-fill" aria-hidden="true" /> {t('world.yourPoints')} <strong data-testid="world-practice-balance">{fmt(balance)}</strong>
                    </span>
                    <span className="world-practice-earned" role="status" data-testid="world-practice-earned">
                        {earned && <span key={earned.lesson}>{t('world.lesson.earned', { n: fmt(earned.points) })}</span>}
                    </span>
                    <button type="button" className="world-practice-full" onClick={() => onNavigate('/')}>{t('world.lesson.full')}</button>
                    <button type="button" className="world-practice-close" onClick={onClose} aria-label={t('world.close')} title={`${t('world.close')} (${closeKey})`}>
                        <i className="pi pi-times" aria-hidden="true" />
                    </button>
                </header>
                {remind && <SignInReminder risk={null} onNavigate={onNavigate} onClose={() => setRemind(false)} />}
                {step.kind === 'loading' && (
                    <p className="world-practice-wait" role="status">
                        <LoadingRing /> {t('practice.preparing')}
                    </p>
                )}
                {step.kind === 'lesson' && (
                    <KeysGame
                        key={`${step.plan.lessonId}-${step.round}`}
                        bare
                        plan={step.plan}
                        lastReport={readLastReport()}
                        showStats={false}
                        onShowStats={() => {}}
                        onRestart={() => setStep({ ...step, round: step.round + 1 })}
                        onNewText={() => start()}
                        onLeave={onClose}
                        onExit={() => setStep({ kind: 'failed', error: note('practice.saveFailed') })}
                        onLocal={() => setStep({ kind: 'failed', error: null })}
                        onResult={(report) => {
                            const { recommendation: _, ...result } = report.result; // the advice about settings belongs to the practice page
                            saveLastReport({ ...report, result });
                            setEarned({ points: textOf(step.plan.tokens).length, lesson: step.plan.lessonId });
                            if (result.remind) setRemind(true);
                            start(true);
                        }}
                    />
                )}
                {step.kind === 'failed' && (
                    <div className="world-practice-failed">
                        {step.error ? <p role="alert" className="notice notice-warning small">{step.error.text()}</p> : <UnsavedNotice />}
                        <button type="button" className="btn btn-primary" onClick={again}>
                            {t(step.error ? 'common.tryAgain' : 'report.nextLesson')}
                        </button>
                    </div>
                )}
                {/* always here, so it keeps its count from lesson to lesson; seen only beside a lesson (practice.css) */}
                <CommunityStrip lessonId={step.kind === 'lesson' ? step.plan.lessonId : undefined} onNavigate={onNavigate} onLook={onLook} />
            </div>
        </div>,
        document.body,
    );
}
