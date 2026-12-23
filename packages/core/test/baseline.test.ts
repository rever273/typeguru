import { describe, expect, it } from "vitest";
import { abortCounters, buildStats, completeLesson, goalForecast, keyLessonText, keyStats, keysOverview, learningRate, lessonKeysOf, lessonText, lessonXpV1, levelFromTotalV1, planLesson, polynomialRegression, r2, type ActiveLesson, type LessonRecord } from "../src/index.js";
import { expectClose, fixture, hash, honestWordErrors, loadData, seeded, withoutId } from "./helpers.js";

/**
 * Golden fixtures recorded from the source app's code (see baseline.gen.ts): the pure core must give the same lessons, reports and
 * statistics for the same facts. Intended differences are listed in docs/internal/decisions.md and are neutralised here.
 */
const data = loadData();

describe("golden: data", () => {
  it("the model, blacklist and word list give the recorded alphabet and word count", () => {
    const f = fixture("letters.json");
    expect(data.lettersByFrequency).toEqual(f.lettersByFrequency);
    expect(data.words.length).toBe(f.wordCount);
    expect(data.words.slice(0, 5)).toEqual(f.first);
    expect(data.words.slice(-3)).toEqual(f.last);
  });
  it("lesson text for given open keys, focus and seed is identical", () => {
    for (const c of fixture<any[]>("lesson-text.json")) {
      const tokens = keyLessonText(data.words, data.wordSet, data.model, { letters: new Set(data.lettersByFrequency.slice(0, c.open)), focused: c.focused }, c.count, seeded(c.seed), undefined, true);
      expect(tokens).toEqual(c.tokens);
    }
  });
});

describe("golden: math", () => {
  const m = fixture("math.json");
  it("polynomial regression and r2", () => {
    for (const c of m.regression) {
      const model = polynomialRegression(c.xs, c.ys, c.degree);
      expect(model.coef).toEqual(c.coef);
      expect(r2(c.xs, c.ys, model)).toBe(c.r2);
      expect(model.eval(20)).toBe(c.at20);
    }
  });
  it("levels from the XP total (soft-linear-v1)", () => {
    for (const l of m.levels) expect(levelFromTotalV1(l.total)).toEqual({ level: l.level, withinLevel: l.withinLevel, threshold: l.threshold });
  });
  it("goal forecast", () => {
    for (const c of m.forecasts) expect(goalForecast(c.lessons, c.goal)).toEqual(c.forecast);
  });
  it("key stats, learning rate and the keys a history opens", () => {
    // the source app smoothed per lesson: the rule recorded v4 lessons replay with (plainSpeed)
    const st = keyStats("e", m.keyStatsRows, true);
    // the fixture was recorded before the running state: it has no per-sample hits/misses and no totals; the error sums differ by float rounding only
    expectClose(st, { ...m.keyStats, samples: m.keyStats.samples.map(({ hits: _h, misses: _m, ...x }: any) => x) });
    expect(st.sampleCount).toBe(m.keyStats.samples.length);
    expect(learningRate(st.samples, 225)).toEqual(m.learningRate);
    for (const c of m.guided) {
      const keys = lessonKeysOf(data.lettersByFrequency, (letter) => keyStats(letter, c.rows, true), { targetCpm: c.target }).map((k) => ({ letter: k.letter, included: k.included, focused: k.focused, readiness: k.readiness, confidence: k.confidence, samples: k.stats.sampleCount }));
      expect(keys).toEqual(c.keys);
    }
  });
});

