import { useEffect, useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import * as api from "../api";
import i18n, { currentLocale } from "../i18n";
import { errorNote, type Note } from "../i18n/errors";
import type { Stats, StatsDays } from "../api";
import type { TypingLanguage } from "@typeguru/contracts";
import { TypingSwitch } from "../components/typingLanguages";
import { Chart } from "../components/Chart";
import { fmtSpeed, type SpeedUnit } from "../components/KeyMeters";
import { readStatsUnit, saveStatsUnit, speedValue } from "../components/statsSpeed";
import { CumulativeCharacters } from "../components/CharacterCharts";
import { fmtTotalTime } from "../format";
import { KeyboardSection } from "./TypingKeyboardAnalytics";
import { KeyChips } from "./KeyBuilder";

const fmtDay = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString(currentLocale(), { day: "numeric", month: "short" });


const PERIODS: Array<{ id: StatsDays; label: string }> = [
  { id: "7", label: "stats.days7" },
  { id: "30", label: "stats.days30" },
  { id: "90", label: "stats.days90" },
  { id: "all", label: "stats.allTime" },
];

/** Statistics of Key Builder: the progress charts, the keys and the letter pairs. Everything is derived on the server from your lessons. */
export function Statistics({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [days, setDays] = useState<StatsDays>("30");
  // null = the server picks: the layout the person practises (English when both)
  const [lang, setLang] = useState<TypingLanguage | null>(null);
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>(readStatsUnit);
  const changeUnit = (unit: SpeedUnit) => { saveStatsUnit(unit); setSpeedUnit(unit); };
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<Note | null>(null);
  const { t } = useTranslation();
  const locale = currentLocale();
  // the Log in note is for guests only
  const [guest, setGuest] = useState(false);
  useEffect(() => {
    api.fetchMe().then((m) => setGuest(m.guest)).catch(() => undefined);
  }, []);

  useEffect(() => {
    let off = false;
    api.fetchStats(days, lang ?? undefined)
      .then((d) => { if (!off) { setData(d); setError(null); } })
      .catch((e) => { if (!off) setError(errorNote(e)); });
    return () => { off = true; };
  }, [days, lang]);

  const toolbar = (
    <div className="analytics-toolbar">
      {data?.languages?.includes("ru") && <TypingSwitch value={lang ?? data.language ?? "en"} onChange={setLang} label={t("settings.layout")} group="stats-lang" />}
      <div className="segmented" role="radiogroup" aria-label={t("stats.period")}>
        {PERIODS.map((p) => (
          <label key={p.id} className={days === p.id ? "on" : ""}>
            <input type="radio" name="stats-period" checked={days === p.id} onChange={() => setDays(p.id)} /> {t(p.label)}
          </label>
        ))}
      </div>
      <div className="segmented" role="radiogroup" aria-label={t("common.speedUnit")}>
        {(["wpm", "cpm"] as const).map((unit) => (
          <label key={unit} className={speedUnit === unit ? "on" : ""}>
            <input type="radio" name="stats-speed-unit" checked={speedUnit === unit} onChange={() => changeUnit(unit)} /> {unit.toUpperCase()}
          </label>
        ))}
      </div>
    </div>
  );

  if (error) return <p role="alert">{error.text()}</p>;
  if (!data) return <p className="muted">{t("stats.loading")}</p>;
  const s = data.summary;
  if (s.attempts === 0) {
    return (
      <section aria-label={t("nav.stats")}>
        {toolbar}
        <div className="card" data-testid="stats-empty">
          <h3>{t("stats.emptyTitle")}</h3>
          <p className="muted small">{t("stats.emptyText")}</p>
          <p><button type="button" className="btn btn-primary" onClick={() => onNavigate("/")}>{t("stats.start")}</button></p>
        </div>
      </section>
    );
  }
  const kb = s.keyBuilder;
  // a long window is drawn with one point per day of practice instead of one per lesson
  const perDay = data.granularity === "day";
  return (
    <section aria-label={t("nav.stats")}>
      {toolbar}
      {guest && (
        <p className="muted small" data-testid="guest-note">
          <Trans i18nKey="stats.guestNote" components={{ a: <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }} /> }} />
        </p>
      )}

      <div className="stat-grid-2">
        <div className="stat"><span className="stat-num">{fmtTotalTime(s.totalActiveMs / 1000)}</span><span className="stat-label">{t("stats.totalTime")}</span></div>
        <div className="stat"><span className="stat-num">{s.completed}</span><span className="stat-label">{t("stats.completed")}</span></div>
        <div className="stat"><span className="stat-num">{s.attempts}</span><span className="stat-label">{t("stats.attempts")}</span></div>
        <div className="stat"><span className="stat-num">{s.avgWpm === null ? "—" : fmtSpeed(s.avgWpm * 5, speedUnit, false)}</span><span className="stat-label">{t("stats.avgSpeed", { unit: speedUnit.toUpperCase() })}</span></div>
        <div className="stat"><span className="stat-num">{s.maxWpm === null ? "—" : fmtSpeed(s.maxWpm * 5, speedUnit, false)}</span><span className="stat-label">{t("stats.bestSpeed", { unit: speedUnit.toUpperCase() })}</span></div>
        <div className="stat"><span className="stat-num">{s.avgAccuracy === null ? "—" : `${Math.round(s.avgAccuracy)}%`}</span><span className="stat-label">{t("stats.avgAccuracy")}</span></div>
        <div className="stat" title={t("stats.openKeysTitle", { total: kb.keys.length })}><span className="stat-num">{kb.openKeys} / {kb.keys.length}</span><span className="stat-label">{t("stats.openKeys")}</span></div>
        <div className="stat" title={t("stats.charsTitle")}>
          <span className="stat-num">{s.totalChars.toLocaleString(locale)}</span><span className="stat-label">{t("stats.chars")}</span>
        </div>
        <div className="stat" title={t("stats.streakTitle")}>
          <span className="stat-num">{s.bestCharStreak ?? "?"}</span><span className="stat-label">{t("stats.streak")}</span>
        </div>
        <div className="stat" title={t("stats.currentTitle")}>
          <span className="stat-num">{fmtSpeed(kb.currentCpm, speedUnit, false)}</span><span className="stat-label">{t("stats.current", { unit: speedUnit.toUpperCase(), goal: fmtSpeed(kb.goalCpm, speedUnit, false) })}</span>
        </div>
      </div>

      <p className="muted small" data-testid="keys-summary">
        {t("stats.keysOpen", { open: kb.openKeys, total: kb.keys.length })}{kb.focused ? t("stats.focus", { letter: kb.focused.toUpperCase() }) : ""}{t("stats.summary", { target: fmtSpeed(kb.targetCpm, speedUnit), current: fmtSpeed(kb.currentCpm, speedUnit), goal: fmtSpeed(kb.goalCpm, speedUnit) })}
      </p>

      {data.rebuilding && (
        <p className="muted small" data-testid="rebuilding-note">
          {t("stats.rebuilding")}
        </p>
      )}
      <KeyBuilderCharts series={data.series.keyProgress} perDay={perDay} speedUnit={speedUnit} letters={kb.keys.length} />
      <div className="charts-grid">
        <LineChart title={t("stats.duration")} points={compressSeries(data.series.duration)} perDay={perDay} />
        <StreakChart series={compressSeries(data.series.charStreak)} perDay={perDay} />
      </div>
      <DailyActivity data={data.series.daily} />
      <CumulativeCharacters data={data.series.daily} />
      <div>
        <h4 className="chart-title">{t("stats.keysInOrder")}</h4>
        <KeyChips keys={kb.keys} targetCpm={kb.targetCpm} goalCpm={kb.goalCpm} unit={speedUnit} />
      </div>
      <KeyboardSection data={data.keyboard} unit={speedUnit} lang={data.language ?? "en"} />
      <KeyInsights data={data.keyInsights} />
    </section>
  );
}

