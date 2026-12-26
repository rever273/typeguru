/** The report of a finished test. */
import { capital } from "../../components/letterCase";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { TEST_TOP_MIN_ACCURACY } from "@typeguru/contracts";
import { isKeyTiming, keyTimingCpm } from "@typeguru/core";
import { currentLocale } from "../../i18n";
import { fmtDuration } from "../../format";
import { LessonTimeline } from "../../components/LessonTimeline";
import { useEnterContinue } from "../../components/hotkeys";
import { fmtSpeed, useSpeedUnit } from "../../components/KeyMeters";
import { SpeedUnitSwitch } from "../../components/SpeedUnitSwitch";
import type { TestRun } from "../KeyBuilder";
import { useBookName } from "../../components/TestChoice";
import { Stat } from "../KeysResult";
import { Chart } from "../../components/Chart";
import { speedValue } from "../../components/statsSpeed";

/** the peak speed: the fastest run of PEAK_CHARS characters in a row without a pause, characters per minute */
const PEAK_CHARS = 20;
function peakCpm(timeline: ReadonlyArray<{ ms: number | null }>): number | null {
  let best: number | null = null;
  let sum = 0;
  let run: number[] = [];
  for (const p of timeline) {
    if (p.ms == null) { run = []; sum = 0; continue; }
    run.push(p.ms);
    sum += p.ms;
    if (run.length > PEAK_CHARS) sum -= run.shift()!;
    if (run.length === PEAK_CHARS && sum > 0) best = Math.max(best ?? 0, (PEAK_CHARS * 60000) / sum);
  }
  return best;
}

/**
 * The report of one test: its figures, its timeline and its keys; nothing from earlier lessons or tests.
 * `onNext` null = the last report looked at during the next test: only Close.
 */
