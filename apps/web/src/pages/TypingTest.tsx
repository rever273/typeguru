import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isKeyTiming, keyTimingCpm } from "@typeguru/core";
import * as api from "../api";
import type { TypingKeysStartResponse } from "../api";
import { errorNote, note, type Note } from "../i18n/errors";
import { currentLocale } from "../i18n";
import { fmtDuration } from "../format";
import { TouchInput } from "../components/touchTyping";
import { LessonTimeline } from "../components/LessonTimeline";
import { useEnterContinue } from "../components/hotkeys";
import { fmtSpeed, readUnit, saveUnit, type SpeedUnit } from "../components/KeyMeters";
import { KeyPressChart, KeysGame, Stat, type TestRun } from "./KeyBuilder";

type Screen = { kind: "loading" } | { kind: "test"; plan: TypingKeysStartResponse } | { kind: "report"; run: TestRun };

/** a test is typed by the same view as a lesson; the parts of a lesson plan it does not use are empty */
const planOf = (r: api.TypingTestStartResponse): TypingKeysStartResponse => ({ lessonId: r.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens: r.tokens, lang: r.lang });

/**
 * Test (D134): about a minute of common words with every letter open. Its result is saved apart from the practice: no XP, no level, no
 * effect on the Key Builder, the statistics or Top. The report shows this one test only.
 */
export function TypingTest({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [error, setError] = useState<Note | null>(null);
  // each start replaces the previous test on the server: only the answer to the latest request is shown
  const latest = useRef(0);
  const start = useCallback(() => {
    const request = ++latest.current;
    setError(null);
    setScreen({ kind: "loading" });
    api.startTest()
      .then((r) => { if (request === latest.current) setScreen({ kind: "test", plan: planOf(r) }); })
      .catch((e) => { if (request === latest.current) setError(errorNote(e)); });
  }, []);
  useEffect(start, [start]);
  const noop = useCallback(() => undefined, []);
  // the last test's report stays one click away while the next test is typed, and after a look at another page (this tab only)
  const [last, setLast] = useState<TestRun | null>(readLastTest);
  const finished = (run: TestRun) => { saveLastTest(run); setLast(run); setScreen({ kind: "report", run }); };

  return (
    <section className="typing-page" aria-label={t("nav.test")}>
      <TouchInput label={t("game.textLabel")} />
      {error && <p role="alert" className="notice notice-warning small">{error.text()} <button type="button" className="btn" onClick={start}>{t("common.tryAgain")}</button></p>}
      {screen.kind === "loading" && !error && <p className="muted">{t("common.loading")}</p>}
      {screen.kind === "test" && (
        <KeysGame
          key={screen.plan.lessonId}
          plan={screen.plan}
          onResult={noop}
          onLocal={noop}
          onExit={() => { setError(note("test.saveFailed")); setScreen({ kind: "loading" }); }}
          showStats={false}
          onShowStats={noop}
          lastReport={null}
          onTestResult={finished}
          testReport={last ? (close) => <TestReport run={last} onNext={null} onDone={close} /> : undefined}
        />
      )}
      {screen.kind === "report" && <TestReport run={screen.run} onNext={start} onDone={() => onNavigate("/")} />}
    </section>
  );
}

/** the last test's report, kept for a while in this browser tab */
const LAST_KEY = "tg_last_test";
const LAST_KEPT_MS = 30 * 60_000;
function saveLastTest(run: TestRun): void {
  try { sessionStorage.setItem(LAST_KEY, JSON.stringify({ at: Date.now(), run })); } catch { /* unavailable or full: kept while the page is open */ }
}
function readLastTest(): TestRun | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(LAST_KEY) ?? "null") as { at: number; run: TestRun } | null;
    return saved && Date.now() - saved.at < LAST_KEPT_MS ? saved.run : null;
  } catch { return null; }
}
// signing in or out forgets it, so it is never shown to somebody else
if (typeof window !== "undefined") window.addEventListener("tg:auth", () => { try { sessionStorage.removeItem(LAST_KEY); } catch { /* unavailable */ } });

type KeySort = { column: "letter" | "speed" | "wrong"; ascending: boolean };

/**
 * The report of one test: its figures, its timeline and its keys; nothing from earlier lessons or tests.
 * `onNext` null = the last report looked at during the next test: only Close.
 */
