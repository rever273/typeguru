import { BOARD_WINDOW, emptyTally, errorsOf, foldKey, FORECAST_LESSONS, keepLesson, type Errors, type KeyLesson, type KeyTally } from "./guided.js";
import type { LessonRecord } from "./lessons.js";
import { emptyTop, foldTop, type TopState } from "./leaderboard.js";
import { lessonXpV1 } from "./xp.js";
import { trainingSample, TRAINING_POLICY, type TrainingSample } from "./recommendations.js";

/**
 * The derived state of ONE owner, updated one finished lesson at a time (foldLesson). The raw lessons stay the source of truth:
 * the state is `foldRecords(all lessons)` and can always be rebuilt from them, so there is exactly one implementation of every
 * running figure (the speed and errors of every key, forecast ring, pair totals, counters, bests). Pure: no clock, no storage.
 *
 * It is stored in three parts so a route reads only what it needs: the small core (open keys, per-key accumulators), the rings
 * (the latest samples of every key and the forecast ring) and the letter-pair totals. The scalar counters are columns of the table
 * (they are also updated relative to their stored value, see the Worker).
 */

/** the format of the stored state; a different value in the database means "rebuild from the raw lessons" */
/** 2: the Top figures (ring, best windows, XP reached time, anomaly flag; TG_006) are part of the core */
/** 3: a key's latest presses (the window of its time, keys-guided-v9) are in the rings; the core has no speed weight */
/** 4: one ring of a key's latest lessons for its speed and errors, and a ring of whole lessons for the errors of the keyboard (D252) */
export const STATE_FORMAT_VERSION = 4;

