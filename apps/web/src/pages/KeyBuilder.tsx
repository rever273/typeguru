import { isKeyLetter, minKeyLessons } from "@typeguru/core";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Trans, useTranslation } from "react-i18next";
import { DEFAULT_DAILY_GOAL_MINUTES, type TypingLanguage } from "@typeguru/contracts";
import * as api from "../api";
import { fmtDuration } from "../format";
import i18n from "../i18n";
import type { TypingKeysResult, TypingKeysStartResponse, TypingKeyState, TypingKeyToken } from "../api";
import { Chart } from "../components/Chart";
import { LessonProgress } from "../components/LessonProgress";
import { keyFillStyle } from "../components/keyFillStyle";
import { ErrorMeter, ProgressBar, SpeedMeter, fmtSpeed, readUnit, saveUnit, type SpeedUnit } from "../components/KeyMeters";
import { readTypingTextSize } from "../components/typingTextSize";
import { TypingKeyboard, readShowKeyboard } from "../components/TypingKeyboard";
import { HOTKEYS, useEnterContinue } from "../components/hotkeys";
import { playSound } from "../practiceSounds";
import { isRetryable, keepUnsaved } from "../queue/queueRuntime";
import { localSummary, type LocalSummary } from "../queue/resultQueue";

/** a short, unobtrusive message: `show()` displays it for `ms`, then it disappears by itself */
function useToast(ms = 3000): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback(() => {
    setOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), ms);
  }, [ms]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [on, show];
}

/** a letter of another alphabet is not an error, only a reminder to switch the keyboard layout */
const SCRIPT: Record<TypingLanguage, RegExp> = { en: /\p{Script=Latin}/u, ru: /\p{Script=Cyrillic}/u };
const isForeignLetter = (key: string, lang: TypingLanguage): boolean => /\p{L}/u.test(key) && !SCRIPT[lang].test(key);

/**
 * Key Builder (keybr.com guided lessons): a short line of real words and pseudo-words made only of the open letters. A wrong key is not
 * accepted; it counts as a miss of the expected key. The time of a key is the interval since the previous correct key, only when the key
 * was hit at the first try and the interval is not a pause.
 */

/** an interval longer than this is a pause: it is neither key time nor active time */
const PAUSE_MS = 3000;
/** a letter-pair interval longer than this says nothing about the pair (as in Words and Drills) */
const MAX_PAIR_INTERVAL_MS = 2000;

interface Fact {
  hits: number;
  misses: number;
  ms: number;
  timed: number;
}

/** one press of an expected letter in a lesson: its time since the previous key (null = not timed) and whether it was a wrong key */
export interface KeyPress { ms: number | null; miss: boolean }
export type KeyPresses = Record<string, KeyPress[]>;

interface Engine {
  /** every press of each letter in order, for the per-key chart of the report */
  presses: Map<string, KeyPress[]>;
  pos: number;
  charsTyped: number;
  errors: number;
  activeMs: number;
  lastKeyAt: number | null;
  missedHere: boolean;
  facts: Map<string, Fact>;
  /** positions typed with at least one miss */
  missed: Set<number>;
  /** letter pairs inside words, as in Words and Books */
  pairs: Map<string, { count: number; totalMs: number; errors: number }>;
  charStreak: number;
  bestCharStreak: number;
  /** wrong keys per word of the text (a space belongs to the word after it), for the XP of the lesson */
  wordErrors: number[];
}

export function KeyChips({ keys, targetCpm, goalCpm, numbered = true, unit = "cpm" }: { keys: TypingKeyState[]; targetCpm: number; goalCpm: number; numbered?: boolean; unit?: SpeedUnit }) {
  const { t } = useTranslation();
  return (
    <div className={`keys-chips${numbered ? " keys-chips-row" : ""}`} style={{ "--n": keys.length } as CSSProperties} aria-label={t("chips.label")}>
      {keys.map((k, idx) => {
        // readiness = best speed against the target and recent accuracy together; 1 = the key has reached the target
        const c = k.readiness;
        const speedOk = (k.bestConfidence ?? 0) >= 1;
        const acc = k.errorRate == null ? null : Math.round((1 - k.errorRate) * 1000) / 10;
        const why = !k.included ? "" : c >= 1 ? t("chips.reached") : !speedOk ? t("chips.needsSpeed") : t("chips.needsAccuracy");
        const title = k.included
          ? `${t("chips.title", { letter: k.letter.toUpperCase(), speed: k.cpm == null ? t("chips.noData") : t("chips.speedBest", { speed: fmtSpeed(k.cpm, unit), best: fmtSpeed((k.bestConfidence ?? 0) * targetCpm, unit) }), accuracy: acc == null ? "—" : `${acc}%`, target: fmtSpeed(targetCpm, unit) })}${why}${k.focused ? t("chips.focused") : ""}`
          : t("chips.later", { letter: k.letter.toUpperCase() });
        // Match the analytics heatmap's goal-speed and accuracy readiness.
        const style = k.included && k.cpm !== null ? keyFillStyle(k.goalReadiness ?? (k.bestConfidence ?? 0) * targetCpm / goalCpm) : undefined;
        const chip = (
          <span className={`keys-chip keys-heat-key${k.included && k.cpm !== null ? "" : " off"}${k.focused ? " focused" : ""}`} style={style} title={title}>
            {k.letter}
          </span>
        );
        if (!numbered) return <span key={k.letter} className="keys-chip-solo">{chip}</span>;
        return (
          <span key={k.letter} className="keys-chip-cell">
            {chip}
            <span className="keys-chip-num">{idx + 1}</span>
          </span>
        );
      })}
    </div>
  );
}