/** practice duration per lesson, in minutes */
function LineChart({ title, points, perDay }: { title: string; points: Stats["series"]["duration"]; perDay: boolean }) {
  const { t } = useTranslation();
  if (points.length === 0)
    return (
      <figure className="chart-wrap">
        <figcaption className="muted small">{t("stats.noDataYet", { title })}</figcaption>
      </figure>
    );
  const fmt = (v: number) => t("units.min", { value: Math.round((v / 60) * 10) / 10 });
  return (
    <div>
      <h4 className="chart-title">{title}</h4>
      <Chart
        ariaLabel={title}
        line={{ color: "#b78bff", format: fmt }}
        points={points.map((p, i) => ({ key: `${p.at}-${i}`, label: fmtDay(p.at), line: p.value, muted: p.status !== "completed", tip: [fmtDay(p.at), `${title}: ${fmt(p.value)}`, t("stats.lessonStatus", { status: t(`stats.status.${p.status}`) })] }))}
        legend={perDay ? t("stats.durationPerDay") : t("stats.hollow")}
      />
    </div>
  );
}

function StreakChart({ series, perDay }: { series: Stats["series"]["charStreak"]; perDay: boolean }) {
  const { t } = useTranslation();
  return (
    <div>
      <h4 className="chart-title">{t("stats.streakChart")}</h4>
      {!series.some((point) => point.value !== null) ? (
        <p className="muted small">{t("stats.streakEmpty")}</p>
      ) : (
        <Chart
          ariaLabel={t("stats.streakAria")}
          line={{ color: "#b78bff", format: (v) => t("stats.charsShort", { value: Math.round(v) }) }}
          points={series.map((point, i) => ({
            key: `${point.at}-${i}`,
            label: fmtDay(point.at),
            line: point.value,
            muted: point.status !== "completed",
            tip: [fmtDay(point.at), point.value === null ? t("stats.notRecorded") : t("stats.longest", { count: Math.round(point.value) }), t("stats.lessonStatus", { status: t(`stats.status.${point.status}`) })],
          }))}
          legend={perDay ? t("stats.streakPerDay") : t("stats.streakPerLesson")}
        />
      )}
    </div>
  );
}

