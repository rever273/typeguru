/** The report after a Key Builder lesson: the lesson's figures, the unlock summary, the next-key panel with its per-key charts. */
import { isKeyTiming, keyTimingCpm, lessonsToNextKey, minKeyLessons } from '@typeguru/core';
import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { fmtDuration } from '../format';
import { currentLocale } from '../i18n';
import type { TypingKeysResult, TypingKeysStartResponse, TypingKeyToken } from '../api';
import { Chart } from '../components/Chart';
import { LessonTimeline, type LessonPosition } from '../components/LessonTimeline';
import { ErrorMeter, SpeedMeter, fmtSpeed, useSpeedUnit, type SpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';
import { useEnterContinue } from '../components/hotkeys';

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

export const pct = (v: number): string => `${Math.round(v * 1000) / 10}%`;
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
function KeyPressChart({ letter, presses, targetCpm, unit }: { letter: string; presses: KeyPress[]; targetCpm: number; unit: SpeedUnit }) {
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