function TestReport({ run, onNext, onDone }: { run: TestRun; onNext: (() => void) | null; onDone: () => void }) {
  const { t } = useTranslation();
  useEnterContinue(onNext);
  const [unit, setUnit] = useState<SpeedUnit>(readUnit);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [sort, setSort] = useState<KeySort>({ column: "letter", ascending: true });
  const r = run.result;
  const text = run.tokens.map((token) => token.text).join(" ");
  const keys = Object.entries(run.presses)
    .map(([letter, presses]) => {
      const timed = presses.filter((p) => !p.miss && p.ms != null && isKeyTiming(p.ms));
      const mean = timed.length > 0 ? timed.reduce((a, p) => a + p.ms!, 0) / timed.length : null;
      const misses = presses.filter((p) => p.miss).length;
      const cpm = mean == null ? null : keyTimingCpm(mean);
      return { letter, cpm: cpm == null ? null : Math.round(cpm), misses, total: presses.length, rate: presses.length > 0 ? misses / presses.length : null };
    })
    .sort((a, b) => {
      // a key without a figure goes last whichever way; equal figures keep the alphabet
      const value = (k: typeof a) => (sort.column === "speed" ? k.cpm : sort.column === "wrong" ? k.rate : null);
      const av = value(a);
      const bv = value(b);
      if (sort.column !== "letter" && av !== bv) {
        if (av == null) return 1;
        if (bv == null) return -1;
        return (av - bv) * (sort.ascending ? 1 : -1);
      }
      return a.letter.localeCompare(b.letter, currentLocale()) * (sort.column === "letter" && !sort.ascending ? -1 : 1);
    });
  const header = (column: KeySort["column"], label: string) => {
    const active = sort.column === column;
    // the first click on speed shows the slowest first, on errors the most wrong first
    const ascending = active ? !sort.ascending : column !== "wrong";
    return (
      <th aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
        <button type="button" className="table-sort" onClick={() => setSort({ column, ascending })}>
          {label} <i className={`pi ${active ? (sort.ascending ? "pi-sort-up" : "pi-sort-down") : "pi-sort-alt"}`} aria-hidden="true" />
        </button>
      </th>
    );
  };
  const stats = [
    { label: unit.toUpperCase(), value: unit === "wpm" ? String(Math.round(r.wpm)) : String(r.cpm), tip: t(unit === "wpm" ? "report.tips.wpm" : "report.tips.cpm") },
    { label: t("common.accuracy"), value: `${Math.round(r.accuracy * 1000) / 10}%`, tip: t("report.tips.accuracy") },
    { label: t("common.errors"), value: String(r.errors), tip: t("report.tips.errors") },
    { label: t("common.time"), value: fmtDuration(r.activeMs), tip: t("report.tips.time") },
    { label: t("test.chars"), value: (r.charsTyped - r.errors).toLocaleString(currentLocale()), tip: t("test.charsTip") },
    { label: t("test.streak"), value: String(r.bestCharStreak ?? "—"), tip: t("stats.streakTitle") },
  ];
  const changeUnit = (u: SpeedUnit) => { saveUnit(u); setUnit(u); };
  return (
    <div className="card typing-result keys-result-card" data-testid="test-report">
      <button type="button" className="keys-report-x" onClick={onNext ?? onDone} aria-label={t("report.close")} title={t("report.closeTitle")}>
        <i className="pi pi-times" aria-hidden="true" />
      </button>
      <div className="keys-report-heading">
        <h2>{t("test.reportTitle")}</h2>
        <p className="muted">{t("test.reportNote")}</p>
      </div>
      <div className="keys-report-overview">
        <div className="stat-grid">{stats.map((st) => <Stat key={st.label} label={st.label} value={st.value} tip={st.tip} />)}</div>
        <div className="actions keys-unit-switch" role="group" aria-label={t("common.speedUnit")}>
          {(["cpm", "wpm"] as const).map((u) => (
            <button key={u} type="button" className={`btn${unit === u ? " btn-primary" : ""}`} aria-pressed={unit === u} onClick={() => changeUnit(u)}>{u.toUpperCase()}</button>
          ))}
        </div>
      </div>
      <LessonTimeline positions={run.timeline} text={text} unit={unit} />
      <div className="keys-next">
        <h3>{t("test.keysTitle")}</h3>
        <div className="table-wrap">
          <table className="data-table small keys-next-table">
            <thead><tr>{header("letter", t("next.key"))}{header("speed", t("next.speed"))}{header("wrong", t("next.wrong"))}</tr></thead>
            <tbody>
              {keys.flatMap((k) => {
                const row = (
                  <tr key={k.letter} className={`keys-row-click${openKey === k.letter ? " open" : ""}`} onClick={() => setOpenKey(openKey === k.letter ? null : k.letter)} title={t("next.rowTitle")}>
                    <td><button type="button" className="keys-letter keys-key-toggle" aria-expanded={openKey === k.letter} onClick={(e) => { e.stopPropagation(); setOpenKey(openKey === k.letter ? null : k.letter); }}>{k.letter.toUpperCase()}</button></td>
                    <td>{k.cpm == null ? "—" : fmtSpeed(k.cpm, unit)}</td>
                    <td>{t("next.missesOf", { misses: k.misses, total: k.total })}{k.rate != null && ` (${Math.round(k.rate * 1000) / 10}%)`}</td>
                  </tr>
                );
                return openKey === k.letter
                  ? [row, <tr key={`${k.letter}-chart`} className="keys-press-row"><td colSpan={3}><KeyPressChart letter={k.letter} presses={run.presses[k.letter] ?? []} targetCpm={r.cpm} unit={unit} /></td></tr>]
                  : [row];
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="actions">
        {onNext ? (
          <>
            <button className="btn btn-primary" onClick={onNext} data-testid="test-next" autoFocus>{t("test.again")}</button>
            <button className="btn" onClick={onDone}>{t("test.toPractice")}</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onDone} autoFocus>{t("report.close")}</button>
        )}
      </div>
    </div>
  );
}
