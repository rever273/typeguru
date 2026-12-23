import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { currentLocale } from '../i18n';
import { errorNote, note, type Note } from '../i18n/errors';
import type { TypingKeysStartResponse } from '../api';
import { LocalResultView, UnsavedNotice } from '../components/UnsavedNotice';
import { flushPending } from '../queue/queueRuntime';
import { makeOfflinePlan } from '../offline/offlinePlan';
import type { LocalSummary } from '../queue/resultQueue';
import { KeysGame, type LocalMode } from './KeyBuilder';
import { KeysResultView, readShowStats, saveShowStats, type KeysReport } from './KeysResult';
import { pathLanguage } from '../seo/site';
import { TouchInput } from '../components/touchTyping';
import { readLastReport, saveLastReport } from '../components/lastReport';
import { RecommendationDialog } from '../components/TrainingDialog';
import { TYPING_PROFILES, type TrainingRecommendation } from '@typeguru/contracts';
import { firstLessonDone, PracticeLoading } from '../components/PracticeLoading';
import { readKeyboardView, TypingKeyboard } from '../components/TypingKeyboard';
import { lastKeys } from '../offline/lastKeys';
import { BookmarkHint, bookmarkHintDue, markBookmarkHintShown } from '../components/BookmarkHint';
import { inviteAfterLesson } from '../components/WorldInvite';
import { WorldGoalStrip, usePracticeGoal } from '../components/WorldGoalStrip';
import { goalViewer } from '../components/worldGoal';
import { CommunityStrip } from '../components/CommunityStrip';
import { followInterfaceLanguage, hasStartedTyping, setLayoutSwitching } from '../typingLanguageDefault';
import i18n from '../i18n';

type Screen =
    | { kind: 'overview' }
    | { kind: 'keys'; plan: TypingKeysStartResponse; offline?: boolean }
    | { kind: 'recommendation'; offer: TrainingRecommendation }
    | { kind: 'local'; summary: LocalSummary; mode: LocalMode };

/** the server cannot be reached (or is failing): the honest message offers practice that does not need it */
const serverDown = (e: unknown): boolean => e instanceof api.ApiRequestError && (e.status === 0 || e.status >= 500);

/** the visit began on the Russian home page (what a Russian search result opens) */
const arrivedInRussian = typeof window !== 'undefined' && pathLanguage(window.location.pathname) === 'ru';

/** somebody the server does not know yet starts on the Russian layout there; anybody it knows keeps their own */
async function offerRussianLayout(): Promise<void> {
    if (!arrivedInRussian) return;
    const me = await api.fetchMe();
    if (me.guest && !me.ownerTag) await api.saveSettings({ typingLanguage: 'ru', typingLanguageAuto: true });
}

/** a start already on its way: Enter pressed again meanwhile joins it instead of starting (and interrupting) another lesson */
let starting: Promise<TypingKeysStartResponse> | null = null;
function startLesson(
    setScreen: (s: Screen) => void,
    setError: (e: Note | null) => void,
    setDown: (d: boolean) => void,
    checkInitialLayout: boolean,
): Promise<boolean> {
    starting ??= (async () => {
        try {
            await flushPending().catch(() => undefined);
            if (checkInitialLayout) await offerRussianLayout().catch(() => undefined);
            return await api.startTypingKeys();
        } finally {
            starting = null;
        }
    })();
    return starting
        .then((plan) => {
            setScreen({ kind: 'keys', plan });
            setError(null);
            setDown(false);
            return true;
        })
        .catch((e: unknown) => {
            setError(errorNote(e));
            setDown(serverDown(e));
            return false;
        });
}

/**
 * When a guest is warned that the progress lives only in this browser (D137): after 5, 10, 15, 21, 28, 36 … lessons (the step grows by one
 * after 10), and from GUEST_RISK_DAILY_FROM lessons on also at the first lesson of every new day.
 */
