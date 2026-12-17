import type { Stats, TypingKeyboardAnalytics } from "@typeguru/contracts";
import type { KeyData } from "./data.js";
import { localDateIn } from "./calendar.js";
import { accuracyScore, confidence, DEFAULT_MIN_ACCURACY, goalForecast, keyTimingCpm } from "./guided.js";
import { currentKeysOf, DEFAULT_GOAL_WPM, letterOrderOf, keyState, keyStatsFrom, stateOf, type KeySettings, type LessonRecord } from "./lessons.js";
import { byEnd, dailyOfRecords, lessonAccuracyPct, lessonWpm, type DailyRow, type OwnerState } from "./state.js";
import { issuedTrainingTargets } from "./recommendations.js";
import { ownerLetterOrder } from "./letterOrder.js";

/**
 * Key Builder statistics include the per-key view (each key's time per press smoothed over lessons, its confidence against the
 * goal, its error rate, the forecast), the lesson-by-lesson progress charts, the letter pairs and the daily activity. The figures about
 * the whole history (totals, per-key figures, forecast, letter pairs) come from the owner's running state (state.ts); the per-lesson
 * charts from the latest STATS_LESSONS finished lessons; for a window with more lessons than that, the long-range charts come from the
 * daily aggregates (one point per active day) and `granularity` says so.
 */

/** points of a key's learning curve sent to the client */
const CURVE_POINTS = 60;
/** finished lessons the per-lesson charts and the progress heatmap read */
export const STATS_LESSONS = 300;
/** pairs seen fewer times than this say nothing yet */
export const PAIR_MIN_COUNT = 8;

export interface StatsInput {
  /** null = all time */
  days: number | null;
  timezone: string;
  now: Date;
}

/** what the statistics are made from */
export interface StatsSource {
  /** the owner's state with rings and pairs */
  state: OwnerState;
  /** the latest finished lessons (completed with their letter facts, and interrupted), oldest first, at most STATS_LESSONS */
  recent: readonly LessonRecord[];
  /** the daily aggregates of the window; needed only when the history has more finished lessons than `recent` holds, else null */
  daily: readonly DailyRow[] | null;
  /** the state is still being rebuilt from the raw lessons: what is shown is what has been folded so far */
  rebuilding: boolean;
}

interface PairInsight {
  pair: string;
  count: number;
  meanMs: number;
  errorRate: number;
  /** slowness against the learner's own typical pair (1 = typical) */
  slowness: number;
}

/** All pairs seen often enough, with their mean interval and error rate over every completed lesson (from the pair totals). */
function pairInsights(pairs: OwnerState["pairs"]): PairInsight[] {
  const rows = Object.entries(pairs)
    .map(([pair, [count, ms, errors]]) => ({ pair, count, ms, errors }))
    .sort((a, b) => (a.pair < b.pair ? -1 : a.pair > b.pair ? 1 : 0));
  const seen = rows.filter((r) => r.count >= PAIR_MIN_COUNT);
  const totalCount = seen.reduce((a, r) => a + r.count, 0);
  const typical = totalCount > 0 ? seen.reduce((a, r) => a + r.ms, 0) / totalCount : 0;
  return seen.map((r) => {
    const meanMs = r.ms / r.count;
    return { pair: r.pair, count: r.count, meanMs: Math.round(meanMs), errorRate: Math.round((r.errors / (r.count + r.errors)) * 1000) / 1000, slowness: typical > 0 ? Math.round((meanMs / typical) * 100) / 100 : 1 };
  });
}

/** the part of the insight worth showing in the statistics: the 20 slowest and the 20 most mistyped pairs */
export function keyInsights(pairs: OwnerState["pairs"]): Stats["keyInsights"] {
  const all = pairInsights(pairs);
  const totalCount = all.reduce((a, p) => a + p.count, 0);
  const typicalMs = totalCount > 0 ? Math.round(all.reduce((a, p) => a + p.meanMs * p.count, 0) / totalCount) : null;
  return {
    slowPairs: [...all].sort((a, b) => b.slowness - a.slowness).slice(0, 20).map((p) => ({ pair: p.pair, meanMs: p.meanMs, count: p.count })),
    errorPairs: all.filter((p) => p.errorRate > 0).sort((a, b) => b.errorRate - a.errorRate).slice(0, 20).map((p) => ({ pair: p.pair, errorRate: p.errorRate, count: p.count })),
    typicalMs,
  };
}