import { cheer, dailyGoalCheer } from "../components/cheers";
import { focusTouchInput, isTouchDevice, keepCursorVisible, setTouchHandler } from "../components/touchTyping";

export interface KeysReport { result: TypingKeysResult; tokens: TypingKeyToken[]; presses: KeyPresses }

/** a finished lesson the server did not take (`unsaved`, kept for a retry) or one practised offline (never saved, no XP) */
export type LocalMode = "unsaved" | "offline";

export function KeysGame({ plan, offline = false, onResult, onLocal, onExit, showStats, onShowStats, lastReport, autoReport = false, highlightReport = false, onReportOpened }: { plan: TypingKeysStartResponse; offline?: boolean; onResult: (result: TypingKeysResult, tokens: TypingKeyToken[], presses: KeyPresses) => void; onLocal: (summary: LocalSummary, mode: LocalMode, tokens: TypingKeyToken[]) => void; onExit: () => void; showStats: boolean; onShowStats: (on: boolean) => void; lastReport: KeysReport | null; autoReport?: boolean; highlightReport?: boolean; onReportOpened?: () => void }) {
  const { t } = useTranslation();
  const [dailySeconds, setDailySeconds] = useState<number | null>(null);
  // minutes from Settings; 0 = no daily goal, nothing is shown
  const [dailyGoal, setDailyGoal] = useState(DEFAULT_DAILY_GOAL_MINUTES);
  useEffect(() => {
    let cancelled = false;
    if (!offline) void api.fetchStats("7", plan.lang).then(async (stats) => {
      if (stats.rebuilding) return;
      let seconds = stats.series.daily.at(-1)?.activeSeconds ?? 0;
      for (const other of stats.languages ?? []) if (other !== stats.language) seconds += (await api.fetchStats("7", other)).series.daily.at(-1)?.activeSeconds ?? 0;
      if (!cancelled) setDailySeconds(seconds);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [offline, plan.lang]);
  // the last report is opened over the lesson, which waits (paused) until it is closed
  const [showKeyboard] = useState(readShowKeyboard);
  const [textSize] = useState(readTypingTextSize);
  const lang: TypingLanguage = plan.lang ?? "en";
  const [reportOpen, setReportOpen] = useState(autoReport);
  const reportOpenRef = useRef(autoReport);
  const text = useMemo(() => plan.tokens.map((t) => t.text).join(" "), [plan.tokens]);
  // token index of every character (spaces belong to the following token)
  const tokenAt = useMemo(() => {
    const out: number[] = [];
    plan.tokens.forEach((t, i) => {
      if (i > 0) out.push(i);
      for (let k = 0; k < t.text.length; k++) out.push(i);
    });
    return out;
  }, [plan.tokens]);
  const engine = useRef<Engine>({ presses: new Map(), pos: 0, charsTyped: 0, errors: 0, activeMs: 0, lastKeyAt: null, missedHere: false, facts: new Map(), missed: new Set(), pairs: new Map(), charStreak: 0, bestCharStreak: 0, wordErrors: [] });
  const [, setTick] = useState(0);
  const [paused, setPaused] = useState(autoReport);
  const pausedRef = useRef(autoReport);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [layoutNotice, showLayoutNotice] = useToast();
  const finishing = useRef(false);
  const soundsRef = useRef(true);
  useEffect(() => {
    if (offline) return;
    void api.fetchSettings().then((s) => { soundsRef.current = s.values.typingSoundsEnabled ?? true; setDailyGoal(s.values.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES); }).catch(() => {});
  }, []);

  const fact = (letter: string): Fact => {
    const f = engine.current.facts.get(letter) ?? { hits: 0, misses: 0, ms: 0, timed: 0 };
    engine.current.facts.set(letter, f);
    return f;
  };

  const pressesOf = (letter: string): KeyPress[] => {
    const m = engine.current.presses;
    return m.get(letter) ?? m.set(letter, []).get(letter)!;
  };

  const finish = useCallback(() => {
    if (finishing.current) return;
    finishing.current = true;
    const e = engine.current;
    playSound("complete", soundsRef.current);
    const body = {
      activeMs: Math.round(e.activeMs),
      charsTyped: e.charsTyped,
      errors: e.errors,
      wordErrors: plan.tokens.map((_, i) => e.wordErrors[i] ?? 0),
      keys: [...e.facts].filter(([l]) => isKeyLetter(l)).map(([letter, f]) => ({ letter, hits: f.hits, misses: f.misses, meanMs: f.timed > 0 ? Math.round(f.ms / f.timed) : 0 })),
      keyStats: [...e.pairs].filter(([, f]) => f.count > 0 || f.errors > 0).map(([pair, f]) => ({ pair, ...f })),
      bestCharStreak: e.bestCharStreak,
      timezone: api.browserTimeZone(),
    };
    // offline practice never reaches the server and never enters the queue
    if (offline) { onLocal(localSummary(body), "offline", plan.tokens); return; }
    api.sendComplete(plan.lessonId, body).then((result) => {
      api.announceXp();
      cheer(dailyGoalCheer(dailySeconds, body.activeMs, dailyGoal));
      onResult(result, plan.tokens, Object.fromEntries(e.presses));
    }).catch(async (err) => {
      // the server could not take it now (network, timeout, 5xx, quota): keep it and say plainly that it is not saved
      if (!isRetryable(err)) { onExit(); return; }
      const kept = await keepUnsaved(plan.lessonId, plan.ownerTag, body);
      onLocal(kept.summary, "unsaved", plan.tokens);
    });
  }, [plan.lessonId, plan.ownerTag, plan.tokens, offline, onResult, onLocal, onExit, dailySeconds, dailyGoal]);

  const press = useCallback((key: string, at?: number) => {
    const e = engine.current;
    if (e.pos >= text.length) return;
    const now = performance.now();
    const delta = e.lastKeyAt == null ? null : now - e.lastKeyAt;
    if (delta != null && delta <= PAUSE_MS) e.activeMs += delta;
    e.lastKeyAt = now;
    e.charsTyped++;
    const expected = text[e.pos]!;
    const prev = e.pos > 0 ? text[e.pos - 1]! : " ";
    const pair = isKeyLetter(prev) && isKeyLetter(expected) ? prev + expected : null;
    const pairFacts = (p: string) => e.pairs.get(p) ?? e.pairs.set(p, { count: 0, totalMs: 0, errors: 0 }).get(p)!;
    // a capital must be typed as a capital; a small letter is accepted also with Caps Lock on
    if (key !== expected && key.toLowerCase() !== expected) {
      e.errors++;
      e.wordErrors[tokenAt[e.pos]!] = (e.wordErrors[tokenAt[e.pos]!] ?? 0) + 1;
      e.charStreak = 0;
      if (pair) pairFacts(pair).errors++;
      if (!e.missedHere && expected !== " ") { fact(expected).misses++; pressesOf(expected).push({ ms: null, miss: true }); }
      e.missedHere = true;
      e.missed.add(e.pos);
      playSound("incorrect", soundsRef.current, undefined, at);
      setWrongFlash(true);
      window.setTimeout(() => setWrongFlash(false), 150);
      setTick((t) => t + 1);
      return;
    }
    playSound("shoot", soundsRef.current, 0.05, at); // the soft key sound
    e.charStreak++;
    e.bestCharStreak = Math.max(e.bestCharStreak, e.charStreak);
    if (pair && delta != null && delta > 0 && delta <= MAX_PAIR_INTERVAL_MS) {
      const pf = pairFacts(pair);
      pf.count++;
      pf.totalMs += Math.round(delta);
    }
    if (expected !== " ") {
      const f = fact(expected);
      f.hits++;
      const timed = !e.missedHere && delta != null && delta <= PAUSE_MS && e.pos > 0;
      if (timed) {
        f.ms += delta;
        f.timed++;
      }
      pressesOf(expected).push({ ms: timed ? Math.round(delta) : null, miss: false });
    }
    e.missedHere = false;
    e.pos++;
    setTick((t) => t + 1);
    if (e.pos >= text.length) finish();
  }, [text, tokenAt, finish]);

  const togglePause = useCallback(() => setPaused((p) => {
    pausedRef.current = !p;
    engine.current.lastKeyAt = null; // the interval across a pause is never key time
    return !p;
  }), []);

  const openReport = useCallback(() => {
    onReportOpened?.();
    pausedRef.current = true;
    engine.current.lastKeyAt = null;
    setPaused(true);
    reportOpenRef.current = true;
    setReportOpen(true);
  }, [onReportOpened]);
  const closeReport = useCallback(() => { reportOpenRef.current = false; setReportOpen(false); pausedRef.current = false; setPaused(false); }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.getModifierState("AltGraph") || ev.isComposing) return;
      if (reportOpenRef.current) {
        if (ev.key === "Escape") { ev.preventDefault(); closeReport(); }
        return;
      }
      if (ev.key === "Escape" || ev.key === HOTKEYS.pause) { ev.preventDefault(); if (!ev.repeat) togglePause(); return; }
      if (ev.key === "Backspace") { ev.preventDefault(); return; } // a wrong key is never accepted: nothing to delete
      if (ev.key.length !== 1) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat) return;
      type(ev.key, ev.timeStamp);
    };
    // one typed character, from a key or from the on-screen keyboard of a phone
    const type = (char: string, at: number) => {
      if (reportOpenRef.current || finishing.current) return;
      if (isForeignLetter(char, lang)) { showLayoutNotice(); return; }
      if (pausedRef.current) return;
      press(char, at);
    };
    setTouchHandler(type);
    // before the first key of the lesson no time runs, so leaving the window does not need a pause
    const onBlur = () => { engine.current.lastKeyAt = null; if (engine.current.charsTyped === 0) return; pausedRef.current = true; setPaused(true); };
    const onHide = () => { if (document.visibilityState === "hidden") onBlur(); };
    window.addEventListener("keydown", onKey, { capture: true });
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onHide);
    return () => { setTouchHandler(null); window.removeEventListener("keydown", onKey, { capture: true }); window.removeEventListener("blur", onBlur); document.removeEventListener("visibilitychange", onHide); };
  }, [press, togglePause, showLayoutNotice, closeReport, lang]);

  const [touch] = useState(isTouchDevice);
  useEffect(keepCursorVisible, [engine.current.pos]);

  const currentIndex = tokenAt[Math.min(engine.current.pos, text.length - 1)] ?? 0;

  const e = engine.current;
  const correct = e.charsTyped - e.errors;
  const cpm = e.activeMs >= 3000 ? Math.round(correct / (e.activeMs / 60000)) : null;
  const focused = plan.keys.find((k) => k.focused)?.letter ?? null;
  const next = e.pos < text.length ? text[e.pos]! : null;
  let offset = 0;

  return (
    <div className="typing-game keys-game" data-no-word style={{ userSelect: "none" }}>
      <div className="typing-game-bar">
        <span>{t("game.currentLesson", { number: String(plan.lessonNumber).padStart(2, "0") })}</span>
        {dailyGoal > 0 && <span className="typing-daily-goal muted small">
          {dailySeconds === null ? t("game.dailyUnavailable") : t("game.dailyGoal", { minutes: Math.floor(dailySeconds / 60), goal: dailyGoal, percent: Math.round(dailySeconds / (dailyGoal * 60) * 100) })}
          <span className="typing-daily-goal-track" aria-hidden="true"><span style={{ width: `${Math.min(100, (dailySeconds ?? 0) / (dailyGoal * 60) * 100)}%` }} /></span>
        </span>}
        {offline && <span className="notice notice-warning small" role="status" data-testid="offline-banner">{t("game.offlineBanner")}</span>}
        <span className="muted small" title={t("game.targetTitle")}>{t("game.targetLine", { cpm: plan.targetCpm, wpm: Math.round(plan.targetCpm / 5), goal: Math.round(plan.goalCpm / 5) })}{focused ? <> · {t("game.focus")} <b className="keys-focus-letter">{focused}</b></> : null}</span>
        <span className="muted small typing-live">{t("game.speed", { value: cpm === null ? "—" : `${cpm} CPM` })}</span>
        <span className="actions">
          <ShowStatsToggle checked={showStats} onChange={onShowStats} />
          <button className={`btn${highlightReport && lastReport ? " keys-report-hint" : ""}`} onClick={openReport} disabled={!lastReport} title={lastReport ? t("game.lastReportTitle") : t("game.noReportTitle")} data-testid="keys-last-report">{t("game.lastReport")}</button>
          <button className="btn" onClick={togglePause} title="F2">{paused ? t("game.resume") : t("game.pause")} (F2)</button>
        </span>
      </div>
      <KeyChips keys={plan.keys} targetCpm={plan.targetCpm} goalCpm={plan.goalCpm} />
      <div className="typing-stage">
        <div className={`keys-text${wrongFlash ? " wrong" : ""}`} style={{ "--typing-font-scale": textSize / 100 } as CSSProperties} aria-label={t("game.textLabel")} onClick={focusTouchInput}>
          {plan.tokens.map((tok, i) => {
            const start = offset;
            offset = start + tok.text.length + 1;
            const last = i === plan.tokens.length - 1;
            const kind = tok.kind === "pseudo" ? "pseudo" : "real";
            const cls = (p: number) => `keys-char${p === e.pos ? " cursor" : ""}${p < e.pos ? (e.missed.has(p) ? " typed missed" : " typed") : ""}`;
            return (
              <span key={i} className={`keys-token ${kind}${i === currentIndex ? " current" : ""}`} title={kind === "pseudo" ? t("game.pseudoTitle") : undefined}>
                <span className="keys-word">
                  <span className="keys-letters">
                    {[...tok.text].map((ch, k) => <span key={k} className={cls(start + k)}>{ch}</span>)}
                  </span>
                  {!last && <span className={`${cls(start + tok.text.length)} space`}>{"\u00a0"}</span>}
                </span>
              </span>
            );
          })}
        </div>
        <LessonProgress position={e.pos} total={text.length} />
        {touch && <button type="button" className="btn btn-primary keys-tap" onClick={focusTouchInput} data-testid="keys-tap">{t("game.tapToType")}</button>}
        {paused && <div className="typing-paused" role="status">{t("game.paused")}</div>}
        {layoutNotice && <div className="typing-toast" role="status">{t(`game.layoutHint_${lang}`)}</div>}
      </div>
      <p className="muted small"><Trans i18nKey={`game.help_${lang}`} components={{ real: <span className="keys-legend real" />, pseudo: <span className="keys-legend pseudo" /> }} /></p>
      {showKeyboard && <TypingKeyboard next={paused ? null : next} lang={lang} />}
      {reportOpen && lastReport && (
        <div className="keys-report-backdrop" role="dialog" aria-modal="true" aria-label={t("game.previousReport")}>
          <KeysResultView result={lastReport.result} tokens={lastReport.tokens} presses={lastReport.presses} onNext={null} onDone={closeReport} showStats={showStats} onShowStats={onShowStats} />
        </div>
      )}
    </div>
  );
}

