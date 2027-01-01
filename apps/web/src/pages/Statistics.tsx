import { capital } from "../components/letterCase";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import * as api from "../api";
import { currentLocale } from "../i18n";
import { errorNote, type Note } from "../i18n/errors";
import type { Stats, StatsDays } from "../api";
import type { TypingLanguage } from "@typeguru/contracts";
import { TypingSwitch } from "../components/typingLanguages";
import { Chart } from "../components/Chart";
import { fmtSpeed, useSpeedUnit, type SpeedUnit } from "../components/KeyMeters";
import { speedValue } from "../components/statsSpeed";
import { SpeedUnitSwitch } from "../components/SpeedUnitSwitch";
import { CumulativeCharacters } from "../components/CharacterCharts";
import { fmtDay, fmtTotalTime } from "../format";
import { KeyboardSection } from "./TypingKeyboardAnalytics";
import { KeyChips } from "../components/KeyChips";
import { PairKeyboard } from "../components/TypingKeyboard";
import { StatsSummary } from "../components/StatsSummary";
import { StandingShares } from "../components/StandingShares";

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
  const [speedUnit] = useSpeedUnit();
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<Note | null>(null);
  /** raised by "Try again" */
  const [attempt, setAttempt] = useState(0);
  const { t } = useTranslation();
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
  }, [days, lang, attempt]);

  const toolbar = (
    <div className="analytics-toolbar">
      {data?.languages && (data.languages.length > 1 || (data.languages.length === 1 && data.languages[0] !== "en")) && <TypingSwitch value={lang ?? data.language ?? "en"} onChange={setLang} label={t("settings.layout")} group="stats-lang" languages={data.languages?.length === 1 ? ["en", ...data.languages] : data.languages} />}
      <div className="segmented" role="radiogroup" aria-label={t("stats.period")}>
        {PERIODS.map((p) => (
          <label key={p.id} className={days === p.id ? "on" : ""}>
            <input type="radio" name="stats-period" checked={days === p.id} onChange={() => setDays(p.id)} /> {t(p.label)}
          </label>
        ))}
      </div>
      <SpeedUnitSwitch variant="segmented" />
    </div>
  );

  if (error) {
    return (
      <section aria-label={t("nav.stats")} className="stats-page">
        {toolbar}
        <p role="alert" className="notice notice-warning small">
          {error.text()}{" "}
          <button type="button" className="btn" onClick={() => { setError(null); setData(null); setAttempt((n) => n + 1); }}>{t("common.tryAgain")}</button>
        </p>
      </section>
    );
  }
  if (!data) return <p className="muted">{t("stats.loading")}</p>;
  const s = data.summary;
  if (s.attempts === 0) {
    return (
      <section aria-label={t("nav.stats")} className="stats-page">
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
    <section aria-label={t("nav.stats")} className="stats-page">
      {toolbar}
      {guest && (
        <p className="muted small" data-testid="guest-note">
          <Trans i18nKey="stats.guestNote" components={{ a: <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }} /> }} />
        </p>
      )}

      <StatsSummary figures={{ ...s, ...kb, totalKeys: kb.keys.length }} unit={speedUnit} />
      <StandingShares lang={data.language ?? "en"} />

      <p className="muted small" data-testid="keys-summary">
        {t("stats.keysOpen", { open: kb.openKeys, total: kb.keys.length })}{kb.focused ? t("stats.focus", { letter: capital(kb.focused) }) : ""}{kb.openKeys < kb.keys.length && t("stats.summary", { target: fmtSpeed(kb.targetCpm, speedUnit), current: fmtSpeed(kb.currentCpm, speedUnit), goal: fmtSpeed(kb.goalCpm, speedUnit) })}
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
        <KeyChips keys={kb.keys} targetCpm={kb.targetCpm} goalCpm={kb.goalCpm} unit={speedUnit} showFocus={false} />
      </div>
      <KeyboardSection data={data.keyboard} unit={speedUnit} lang={data.language ?? "en"} days={days} />
      <KeyInsights data={data.keyInsights} lang={data.language ?? "en"} />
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
  const fmt = (v: number) => t("units.min", { value: Math.round((v / 60) * 100) / 100 });
  return (
    <div>
      <h4 className="chart-title">{title}</h4>
      <Chart
        ariaLabel={title}
        line={{ color: "var(--tone-purple)", format: fmt }}
        points={points.map((p, i) => ({ key: `${p.at}-${i}`, label: fmtDay(p.at, perDay), line: p.value, muted: p.status !== "completed", tip: [fmtDay(p.at, perDay), `${title}: ${fmt(p.value)}`, t("stats.lessonStatus", { status: t(`stats.status.${p.status}`) })] }))}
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
          line={{ color: "var(--tone-purple)", format: (v) => t("stats.charsShort", { value: Math.round(v) }) }}
          points={series.map((point, i) => ({
            key: `${point.at}-${i}`,
            label: fmtDay(point.at, perDay),
            line: point.value,
            muted: point.status !== "completed",
            tip: [fmtDay(point.at, perDay), point.value === null ? t("stats.notRecorded") : t("stats.longest", { count: Math.round(point.value) }), t("stats.lessonStatus", { status: t(`stats.status.${point.status}`) })],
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
export function KeyBuilderCharts({ series: raw, perDay, speedUnit, letters = 26, speedOnly = false }: { series: Stats["series"]["keyProgress"]; perDay: boolean; speedUnit: SpeedUnit; letters?: number; speedOnly?: boolean }) {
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
      targetCpm: avg(g.map((p) => p.open < letters ? p.targetCpm : null)),
      wpm: Math.round((avg(g.map((p) => p.wpm)) ?? 0) * 10) / 10,
      accuracy: (() => {
        const a = avg(g.map((p) => p.accuracy));
        return a === null ? null : Math.round(a * 10) / 10;
      })(),
      accuracyLimit: g[g.length - 1]!.accuracyLimit,
      newKeys: g.flatMap((p) => p.newKeys),
    }));
    return { items, size: Math.ceil(raw.length / Math.max(items.length, 1)) };
  }, [raw, letters]);
  if (series.length === 0) return <p className="muted small">{t("stats.noLessonsPeriod")}</p>;
  const merged = (perDay ? t("stats.perDayNote") : "") + (size > 1 ? t(perDay ? "stats.compressedDays" : "stats.compressedLessons", { size }) : "");
  const averageOf = (n: number) => t(perDay ? "stats.averageOfDays" : "stats.averageOfLessons", { value: n });
  const opened = (p: (typeof series)[number]) => (p.newKeys.length ? [t("stats.newKeyOpened", { keys: p.newKeys.map((k) => capital(k)).join(", ") })] : []);
  return (
    <>
      <div>
        <h4 className="chart-title">{t("stats.speedChart")}</h4>
        <Chart
          ariaLabel={t("stats.speedAria")}
          height={340}
          bars={{ color: "var(--tone-mint)", format: (v) => t("stats.keysAxis", { value: Math.round(v) }), max: letters }}
          line={{ color: "var(--tone-blue)", format: (v) => `${Math.round(v * 10) / 10} ${speedUnit.toUpperCase()}`, floating: true }}
          line2={{ color: "var(--tone-gold)", format: (v) => `${Math.round(v * 10) / 10} ${speedUnit.toUpperCase()}` }}
          points={series.map((p, i) => ({
            key: `${p.at}-${i}`,
            label: fmtDay(p.at, perDay),
            bar: p.open,
            line: speedValue(p.wpm * 5, speedUnit),
            line2: p.targetCpm == null ? null : speedValue(p.targetCpm, speedUnit),
            highlight: p.newKeys.length > 0,
            tip: [fmtDay(p.at, perDay), ...(p.count > 1 ? [averageOf(p.count)] : []), t("stats.tipSpeed", { value: fmtSpeed(p.wpm * 5, speedUnit) }), ...(p.targetCpm == null ? [] : [t("stats.tipTarget", { value: fmtSpeed(p.targetCpm, speedUnit) })]), t("stats.tipOpen", { value: p.open, total: letters }), ...opened(p)],
          }))}
          legend={t("stats.speedLegend") + merged}
        />
      </div>
      {!speedOnly && <div>
        <h4 className="chart-title">{t("stats.accChart")}</h4>
        <Chart
          ariaLabel={t("stats.accAria")}
          bars={{ color: "var(--tone-mint)", format: (v) => t("stats.keysAxis", { value: Math.round(v) }), max: letters }}
          line={{ color: "var(--tone-lime)", format: (v) => `${Math.round(v)}%`, max: 100, floating: true }}
          line2={{ color: "var(--tone-red)", format: (v) => `${Math.round(v)}%` }}
          connectGaps
          points={series.map((p, i) => ({
            key: `${p.at}-${i}`,
            label: fmtDay(p.at, perDay),
            bar: p.open,
            line: p.accuracy,
            line2: p.accuracyLimit,
            highlight: p.newKeys.length > 0,
            tip: [fmtDay(p.at, perDay), ...(p.count > 1 ? [averageOf(p.count)] : []), t("stats.tipAccuracy", { value: p.accuracy === null ? "—" : `${p.accuracy}%` }), t("stats.tipLimit", { value: p.accuracyLimit }), t("stats.tipOpen", { value: p.open, total: letters }), ...opened(p)],
          }))}
          legend={t("stats.accLegend") + merged}
        />
      </div>}
    </>
  );
}

