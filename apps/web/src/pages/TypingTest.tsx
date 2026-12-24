import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TEST_TOP_MIN_ACCURACY, type TestTyped } from "@typeguru/contracts";
import { isKeyTiming, isPlainText, keyTimingCpm, testPassage, testTokens } from "@typeguru/core";
import * as api from "../api";
import type { TypingKeysStartResponse } from "../api";
import { errorNote, note, type Note } from "../i18n/errors";
import { currentLocale } from "../i18n";
import { fmtDuration } from "../format";
import { TouchInput } from "../components/touchTyping";
import { LessonTimeline } from "../components/LessonTimeline";
import { useEnterContinue } from "../components/hotkeys";
import { fmtSpeed, useSpeedUnit } from "../components/KeyMeters";
import { SpeedUnitSwitch } from "../components/SpeedUnitSwitch";
import { KeysGame, type TestRun } from "./KeyBuilder";
import { TestChoice, readTestText, saveTestText, useBookName, type BookSource, type TestText } from "../components/TestChoice";
import { Stat } from "./KeysResult";
import { Chart } from "../components/Chart";
import { speedValue } from "../components/statsSpeed";

type Screen = { kind: "loading" } | { kind: "test"; issued: api.TypingTestStartResponse } | { kind: "report"; run: TestRun };

/** a test is typed by the same view as a lesson; the parts of a lesson plan it does not use are empty */
const planOf = (r: api.TypingTestStartResponse, tokens: api.TypingKeyToken[]): TypingKeysStartResponse => ({ lessonId: r.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens, lang: r.lang });

/**
 * Test (D134): one to three minutes of common words, or of a passage of a book (D236), with every letter open. Its result is saved apart from the practice: no XP, no level, no
 * effect on the Key Builder, the statistics or Top. The report shows this one test only. The server gives the words and the passages of every
 * length together, so any switch above the text (D245) works here at once.
 */