export function Stat({ label, value, tip }: { label: string; value: string; tip: string }) {
  return <div className="stat typing-stat" tabIndex={0} role="group" aria-label={`${label}: ${value}. ${tip.replace(/\n/g, " ")}`} data-tip={tip}><span className="stat-num">{value}</span><span className="stat-label">{label}</span></div>;
}

const pct = (v: number): string => `${Math.round(v * 1000) / 10}%`;
/** an estimate needs this many lessons with the key (keybr's learning-rate fit) */
const MIN_ESTIMATE_LESSONS = 5;

/** the two goals (all 26 keys, the goal speed) and the next letter, each as a bar */
function GoalBars({ result }: { result: TypingKeysResult }) {
  const { t } = useTranslation();
  const open = result.keys.filter((k) => k.included).length;
  const next = result.nextKey;
  return (
    <div className="keys-goals" data-testid="keys-goals">
      <div className="keys-goal">
        <span>{t("report.allKeys")}</span>
        <ProgressBar value={open / result.keys.length} label={t("report.keysOpen")} />
        <b>{t("report.ofTotal", { value: open, total: result.keys.length })}</b>
      </div>
      <div className="keys-goal">
        <span>{t("report.speedGoal")}</span>
        <ProgressBar value={result.currentCpm / result.goalCpm} label={t("report.speedAgainstGoal")} />
        <b>{t("report.wpmOfGoal", { current: Math.round(result.currentCpm / 5), goal: Math.round(result.goalCpm / 5) })}</b>
      </div>
      {next.letter != null && (
        <div className="keys-goal">
          <span>
            {t("report.nextKey")} <b className="keys-focus-letter">{next.letter}</b>
          </span>
          <ProgressBar value={next.progress} label={t("report.progressToNext")} />
          <b>{Math.round(next.progress * 100)}%</b>
        </div>
      )}
    </div>
  );
}

