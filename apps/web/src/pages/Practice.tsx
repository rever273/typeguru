import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { errorNote, note, type Note } from '../i18n/errors';
import type { TypingKeysStartResponse } from '../api';
import { LocalResultView, UnsavedNotice } from '../components/UnsavedNotice';
import { makeOfflinePlan } from '../offline/offlinePlan';
import type { LocalSummary } from '../queue/resultQueue';
import { KeysGame, type LocalMode } from './KeyBuilder';
import { KeysResultView, readShowStats, saveShowStats, type KeysReport } from './KeysResult';
import { pathLanguage } from '../seo/site';
import { TouchInput } from '../components/touchTyping';
import { readLastReport, saveLastReport } from '../components/lastReport';
import { keyHeatOf, useKeyboardHeat } from '../components/keyboardHeat';
import { useOutsideClose } from '../components/outside';
import { RecommendationDialog } from '../components/TrainingDialog';
import { TYPING_PROFILES, type TrainingRecommendation } from '@typeguru/contracts';
import { firstLessonDone, PracticeLoading } from '../components/PracticeLoading';
import { readKeyboardView, TypingKeyboard } from '../components/TypingKeyboard';
import { lastKeys } from '../offline/lastKeys';
import { BookmarkHint, bookmarkHintDue, markBookmarkHintShown } from '../components/BookmarkHint';
import { inviteAfterLesson } from '../components/WorldInvite';
import { WorldGoalStrip, usePracticeGoal } from '../components/WorldGoalStrip';
import { goalViewer } from '../components/worldGoal';
import { askCommunityAhead, dropCommunityAhead } from '../components/communityAhead';
import { CommunityStrip } from '../components/CommunityStrip';
import { GameBanner } from '../components/GameBanner';
import { followInterfaceLanguage, typingLanguageOf, hasStartedTyping, setLayoutSwitching } from '../typingLanguageDefault';
import i18n from '../i18n';
import { shouldWarnGuest } from './practice/guestRisk';
import { SignInReminder, type GuestRisk } from './practice/SignInReminder';
import { usePracticeFrame } from './practice/usePracticeFrame';
import { lessonOnItsWay, requestLesson } from './practice/requestLesson';

type Screen =
    | { kind: 'overview' }
    | { kind: 'keys'; plan: TypingKeysStartResponse; offline?: boolean }
    | { kind: 'recommendation'; offer: TrainingRecommendation }
    | { kind: 'local'; summary: LocalSummary; mode: LocalMode };

/** the server cannot be reached (or is failing): the honest message offers practice that does not need it */
const serverDown = (e: unknown): boolean => e instanceof api.ApiRequestError && (e.status === 0 || e.status >= 500);

/** the typing language of the home page the visit began on (/ru/, /de/: what a search result opens); null on the English one */
const arrivedIn = typeof window === 'undefined' ? null : typingLanguageOf(pathLanguage(window.location.pathname));

/** somebody the server does not know yet starts in that language there; anybody it knows keeps their own */
async function offerPageLanguage(): Promise<void> {
    if (!arrivedIn) return;
    const me = await api.fetchMe();
    if (me.guest && !me.ownerTag) await api.saveSettings({ typingLanguage: arrivedIn, typingLanguageAuto: true });
}