/** slow and often mistyped letter pairs over all finished lessons */
/** a letter pair that shows its two keys on the keyboard when hovered, focused or tapped (even for those who practise without the keyboard) */
function PairHint({ pair, lang }: { pair: string; lang: TypingLanguage }) {
  const { t } = useTranslation();
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const el = useRef<HTMLElement>(null);
  const show = () => {
    const r = el.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(420, window.innerWidth - 16);
    const below = r.bottom + 8 + width * 0.38 < window.innerHeight;
    setAt({ left: Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8)), top: below ? r.bottom + 8 : Math.max(8, r.top - 8 - width * 0.38) });
  };
  return (
    <code ref={el} className="pair-hint" tabIndex={0} aria-label={t("stats.pairKeys", { pair })} onMouseEnter={show} onMouseLeave={() => setAt(null)} onFocus={show} onBlur={() => setAt(null)} onClick={show}>
      {pair}
      {at && <span className="pair-pop" role="tooltip" style={{ left: at.left, top: at.top }}><PairKeyboard pair={pair} lang={lang} /></span>}
    </code>
  );
}

function KeyInsights({ data, lang }: { data: Stats["keyInsights"]; lang: TypingLanguage }) {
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
                  <tr key={p.pair}><td><PairHint pair={p.pair} lang={lang} /></td><td>{t("units.ms", { value: Math.round(p.meanMs) })}</td><td>{p.count}</td></tr>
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
                  <tr key={p.pair}><td><PairHint pair={p.pair} lang={lang} /></td><td>{Math.round(p.errorRate * 100)}%</td><td>{p.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="muted small">{t("stats.gapNote")} {t("stats.pairHover")}</p>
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
        bars={{ color: "var(--ok)", format: (v) => fmtTotalTime(v) }}
        line={{ color: "var(--tone-purple)", format: (v) => Math.round(v).toLocaleString(locale) }}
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
