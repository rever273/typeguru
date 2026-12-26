/** The tiles over the text of a lesson: the focus and next letter, the average speed, the error rate and the last report. */
import { letterClass } from '../../components/letterCase';
import { minKeyLessons } from '@typeguru/core';
import { Trans, useTranslation } from 'react-i18next';
import type { TypingKeysStartResponse } from '../../api';
import { focusReason } from '../../components/focusReason';
import { ErrorMeter, SpeedMeter, fmtSpeed, type SpeedUnit } from '../../components/KeyMeters';
import { NextLetterBar } from '../../components/NextLetterBar';
import { SpeedUnitSwitch } from '../../components/SpeedUnitSwitch';
import { ShowStatsToggle } from '../KeysResult';
import { barStats, pct, type KeysReport } from '../report/lessonFigures';
import { liveFigures, type Engine } from './typingEngine';

export function PracticeTiles({
    plan,
    engine: e,
    unit,
    minAccuracy,
    lastReport,
    highlightReport,
    finishing,
    onOpenReport,
    showStats,
    onShowStats,
}: {
    plan: TypingKeysStartResponse;
    engine: Engine;
    unit: SpeedUnit;
    /** the accuracy limit from Settings, until a report says it */
    minAccuracy: number;
    lastReport: KeysReport | null;
    highlightReport: boolean;
    finishing: boolean;
    onOpenReport: () => void;
    showStats: boolean;
    onShowStats: (on: boolean) => void;
}) {
    const { t } = useTranslation();
    const { cpm } = liveFigures(e);
    const focusKey = plan.keys.find((k) => k.focused);
    const focused = focusKey?.letter ?? null;
    const sp = (v: number) => fmtSpeed(v, unit);
    const bar = barStats(plan, lastReport?.result ?? null, minAccuracy);
    const openKeys = plan.keys.filter((k) => k.included);
    const why = focusReason(focusKey, plan.targetCpm, bar.limit, minKeyLessons(openKeys.length), focusKey ? plan.keys.indexOf(focusKey) : -1);
    // with every letter open there is no next letter: its tile goes, and the focus tile takes its height and says how many letters have reached the goal speed
    const atGoal =
        bar.nextLetter == null && openKeys.every((k) => k.speedReady !== undefined)
            ? { ready: openKeys.filter((k) => k.speedReady).length, total: openKeys.length }
            : null;
    const focusTip = atGoal ? `${t('game.focusTitle')} ${t('game.goalTitle')}` : t('game.focusTitle');
    return (
        <div className="kbar-grid">
            <div className="kbar-letters">
                <div
                    className={`kbar-tile kbar-letter ${bar.nextLetter != null ? 'kbar-mini' : 'kbar-whole'}`}
                    data-tip={focusTip}
                    aria-description={focusTip}
                    data-testid="kbar-focus"
                >
                    <span className="kbar-label">{t('game.focusLabel')}</span>
                    <b className={`kbar-big${letterClass(focused)}`}>{focused ?? '—'}</b>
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
                        <b className={`kbar-big${letterClass(bar.nextLetter)}`}>{bar.nextLetter}</b>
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
                    onClick={onOpenReport}
                    disabled={!lastReport || finishing}
                    title={lastReport ? t('game.lastReportTitle') : t('game.noReportTitle')}
                    data-testid="keys-last-report"
                >
                    <i className="pi pi-chart-bar" aria-hidden="true" />
                    <span className="kbar-label">{t('game.lastReport')}</span>
                </button>
                <ShowStatsToggle checked={showStats} onChange={onShowStats} label={t('report.autoOpen')} />
            </div>
        </div>
    );
}