/** a long history is drawn as at most this many points; each one is the average of a run of consecutive lessons */
const MAX_CHART_POINTS = 60;

function chunk<T>(items: readonly T[], max: number): T[][] {
  const size = Math.max(1, Math.ceil(items.length / max));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** compress duration / streak points (value may be null) into averaged points; status is "completed" when most lessons were */
function compressSeries<P extends { at: string; value: number | null; status: string }>(points: readonly P[]): P[] {
  if (points.length <= MAX_CHART_POINTS) return [...points];
  return chunk(points, MAX_CHART_POINTS).map((g) => {
    const v = g.map((p) => p.value).filter((x): x is number => x !== null);
    return { ...g[0]!, value: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, status: g.filter((p) => p.status === "completed").length * 2 >= g.length ? "completed" : "interrupted" };
  });
}

/**
 * Key Builder progress, lesson by lesson, in two full-width charts that share the letters open (bars): the lesson's speed against the
 * target it was judged by, and its accuracy against the limit. A lesson that opened a new letter is the orange point: speed and
 * accuracy usually drop there, because the new key is the slowest and the least accurate one.
 */
export function KeyBuilderCharts({ series: raw, perDay, speedUnit, letters = 26 }: { series: Stats["series"]["keyProgress"]; perDay: boolean; speedUnit: SpeedUnit; letters?: number }) {
  const { t } = useTranslation();
  const { items: series, size } = useMemo(() => {
    const groups = chunk(raw, MAX_CHART_POINTS);
    const avg = (vals: (number | null)[]) => {
      const v = vals.filter((x): x is number => x !== null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const items = groups.map((g) => ({
      at: g[0]!.at,
      count: g.length,
      open: g[g.length - 1]!.open,
      targetCpm: Math.round(avg(g.map((p) => p.targetCpm)) ?? 0),
      wpm: Math.round((avg(g.map((p) => p.wpm)) ?? 0) * 10) / 10,
      accuracy: (() => {
        const a = avg(g.map((p) => p.accuracy));
        return a === null ? null : Math.round(a * 10) / 10;
      })(),
      accuracyLimit: g[g.length - 1]!.accuracyLimit,
      newKeys: g.flatMap((p) => p.newKeys),
    }));
    return { items, size: Math.ceil(raw.length / Math.max(items.length, 1)) };
  }, [raw]);
  if (series.length === 0) return <p className="muted small">{t("stats.noLessonsPeriod")}</p>;
  const merged = (perDay ? t("stats.perDayNote") : "") + (size > 1 ? t(perDay ? "stats.compressedDays" : "stats.compressedLessons", { size }) : "");
  const averageOf = (n: number) => t(perDay ? "stats.averageOfDays" : "stats.averageOfLessons", { value: n });
  const opened = (p: (typeof series)[number]) => (p.newKeys.length ? [t("stats.newKeyOpened", { keys: p.newKeys.map((k) => k.toUpperCase()).join(", ") })] : []);
  return (
    <>
      <div>
        <h4 className="chart-title">{t("stats.speedChart")}</h4>
        <Chart
          ariaLabel={t("stats.speedAria")}
          height={340}
          bars={{ color: "#51b788", format: (v) => t("stats.keysAxis", { value: Math.round(v) }), max: letters }}
          line={{ color: "#6ab7ff", format: (v) => `${Math.round(v * 10) / 10} ${speedUnit.toUpperCase()}` }}
          line2={{ color: "#f3c94d", format: (v) => `${Math.round(v * 10) / 10} ${speedUnit.toUpperCase()}` }}
          points={series.map((p, i) => ({
            key: `${p.at}-${i}`,
            label: fmtDay(p.at),
            bar: p.open,
            line: speedValue(p.wpm * 5, speedUnit),
            line2: speedValue(p.targetCpm, speedUnit),
            highlight: p.newKeys.length > 0,
            tip: [fmtDay(p.at), ...(p.count > 1 ? [averageOf(p.count)] : []), t("stats.tipSpeed", { value: fmtSpeed(p.wpm * 5, speedUnit) }), t("stats.tipTarget", { value: fmtSpeed(p.targetCpm, speedUnit) }), t("stats.tipOpen", { value: p.open, total: letters }), ...opened(p)],
          }))}
          legend={t("stats.speedLegend") + merged}
        />
      </div>
      <div>
        <h4 className="chart-title">{t("stats.accChart")}</h4>
        <Chart
          ariaLabel={t("stats.accAria")}
          bars={{ color: "#51b788", format: (v) => t("stats.keysAxis", { value: Math.round(v) }), max: letters }}
          line={{ color: "#7bd88f", format: (v) => `${Math.round(v)}%`, max: 100, floating: true }}
          line2={{ color: "#ef7777", format: (v) => `${Math.round(v)}%` }}
          connectGaps
          points={series.map((p, i) => ({
            key: `${p.at}-${i}`,
            label: fmtDay(p.at),
            bar: p.open,
            line: p.accuracy,
            line2: p.accuracyLimit,
            highlight: p.newKeys.length > 0,
            tip: [fmtDay(p.at), ...(p.count > 1 ? [averageOf(p.count)] : []), t("stats.tipAccuracy", { value: p.accuracy === null ? "—" : `${p.accuracy}%` }), t("stats.tipLimit", { value: p.accuracyLimit }), t("stats.tipOpen", { value: p.open, total: letters }), ...opened(p)],
          }))}
          legend={t("stats.accLegend") + merged}
        />
      </div>
    </>
  );
}

/** slow and often mistyped letter pairs over all finished lessons */
function KeyInsights({ data }: { data: Stats["keyInsights"] }) {
  const { t } = useTranslation();
  if (data.slowPairs.length === 0 && data.errorPairs.length === 0) return <p className="muted small">{t("stats.pairsLater")}</p>;
  return (
    <div className="card key-insights">
      <h4 className="chart-title">{t("stats.pairsTitle")}</h4>
      {data.typicalMs !== null && <p className="muted small">{t("stats.typicalGap", { value: Math.round(data.typicalMs) })}</p>}
      <div className="key-insights-cols">
        <div>
          <h5 className="key-insights-sub">{t("stats.slowest")}</h5>
          <div className="table-wrap pairs-scroll">
            <table className="data-table small">
              <thead><tr><th>{t("stats.pair")}</th><th>{t("stats.gap")}</th><th>{t("stats.samples")}</th></tr></thead>
              <tbody>
                {data.slowPairs.map((p) => (
                  <tr key={p.pair}><td><code>{p.pair}</code></td><td>{t("units.ms", { value: Math.round(p.meanMs) })}</td><td>{p.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h5 className="key-insights-sub">{t("stats.mistyped")}</h5>
          <div className="table-wrap pairs-scroll">
            <table className="data-table small">
              <thead><tr><th>{t("stats.pair")}</th><th>{t("stats.wrong")}</th><th>{t("stats.samples")}</th></tr></thead>
              <tbody>
                {data.errorPairs.map((p) => (
                  <tr key={p.pair}><td><code>{p.pair}</code></td><td>{Math.round(p.errorRate * 100)}%</td><td>{p.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="muted small">{t("stats.gapNote")}</p>
    </div>
  );
}

function DailyActivity({ data }: { data: Stats["series"]["daily"] }) {
  const { t } = useTranslation();
  const locale = currentLocale();
  const active = data.filter((d) => d.attempts > 0);
  if (active.length === 0) return <p className="muted">{t("stats.noActivity")}</p>;
  return (
    <div>
      <h4 className="chart-title">{t("stats.daily")}</h4>
      <Chart
        ariaLabel={t("stats.daily")}
        bars={{ color: "#3fbf6f", format: (v) => fmtTotalTime(v) }}
        line={{ color: "#b78bff", format: (v) => Math.round(v).toLocaleString(locale) }}
        points={data.map((d) => ({
          key: d.date,
          label: fmtDay(d.date),
          bar: d.activeSeconds,
          line: d.chars,
          tip: [fmtDay(d.date), t("stats.tipPracticeTime", { value: fmtTotalTime(d.activeSeconds) }), t("stats.tipLessons", { value: d.attempts }), t("stats.tipChars", { value: d.chars.toLocaleString(locale) })],
        }))}
        legend={t("stats.dailyLegend")}
      />
    </div>
  );
}