function keyboardAnalytics(data: KeyData, settings: KeySettings, state: OwnerState, completed: readonly LessonRecord[]): TypingKeyboardAnalytics {
  const goalCpm = Math.round((settings.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM) * 5);
  const minAccuracy = (settings.typingKeysMinAccuracy ?? DEFAULT_MIN_ACCURACY * 100) / 100;
  const keys = ownerLetterOrder(letterOrderOf(data, settings), state.openEver).map((letter) => {
    const st = keyStatsFrom(state, letter);
    const conf = confidence(st.timeToType, goalCpm);
    const best = confidence(st.bestTimeToType, goalCpm);
    return {
      letter,
      lessons: st.sampleCount,
      cpm: st.timeToType == null ? null : keyTimingCpm(st.timeToType),
      bestCpm: st.bestTimeToType == null ? null : keyTimingCpm(st.bestTimeToType),
      confidence: conf == null ? null : Math.round(conf * 100) / 100,
      bestConfidence: best == null ? null : Math.round(best * 100) / 100,
      hits: st.hits,
      misses: st.misses,
      errorRate: st.hits + st.misses > 0 ? Math.round((st.misses / (st.hits + st.misses)) * 1000) / 1000 : null,
      /** Current speed against the goal and recent accuracy together: 1 = reached. */
      readiness: Math.round(Math.min((settings.guidedRule === "keys-guided-v4" ? best : conf) ?? 0, accuracyScore(st.errorBound, minAccuracy)) * 100) / 100,
      curve: st.samples.slice(-CURVE_POINTS).flatMap((p) => {
        const cpm = keyTimingCpm(p.timeToType);
        const smoothed = keyTimingCpm(p.filteredTimeToType);
        return cpm == null || smoothed == null ? [] : [{ at: new Date(p.at).toISOString(), cpm, smoothed }];
      }),
    };
  });
  const grid = completed
    .filter((r) => r.letters.length > 0)
    .map((r) => ({
      at: new Date(Date.parse(r.endedAt)).toISOString(),
      // letters in alphabetical order within a lesson, as the source app read them
      keys: [...r.letters].sort((a, b) => (a.letter < b.letter ? -1 : a.letter > b.letter ? 1 : 0)).map((k) => ({ letter: k.letter, hits: k.hits, misses: k.misses, cpm: keyTimingCpm(k.meanMs) })),
    }));
  return { goalCpm, minAccuracy, keys, forecast: goalForecast(state.forecast, goalCpm), grid };
}

/** a finished lesson in the shape the series need: its own speed (WPM) and accuracy (percent) */
interface Row {
  rec: LessonRecord;
  wpm: number;
  accuracy: number | null;
  at: string;
}

const rowOf = (rec: LessonRecord): Row => ({ rec, wpm: lessonWpm(rec), accuracy: lessonAccuracyPct(rec), at: rec.endedAt });

/**
 * Key Builder, lesson by lesson: the letters open when the lesson started, the target it was judged by, and its own speed and
 * accuracy. The letters that opened since the previous finished lesson are the lesson's newKeys (a new letter is the usual reason
 * for a drop in speed); they are found over the lessons loaded, then the window is applied.
 */