export function TypingTest({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [error, setError] = useState<Note | null>(null);
  // each start replaces the previous test on the server: only the answer to the latest request is shown
  const latest = useRef(0);
  /** the chosen text: its kind and length, and whether it has capitals, marks and numbers */
  const [chosen, setChosen] = useState<TestText>(readTestText);
  // one start at a time: each deletes the test before it, so two on their way could leave a text on screen that the server no longer has
  const busy = useRef(false);
  const again = useRef(false);
  const start = useCallback(() => {
    if (busy.current) {
      again.current = true;
      return;
    }
    const send = () => {
      const request = ++latest.current;
      busy.current = true;
      setError(null);
      // a new text asked for in the middle of a test (Ctrl+Right): the old one stays on screen until the new one is here, so nothing blinks
      setScreen((now) => (now.kind === "test" ? now : { kind: "loading" }));
      api.startTest()
        .then((issued) => { if (request === latest.current && !again.current) setScreen({ kind: "test", issued }); })
        .catch((e) => { if (request === latest.current && !again.current) setError(errorNote(e)); })
        .finally(() => {
          busy.current = false;
          if (!again.current) return;
          again.current = false;
          send();
        });
    };
    send();
  }, []);
  useEffect(() => start(), [start]);
  const issued = screen.kind === "test" ? screen.issued : null;
  const shown = useRef(issued);
  useEffect(() => { shown.current = issued; }, [issued]);
  // which of the issued texts is on the screen; the words when the layout has no books
  const kind = issued?.books ? chosen.kind : "words";
  const typed = useMemo((): TestTyped => ({ kind, minutes: chosen.minutes, ...chosen[kind] }), [kind, chosen]);
  // a new object begins the typing anew
  const plan = useMemo(() => {
    const tokens = issued && testTokens(issued.words, issued.books ?? [], typed, issued.lang);
    return tokens && planOf(issued, tokens);
  }, [issued, typed]);
  const passage = kind === "books" ? testPassage(issued?.books ?? [], typed) : undefined;
  const book: BookSource | undefined = passage && { title: passage.title, author: passage.author, chapter: passage.chapter };
  const bestWpm = issued && plan ? (isPlainText(plan.tokens) ? issued.best.plain : issued.best.extra) : null;
  const bookName = useBookName();
  const choose = (next: TestText) => {
    setChosen(next);
    saveTestText(next);
  };
  const noop = useCallback(() => undefined, []);
  /** Ctrl+Left: the same test again from its start */
  const [restarts, setRestarts] = useState(0);
  // the last test's report stays one click away while the next test is typed, and after a look at another page (this tab only)
  const [last, setLast] = useState<TestRun | null>(readLastTest);
  // a finished test's report is not covered by a new text asked for just before the end (Ctrl+Right): that answer is dropped
  const finished = (result: TestRun, source: BookSource | undefined) => { const run = { ...result, bestWpm, source }; latest.current++; again.current = false; saveLastTest(run); setLast(run); setScreen({ kind: "report", run }); };

  return (
    <section className="typing-page" aria-label={t("nav.test")}>
      <TouchInput label={t("game.textLabel")} />
      {error && <p role="alert" className="notice notice-warning small">{error.text()} <button type="button" className="btn" onClick={() => start()}>{t("common.tryAgain")}</button></p>}
      {screen.kind === "loading" && !error && <p className="muted">{t("common.loading")}</p>}
      {screen.kind === "test" && plan && (
        <KeysGame
          key={`${screen.issued.testId}-${restarts}`}
          plan={plan}
          onResult={noop}
          onLocal={noop}
          onExit={() => { if (busy.current || shown.current !== screen.issued) return; /* a new text is on its way or here already: the old one was given up */ setError(note("test.saveFailed")); setScreen({ kind: "loading" }); }}
          showStats={false}
          onShowStats={noop}
          lastReport={null}
          onTestResult={(run) => finished(run, book)}
          testBestCpm={bestWpm === null ? null : bestWpm * 5}
          testTyped={typed}
          testSource={screen.issued.books && <p className="test-book" title={book && bookName(book)} data-testid="test-book">{book ? bookName(book) : "\u00a0" /* the line keeps its place under the words */}</p>}
          testChoice={(finishing) => <TestChoice text={typed.kind === chosen.kind ? chosen : { ...chosen, kind: typed.kind }} books={screen.issued.books !== undefined} onChange={(next) => { if (!finishing()) choose(next); /* the typed test is being saved */ }} />}
          onRestart={() => setRestarts((n) => n + 1)}
          onNewText={() => start()}
          testReport={last ? (close) => <TestReport run={last} onNext={null} onDone={close} /> : undefined}
        />
      )}
      {screen.kind === "report" && <TestReport run={screen.run} onNext={() => start()} onDone={() => onNavigate("/")} />}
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
function TestReport({ run, onNext, onDone }: { run: TestRun; onNext: (() => void) | null; onDone: () => void }) {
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
            label: k.letter.toUpperCase(),
            bar: k.best == null ? null : speedValue(k.best, unit),
            bar2: k.mean == null ? null : speedValue(k.mean, unit),
            line2: speedValue(r.cpm, unit),
            tip: [k.letter.toUpperCase(), t("test.tipBest", { value: k.best == null ? "—" : fmtSpeed(k.best, unit) }), t("test.tipMean", { value: k.mean == null ? "—" : fmtSpeed(k.mean, unit) }), t("test.tipOverall", { value: fmtSpeed(r.cpm, unit) })],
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
            label: k.letter.toUpperCase(),
            bar: k.hits,
            bar2: k.misses,
            line: k.hits + k.misses > 0 ? Math.round((k.hits / (k.hits + k.misses)) * 1000) / 10 : null,
            tip: [k.letter.toUpperCase(), t("test.tipPresses", { value: k.hits }), t("test.tipWrong", { value: k.misses, percent: k.hits + k.misses > 0 ? Math.round((k.misses / (k.hits + k.misses)) * 1000) / 10 : 0 })],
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
