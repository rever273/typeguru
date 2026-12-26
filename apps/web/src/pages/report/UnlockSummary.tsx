/** What the next letter waits for, in two tasks: the speed of the keys and the accuracy. */
import { capital } from '../../components/letterCase';
import { useTranslation } from 'react-i18next';
import { currentLocale } from '../../i18n';
import type { TypingKeysResult } from '../../api';
import { fmtSpeed, type SpeedUnit } from '../../components/KeyMeters';
import { exceedsErrorLimit, pct } from './lessonFigures';

export function UnlockSummary({ next, unit }: { next: TypingKeysResult['nextKey']; unit: SpeedUnit }) {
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
                    {t('report.nextKey')} <span className="keys-letter">{capital(next.letter)}</span>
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
                                    <span className="keys-task-key">{capital(k.letter)}</span>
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
                                            <span className="keys-task-key">{capital(k.letter)}</span>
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