function keyProgressSeries(settings: KeySettings, rows: readonly Row[], inWindow: (r: Row) => boolean): Stats["series"]["keyProgress"] {
  const limit = Math.round(settings.typingKeysMinAccuracy ?? DEFAULT_MIN_ACCURACY * 100);
  let before = new Set<string>();
  const out: Stats["series"]["keyProgress"] = [];
  for (const r of rows.filter((x) => x.rec.status === "completed")) {
    const open = r.rec.open;
    const newKeys = before.size === 0 ? [] : open.filter((l) => !before.has(l));
    before = new Set([...before, ...open]);
    const accuracyLimit = issuedTrainingTargets(r.rec.practiceConfig).typingKeysMinAccuracy ?? limit;
    if (inWindow(r)) out.push({ at: r.at, open: open.length, targetCpm: r.rec.targetCpm, wpm: Math.round(r.wpm * 10) / 10, accuracy: r.accuracy === null ? null : Math.round(r.accuracy * 10) / 10, accuracyLimit, newKeys });
  }
  return out;
}

/** a calendar day moved by whole days (pure date arithmetic: a daylight-saving change never skips or repeats a day) */
const dayShift = (day: string, by: number): string => new Date(Date.parse(day + "T00:00:00Z") + by * 86_400_000).toISOString().slice(0, 10);

/** the first calendar day of a window (null for all time) in the learner's time zone */
export const windowStart = (days: number | null, timezone: string, now: Date): string | null => (days === null ? null : dayShift(localDateIn(timezone, now), -(days - 1)));