/** one key in one lesson: the speed of each press (line), its running average (thick line) and the wrong presses (red bars) */
function KeyPressChart({ letter, presses, targetCpm, unit }: { letter: string; presses: KeyPress[]; targetCpm: number; unit: SpeedUnit }) {
  const { t } = useTranslation();
  const upper = letter.toUpperCase();
  if (presses.length === 0) return <p className="muted small">{t("press.notTyped", { letter: upper })}</p>;
  let sum = 0;
  let count = 0;
  const points = presses.map((p, i) => {
    const cpm = p.ms != null && p.ms > 0 ? Math.round(60000 / p.ms) : null;
    if (p.ms != null && p.ms > 0) { sum += p.ms; count++; }
    const avg = count > 0 ? Math.round(60000 / (sum / count)) : null;
    return {
      key: String(i),
      label: String(i + 1),
      bar: p.miss ? 1 : null,
      line: cpm,
      line2: targetCpm,
      line3: avg,
      tip: [t("press.tip", { number: i + 1, letter: upper }), p.miss ? t("press.wrongFirst") : cpm == null ? t("press.notTimed") : fmtSpeed(cpm, unit), avg == null ? t("press.averageNone") : t("press.average", { speed: fmtSpeed(avg, unit) })],
    };
  });
  const top = Math.max(targetCpm, ...points.map((p) => p.line ?? 0)) * 1.1;
  return (
    <div className="keys-press-chart" onClick={(e) => e.stopPropagation()}>
      <h4 className="chart-title">{t("press.title", { letter: upper })}</h4>
      <Chart
        ariaLabel={t("press.aria", { letter })}
        height={220}
        bars={{ color: "#ef7777", format: (v) => (v >= 1 ? t("press.wrong") : v === 0 ? "0" : ""), max: 1 }}
        line={{ color: "#6ab7ff", format: (v) => fmtSpeed(v, unit), max: top }}
        line2={{ color: "#f3c94d", format: (v) => fmtSpeed(v, unit) }}
        line3={{ color: "#1d4ed8" }}
        connectGaps
        points={points}
        legend={t("press.legend", { target: fmtSpeed(targetCpm, unit) })}
      />
    </div>
  );
}

