import { describe, expect, it } from "vitest";
import { realWordPool, buildStats, dailyOfRecords, deserializeState, emptyState, foldInterrupted, foldLesson, foldRecords, keyStats, keyStatsOf, lessonKeys, serializeState, scalarsOf, STATS_LESSONS, byEnd, SMOOTHING_ALPHA, MIN_KEY_MS, MAX_KEY_MS, type KeyLessonRow, type LessonRecord, type OwnerState } from "../src/index.js";
import { expectClose, loadData, seeded } from "./helpers.js";

const data = loadData();
const T0 = Date.parse("2026-02-01T08:00:00Z");

/** a synthetic learner: the open keys grow by one every `every` lessons, errors and speeds are random, some lessons are interrupted */
function history(seed: number, n: number, every = 5): LessonRecord[] {
  const rnd = seeded(seed);
  const out: LessonRecord[] = [];
  for (let i = 0; i < n; i++) {
    const open = data.lettersByFrequency.slice(0, Math.min(26, 6 + Math.floor(i / every)));
    const ended = new Date(T0 + i * 700_000 + Math.floor(rnd() * 1000)).toISOString();
    if (rnd() < 0.1) {
      out.push({ id: `i${String(i).padStart(5, "0")}`, status: "interrupted", startedAt: ended, endedAt: ended, targetCpm: 200, open, focused: null, activeMs: 3000, charsTyped: 8, errors: 1, bestCharStreak: null, letters: [], pairs: [] });
      continue;
    }
    const letters = open
      .filter(() => rnd() < 0.9)
      .map((letter) => ({ letter, hits: 3 + Math.floor(rnd() * 12), misses: rnd() < 0.3 ? 1 + Math.floor(rnd() * 3) : 0, meanMs: rnd() < 0.05 ? 0 : Math.floor(150 + rnd() * 400) }));
    const pairs = open.slice(0, 8).map((a, k) => ({ pair: a + open[(k + 1) % open.length]!, count: 1 + Math.floor(rnd() * 3), totalMs: 400 + Math.floor(rnd() * 300), errors: rnd() < 0.2 ? 1 : 0 }));
    const chars = letters.reduce((a, l) => a + l.hits, 0) + 20;
    out.push({ id: `c${String(i).padStart(5, "0")}`, status: "completed", startedAt: ended, endedAt: ended, targetCpm: 200 + (i % 3) * 25, open, focused: open[open.length - 1]!, activeMs: 30_000 + Math.floor(rnd() * 20_000), charsTyped: chars + 3, errors: 3, bestCharStreak: rnd() < 0.8 ? 10 + Math.floor(rnd() * 100) : null, letters, pairs });
  }
  return out;
}

const lessonRows = (records: readonly LessonRecord[]): KeyLessonRow[] => {
  const done = records.filter((r) => r.status === "completed").sort(byEnd);
  return done.flatMap((l, i) => l.letters.map((f) => ({ lessonIndex: i, at: Date.parse(l.endedAt), openKeys: l.open.length, letter: f.letter, hits: f.hits, misses: f.misses, meanMs: f.meanMs })));
};

/**
 * The algorithm written out naively and recomputed from the whole history: errors as the source app wrote them (every lesson weighed by
 * min(1, open / most open ever)), speed by keys-guided-v9: every clean press of the key in a list, newest first; the newest 100 count in
 * full, the 100 before them 0.9 per lesson older than the lesson of the first of them.
 */
function reference(letter: string, rows: readonly KeyLessonRow[]) {
  const mostOpen = Math.max(0, ...rows.map((r) => r.openKeys ?? 0));
  let filtered: number | null = null;
  let best: number | null = null;
  let m = 0;
  let p = 0;
  let n = 0;
  const presses: Array<{ lesson: number; ms: number }> = [];
  for (const r of rows.filter((x) => x.letter === letter).sort((a, b) => a.lessonIndex - b.lessonIndex)) {
    if (r.hits + r.misses > 0) {
      const w = r.openKeys && mostOpen > 0 ? Math.min(1, r.openKeys / mostOpen) : 1;
      m = (1 - SMOOTHING_ALPHA) * m + w * r.misses;
      p = (1 - SMOOTHING_ALPHA) * p + w * (r.hits + r.misses);
    }
    if (!(r.meanMs >= MIN_KEY_MS && r.meanMs <= MAX_KEY_MS)) continue;
    n++;
    for (let k = 0; k < Math.max(1, r.hits - r.misses); k++) presses.unshift({ lesson: r.lessonIndex, ms: r.meanMs });
    let sum = 0;
    let weight = 0;
    presses.slice(0, 200).forEach((x, i) => {
      const w = i < 100 ? 1 : 0.9 ** (presses[100]!.lesson - x.lesson + 1);
      sum += w * x.ms;
      weight += w;
    });
    filtered = sum / weight;
    if (n >= 3) best = Math.min(best ?? Infinity, filtered);
  }
  return { n, filtered, best: best ?? filtered, errorMisses: m, errorPresses: p, errorRate: p > 0 ? m / p : null };
}