function startLesson(
    setScreen: (s: Screen) => void,
    setError: (e: Note | null) => void,
    setDown: (d: boolean) => void,
    checkInitialLayout: boolean,
): Promise<boolean> {
    return requestLesson(checkInitialLayout ? offerPageLanguage : undefined)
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

/** Practice, started again when somebody else is here (a log-out from the header): the lesson and the report on screen are not theirs */
export function Practice(props: { onNavigate: (path: string) => void }) {
    const [person, setPerson] = useState(0);
    useEffect(() => {
        const onAuth = (e: Event) => { if ((e as CustomEvent<{ other: boolean }>).detail.other) setPerson((n) => n + 1); };
        window.addEventListener('tg:auth', onAuth);
        return () => window.removeEventListener('tg:auth', onAuth);
    }, []);
    return <PracticePage key={person} {...props} />;
}

/** Practice: the Key Builder start card, the lesson and its report. A guest practises without signing in; the server keeps the progress. */
function PracticePage({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [screen, setScreen] = useState<Screen>({ kind: 'overview' });
    const [syncingLayout, setSyncingLayout] = useState(false);
    const [error, setError] = useState<Note | null>(null);
    const { t } = useTranslation();
    const gameFrame = usePracticeFrame(screen, error);
    const loadingLayout = lastKeys()?.lang ?? arrivedIn ?? 'en';
    const keyboardView = readKeyboardView();
    const heatOn = useKeyboardHeat();
    // the keyboard of the loading page as the lesson will draw it, so its colours do not blink between two lessons
    const loadingHeat = () => { const last = lastKeys(); return last && keyHeatOf(last, loadingLayout); };
    // the last start failed because the server could not be reached: "Practise offline" is offered
    const [down, setDown] = useState(false);
    /** Ctrl+Left: the lesson starts again (the game is mounted anew with the same plan); counted per lesson, so the next one starts fresh */
    const [restart, setRestart] = useState<{ lessonId: string; count: number }>({ lessonId: '', count: 0 });
    // every start drops the wish to open the last report by itself; only the one after a finished lesson sets it again
    const start = useCallback((checkInitialLayout = true) => {
        setAutoReport(false);
        return startLesson(setScreen, setError, setDown, checkInitialLayout);
    }, []);
    const practiseOffline = useCallback(() => {
        makeOfflinePlan(arrivedIn)
            .then((plan) => {
                setError(null);
                setAutoReport(false);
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
    const outside = useOutsideClose(() => setFailedReport(false));
    // the server says "remind" once, after a guest's 5th and 10th lesson; the notice stays until it is answered
    const [remind, setRemind] = useState<5 | 10 | null>(null);
    // a one-time hint to bookmark the site, after a few lessons; the sign-in reminders above come first
    const [bookmark, setBookmark] = useState(false);
    // a guest with a solid history is told plainly, at most once a day, that it lives only in this browser (D137)
    const [risk, setRisk] = useState<GuestRisk | null>(null);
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
    const reminding = risk != null || remind != null;
    const changeShowStats = useCallback((on: boolean) => {
        showStatsRef.current = on;
        saveShowStats(on);
        setShowStats(on);
    }, []);

    // before the lesson is asked for: the strip under the keyboard then has its figures as soon as the keyboard stands
    useEffect(() => {
        askCommunityAhead();
        return dropCommunityAhead;
    }, []);
    useEffect(() => {
        void start();
    }, [start]);
    useEffect(() => {
        let cancelled = false;
        let serial = Promise.resolve();
        let pending = 0;
        const update = (code: string) => {
            if (hasStartedTyping() || !typingLanguageOf(code)) return;
            pending++;
            setLayoutSwitching(true);
            setSyncingLayout(true);
            serial = serial.then(async () => {
                const plan = await lessonOnItsWay()?.catch(() => undefined);
                // the lesson that has just come is in this language already: nothing to ask the server about, nothing to wait for
                if (plan?.lang === typingLanguageOf(code)) return;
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
    // the lesson on a mounted page: a late answer about another one must not move the page on
    const shownLesson = useRef<string | null>(null);
    useLayoutEffect(() => {
        shownLesson.current = screen.kind === 'keys' ? screen.plan.lessonId : null;
        return () => { shownLesson.current = null; };
    });
    const toOverview = useCallback(() => {
        setScreen({ kind: 'overview' });
    }, []);
    const nextAfterResult = () => {
        const next = start(false);
        setAutoReport(showStatsRef.current);
        void next.then((ok) => {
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
            {(screen.kind === 'overview' || screen.kind === 'keys') && reminding && (
                <SignInReminder risk={risk} onNavigate={onNavigate} onClose={() => (risk != null ? setRisk(null) : setRemind(null))} />
            )}
            {(screen.kind === 'overview' || screen.kind === 'keys') && !reminding && bookmark && <BookmarkHint onClose={() => setBookmark(false)} />}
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
                        <div className="keys-report-backdrop" {...outside} role="dialog" aria-modal="true" aria-label={t('practice.reportLabel')}>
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
                        keyboard={keyboardView !== 'none' ? <TypingKeyboard next={null} lang={loadingLayout} geometry={keyboardView} heat={heatOn ? loadingHeat() : null} heatSwitch={loadingHeat() !== null} /> : null}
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
                            onLocal={(summary, mode) => {
                                // kept for later already; a lesson started meanwhile stays
                                if (shownLesson.current === screen.plan.lessonId) setScreen({ kind: 'local', summary, mode });
                            }}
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
                                if (shownLesson.current !== screen.plan.lessonId) return;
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
                                // D265: the first lesson has its own report, so the invitation waits for the next one
                                const goalState = worldGoal.refresh();
                                if (shownLesson.current !== screen.plan.lessonId) return;
                                if (result.lessonNumber !== 1) void inviteAfterLesson(result.highlights?.charsTotal, goalState);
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
                <CommunityStrip lessonId={screen.kind === 'keys' ? screen.plan.lessonId : undefined} goalTag={goalOwner} onNavigate={onNavigate} />
                <WorldGoalStrip model={worldGoal} onNavigate={onNavigate} />
                <GameBanner />
            </>}
        </section>
    );
}
