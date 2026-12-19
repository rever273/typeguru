import { useEffect, useMemo, useRef, useState } from "react";
import { typingKeyboardRows } from "../components/TypingKeyboard";
import type { StatsDays, TypingKeyboardAnalytics, TypingLanguage } from "@typeguru/contracts";
import { Trans, useTranslation } from "react-i18next";
import { currentLocale } from "../i18n";
import { fmtDay } from "../format";
import { Chart } from "../components/Chart";
import { fmtSpeed, type SpeedUnit } from "../components/KeyMeters";
import { speedValue } from "../components/statsSpeed";
import { keyFillStyle } from "../components/keyFillStyle";

/**
 * the per-key view, a keyboard coloured by each key's current speed against the goal, the speed and
 * error rate of every key, one key's learning curve, and the forecast to the goal.
 */

type Key = TypingKeyboardAnalytics["keys"][number];

function KeyHeatmap({ keys, goalCpm, selected, onSelect, unit, lang }: { lang: TypingLanguage; keys: Key[]; goalCpm: number; selected: string | null; onSelect: ((l: string) => void) | null; unit: SpeedUnit }) {
  const { t } = useTranslation();
  const by = new Map(keys.map((k) => [k.letter, k]));
  return (
    <div className="keys-heatmap" role="group" aria-label={t("keyboard.heatmapLabel")}>
      {typingKeyboardRows(lang).map((row) => (
        <div key={row} className="keys-heatmap-row">
          {[...row].map((l) => {
            const k = by.get(l);
            const tip = !k || k.cpm === null ? t("keyboard.chipNoData", { letter: l.toUpperCase() }) : t("keyboard.chipTip", { letter: l.toUpperCase(), now: fmtSpeed(k.cpm, unit), percent: Math.round((k.confidence ?? 0) * 100), goal: fmtSpeed(goalCpm, unit), wrong: k.errorRate === null ? "—" : t("keyboard.wrongShare", { value: Math.round(k.errorRate * 1000) / 10 }), lessons: k.lessons });
            return (
              <button key={l} type="button" className={`keys-chip keys-heat-key${!k || k.cpm === null ? " off" : ""}${selected === l ? " focused" : ""}`} style={k && k.cpm !== null ? keyFillStyle(k.readiness) : undefined} title={tip} aria-label={tip} onClick={onSelect ? () => onSelect(l) : undefined} disabled={!onSelect}>
                {l}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** a share of wrong presses at or above this is fully red in the progress heatmap */
const RED_ERROR_SHARE = 0.15;
/** "best to worst" compares the keys over their latest lessons */
const SORT_LESSONS = 10;
/** the order of the rows: as the keys open, alphabetical, or best to worst on the chosen colours */
const SORTS = [
  { id: "open", icon: "pi-sort-alt", label: "keyboard.sortOpen" },
  { id: "alpha", icon: "pi-sort-alpha-down", label: "keyboard.sortAlpha" },
  { id: "best", icon: "pi-sort-amount-down", label: "keyboard.sortBest" },
] as const;

/**
 * progress view: lessons left to right (oldest first), keys top to bottom in the order they open; each cell is how that key went
 * in that lesson, green (no wrong presses, or at the goal speed) through red.
 */
function ProgressHeatmap({ grid, letters, goalCpm, unit }: { grid: TypingKeyboardAnalytics["grid"]; letters: string[]; goalCpm: number; unit: SpeedUnit }) {
  const { t } = useTranslation();
  const [metric, setMetric] = useState<"errors" | "speed">("errors");
  const cells = useMemo(() => grid.map((s) => new Map(s.keys.map((k) => [k.letter, k]))), [grid]);
  const [sort, setSort] = useState(0);
  const opened = useMemo(() => letters.filter((l) => cells.some((c) => c.has(l))), [letters, cells]);
  const used = useMemo(() => {
    const mode = SORTS[sort]!.id;
    if (mode === "open") return opened;
    if (mode === "alpha") return [...opened].sort((a, b) => a.localeCompare(b, currentLocale()));
    // a score per key from its latest lessons: the share of right presses, or the mean speed; a key without one goes last
    const score = (l: string): number | null => {
      const recent = cells.map((c) => c.get(l)).filter((k) => k !== undefined).slice(-SORT_LESSONS);
      if (metric === "errors") {
        const total = recent.reduce((s, k) => s + k.hits + k.misses, 0);
        return total === 0 ? null : 1 - recent.reduce((s, k) => s + k.misses, 0) / total;
      }
      const speeds = recent.map((k) => k.cpm).filter((v): v is number => v !== null);
      return speeds.length === 0 ? null : speeds.reduce((s, v) => s + v, 0) / speeds.length;
    };
    const scores = new Map(opened.map((l) => [l, score(l)]));
    return [...opened].sort((a, b) => (scores.get(b) ?? -Infinity) - (scores.get(a) ?? -Infinity));
  }, [sort, metric, cells, opened]);
  const scroller = useRef<HTMLDivElement>(null);
  // open at the newest lessons; the older ones are a scroll back
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [grid.length, used.length]);
  if (grid.length === 0 || used.length === 0) return null;
  /** a cell's hue from green (120) to red (0), or null when the key has no figure there */
  const hue = (misses: number, total: number, cpm: number | null): number | null =>
    metric === "errors"
      ? total === 0 ? null : Math.round((1 - Math.min(1, misses / total / RED_ERROR_SHARE)) * 120)
      : cpm === null ? null : Math.round(Math.min(1, Math.max(0, (cpm / goalCpm - 0.5) / 0.5)) * 120);
  const cell = (h: number | null, tip: string, key: string | number, extra = "") => <span key={key} className={`keys-progress-cell${extra}${h === null ? " empty" : ""}`} style={h === null ? undefined : { background: `hsl(${h} 60% 42%)` }} title={tip} />;
  return (
    <div className="keys-progress">
      <h4 className="chart-title">{t("keyboard.progressTitle")}</h4>
      <div className="actions keys-progress-switch" role="group" aria-label={t("keyboard.colours")}>
        <button type="button" className={`btn${metric === "errors" ? " btn-primary" : ""}`} aria-pressed={metric === "errors"} onClick={() => setMetric("errors")}>{t("keyboard.wrongPresses")}</button>
        <button type="button" className={`btn${metric === "speed" ? " btn-primary" : ""}`} aria-pressed={metric === "speed"} onClick={() => setMetric("speed")}>{t("keyboard.speed")}</button>
        <button type="button" className="btn keys-progress-sort" onClick={() => setSort((s) => (s + 1) % SORTS.length)} title={t(SORTS[sort]!.label, { lessons: SORT_LESSONS })} aria-label={t(SORTS[sort]!.label, { lessons: SORT_LESSONS })} data-testid="keys-progress-sort">
          <i className={`pi ${SORTS[sort]!.icon}`} aria-hidden="true" />
        </button>
      </div>
      {/* three columns of equal rows: the letters, the lessons (they scroll under nothing, so no cell edge can show over a letter), and the
          total of each key over all these lessons */}
      <div className="keys-progress-body" role="img" aria-label={t("keyboard.heatmapAria", { keys: used.length, lessons: grid.length })}>
        <div className="keys-progress-col" aria-hidden="true">
          {used.map((l) => <span key={l} className="keys-progress-letter">{l}</span>)}
        </div>
        <div className="keys-progress-scroll" ref={scroller}>
          <div className="keys-progress-grid">
            {used.map((l) => (
              <div key={l} className="keys-progress-row">
                {cells.map((c, i) => {
                  const k = c.get(l);
                  if (!k) return <span key={i} className="keys-progress-cell empty" />;
                  const total = k.hits + k.misses;
                  const tip = `${t("keyboard.cellTip", { letter: l.toUpperCase(), date: fmtDay(grid[i]!.at, false), misses: k.misses, total, percent: total ? Math.round((k.misses / total) * 1000) / 10 : 0 })}${k.cpm === null ? "" : `, ${fmtSpeed(k.cpm, unit)}`}`;
                  return cell(hue(k.misses, total, k.cpm), tip, i);
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="keys-progress-col keys-progress-totals">
          {used.map((l) => {
            const all = cells.map((c) => c.get(l)).filter((k) => k !== undefined);
            const misses = all.reduce((n, k) => n + k.misses, 0);
            const total = all.reduce((n, k) => n + k.hits + k.misses, 0);
            const speeds = all.map((k) => k.cpm).filter((v): v is number => v !== null);
            const cpm = speeds.length === 0 ? null : speeds.reduce((a, v) => a + v, 0) / speeds.length;
            const tip = `${t("keyboard.totalTip", { letter: l.toUpperCase(), count: grid.length, misses, total, percent: total ? Math.round((misses / total) * 1000) / 10 : 0 })}${cpm === null ? "" : `, ${fmtSpeed(cpm, unit)}`}`;
            return (
              <span key={l} className="keys-progress-total-row">
                {cell(hue(misses, total, cpm), tip, l, " keys-progress-total")}
                <span className="keys-progress-letter" aria-hidden="true">{l}</span>
              </span>
            );
          })}
        </div>
      </div>
      <p className="muted small">
        {metric === "errors" ? t("keyboard.errorsLegend", { percent: Math.round(RED_ERROR_SHARE * 100) }) : t("keyboard.speedLegend", { goal: fmtSpeed(goalCpm, unit) })} {t("keyboard.greyNote", { count: grid.length })} {t("keyboard.totalNote")}
      </p>
    </div>
  );
}

/** bars of a learning curve at most: with more lessons several share a bar, as in the other charts */
const CURVE_BARS = 60;
/** the line's smoothing: a plain mean over the first lessons, then this weight for each new one (as a key's own speed is smoothed) */
const CURVE_ALPHA = 0.1;

/** the first moment of the chosen period (local midnight of its first day), or null for all time */
const periodStart = (days: StatsDays): number | null => {
  if (days === "all") return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (Number(days) - 1));
  return d.getTime();
};

interface CurvePoint {
  at: string;
  count: number;
  cpm: number;
  smoothed: number;
}

/**
 * One key's learning curve over the lessons of the period, from the progress grid (the latest finished lessons). The line is smoothed
 * over every lesson the grid holds, so it starts settled at the period's first day; then lessons are grouped into at most CURVE_BARS bars.
 */
function keyCurve(grid: TypingKeyboardAnalytics["grid"], letter: string, from: number | null): CurvePoint[] {
  const points: CurvePoint[] = [];
  let filtered: number | null = null;
  let n = 0;
  for (const lesson of grid) {
    const k = lesson.keys.find((x) => x.letter === letter);
    if (!k || k.cpm === null || k.cpm <= 0) continue;
    // smoothing runs on the time per press, as the key's own speed does
    const ms = 60_000 / k.cpm;
    n += 1;
    const a = Math.max(CURVE_ALPHA, 1 / n);
    filtered = filtered === null ? ms : a * ms + (1 - a) * filtered;
    if (from === null || Date.parse(lesson.at) >= from) points.push({ at: lesson.at, count: 1, cpm: k.cpm, smoothed: 60_000 / filtered });
  }
  const size = Math.max(1, Math.ceil(points.length / CURVE_BARS));
  if (size === 1) return points;
  const out: CurvePoint[] = [];
  for (let i = 0; i < points.length; i += size) {
    const g = points.slice(i, i + size);
    out.push({ at: g[0]!.at, count: g.length, cpm: g.reduce((sum, p) => sum + p.cpm, 0) / g.length, smoothed: g[g.length - 1]!.smoothed });
  }
  return out;
}

export function KeyboardSection({ data, unit, lang = "en", days = "all" }: { data: TypingKeyboardAnalytics; unit: SpeedUnit; lang?: TypingLanguage; days?: StatsDays }) {
  const { t } = useTranslation();
  const known = useMemo(() => data.keys.filter((k) => k.cpm !== null), [data.keys]);
  const slowest = useMemo(() => [...known].sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0))[0]?.letter ?? null, [known]);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? slowest;
  const key = data.keys.find((k) => k.letter === selected) ?? null;
  const curve = useMemo(() => (selected ? keyCurve(data.grid, selected, periodStart(days)) : []), [data.grid, selected, days]);
  const goal = data.goalCpm;
  const top = speedValue(Math.max(goal, ...known.map((k) => k.cpm ?? 0)) * 1.1, unit);
  const f = data.forecast;
  const speedLabel = (v: number) => `${Math.round(v * 10) / 10} ${unit.toUpperCase()}`;
  const trendLabel = (cpm: number) => `${Math.round(speedValue(cpm, unit) * 100) / 100} ${unit.toUpperCase()}`;
  // the share of wrong presses a key may have (Settings: key accuracy), in percent
  const errorLimit = Math.round((1 - data.minAccuracy) * 1000) / 10;

  return (
    <div className="card keyboard-analytics">
      <h3>{t("keyboard.title")} <span className="muted small">{t("keyboard.allTimeNote")}</span></h3>
      {known.length === 0 ? (
        <p className="muted small">{t("keyboard.collecting")}</p>
      ) : (
        <>
          <KeyHeatmap keys={data.keys} goalCpm={goal} selected={selected} onSelect={setPicked} unit={unit} lang={lang} />
          <div className="keys-curve">
            <h4 className="chart-title">{t("keyboard.curve", { letter: selected?.toUpperCase() ?? "—" })}</h4>
            {!key || curve.length === 0 ? (
              <p className="muted small">{key && key.lessons > 0 ? t("keyboard.noKeyPeriod") : t("keyboard.noKeyData")}</p>
            ) : (
              <Chart
                ariaLabel={t("keyboard.curveAria", { letter: key.letter })}
                zone={{ from: speedValue(goal, unit), color: "var(--tone-mint)", label: t("keyboard.goal") }}
                bars={{ color: "var(--tone-slate)", format: speedLabel, max: speedValue(Math.max(goal, ...curve.map((p) => p.cpm)) * 1.1, unit) }}
                line={{ color: "var(--tone-blue)", format: speedLabel, max: speedValue(Math.max(goal, ...curve.map((p) => p.cpm)) * 1.1, unit) }}
                points={curve.map((p, i) => ({ key: `${p.at}-${i}`, label: fmtDay(p.at, false), bar: speedValue(p.cpm, unit), line: speedValue(p.smoothed, unit), tip: [fmtDay(p.at, false), p.count > 1 ? t("keyboard.tipLessonsMean", { count: p.count, value: fmtSpeed(p.cpm, unit) }) : t("keyboard.tipThis", { value: fmtSpeed(p.cpm, unit) }), t("keyboard.tipSmoothed", { value: fmtSpeed(p.smoothed, unit) }), t("keyboard.tipGoal", { value: fmtSpeed(goal, unit) })] }))}
                legend={t("keyboard.curveLegend", { goal: fmtSpeed(goal, unit), count: data.grid.length })}
              />
            )}
          </div>
          <p className="muted small">
            {t("keyboard.explanation", { goal: fmtSpeed(goal, unit) })}
          </p>
          <ProgressHeatmap grid={data.grid} letters={data.keys.map((k) => k.letter)} goalCpm={goal} unit={unit} />
          <div className="keyboard-charts">
            <div>
              <h4 className="chart-title">{t("keyboard.againstGoal")}</h4>
              <Chart
                ariaLabel={t("keyboard.againstGoalAria")}
                bars={{ color: "var(--tone-blue)", format: speedLabel, max: top }}
                line={{ color: "var(--tone-gold)", format: speedLabel, max: top }}
                connectGaps
                points={known.map((k) => ({
                  key: k.letter,
                  label: k.letter.toUpperCase(),
                  bar: k.cpm === null ? null : speedValue(k.cpm, unit),
                  line: speedValue(goal, unit),
                  highlight: k.letter === selected,
                  tip: [k.letter.toUpperCase(), t("keyboard.tipNow", { value: k.cpm === null ? "—" : fmtSpeed(k.cpm, unit) }), t("keyboard.tipGoal", { value: fmtSpeed(goal, unit) }), t("keyboard.tipLessons", { value: k.lessons })],
                }))}
                legend={t("keyboard.againstGoalLegend")}
              />
            </div>
            <div>
              <h4 className="chart-title">{t("keyboard.wrongPerKey")}</h4>
              <Chart
                ariaLabel={t("keyboard.wrongPerKeyAria")}
                bars={{ color: "var(--tone-red)", format: (v) => `${Math.round(v * 10) / 10}%` }}
                line2={{ color: "var(--tone-gold)", format: (v) => `${Math.round(v * 10) / 10}%` }}
                points={known.map((k) => ({
                  key: k.letter,
                  label: k.letter.toUpperCase(),
                  bar: k.errorRate === null ? null : k.errorRate * 100,
                  line2: errorLimit,
                  highlight: k.letter === selected,
                  tip: [k.letter.toUpperCase(), k.errorRate === null ? "—" : t("keyboard.wrongShare", { value: Math.round(k.errorRate * 1000) / 10 }), t("keyboard.tipHits", { hits: k.hits, misses: k.misses }), t("keyboard.tipLimit", { value: errorLimit })],
                }))}
                legend={t("keyboard.wrongLegend", { limit: errorLimit })}
              />
            </div>
          </div>
        </>
      )}
      <h4 className="chart-title">{t("keyboard.forecast", { goal: fmtSpeed(goal, unit) })}</h4>
      {!f ? (
        <p className="muted small">{t("keyboard.forecastLater")}</p>
      ) : f.lessonsToGoal === 0 ? (
        <p className="small">{t("keyboard.atGoal")}</p>
      ) : f.lessonsToGoal === null ? (
        <p className="small">{t("keyboard.noTrend", { trend: trendLabel(f.cpmPerLesson) })}</p>
      ) : (
        <p className="small">
          <Trans i18nKey="keyboard.estimate" values={{ trend: trendLabel(f.cpmPerLesson), lessons: f.lessonsToGoal, hours: f.hoursToGoal }} components={{ b: <b /> }} />
        </p>
      )}
      <p className="muted small">{t("keyboard.forecastNote")}</p>
    </div>
  );
}