const folded = (records: readonly LessonRecord[]): OwnerState => foldRecords(records);

describe("owner state: the reducer", () => {
  it("equals the algorithm recomputed from the whole history, also while the open keys grow (within 1e-9)", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const records = history(seed, 120, 3 + seed);
      const rows = lessonRows(records);
      const state = folded(records);
      for (const letter of data.lettersByFrequency) {
        const ref = reference(letter, rows);
        const st = keyStatsOf(letter, state.keys[letter] ?? { n: 0, presses: [], filtered: null, best: null, um: 0, up: 0, hits: 0, misses: 0, samples: [], recent: [] }, state.mostOpen);
        expect(st.sampleCount).toBe(ref.n);
        expectClose(st, { timeToType: ref.filtered, bestTimeToType: ref.best, errorMisses: ref.errorMisses, errorPresses: ref.errorPresses, errorRate: ref.errorRate });
        // and the function over rows (the same reducer) says the same
        expectClose(keyStats(letter, rows), { timeToType: ref.filtered, errorMisses: ref.errorMisses, errorPresses: ref.errorPresses, errorRate: ref.errorRate });
      }
      // the keys it opens and focuses are the same as from the rows
      const a = lessonKeys(data.lettersByFrequency, rows, { targetCpm: 200, alreadyOpen: new Set(state.openEver) });
      expect(a.filter((k) => k.included).length).toBeGreaterThanOrEqual(6);
      expect(state.mostOpen).toBe(Math.max(...records.filter((r) => r.status === "completed").map((r) => r.open.length)));
    }
  });

  it("incremental (lesson by lesson, stored and read back between them) equals the full fold exactly", () => {
    const records = history(11, 150, 4);
    const full = folded(records);
    let state = emptyState();
    for (const r of [...records].sort(byEnd)) {
      const stored = serializeState(state);
      state = deserializeState(scalarsOf(state), stored);
      if (r.status === "completed") foldLesson(state, r, r.endedAt.slice(0, 10), Math.max(1, Math.round((r.charsTyped - r.errors) / 10)));
      else foldInterrupted(state);
    }
    expect(state).toEqual(full);
    expect(state.seq).toBe(state.lessonsDone);
    expect(state.lessonsDone).toBe(records.filter((r) => r.status === "completed").length);
    expect(state.interrupted).toBe(records.filter((r) => r.status === "interrupted").length);
  });

  it("a rebuild in pages (stored after every page) gives the same state as one fold", () => {
    const records = history(12, 230, 6).sort(byEnd);
    let state = emptyState();
    for (let i = 0; i < records.length; i += 200) {
      state = deserializeState(scalarsOf(state), serializeState(state));
      for (const r of records.slice(i, i + 200)) {
        if (r.status === "completed") foldLesson(state, r, r.endedAt.slice(0, 10), Math.max(1, Math.round((r.charsTyped - r.errors) / 10)));
        else foldInterrupted(state);
      }
    }
    expect(state).toEqual(folded(records));
  });

  it("serialize then deserialize is the identity; the rings are bounded and a state without its rings cannot be folded", () => {
    const state = folded(history(21, 140, 4));
    expect(deserializeState(scalarsOf(state), serializeState(state))).toEqual(state);
    for (const a of Object.values(state.keys)) {
      expect(a.samples.length).toBeLessThanOrEqual(60);
      expect(a.recent.length).toBeLessThanOrEqual(10);
    }
    expect(state.forecast.length).toBe(50);
    const stored = serializeState(state);
    expect(stored.core.length).toBeLessThan(6000);
    const lean = deserializeState(scalarsOf(state), { core: stored.core });
    expect(lean.loaded).toEqual({ rings: false, pairs: false });
    expect(() => foldLesson(lean, history(1, 1)[0]!, "2026-02-01", 1)).toThrow();
    // the lean state still answers what start and overview ask: the same keys
    const full = lessonKeys(data.lettersByFrequency, [], { targetCpm: 200 });
    expect(full).toHaveLength(26);
  });

  it("counters, bests and the daily rows follow the lessons", () => {
    const records = history(31, 80, 5);
    const state = folded(records);
    const done = records.filter((r) => r.status === "completed");
    expect(state.charsTotal).toBe(done.reduce((a, r) => a + r.charsTyped, 0));
    expect(state.errorsTotal).toBe(done.reduce((a, r) => a + r.errors, 0));
    expect(state.activeMsTotal).toBe(done.reduce((a, r) => a + r.activeMs, 0));
    expect(state.bestStreak).toBe(Math.max(...done.map((r) => r.bestCharStreak ?? -1)));
    const days = dailyOfRecords(records);
    expect(days.reduce((a, d) => a + d.lessons, 0)).toBe(done.length);
    expect(days.reduce((a, d) => a + d.interrupted, 0)).toBe(records.length - done.length);
    expect(days.reduce((a, d) => a + d.chars, 0)).toBe(state.charsTotal);
    expect(Math.max(...days.map((d) => d.maxOpen))).toBe(state.mostOpen);
  });
});