/** finished lessons in the order the facts are numbered: by end time, then id */
export const byEnd = (a: { endedAt: string; id: string }, b: { endedAt: string; id: string }): number => (a.endedAt < b.endedAt ? -1 : a.endedAt > b.endedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const lessonCpm = (charsTyped: number, errors: number, activeMs: number): number => (activeMs > 0 ? Math.max(0, charsTyped - errors) / (activeMs / 60000) : 0);

/** a lesson's speed in WPM (correct characters / 5 per active minute) and accuracy in percent, as the statistics show them */
export const lessonWpm = (r: Pick<LessonRecord, "charsTyped" | "errors" | "activeMs">): number => {
  const minutes = r.activeMs / 60000;
  return minutes > 0 ? Math.max(0, r.charsTyped - r.errors) / 5 / minutes : 0;
};
export const lessonAccuracyPct = (r: Pick<LessonRecord, "charsTyped" | "errors">): number | null => (r.charsTyped > 0 ? (Math.max(0, r.charsTyped - r.errors) / r.charsTyped) * 100 : null);

export interface OwnerState {
  /** completed lessons folded in: the optimistic-concurrency counter (equals lessonsDone) */
  seq: number;
  lessonsDone: number;
  interrupted: number;
  xpTotal: number;
  activeMsTotal: number;
  /** characters typed (wrong keys included) and the correct ones, in completed lessons */
  charsTotal: number;
  charsCorrectTotal: number;
  errorsTotal: number;
  bestWpm: number | null;
  bestAccuracy: number | null;
  bestStreak: number | null;
  lastLessonId: string | null;
  lastEndedAt: string | null;
  /** the most keys open in any completed lesson, and every letter that was ever open (keys opened stay open) */
  mostOpen: number;
  openEver: string[];
  keys: Record<string, KeyTally>;
  /** the errors of all letters together over the latest presses (BOARD_WINDOW), and the lessons they are taken from, oldest first */
  errors: Errors;
  board: KeyLesson[];
  /** cpm and active ms of the latest FORECAST_LESSONS lessons, oldest first */
  forecast: Array<{ cpm: number; activeMs: number }>;
  training: { count: number; recent: TrainingSample[] };
  /** per letter pair [count, total ms, errors] over all completed lessons */
  pairs: Record<string, [number, number, number]>;
  /** [the learner's calendar day of the latest lesson, completed lessons on that day] */
  today: [string, number] | null;
  /** the figures of the Top boards (TG_006) */
  top: TopState;
  /**
   * only while a rebuild has not reached the end: what the owner had before it, as [lessons, best WPM, best accuracy, best run, characters].
   * The world's achievements read the larger of these and the figures folded so far, and no new letter opens from an unfinished history.
   */
  before?: [number, number, number, number, number];
  /** which stored parts are in memory; a state with a missing part can be read but never folded */
  loaded: { rings: boolean; pairs: boolean };
}

export function emptyState(): OwnerState {
  return {
    seq: 0,
    lessonsDone: 0,
    interrupted: 0,
    xpTotal: 0,
    activeMsTotal: 0,
    charsTotal: 0,
    charsCorrectTotal: 0,
    errorsTotal: 0,
    bestWpm: null,
    bestAccuracy: null,
    bestStreak: null,
    lastLessonId: null,
    lastEndedAt: null,
    mostOpen: 0,
    openEver: [],
    keys: {},
    errors: { wrong: 0, tried: 0 },
    board: [],
    forecast: [],
    training: { count: 0, recent: [] },
    pairs: {},
    today: null,
    top: emptyTop(),
    loaded: { rings: true, pairs: true },
  };
}

/** folds one COMPLETED lesson in (mutates and returns the state); `localDay` is the learner's calendar day of its end, `xp` the XP it paid */
export function foldLesson(state: OwnerState, r: LessonRecord, localDay: string, xp: number): OwnerState {
  if (!state.loaded.rings || !state.loaded.pairs) throw new Error("a state without its rings or pairs cannot be folded");
  const index = state.lessonsDone;
  const at = Date.parse(r.endedAt);
  const open = r.open.length;
  state.mostOpen = Math.max(state.mostOpen, open);
  for (const l of r.open) if (!state.openEver.includes(l)) state.openEver.push(l);
  for (const l of r.opened ?? []) if (!state.openEver.includes(l)) state.openEver.push(l);
  for (const f of r.letters) foldKey((state.keys[f.letter] ??= emptyTally()), { index, at, hits: f.hits, misses: f.misses, meanMs: f.meanMs });
  const hits = r.letters.reduce((sum, f) => sum + f.hits, 0);
  const misses = r.letters.reduce((sum, f) => sum + f.misses, 0);
  if (hits + misses > 0) {
    keepLesson(state.board, [index, hits, misses, 0], BOARD_WINDOW);
    state.errors = errorsOf(state.board, BOARD_WINDOW);
  }
  for (const p of r.pairs) {
    const s = (state.pairs[p.pair] ??= [0, 0, 0]);
    s[0] += p.count;
    s[1] += p.totalMs;
    s[2] += p.errors;
  }
  state.forecast.push({ cpm: lessonCpm(r.charsTyped, r.errors, r.activeMs), activeMs: r.activeMs });
  if (state.forecast.length > FORECAST_LESSONS) state.forecast.shift();
  state.today = state.today && state.today[0] === localDay ? [localDay, state.today[1] + 1] : [localDay, 1];
  state.lessonsDone += 1;
  state.seq += 1;
  state.xpTotal += xp;
  state.activeMsTotal += r.activeMs;
  state.charsTotal += r.charsTyped;
  state.charsCorrectTotal += Math.max(0, r.charsTyped - r.errors);
  state.errorsTotal += r.errors;
  const wpm = lessonWpm(r);
  const sample = trainingSample(r, wpm);
  if (sample) {
    state.training.count++;
    state.training.recent.push(sample);
    if (state.training.recent.length > TRAINING_POLICY.window) state.training.recent.shift();
  }
  state.bestWpm = state.bestWpm == null ? wpm : Math.max(state.bestWpm, wpm);
  const acc = lessonAccuracyPct(r);
  if (acc != null) state.bestAccuracy = state.bestAccuracy == null ? acc : Math.max(state.bestAccuracy, acc);
  if (r.bestCharStreak != null) state.bestStreak = state.bestStreak == null ? r.bestCharStreak : Math.max(state.bestStreak, r.bestCharStreak);
  foldTop(state.top, { wpm, acc, open, at: r.endedAt, xp, letters: r.letters });
  state.lastLessonId = r.id;
  state.lastEndedAt = r.endedAt;
  return state;
}

/** an interrupted lesson only counts as an attempt: its keys are never counted */
export function foldInterrupted(state: OwnerState): OwnerState {
  state.interrupted += 1;
  return state;
}

/**
 * The XP of a lesson as the OLD rule (typing-keys-xp-v1) would pay it from the record alone. A record does not hold its word errors, so this is only a
 * reference for tests and tools; the Worker never uses it: it folds the amounts of the XP ledger (which carry their own rule version).
 */
const v1XpOf = (r: LessonRecord): number => lessonXpV1(r.charsTyped - r.errors);

/** the state of a list of finished lessons (any order); `localDay` says which calendar day a lesson belongs to (default: its UTC date) */
export function foldRecords(records: readonly LessonRecord[], localDay: (r: LessonRecord) => string = (r) => r.endedAt.slice(0, 10), state: OwnerState = emptyState(), xpOf: (r: LessonRecord) => number = v1XpOf): OwnerState {
  for (const r of [...records].sort(byEnd)) {
    if (r.status === "completed") foldLesson(state, r, localDay(r), xpOf(r));
    else foldInterrupted(state);
  }
  return state;
}

// ---------- daily aggregates ----------

/** one learner's calendar day: what the daily charts and the long-range statistics read */
export interface DailyRow {
  day: string;
  lessons: number;
  interrupted: number;
  activeMs: number;
  /** sum of every lesson's active time rounded to seconds (the daily chart sums rounded lessons) */
  activeSeconds: number;
  chars: number;
  errors: number;
  wpmSum: number;
  accSum: number;
  accN: number;
  maxOpen: number;
  lastTargetCpm: number;
  bestStreak: number | null;
}

/** what a completed lesson adds to its day */
export function dailyDelta(r: LessonRecord, day: string): DailyRow {
  const acc = lessonAccuracyPct(r);
  return { day, lessons: 1, interrupted: 0, activeMs: r.activeMs, activeSeconds: Math.round(r.activeMs / 1000), chars: r.charsTyped, errors: r.errors, wpmSum: lessonWpm(r), accSum: acc ?? 0, accN: acc == null ? 0 : 1, maxOpen: r.open.length, lastTargetCpm: r.targetCpm, bestStreak: r.bestCharStreak };
}

/** adds a delta to a day (the same rules as the Worker's upsert) */
export function addDaily(into: DailyRow | undefined, d: DailyRow): DailyRow {
  if (!into) return { ...d };
  return {
    day: d.day,
    lessons: into.lessons + d.lessons,
    interrupted: into.interrupted + d.interrupted,
    activeMs: into.activeMs + d.activeMs,
    activeSeconds: into.activeSeconds + d.activeSeconds,
    chars: into.chars + d.chars,
    errors: into.errors + d.errors,
    wpmSum: into.wpmSum + d.wpmSum,
    accSum: into.accSum + d.accSum,
    accN: into.accN + d.accN,
    maxOpen: Math.max(into.maxOpen, d.maxOpen),
    lastTargetCpm: d.lessons > 0 ? d.lastTargetCpm : into.lastTargetCpm,
    bestStreak: d.bestStreak == null ? into.bestStreak : into.bestStreak == null ? d.bestStreak : Math.max(into.bestStreak, d.bestStreak),
  };
}

/** the daily rows of a list of finished lessons (the reference the Worker's incremental upserts must equal) */
export function dailyOfRecords(records: readonly LessonRecord[], localDay: (r: LessonRecord) => string = (r) => r.endedAt.slice(0, 10)): DailyRow[] {
  const days = new Map<string, DailyRow>();
  for (const r of [...records].sort(byEnd)) {
    const day = localDay(r);
    const delta = r.status === "completed" ? dailyDelta(r, day) : interruptedDelta(day);
    days.set(day, addDaily(days.get(day), delta));
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/** what an interrupted lesson adds to its day */
export const interruptedDelta = (day: string): DailyRow => ({ ...emptyDaily(day), interrupted: 1 });

const emptyDaily = (day: string): DailyRow => ({ day, lessons: 0, interrupted: 0, activeMs: 0, activeSeconds: 0, chars: 0, errors: 0, wpmSum: 0, accSum: 0, accN: 0, maxOpen: 0, lastTargetCpm: 0, bestStreak: null });

// ---------- storage format ----------

/** the stored parts of a state (compact arrays; numbers keep full precision, JSON writes the shortest text that reads back equal) */
export interface StoredState {
  /** open keys and the per-key accumulators: what start and overview read */
  core: string;
  /** the latest samples and the latest lessons of every key, and the forecast ring */
  rings: string;
  pairs: string;
}

export function serializeState(s: OwnerState): StoredState {
  const k: Record<string, unknown[]> = {};
  const samples: Record<string, number[][]> = {};
  const lessons: Record<string, readonly KeyLesson[]> = {};
  for (const [letter, a] of Object.entries(s.keys)) {
    k[letter] = [a.timedLessons, a.pressMs, a.bestPressMs, a.wrong, a.tried, a.hits, a.misses];
    samples[letter] = a.samples.map((x) => [x.index, x.at, x.lessonMs, x.keyMs]);
    lessons[letter] = a.lessons;
  }
  return {
    core: JSON.stringify({ m: s.mostOpen, o: s.openEver, t: s.today, k, b: [s.errors.wrong, s.errors.tried], l: s.top, ...(s.before ? { f: s.before } : {}), ...(s.training.count ? { q: s.training.count } : {}) }),
    rings: JSON.stringify({ s: samples, l: lessons, b: s.board, f: s.forecast.map((f) => [f.cpm, f.activeMs]), ...(s.training.recent.length ? { e: s.training.recent } : {}) }),
    pairs: JSON.stringify(s.pairs),
  };
}

/** the scalar columns that live next to the stored parts */
export type StateScalars = Pick<OwnerState, "seq" | "lessonsDone" | "interrupted" | "xpTotal" | "activeMsTotal" | "charsTotal" | "charsCorrectTotal" | "errorsTotal" | "bestWpm" | "bestAccuracy" | "bestStreak" | "lastLessonId" | "lastEndedAt">;

export const scalarsOf = (s: OwnerState): StateScalars => ({
  seq: s.seq,
  lessonsDone: s.lessonsDone,
  interrupted: s.interrupted,
  xpTotal: s.xpTotal,
  activeMsTotal: s.activeMsTotal,
  charsTotal: s.charsTotal,
  charsCorrectTotal: s.charsCorrectTotal,
  errorsTotal: s.errorsTotal,
  bestWpm: s.bestWpm,
  bestAccuracy: s.bestAccuracy,
  bestStreak: s.bestStreak,
  lastLessonId: s.lastLessonId,
  lastEndedAt: s.lastEndedAt,
});

/** the inverse of serializeState; a part that is not given stays empty and is marked as not loaded (such a state is never folded) */
export function deserializeState(scalars: StateScalars, parts: { core: string; rings?: string | null; pairs?: string | null }): OwnerState {
  const core = JSON.parse(parts.core) as { m: number; o: string[]; t: [string, number] | null; b: [number, number]; l: TopState; q?: number; f?: OwnerState["before"]; k: Record<string, [number, number | null, number | null, number, number, number, number]> };
  const s: OwnerState = { ...emptyState(), ...scalars, mostOpen: core.m, openEver: core.o, errors: { wrong: core.b[0], tried: core.b[1] }, today: core.t, top: core.l };
  for (const [letter, [timedLessons, pressMs, bestPressMs, wrong, tried, hits, misses]] of Object.entries(core.k)) s.keys[letter] = { timedLessons, pressMs, bestPressMs, wrong, tried, hits, misses, samples: [], lessons: [] };
  s.loaded = { rings: parts.rings != null, pairs: parts.pairs != null };
  s.training.count = core.q ?? 0;
  if (core.f) s.before = core.f;
  if (parts.rings != null) {
    const rings = JSON.parse(parts.rings) as { s: Record<string, number[][]>; l: Record<string, KeyLesson[]>; b: KeyLesson[]; f: Array<[number, number]>; e?: TrainingSample[] };
    for (const [letter, list] of Object.entries(rings.s)) (s.keys[letter] ??= emptyTally()).samples = list.map(([index, at, lessonMs, keyMs]) => ({ index: index!, at: at!, lessonMs: lessonMs!, keyMs: keyMs! }));
    for (const [letter, list] of Object.entries(rings.l)) (s.keys[letter] ??= emptyTally()).lessons = list;
    s.board = rings.b;
    s.forecast = rings.f.map(([cpm, activeMs]) => ({ cpm, activeMs }));
    s.training.recent = rings.e ?? [];
  }
  if (parts.pairs != null) s.pairs = JSON.parse(parts.pairs) as OwnerState["pairs"];
  return s;
}
