/** The report after a Key Builder lesson: the lesson's figures, the unlock summary, the next-key panel with its per-key charts. */
import { capital } from '../components/letterCase';
import { minKeyLessons } from '@typeguru/core';
import { useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { fmtDuration } from '../format';
import { LessonTimeline } from '../components/LessonTimeline';
import { fmtSpeed, useSpeedUnit } from '../components/KeyMeters';
import { SpeedUnitSwitch } from '../components/SpeedUnitSwitch';
import { useEnterContinue } from '../components/hotkeys';
import { pct, type KeysReport } from './report/lessonFigures';
import { NextKeyPanel } from './report/NextKeyPanel';
import { UnlockSummary } from './report/UnlockSummary';
import { LetterMonuments } from '../components/LetterMonument';

export type { KeysReport } from './report/lessonFigures';

export function Stat({ label, value, tip }: { label: string; value: string; tip: string }) {
    return (
        <div className="stat typing-stat" tabIndex={0} role="group" aria-label={`${label}: ${value}. ${tip.replace(/\n/g, ' ')}`} data-tip={tip}>
            <span className="stat-num">{value}</span>
            <span className="stat-label">{label}</span>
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
                    <LetterMonuments letters={result.newKeys} size={88} /> {t('lessonReport.unlocked', { keys: result.newKeys.map((k) => capital(k)).join(', ') })}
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
                    {focus && <p>{t('lessonReport.focus', { key: capital(focus) })}</p>}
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