export function TestReport({ run, onNext, onDone }: { run: TestRun; onNext: (() => void) | null; onDone: () => void }) {
  const { t } = useTranslation();
  const bookName = useBookName();
  useEnterContinue(onNext);
  // the report is read from its top: its main button, at the foot, takes the focus without pulling the page down to it
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    if (!main.current?.closest(".keys-report-backdrop")) window.scrollTo(0, 0);
  }, []);
  const [unit] = useSpeedUnit();
  const r = run.result;
  const text = run.tokens.map((token) => token.text).join(" ");
  // per letter of this test, in the order of the alphabet: the fastest and the mean timed press, the right and the wrong presses
  const keys = Object.entries(run.presses)
    .map(([letter, presses]) => {
      const timed = presses.filter((p) => !p.miss && p.ms != null && isKeyTiming(p.ms)).map((p) => p.ms!);
      const mean = timed.length > 0 ? timed.reduce((a, ms) => a + ms, 0) / timed.length : null;
      return {
        letter,
        best: timed.length > 0 ? keyTimingCpm(Math.min(...timed)) : null,
        mean: mean == null ? null : keyTimingCpm(mean),
        hits: presses.filter((p) => !p.miss).length,
        misses: presses.filter((p) => p.miss).length,
      };
    })
    .sort((a, b) => a.letter.localeCompare(b.letter, currentLocale()));
  const speed = (cpm: number) => fmtSpeed(cpm, unit, false);
  // as the server counts them: a test below this accuracy, or faster than a person types, is no personal best
  const counts = r.accuracy * 100 >= TEST_TOP_MIN_ACCURACY;
  const best = run.bestWpm ?? null;
  const record = counts && r.plausible && (best === null || r.wpm > best);
  const peak = peakCpm(run.timeline ?? []);
  // two rows filled column by column: speed over peak, accuracy over errors, time over words, characters over streak
  const stats = [
    { label: unit.toUpperCase(), value: unit === "wpm" ? String(Math.round(r.wpm)) : String(r.cpm), tip: t(unit === "wpm" ? "test.tipWpm" : "test.tipCpm") },
    { label: t("test.peak", { unit: unit.toUpperCase() }), value: peak == null ? "—" : speed(peak), tip: t("test.peakTip", { chars: PEAK_CHARS }) },
    { label: t("common.accuracy"), value: `${Math.round(r.accuracy * 1000) / 10}%`, tip: t("report.tips.accuracy") },
    { label: t("common.errors"), value: String(r.errors), tip: t("report.tips.errors") },
    { label: t("common.time"), value: fmtDuration(r.activeMs), tip: t("test.tipTime") },
    { label: t("test.words"), value: String(run.tokens.length), tip: t("test.wordsTip") },
    { label: t("test.chars"), value: (r.charsTyped - r.errors).toLocaleString(currentLocale()), tip: t("test.charsTip") },
    { label: t("test.streak"), value: String(r.bestCharStreak ?? "—"), tip: t("stats.streakTitle") },
  ];
  return (
    <div className="card typing-result keys-result-card" data-testid="test-report">
      <button type="button" className="keys-report-x" onClick={onNext ?? onDone} aria-label={t("report.close")} title={t("report.closeTitle")}>
        <i className="pi pi-times" aria-hidden="true" />
      </button>
      <div className="keys-report-heading test-report-heading">
        <div>
          <h2>{t("test.reportTitle")}</h2>
          <p className="muted">{t("test.reportNote")}</p>
          {run.source && <p className="test-source" data-testid="test-source"><i className="pi pi-book" aria-hidden="true" /> {bookName(run.source)}</p>}
          {run.bestWpm !== undefined && (
            <p className={record ? "test-record" : "muted"} data-testid="test-record">
              {record
                ? best === null ? t("test.firstBest") : t("test.newBest", { gain: fmtSpeed((r.wpm - best) * 5, unit) })
                : <>{t("test.best")} {best === null ? "—" : fmtSpeed(best * 5, unit)}{!counts && ` · ${t("test.lowAccuracy", { accuracy: TEST_TOP_MIN_ACCURACY })}`}</>}
            </p>
          )}
        </div>
        <SpeedUnitSwitch variant="segmented" className="test-unit-switch" />
      </div>
      <div className="stat-grid-2 test-stats">{stats.map((st) => <Stat key={st.label} label={st.label} value={st.value} tip={st.tip} />)}</div>
      <LessonTimeline positions={run.timeline} text={text} unit={unit} />
      <div>
        <h4 className="chart-title">{t("test.speedChart")}</h4>
        <Chart
          ariaLabel={t("test.speedChart")}
          bars={{ color: "var(--tone-blue)", format: (v) => `${Math.round(v)} ${unit.toUpperCase()}` }}
          bars2={{ color: "var(--tone-gold)", format: (v) => `${Math.round(v)} ${unit.toUpperCase()}` }}
          line2={{ color: "var(--tone-silver)", format: (v) => `${Math.round(v)} ${unit.toUpperCase()}`, behind: true }}
          labelWidth={18}
          points={keys.map((k) => ({
            key: k.letter,
            label: capital(k.letter),
            bar: k.best == null ? null : speedValue(k.best, unit),
            bar2: k.mean == null ? null : speedValue(k.mean, unit),
            line2: speedValue(r.cpm, unit),
            tip: [capital(k.letter), t("test.tipBest", { value: k.best == null ? "—" : fmtSpeed(k.best, unit) }), t("test.tipMean", { value: k.mean == null ? "—" : fmtSpeed(k.mean, unit) }), t("test.tipOverall", { value: fmtSpeed(r.cpm, unit) })],
          }))}
          legend={t("test.speedLegend")}
        />
      </div>
      <div>
        <h4 className="chart-title">{t("test.accChart")}</h4>
        <Chart
          ariaLabel={t("test.accChart")}
          bars={{ color: "var(--tone-mint)", format: (v) => String(Math.round(v)) }}
          bars2={{ color: "var(--tone-red)", format: (v) => String(Math.round(v)) }}
          line={{ color: "var(--tone-lavender)", format: (v) => `${Math.round(v)}%`, max: 100 }}
          labelWidth={18}
          points={keys.map((k) => ({
            key: k.letter,
            label: capital(k.letter),
            bar: k.hits,
            bar2: k.misses,
            line: k.hits + k.misses > 0 ? Math.round((k.hits / (k.hits + k.misses)) * 1000) / 10 : null,
            tip: [capital(k.letter), t("test.tipPresses", { value: k.hits }), t("test.tipWrong", { value: k.misses, percent: k.hits + k.misses > 0 ? Math.round((k.misses / (k.hits + k.misses)) * 1000) / 10 : 0 })],
          }))}
          legend={t("test.accLegend")}
        />
      </div>
      <div className="actions">
        {onNext ? (
          <>
            <button className="btn btn-primary" onClick={onNext} data-testid="test-next" ref={main}>{t("test.again")}</button>
            <button className="btn" onClick={onDone}>{t("test.toPractice")}</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onDone} ref={main}>{t("report.close")}</button>
        )}
      </div>
    </div>
  );
}
