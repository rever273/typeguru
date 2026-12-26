/** The table of the open keys in the report; a click on a key opens the chart of its presses. */
import { capital } from '../../components/letterCase';
import { isKeyTiming, keyTimingCpm } from '@typeguru/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TypingKeysResult } from '../../api';
import { Chart } from '../../components/Chart';
import { ErrorMeter, SpeedMeter, fmtSpeed, type SpeedUnit } from '../../components/KeyMeters';
import { exceedsErrorLimit, pct, type KeyPress, type KeyPresses } from './lessonFigures';

/** one key in one lesson: the speed of each press (line), its running average (thick line) and the wrong presses (red bars) */
function KeyPressChart({ letter, presses, targetCpm, unit }: { letter: string; presses: KeyPress[]; targetCpm: number; unit: SpeedUnit }) {
    const { t } = useTranslation();
    const upper = capital(letter);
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

/** what the next letter waits for: each open key's speed and accuracy against the stage, this lesson's numbers and an outlook */
export function NextKeyPanel({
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
                                            aria-label={t('lessonReport.inspectKey', { key: capital(k.letter) })}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setOpenKey(openKey === k.letter ? null : k.letter);
                                            }}
                                        >
                                            {capital(k.letter)}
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