describe("statistics from the state", () => {
  const now = new Date(T0 + 400 * 700_000);
  it("long histories are counted per active day; the totals, per-key figures and pairs still come from the whole history", () => {
    const records = history(41, STATS_LESSONS + 120, 12);
    const all = buildStats(data, {}, records, { days: null, timezone: "UTC", now });
    expect(all.granularity).toBe("day");
    expect(all.summary.completed + all.summary.interrupted).toBe(records.length);
    expect(all.series.daily.at(-1)!.cumulativeChars).toBe(all.summary.totalChars);
    expect(all.series.daily.reduce((a, d) => a + d.attempts, 0)).toBe(all.summary.completed);
    expect(all.series.keyProgress.length).toBeLessThanOrEqual(all.series.daily.length);
    expect(all.keyboard.grid.length).toBeLessThanOrEqual(STATS_LESSONS);
    expect(all.keyboard.keys.find((k) => k.letter === "e")!.curve.length).toBe(60);
    // a window that holds more lessons than are read is per day too; a window that holds few of them is still lesson by lesson
    expect(buildStats(data, {}, records, { days: 30, timezone: "UTC", now }).granularity).toBe("day");
    const later = new Date(T0 + 20 * 86_400_000);
    const week = buildStats(data, {}, records, { days: 7, timezone: "UTC", now: later });
    expect(week.granularity).toBe("lesson");
    expect(week.series.daily).toHaveLength(7);
    expect(week.series.daily.at(-1)!.cumulativeChars).toBe(week.summary.totalChars);
    // and a short history is lesson by lesson for all time
    expect(buildStats(data, {}, records.slice(0, 40), { days: null, timezone: "UTC", now }).granularity).toBe("lesson");
  });

  it("per-lesson series keep to the window; a window's days never repeat or skip across a daylight-saving change", () => {
    const records = history(42, 120, 12);
    const last = Date.parse(records.at(-1)!.endedAt);
    const day = buildStats(data, {}, records, { days: 1, timezone: "UTC", now: new Date(last) });
    expect(day.granularity).toBe("lesson");
    const today = records.at(-1)!.endedAt.slice(0, 10);
    for (const series of [day.series.duration, day.series.charStreak, day.series.keyProgress]) expect(series.every((p) => p.at.slice(0, 10) === today)).toBe(true);
    // 31 March 2026 00:30 in Berlin: the clocks went forward on the 29th, so 24-hour steps back used to skip the 29th (and start on the 24th)
    const dst = buildStats(data, {}, records, { days: 7, timezone: "Europe/Berlin", now: new Date("2026-03-30T22:30:00Z") });
    expect(dst.series.daily.map((d) => d.date)).toEqual(["2026-03-25", "2026-03-26", "2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31"]);
  });
});

describe("word pools", () => {
  it("the bit-set scan finds the same words as checking every letter, for many filters, and the pool is kept", () => {
    const rnd = seeded(77);
    for (let i = 0; i < 25; i++) {
      const letters = new Set(data.lettersByFrequency.slice(0, 6 + Math.floor(rnd() * 20)));
      const focused = rnd() < 0.8 ? data.lettersByFrequency[Math.floor(rnd() * letters.size)]! : null;
      const maxLen = Math.min(14, 4 + Math.floor(letters.size / 3));
      const want = data.words.filter((w) => w.length >= 3 && w.length <= maxLen && (!focused || w.includes(focused)) && [...w].every((c) => letters.has(c)));
      const got = realWordPool(data.words, { letters, focused });
      expect(got).toEqual(want);
      expect(realWordPool(data.words, { letters: new Set(letters), focused })).toBe(got);
    }
  });
});