/** how to read the bars of the table */
function MeterLegend() {
  return (
    <p className="muted small keys-meter-legend">
      <Trans i18nKey="next.legend" components={{ b: <b />, target: <span className="kmeter-key target" />, goal: <span className="kmeter-key goal" />, limit: <span className="kmeter-key limit" /> }} />
    </p>
  );
}

/** what the next letter waits for: each open key's speed and accuracy against the stage, this lesson's numbers and an outlook */
function NextKeyPanel({ next, presses, goalCpm, unit, onUnit }: { next: TypingKeysResult["nextKey"]; presses: KeyPresses; goalCpm: number; unit: SpeedUnit; onUnit: (u: SpeedUnit) => void }) {
  const { t } = useTranslation();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const sp = (cpm: number) => fmtSpeed(cpm, unit);
  const target = next.targetCpm;
  const limit = 1 - next.minAccuracy;
  const blockers = next.keys.filter((k) => !k.speedReached);
  const acc = next.accuracy;
  // the keys that pull the overall accuracy down: above the limit themselves, most wrong first
  const sloppy = next.keys.filter((k) => k.errorRate != null && k.errorRate > limit + 1e-9).sort((a, b) => b.errorRate! - a.errorRate!);
  const lessonRateOf = (k: (typeof next.keys)[number]) => (k.lesson && k.lesson.hits + k.lesson.misses > 0 ? k.lesson.misses / (k.lesson.hits + k.lesson.misses) : null);
  // one scale for all the speed bars, and one for each kind of error bars: the biggest value of the table fills its bar
  const speedMax = Math.max(goalCpm, ...next.keys.flatMap((k) => [k.bestCpm ?? 0, k.lesson?.cpm ?? 0]));
  const judgedErrMax = Math.max(limit, acc.errorRate ?? 0, ...next.keys.map((k) => k.errorRate ?? 0));
  const lessonErrMax = Math.max(limit, ...next.keys.map((k) => lessonRateOf(k) ?? 0));
  const sloppyText = sloppy.map((k) => `${k.letter.toUpperCase()} ${pct(k.errorRate!)}`).join(", ");
  return (
    <div className="keys-next" data-testid="keys-next-key">
      <div className="keys-table-tools">
        <MeterLegend />
        <div className="actions keys-unit-switch" role="group" aria-label={t("common.speedUnit")}>
          <button type="button" className={`btn${unit === "cpm" ? " btn-primary" : ""}`} aria-pressed={unit === "cpm"} onClick={() => onUnit("cpm")} title={t("next.cpmTitle")}>CPM</button>
          <button type="button" className={`btn${unit === "wpm" ? " btn-primary" : ""}`} aria-pressed={unit === "wpm"} onClick={() => onUnit("wpm")} title={t("next.wpmTitle")}>WPM</button>
        </div>
      </div>
      <div className="table-wrap">
        <table className="data-table small keys-next-table">
          <thead>
            <tr>
              <th rowSpan={2}>{t("next.key")}</th>
              <th colSpan={2} className="keys-th-group">
                {t("next.judged")}
              </th>
              <th colSpan={2} className="keys-th-group">
                {t("next.thisLesson")}
              </th>
              <th colSpan={2} className="keys-th-group">
                {t("next.done")}
              </th>
            </tr>
            <tr>
              <th title={t("next.avgSpeedTitle")}>
                {t("next.avgSpeed")}
              </th>
              <th title={t("next.avgWrongTitle")}>{t("next.avgWrong")}</th>
              <th>{t("next.speed")}</th>
              <th>{t("next.wrong")}</th>
              <th title={t("next.speedColTitle")}>
                {t("next.speed")}
                <br />
                <span className="muted">{t("next.eachKey", { speed: sp(target) })}</span>
              </th>
              <th title={t("next.accColTitle")}>
                {t("common.accuracy")}
                <br />
                <span className="muted">{t("next.allTogether", { limit: pct(limit) })}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {next.keys.flatMap((k) => {
              const l = k.lesson;
              const lessonRate = lessonRateOf(k);
              const above = sloppy.includes(k);
              const left =
                k.lessonsNeeded > 0
                  ? t("next.moreNeeded", { count: k.lessonsNeeded })
                  : k.lessonsLeft != null
                  ? t("next.atPace", { count: k.lessonsLeft })
                  : k.lessons < MIN_ESTIMATE_LESSONS
                    ? t("next.estimateAfter", { min: MIN_ESTIMATE_LESSONS, done: k.lessons })
                    : t("next.noEstimate");
              const row = (
                <tr key={k.letter} className={`${k.speedReached ? "keys-row-ok" : "keys-row-blocked"} keys-row-click${openKey === k.letter ? " open" : ""}`} onClick={() => setOpenKey(openKey === k.letter ? null : k.letter)} title={t("next.rowTitle")}>
                  <td>
                    <b className="keys-focus-letter">{k.letter}</b>
                  </td>
                  <td>
                    {k.bestCpm == null ? "—" : fmtSpeed(k.bestCpm, unit, false)}
                    {k.cpm != null && <span className="keys-sub">{t("next.averageNow", { speed: fmtSpeed(k.cpm, unit, false) })}</span>}
                    {k.bestCpm != null && <SpeedMeter cpm={k.bestCpm} targetCpm={target} goalCpm={goalCpm} max={speedMax} unit={unit} label={t("next.bestAverage", { letter: k.letter })} />}
                  </td>
                  <td>
                    {k.errorRate == null ? "—" : pct(k.errorRate)}
                    {k.errorRate != null && <ErrorMeter rate={k.errorRate} limit={limit} max={judgedErrMax} label={t("next.avgWrongLabel", { letter: k.letter })} />}
                  </td>
                  <td>
                    {l?.cpm != null ? sp(l.cpm) : "—"}
                    {l?.cpm != null && <SpeedMeter cpm={l.cpm} targetCpm={target} goalCpm={goalCpm} max={speedMax} unit={unit} label={t("next.lessonSpeedLabel", { letter: k.letter })} />}
                  </td>
                  <td>
                    {l ? `${t("next.missesOf", { misses: l.misses, total: l.hits + l.misses })}${lessonRate != null ? ` (${pct(lessonRate)})` : ""}` : t("next.notInText")}
                    {lessonRate != null && <ErrorMeter rate={lessonRate} limit={limit} max={lessonErrMax} label={t("next.lessonWrongLabel", { letter: k.letter })} />}
                  </td>
                  <td className={k.speedReached ? "ok" : "bad"}>
                    <b>
                      {k.speedReached ? "✓" : "✗"} {k.bestCpm == null ? "—" : fmtSpeed(k.bestCpm, unit, false)} {k.bestCpm != null && k.bestCpm >= target ? "≥" : "<"} {fmtSpeed(target, unit, false)}
                    </b>
                    {!k.speedReached && <span className="keys-sub">{left}</span>}
                    {k.bestCpm != null && <SpeedMeter cpm={k.bestCpm} targetCpm={target} goalCpm={goalCpm} max={speedMax} unit={unit} label={t("next.bestAverage", { letter: k.letter })} />}
                  </td>
                  <td className={above ? "warn" : "muted"}>
                    {k.errorRate == null ? "—" : `${pct(k.errorRate)} ${above ? ">" : "≤"} ${pct(limit)}`}
                    <span className="keys-sub">{above ? t("next.raises") : t("next.helps")}</span>
                    {k.errorRate != null && <ErrorMeter rate={k.errorRate} limit={limit} max={judgedErrMax} label={t("next.avgWrongLabel", { letter: k.letter })} />}
                  </td>
                </tr>
              );
              return openKey === k.letter ? [row, (
                <tr key={`${k.letter}-chart`} className="keys-press-row">
                  <td colSpan={7}><KeyPressChart letter={k.letter} presses={presses[k.letter] ?? []} targetCpm={target} unit={unit} /></td>
                </tr>
              )] : [row];
            })}
            <tr className={`keys-total-row ${acc.reached && blockers.length === 0 ? "keys-row-ok" : "keys-row-blocked"}`} data-testid="keys-total-row">
              <td>
                <b>{t("next.all")}</b>
              </td>
              <td>
                {t("next.fastEnough", { fast: next.keys.length - blockers.length, total: next.keys.length })}
              </td>
              <td>
                {acc.errorRate == null ? "—" : pct(acc.errorRate)}
                <span className="keys-sub">{t("next.allWrong")}</span>
                {acc.errorRate != null && <ErrorMeter rate={acc.errorRate} limit={limit} max={judgedErrMax} label={t("next.allWrongLabel")} />}
              </td>
              <td colSpan={2} className="muted">
                {t("next.notJudged")}
              </td>
              <td className={blockers.length === 0 ? "ok" : "bad"}>
                <b>{blockers.length === 0 ? `✓ ${t("next.everyKey")}` : `✗ ${t("next.waitingFor", { keys: blockers.map((k) => k.letter.toUpperCase()).join(", ") })}`}</b>
              </td>
              <td className={acc.reached ? "ok" : "bad"}>
                <b>
                  {acc.reached ? "✓" : "✗"} {acc.errorBound == null ? "—" : pct(acc.errorBound)} {acc.reached ? "≤" : ">"} {pct(limit)}
                </b>
                {acc.errorBound != null && <ErrorMeter rate={acc.errorBound} limit={limit} max={judgedErrMax} label={t("next.chanceLabel")} />}
                {acc.errorRate != null && acc.errorBound != null && (
                  <>
                    <span className="keys-sub">{t("next.measured", { value: pct(acc.errorRate) })}</span>
                    <span className="keys-sub">{t("next.afterChance", { value: pct(acc.errorBound) })}</span>
                    {!acc.reached && sloppy.length > 0 && <span className="keys-sub">{t("next.fewerMistakes", { keys: sloppy.map((k) => k.letter.toUpperCase()).join(", ") })}</span>}
                  </>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="keys-explanation">
      {next.letter == null ? (
        <p className="small">{t("next.allOpen", { speed: sp(target), total: next.keys.length })}</p>
      ) : blockers.length === 0 && acc.reached ? (
        <p className="small">
          <b>{t("next.allReached")}</b>
        </p>
      ) : (
        <>
          <p className="small">
            <b>
              <Trans i18nKey="next.toOpen" values={{ letter: next.letter }} components={{ key: <span className="keys-focus-letter" /> }} />
            </b>
          </p>
          <ul className="small keys-need">
            <li>
              <Trans i18nKey="next.needSpeed" count={minKeyLessons(next.keys.length)} values={{ speed: sp(target) }} components={{ b: <b /> }} />
            </li>
            <li>
              <Trans i18nKey="next.needAccuracy" values={{ limit: pct(limit) }} components={{ b: <b /> }} />
            </li>
          </ul>
          <p className="small">
            <b>{t("next.stillToDo")}</b>
          </p>
          <ul className="small keys-waiting" data-testid="keys-waiting">
            {!acc.reached && (
              <li>
                <b>{t("next.allOpenKeys")}</b> {t("next.accuracyWrong", { value: acc.errorRate == null ? "—" : pct(acc.errorRate) })}
                {acc.errorBound != null && <>{t("next.surely", { bound: pct(acc.errorBound), limit: pct(limit) })}</>}
                {sloppyText && <span className="muted">{t("next.mostMistakes", { keys: sloppyText })}</span>}
              </li>
            )}
            {blockers.map((k) => {
              const speedPart = t("next.speedPart", { best: k.bestCpm == null ? "—" : fmtSpeed(k.bestCpm, unit, false), target: sp(target) });
              const est =
                k.lessonsNeeded > 0
                  ? t("next.moreWithKey", { count: k.lessonsNeeded, min: minKeyLessons(next.keys.length) })
                  : k.lessonsLeft != null
                  ? t("next.aboutPace", { count: k.lessonsLeft })
                  : k.lessons < MIN_ESTIMATE_LESSONS
                      ? t("next.noEstimateYet", { done: k.lessons, min: MIN_ESTIMATE_LESSONS })
                      : t("next.noEstimate");
              return (
                <li key={k.letter}>
                  <b className="keys-focus-letter">{k.letter}</b> — {speedPart} · <span className="muted">{est}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="muted small">
        {t("next.explanation", { limit: pct(limit), min: minKeyLessons(next.keys.length) })}
      </p>
      </div>
    </div>
  );
}

/** whether the report opens after each lesson; kept in this browser. Off: the next lesson starts at once and the last report stays one click away */
const STATS_KEY = "tg_keys_show_stats";
export const readShowStats = (): boolean => { try { return localStorage.getItem(STATS_KEY) === "1"; } catch { return false; } };
export const saveShowStats = (on: boolean): void => { try { localStorage.setItem(STATS_KEY, on ? "1" : "0"); } catch { /* unavailable */ } };

export function ShowStatsToggle({ checked, onChange, showIcon = false }: { checked: boolean; onChange: (on: boolean) => void; showIcon?: boolean }) {
  const { t } = useTranslation();
  return (
    <label className="keys-show-stats" title={t("report.showReportTitle")}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="keys-show-stats" /> {showIcon && <i className="pi pi-chart-bar" aria-hidden="true" />} {showIcon ? t("report.showReport") : t("report.showReportShort")}
    </label>
  );
}

/** `onNext` null = the report is only being looked at (the last one, opened during a lesson): it has a Close button and no next lesson */
export function KeysResultView({ result, tokens, presses, onNext, onDone, showStats, onShowStats }: { result: TypingKeysResult; tokens: TypingKeyToken[]; presses: KeyPresses; onNext: (() => void) | null; onDone: () => void; showStats: boolean; onShowStats: (on: boolean) => void }) {
  const { t } = useTranslation();
  useEnterContinue(onNext);
  useEffect(() => {
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = document.querySelector<HTMLElement>(".keys-report-backdrop");
      const items = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
      if (!items?.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", trap, true);
    return () => window.removeEventListener("keydown", trap, true);
  }, []);
  const [unit, setUnit] = useState<SpeedUnit>(readUnit);
  const changeUnit = (u: SpeedUnit) => { saveUnit(u); setUnit(u); };
  const diff = result.previousCpm != null ? result.cpm - result.previousCpm : null;
  const g = result.goalForecast;
  const open = result.keys.filter((k) => k.included).length;
  const focus = result.keys.find((k) => k.focused)?.letter ?? null;
  const stats = [
    { label: "WPM", value: String(result.wpm), tip: t("report.tips.wpm") },
    { label: "CPM", value: String(result.cpm), tip: t("report.tips.cpm") },
    { label: t("common.accuracy"), value: `${Math.round(result.accuracy * 1000) / 10}%`, tip: t("report.tips.accuracy") },
    { label: t("common.errors"), value: String(result.errors), tip: t("report.tips.errors") },
    { label: t("common.time"), value: fmtDuration(result.activeMs), tip: t("report.tips.time") },
    { label: t("report.yourSpeed"), value: `${Math.round(result.currentCpm / 5)} WPM`, tip: t("report.tips.current") },
    { label: "XP", value: `+${result.xpAwarded}`, tip: t("report.tips.xp") },
    { label: t("report.lessonsToday"), value: String(result.lessonsToday), tip: t("report.tips.today") },
  ];
  return (
    <div className="card typing-result keys-result-card">
      {<button type="button" className="keys-report-x" onClick={onDone} aria-label={t("report.close")} title={t("report.closeTitle")} autoFocus><i className="pi pi-times" aria-hidden="true" /></button>}
      <p className="muted small">{t("report.summary", { number: String(result.lessonNumber).padStart(2, "0"), open, total: result.keys.length })}{focus ? t("report.nextFocus", { letter: focus.toUpperCase() }) : ""}{t("report.summaryTargets", { target: fmtSpeed(result.targetCpm, unit), goal: fmtSpeed(result.goalCpm, unit) })}</p>
      <div className="stat-grid" style={{ gridTemplateColumns: `repeat(${Math.ceil(stats.length / 2)}, minmax(0, 1fr))` }}>
        {stats.map((st) => <Stat key={st.label} label={st.label} value={st.value} tip={st.tip} />)}
      </div>
      {diff != null && <p className={`small typing-compare ${diff >= 0 ? "faster" : "slower"}`}>{t("report.compare", { diff: diff >= 0 ? `+${diff}` : diff })}</p>}
      {result.newKeys.length > 0 && <p className="small typing-compare faster" data-testid="keys-new">{t("report.newKey", { keys: result.newKeys.map((k) => k.toUpperCase()).join(", "), cpm: result.targetCpm })}</p>}
      {g && <p className="small">{g.lessonsToGoal === 0 ? t("report.goalReached") : g.lessonsToGoal != null ? t("report.goalPace", { lessons: g.lessonsToGoal, hours: g.hoursToGoal, wpm: Math.round(result.goalCpm / 5) }) : t("report.noTrend")}</p>}
      {result.xpWords && <p className="small muted xp-words" data-testid="keys-xp-words">{t("report.xpWords", { clean: result.xpWords.clean, one: result.xpWords.one, many: result.xpWords.many })}</p>}
      <GoalBars result={result} />
      <NextKeyPanel next={result.nextKey} presses={presses} goalCpm={result.goalCpm} unit={unit} onUnit={changeUnit} />
      <div className="actions">
        {onNext ? (
          <>
            <button className="btn btn-primary" onClick={onNext} data-testid="keys-next" autoFocus>{t("report.nextLesson")}</button>
            <button className="btn" onClick={onDone} data-testid="typing-done">{t("report.backToPractice")}</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onDone} data-testid="keys-report-close">{t("report.close")}</button>
        )}
        <ShowStatsToggle checked={showStats} onChange={onShowStats} />
      </div>
    </div>
  );
}