/** replays a recorded scenario through the pure core: same seed, same typist requests, same clock */
function replay(name: string) {
  const sc = fixture(`scenario-${name}.json`);
  // Replay historical fixtures with their original v4 rules and 55 WPM default.
  sc.settings = { ...sc.settings, typingKeysGoalWpm: sc.settings.typingKeysGoalWpm ?? 55, guidedRule: "keys-guided-v4" };
  const rng = seeded(sc.seed);
  const records: LessonRecord[] = [];
  let xp = 0;
  sc.steps.forEach((step: any, i: number) => {
    const plan = planLesson(data, sc.settings, records, rng);
    // `outlook` is ours: the figures of the bar over the lesson, derived from the same state
    const goldenStart = { lessonId: "x", ...plan.start, outlook: undefined };
    expect(hash(withoutId(goldenStart)), `${name} step ${i}`).toBe(step.startHash);
    const active: ActiveLesson = { id: `L${i}`, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: step.startedAt, activeMs: 0, charsTyped: 0, errors: 0 };
    if (step.kind === "abort") {
      const c = abortCounters(active, step.abort, Date.parse(step.at));
      records.push({ id: active.id, status: "interrupted", startedAt: step.startedAt, endedAt: step.at, targetCpm: active.targetCpm, open: active.open, focused: active.focused, ...c, bestCharStreak: null, letters: [], pairs: [] });
      return;
    }
    // "Etc/GMT-9" is the source app's learning-day boundary (Brisbane time, the day changes at 01:00)
    // the recorded scenarios come from the source app (XP rule v1: one per ten characters); the honest word errors let them pass the v2 validation,
    // and the XP fields are put back to v1 before comparing, so the golden reports still prove everything else
    const done = completeLesson(data, sc.settings, records, active, { ...step.request, wordErrors: honestWordErrors(active.tokens, step.request) }, Date.parse(step.at), "Etc/GMT-9");
    const v1 = lessonXpV1(lessonText(active.tokens).length);
    // `highlights` is ours (D118): what the lesson changed in the totals, for the encouragement after it
    // `nextKey.lessonsToNext` is ours: the forecast to the next letter
    const golden = { ...done.result, xpAwarded: v1, xpWords: undefined, highlights: undefined, nextKey: { ...done.result.nextKey, lessonsToNext: undefined } };
    expect(hash(withoutId(golden))).toBe(step.resultHash);
    if (step.full) {
      expect(withoutId(golden)).toEqual(step.full.result);
      expect(withoutId(goldenStart)).toEqual(step.full.start);
    }
    records.push(done.record);
    xp += v1;
  });
  return { sc, records, xp };
}

for (const name of ["default", "custom"]) {
  describe(`golden: scenario ${name}`, () => {
    const { sc, records, xp } = replay(name);
    it("every lesson text, key state and report equals the recorded one (checked while replaying)", () => {
      expect(records.filter((r) => r.status === "completed").length).toBeGreaterThan(30);
      expect(records.filter((r) => r.status === "interrupted").length).toBeGreaterThan(2);
    });
    it("opens more than the first six keys", () => {
      expect(sc.overview.openKeys).toBeGreaterThan(6);
    });
    it("XP total and level equal the recorded ledger", () => {
      expect(xp).toBe(sc.xpTotal);
      expect(levelFromTotalV1(xp)).toEqual(sc.levelAtEnd);
    });
    it("overview equals the recorded one", () => {
      expect(keysOverview(data, sc.settings, records)).toEqual(sc.overview);
    });
    it("statistics for all time equal the recorded analytics", () => {
      const s = buildStats(data, sc.settings, records, { days: null, timezone: sc.timezone, now: new Date(sc.endAt) });
      const want = sc.analytics.all;
      expect(s.granularity).toBe("lesson");
      expect(s.window).toEqual(want.window);
      expect(s.summary).toEqual(want.summary);
      expect(s.series).toEqual(want.series);
      expect(s.keyInsights).toEqual(want.keyInsights);
      expect(s.keyboard).toEqual(want.keyboard);
    });
    it("the current opening-order colours use the same goal readiness as keyboard analytics", () => {
      const result = buildStats(data, { ...sc.settings, guidedRule: undefined }, records, { days: null, timezone: sc.timezone, now: new Date(sc.endAt) });
      for (const key of result.summary.keyBuilder.keys) {
        expect(key.goalReadiness).toBe(result.keyboard.keys.find((item) => item.letter === key.letter)!.readiness);
      }
    });
    it("statistics for 7 and 30 days equal the recorded analytics (hashes)", () => {
      for (const [days, key] of [[7, "d7"], [30, "d30"]] as const) {
        const s = buildStats(data, sc.settings, records, { days, timezone: sc.timezone, now: new Date(sc.endAt) });
        // the response has two more fields than the recorded one (how the series are counted, and whether a rebuild is running)
        const { granularity, rebuilding, ...recorded } = s;
        expect([granularity, rebuilding]).toEqual(["lesson", false]);
        expect(hash(recorded)).toBe(sc.analytics[key]);
      }
    });
  });
}