const GUEST_RISK_DAILY_FROM = 15;
const RISK_DAY_KEY = 'tg_guest_risk_day';

function isGuestRiskLesson(lessons: number): boolean {
    let at = 5;
    let step = 5;
    while (at < lessons) {
        at += step;
        if (at > 10) step++;
    }
    return at === lessons;
}

function shouldWarnGuest(lessons: number, today = new Date().toDateString()): boolean {
    let last: string | null = null;
    try {
        last = localStorage.getItem(RISK_DAY_KEY);
    } catch {
        /* unavailable */
    }
    const newDay = lessons >= GUEST_RISK_DAILY_FROM && last !== today;
    if (!newDay && !isGuestRiskLesson(lessons)) return false;
    try {
        localStorage.setItem(RISK_DAY_KEY, today);
    } catch {
        /* unavailable */
    }
    return true;
}

/** Practice: the Key Builder start card, the lesson and its report. A guest practises without signing in; the server keeps the progress. */
export function Practice({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [screen, setScreen] = useState<Screen>({ kind: 'overview' });
    const [syncingLayout, setSyncingLayout] = useState(false);
    const [error, setError] = useState<Note | null>(null);
    const { t } = useTranslation();
    const gameFrame = useRef<HTMLDivElement>(null);
    const previousHeight = useRef(0);
    const loadingLayout = lastKeys()?.lang ?? (arrivedInRussian ? 'ru' : 'en');
    const keyboardView = readKeyboardView();
    useLayoutEffect(() => {
        const frame = gameFrame.current;
        if (!frame || typeof ResizeObserver === 'undefined') return;
        const content = frame.firstElementChild;
        if (!content) return;
        const oldHeight = previousHeight.current;
        const height = content.getBoundingClientRect().height;
        if (oldHeight && Math.abs(oldHeight - height) > 3 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const motion = frame.animate({ height: [`${oldHeight}px`, `${height}px`] }, { duration: 180, easing: 'ease-out' });
            const observer = new ResizeObserver(() => {
                if (Math.abs(content.getBoundingClientRect().height - height) > 3) motion.cancel();
            });
            observer.observe(content);
            motion.finished.catch(() => undefined).finally(() => observer.disconnect());
        }
        const observer = new ResizeObserver(() => {
            previousHeight.current = content.getBoundingClientRect().height;
        });
        previousHeight.current = height;
        observer.observe(content);
        return () => {
            observer.disconnect();
            frame.getAnimations().forEach((animation) => animation.cancel());
        };
    }, [screen, error]);
    // the last start failed because the server could not be reached: "Practise offline" is offered
    const [down, setDown] = useState(false);
    /** Ctrl+Left: the lesson starts again (the game is mounted anew with the same plan); counted per lesson, so the next one starts fresh */
    const [restart, setRestart] = useState<{ lessonId: string; count: number }>({ lessonId: '', count: 0 });
    const start = useCallback((checkInitialLayout = true) => startLesson(setScreen, setError, setDown, checkInitialLayout), []);
    const practiseOffline = useCallback(() => {
        makeOfflinePlan()
            .then((plan) => {
                setError(null);
                setScreen({ kind: 'keys', plan, offline: true });
            })
            .catch(() => setError(note('practice.offlineFailed')));
    }, []);
    const [showStats, setShowStats] = useState(readShowStats);
    const showStatsRef = useRef(showStats);
    const [lastReport, setLastReport] = useState<KeysReport | null>(() => readLastReport());
    // The lesson component remounts between plans. Keep only the last row for its visual transition.
    const [previousRow, setPreviousRow] = useState<Pick<TypingKeysStartResponse, 'keys' | 'lessonNumber' | 'lang' | 'ownerTag'>>();
    const [highlightReport, setHighlightReport] = useState(false);
    const [autoReport, setAutoReport] = useState(false);
    const [failedReport, setFailedReport] = useState(false);
    // the server says "remind" once, after a guest's 5th and 10th lesson; the notice stays until it is answered
    const [remind, setRemind] = useState<5 | 10 | null>(null);
    // a one-time hint to bookmark the site, after a few lessons; the sign-in reminders above come first
    const [bookmark, setBookmark] = useState(false);
    // a guest with a solid history is told plainly, at most once a day, that it lives only in this browser (D137)
    // the lessons, and the XP and level once they are read: what the guest would lose, in their own figures
    const [risk, setRisk] = useState<{ lessons: number; xp?: number; level?: number } | null>(null);
    const [goalOwner, setGoalOwner] = useState<string>();
    const showWorldStrips = !syncingLayout && (screen.kind === 'keys' || (screen.kind === 'overview' && (error || down)));
    const firstGuestTag = goalOwner === 'visitor' && screen.kind === 'keys' ? screen.plan.ownerTag : undefined;
    useEffect(() => {
        if (firstGuestTag) setGoalOwner(goalViewer({ guest: true, ownerTag: firstGuestTag }) ?? undefined);
    }, [firstGuestTag]);
    const worldGoal = usePracticeGoal(goalOwner === 'visitor' && (!showWorldStrips || firstGuestTag) ? undefined : goalOwner);
    const guest = useRef(false);
    useEffect(() => {
        let generation = 0;
        const load = () => {
            const revision = ++generation;
            setGoalOwner(undefined);
            void api
                .fetchMe()
                .then((m) => {
                    if (revision !== generation) return;
                    setGoalOwner(goalViewer(m) ?? undefined);
                    guest.current = m.guest;
                    if (!m.guest) setRisk(null);
                })
                .catch(() => undefined);
        };
        load();
        window.addEventListener('tg:auth', load);
        return () => { generation++; window.removeEventListener('tg:auth', load); };
    }, []);
    const reminder =
        risk != null ? (
            <div className="notice notice-warning small sign-in-reminder" role="status" data-testid="guest-risk">
                <span>
                    <i className="pi pi-exclamation-triangle" aria-hidden="true" /> {risk.xp != null && risk.level != null
                        ? t('practice.riskReminderXp', { count: risk.lessons, xp: risk.xp.toLocaleString(currentLocale()), level: risk.level })
                        : t('practice.riskReminder', { count: risk.lessons })}
                </span>{' '}
                <a
                    className="btn btn-primary"
                    href="/login"
                    onClick={(e) => {
                        e.preventDefault();
                        onNavigate('/login');
                    }}
                >
                    {t('common.logIn')}
                </a>{' '}
                <button type="button" className="btn" onClick={() => setRisk(null)}>
                    {t('practice.notNow')}
                </button>
            </div>
        ) : (
            remind && (
                <div className="notice notice-info small sign-in-reminder" role="status" data-testid="sign-in-reminder">
                    <span>{t('practice.reminder')}</span>{' '}
                    <a
                        className="btn btn-primary"
                        href="/login"
                        onClick={(e) => {
                            e.preventDefault();
                            onNavigate('/login');
                        }}
                    >
                        {t('common.logIn')}
                    </a>{' '}
                    <button type="button" className="btn" onClick={() => setRemind(null)}>
                        {t('practice.notNow')}
                    </button>
                </div>
            )
        );
    const changeShowStats = useCallback((on: boolean) => {
        showStatsRef.current = on;
        saveShowStats(on);
        setShowStats(on);
    }, []);

    useEffect(() => {
        void start();
    }, [start]);
    useEffect(() => {
        let cancelled = false;
        let serial = Promise.resolve();
        let pending = 0;
        const update = (code: string) => {
            if (hasStartedTyping() || !['en', 'ru', 'es'].includes(code)) return;
            pending++;
            setLayoutSwitching(true);
            setSyncingLayout(true);
            serial = serial.then(async () => {
                if (starting) await starting.catch(() => undefined);
                if (!cancelled && await followInterfaceLanguage(code) && !cancelled && !(await start(false))) setScreen({ kind: 'overview' });
            }).catch((e: unknown) => {
                if (!cancelled) { setError(errorNote(e)); setDown(serverDown(e)); setScreen({ kind: 'overview' }); }
            }).finally(() => {
                pending--;
                if (!cancelled && pending === 0) { setLayoutSwitching(false); setSyncingLayout(false); }
            });
        };
        const onLanguage = (event: Event) => update((event as CustomEvent<string>).detail);
        window.addEventListener('tg:interface-language', onLanguage);
        update(i18n.language);
        return () => { cancelled = true; setLayoutSwitching(false); window.removeEventListener('tg:interface-language', onLanguage); };
    }, [start]);
    const toOverview = useCallback(() => {
        setScreen({ kind: 'overview' });
    }, []);
    const nextAfterResult = () => {
        setAutoReport(showStatsRef.current);
        void start(false).then((ok) => {
            if (!ok) {
                toOverview();
                if (showStatsRef.current) setFailedReport(true);
            }
        });
    };
    useEffect(() => {
        if (!failedReport) return;
        const close = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setFailedReport(false);
            }
        };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [failedReport]);

    if (screen.kind === 'local') {
        const offline = screen.mode === 'offline';
        return (
            <LocalResultView
                summary={screen.summary}
                mode={screen.mode}
                onDone={() => {
                    toOverview();
                    void start();
                }}
                onNext={() =>
                    offline
                        ? practiseOffline()
                        : void start().then((ok) => {
                              if (!ok) toOverview();
                          })
                }
            />
        );
    }

    return (
        <section className="typing-page" aria-label={t('nav.practice')}>
            <TouchInput label={t('game.textLabel')} />
            {(screen.kind === 'overview' || screen.kind === 'keys') && reminder}
            {(screen.kind === 'overview' || screen.kind === 'keys') && !reminder && bookmark && <BookmarkHint onClose={() => setBookmark(false)} />}
            {screen.kind === 'recommendation' && (
                <RecommendationDialog
                    offer={screen.offer}
                    continuePractice={() => {
                        toOverview();
                        nextAfterResult();
                    }}
                    customize={() => onNavigate('/settings')}
                />
            )}
            {screen.kind === 'overview' && (
                <>
                    {failedReport && lastReport && (
                        <div className="keys-report-backdrop" role="dialog" aria-modal="true" aria-label={t('practice.reportLabel')}>
                            <KeysResultView
                                {...lastReport}
                                onNext={null}
                                onDone={() => setFailedReport(false)}
                                showStats={showStats}
                                onShowStats={changeShowStats}
                            />
                        </div>
                    )}
                    <UnsavedNotice />
                    {error && (
                        <p role="alert" className="notice notice-warning small">
                            {error.text()}{' '}
                            <button type="button" className="btn" onClick={() => void start()}>
                                {t('common.tryAgain')}
                            </button>
                        </p>
                    )}
                </>
            )}
            <div className="practice-frame" ref={gameFrame}>
                {(syncingLayout || (screen.kind === 'overview' && !error)) && (
                    <PracticeLoading
                        keyCount={TYPING_PROFILES[loadingLayout].alphabet.length}
                        bar={(lastKeys()?.lessonNumber ?? 1) > 1}
                        nextLetter={!lastKeys()?.keys.every((k) => k.included)}
                        intro={(lastKeys()?.lessonNumber ?? 1) <= 1 && !firstLessonDone() && lastReport === null}
                        keyboard={keyboardView !== 'none' ? <TypingKeyboard next={null} lang={loadingLayout} geometry={keyboardView} /> : null}
                        labels={{
                            practice: { preparing: t('practice.preparing') },
                            game: {
                                focusLabel: t('game.focusLabel'),
                                firstLessonHint: t('game.firstLessonHint'),
                                avgSpeed: t('game.avgSpeed'),
                                errorRate: t('game.errorRate'),
                                nextLetter: t('game.nextLetter'),
                                lastReport: t('game.lastReport'),
                                tapToType: t('game.tapToType'),
                            },
                            report: { autoOpen: t('report.autoOpen') },
                        }}
                    />
                )}
                {screen.kind === 'overview' && down && (
                    <p className="notice notice-info small">
                        {t('practice.serverDown')}{' '}
                        <button type="button" className="btn" onClick={practiseOffline}>
                            {t('practice.practiseOffline')}
                        </button>{' '}
                        {t('practice.offlineNote')}
                    </p>
                )}
                {screen.kind === 'keys' && (
                    <div style={{ display: syncingLayout ? 'none' : 'contents' }}>
                        <KeysGame
                            key={`${screen.plan.lessonId}-${restart.lessonId === screen.plan.lessonId ? restart.count : 0}`}
                            plan={screen.plan}
                            previousKeys={previousRow && previousRow.lessonNumber + 1 === screen.plan.lessonNumber &&
                                previousRow.lang === screen.plan.lang && previousRow.ownerTag === screen.plan.ownerTag ? previousRow.keys : undefined}
                            active={!syncingLayout}
                            offline={screen.offline}
                            onLocal={(summary, mode) => setScreen({ kind: 'local', summary, mode })}
                            showStats={showStats}
                            onShowStats={changeShowStats}
                            lastReport={lastReport}
                            highlightReport={highlightReport && !showStats}
                            onReportOpened={() => setHighlightReport(false)}
                            autoReport={autoReport && restart.lessonId !== screen.plan.lessonId}
                            onRestart={() => {
                                const lessonId = screen.plan.lessonId;
                                setRestart((r) => ({ lessonId, count: (r.lessonId === lessonId ? r.count : 0) + 1 }));
                            }}
                            onNewText={screen.offline ? undefined : () => void start(false)}
                            onExit={() => {
                                setError(note('practice.saveFailed'));
                                toOverview();
                            }}
                            onResult={(report) => {
                                const { keys, lessonNumber, lang, ownerTag } = screen.plan;
                                setPreviousRow({ keys, lessonNumber, lang, ownerTag });
                                const { recommendation, ...result } = report.result;
                                report = { ...report, result };
                                setLastReport(report);
                                saveLastReport(report);
                                void inviteAfterLesson(result.highlights?.charsTotal, worldGoal.refresh());
                                if (result.lessonNumber === 1 && !showStatsRef.current) setHighlightReport(true);
                                // the plain warning about losing a guest's progress takes the place of the softer 5th/10th-lesson reminder
                                if (guest.current && shouldWarnGuest(result.lessonNumber)) {
                                    const lessons = result.lessonNumber;
                                    setRisk({ lessons });
                                    // the totals after this lesson; the plain text stays when they cannot be read
                                    api.fetchMe()
                                        .then((m) => setRisk((r) => (r && r.lessons === lessons && m.guest ? { lessons, xp: m.xp.total, level: m.xp.level } : r)))
                                        .catch(() => undefined);
                                }
                                else if (result.remind) setRemind(result.remind);
                                else if (bookmarkHintDue(result.lessonNumber)) {
                                    markBookmarkHintShown();
                                    setBookmark(true);
                                }
                                if (recommendation) setScreen({ kind: 'recommendation', offer: recommendation });
                                else nextAfterResult();
                            }}
                        />
                    </div>
                )}
            </div>
            {/* D168: the shared monument, under the keyboard */}
            {/* only once the keyboard stands (or the start failed): while it loads the strip would sit at the top and jump down when the keyboard appears */}
            {showWorldStrips && <>
                <CommunityStrip onNavigate={onNavigate} />
                <WorldGoalStrip model={worldGoal} onNavigate={onNavigate} />
            </>}
        </section>
    );
}