function dateList(days: number | null, timezone: string, now: Date, minDate: string | null): string[] {
  if (days !== null) {
    const today = localDateIn(timezone, now);
    const out: string[] = [];
    for (let i = days - 1; i >= 0; i--) out.push(dayShift(today, -i));
    return out;
  }
  if (!minDate) return [];
  const start = Date.parse(minDate + "T00:00:00Z");
  const end = Date.parse(localDateIn(timezone, now) + "T00:00:00Z");
  const out: string[] = [];
  for (let t = start; t <= end; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** the statistics as the Worker builds them: from the owner's state, the latest lessons and (for long windows) the daily aggregates */
export function statsFrom(data: KeyData, settings: KeySettings, src: StatsSource, input: StatsInput): Stats {
  const { timezone } = input;
  const { state } = src;
  const rows = src.recent.filter((r) => r.status === "completed" || r.status === "interrupted").slice().sort(byEnd).map(rowOf);
  const finished = rows.filter((r) => r.rec.status === "completed");
  const dayOf = (iso: string) => localDateIn(timezone, new Date(iso));
  const allLoaded = state.lessonsDone + state.interrupted <= rows.length;

  const attempts = state.lessonsDone + state.interrupted;
  const avgWpm = state.activeMsTotal > 0 ? Math.round((state.charsCorrectTotal / 5 / (state.activeMsTotal / 60000)) * 10) / 10 : null;
  const avgAccuracy = state.charsTotal > 0 ? Math.round(((state.charsTotal - state.errorsTotal) / state.charsTotal) * 1000) / 10 : null;

  // the window and its granularity: per lesson when every lesson of the window was loaded, else per active day from the aggregates
  const daily = src.daily ?? [];
  const minDate = allLoaded ? (rows.length ? dayOf(rows[0]!.at) : null) : (daily[0]?.day ?? (rows.length ? dayOf(rows[0]!.at) : null));
  const dates = dateList(input.days, timezone, input.now, minDate);
  const perLesson = allLoaded || (input.days !== null && rows.length > 0 && dayOf(rows[0]!.at) < dates[0]!) || src.daily === null;
  const visibleDates = new Set(dates);
  const inWindow = (r: Row) => input.days === null || visibleDates.has(dayOf(r.at));
  const inWindowDay = (day: string) => input.days === null || visibleDates.has(day);

  // daily activity over the window; the characters of earlier days are what is left of the total
  const perDate = new Map<string, { attempts: number; activeSeconds: number; chars: number }>();
  if (perLesson) {
    for (const r of finished) {
      const d = dayOf(r.at);
      const cur = perDate.get(d) ?? { attempts: 0, activeSeconds: 0, chars: 0 };
      cur.attempts += 1;
      cur.activeSeconds += Math.round(r.rec.activeMs / 1000);
      cur.chars += r.rec.charsTyped;
      perDate.set(d, cur);
    }
  } else {
    for (const d of daily) if (d.lessons > 0) perDate.set(d.day, { attempts: d.lessons, activeSeconds: d.activeSeconds, chars: d.chars });
  }
  let cumulative = state.charsTotal;
  for (const [d, v] of perDate) if (dates.length > 0 && d >= dates[0]!) cumulative -= v.chars;
  if (dates.length === 0) cumulative = 0;
  const dayRows = dates.map((d) => {
    cumulative += perDate.get(d)?.chars ?? 0;
    return { date: d, attempts: perDate.get(d)?.attempts ?? 0, activeSeconds: perDate.get(d)?.activeSeconds ?? 0, chars: perDate.get(d)?.chars ?? 0, cumulativeChars: cumulative };
  });

  let duration: Stats["series"]["duration"];
  let charStreak: Stats["series"]["charStreak"];
  let keyProgress: Stats["series"]["keyProgress"];
  if (perLesson) {
    duration = finished.filter(inWindow).map((r) => ({ at: r.at, value: Math.round(r.rec.activeMs / 1000), status: r.rec.status as string }));
    charStreak = finished.filter(inWindow).map((r) => ({ at: r.at, value: r.rec.bestCharStreak, status: r.rec.status as string }));
    keyProgress = keyProgressSeries(settings, rows, inWindow);
  } else {
    const limit = Math.round(settings.typingKeysMinAccuracy ?? DEFAULT_MIN_ACCURACY * 100);
    const active = daily.filter((d) => d.lessons > 0 && inWindowDay(d.day));
    const at = (d: DailyRow) => `${d.day}T12:00:00.000Z`;
    duration = active.map((d) => ({ at: at(d), value: Math.round(d.activeSeconds / d.lessons), status: "completed" }));
    charStreak = active.map((d) => ({ at: at(d), value: d.bestStreak, status: "completed" }));
    keyProgress = active.map((d) => ({ at: at(d), open: d.maxOpen, targetCpm: d.lastTargetCpm, wpm: Math.round((d.wpmSum / d.lessons) * 10) / 10, accuracy: d.accN > 0 ? Math.round((d.accSum / d.accN) * 10) / 10 : null, accuracyLimit: limit, newKeys: [] }));
  }

  const k = currentKeysOf(data, settings, state);
  return {
    window: { days: input.days, timezone },
    granularity: perLesson ? "lesson" : "day",
    rebuilding: src.rebuilding,
    summary: {
      totalActiveMs: state.activeMsTotal,
      attempts,
      completed: state.lessonsDone,
      interrupted: state.interrupted,
      avgWpm,
      maxWpm: state.bestWpm,
      avgAccuracy,
      totalChars: state.charsTotal,
      bestCharStreak: state.bestStreak,
      keyBuilder: { openKeys: k.keys.filter((x) => x.included).length, focused: k.keys.find((x) => x.focused)?.letter ?? null, targetCpm: k.target, goalCpm: k.goal, currentCpm: k.current, keys: k.keys.map((key) => keyState(key, settings.guidedRule === "keys-guided-v4" ? undefined : k.goal, k.minAccuracy)) },
    },
    keyInsights: keyInsights(state.pairs),
    series: { daily: dayRows, duration, charStreak, keyProgress },
    keyboard: keyboardAnalytics(data, settings, state, finished.map((r) => r.rec)),
  };
}

/**
 * The same statistics from a list of finished lessons (tests and tools): it folds them into the state, keeps the latest STATS_LESSONS
 * and derives the daily aggregates, then does exactly what the Worker does with the stored versions of those.
 */
export function buildStats(data: KeyData, settings: KeySettings, records: readonly LessonRecord[], input: StatsInput): Stats {
  const sorted = records.filter((r) => r.status === "completed" || r.status === "interrupted").slice().sort(byEnd);
  const state = stateOf(sorted, input.timezone, settings);
  const recent = sorted.slice(-STATS_LESSONS);
  const daily = sorted.length > STATS_LESSONS ? dailyOfRecords(sorted, (r) => localDateIn(input.timezone, new Date(r.endedAt))) : null;
  return statsFrom(data, settings, { state, recent, daily, rebuilding: false }, input);
}
