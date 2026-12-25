/** The tiles over the text of a test: time, speed against the personal best, accuracy and the last report. */
import { TEST_TOP_MIN_ACCURACY } from '@typeguru/contracts';
import { useTranslation } from 'react-i18next';
import { BestMeter, fmtSpeed, type SpeedUnit } from '../../components/KeyMeters';
import { SpeedUnitSwitch } from '../../components/SpeedUnitSwitch';
import { TestClock } from '../../components/TestClock';
import { pct } from '../report/lessonFigures';
import { liveFigures, type Engine } from './typingEngine';

export function TestTiles({
    engine: e,
    unit,
    testTime,
    testBestCpm,
    hasReport,
    finishing,
    onOpenReport,
}: {
    engine: Engine;
    unit: SpeedUnit;
    /** the test's time so far, ms */
    testTime: () => number;
    /** the personal best, characters per minute */
    testBestCpm: number | null;
    hasReport: boolean;
    finishing: boolean;
    onOpenReport: () => void;
}) {
    const { t } = useTranslation();
    const { correct, cpm } = liveFigures(e);
    const sp = (v: number) => fmtSpeed(v, unit);
    return (
        <div className="kbar-grid kbar-grid-test">
            <div className="kbar-tile" data-tip={t('test.tipTime')} aria-description={t('test.tipTime')} data-testid="kbar-test-time">
                <span className="kbar-label">{t('common.time')}</span>
                <TestClock read={testTime} />
            </div>
            <div className="kbar-tile kbar-speed" data-testid="kbar-test-speed">
                <span className="kbar-label">
                    {t('test.speed')}
                    <SpeedUnitSwitch variant="bar" />
                </span>
                <span className={`kbar-value${testBestCpm !== null && cpm !== null && cpm > testBestCpm ? ' ok' : ''}`}>
                    {cpm === null ? '—' : sp(cpm)}
                </span>
                {/* also before the first best, empty: the tiles keep their height when the text is switched */}
                <BestMeter cpm={cpm ?? 0} bestCpm={testBestCpm} unit={unit} label={t('test.speed')} />
                <div className="kbar-foot" title={t('test.bestTip', { accuracy: TEST_TOP_MIN_ACCURACY })} data-testid="kbar-test-best">
                    <span className="kbar-sub kbar-now">
                        {t('test.best')} <b>{testBestCpm === null ? '—' : sp(testBestCpm)}</b>
                        {testBestCpm !== null && <i className="kmeter-key goal" />}
                    </span>
                </div>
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
                    onClick={onOpenReport}
                    disabled={!hasReport || finishing}
                    title={hasReport ? t('test.lastReportTitle') : t('test.noReportTitle')}
                    data-testid="test-last-report"
                >
                    <i className="pi pi-chart-bar" aria-hidden="true" />
                    <span className="kbar-label">{t('game.lastReport')}</span>
                </button>
            </div>
        </div>
    );
}
