import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TestTyped } from "@typeguru/contracts";
import { isPlainText, testPassage, testTokens } from "@typeguru/core";
import * as api from "../api";
import type { TypingKeysStartResponse } from "../api";
import { errorNote, note, type Note } from "../i18n/errors";
import { TouchInput } from "../components/touchTyping";
import { KeysGame, type TestRun } from "./KeyBuilder";
import { TestChoice, readTestText, saveTestText, useBookName, type BookSource, type TestText } from "../components/TestChoice";
import { TestReport } from "./test/TestReport";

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
      {screen.kind === "loading" && !error && <div className="muted test-loading">{t("common.loading")}</div>}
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
