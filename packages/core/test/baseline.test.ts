import { describe, expect, it } from "vitest";
import { buildStats, completeLesson, goalForecast, keysOverview, lessonText, lessonXpV1, levelFromTotalV1, planLesson, type ActiveLesson, type LessonRecord } from "../src/index.js";
import { abortedRecord, fixture, hash, honestWordErrors, loadData, seeded, withoutId } from "./helpers.js";

/**
 * Whole courses recorded with our own rules by scenarios.gen.ts: the same typist gets the same keys, reports and statistics. They show that
 * something changed; what is right is in the examples of keyBuilder.test.ts. The texts are recorded too, so a change of a word list or of the
 * made-up words does not touch them.
 */
const recordedTokens = (text: string): ActiveLesson["tokens"] => text.split(" ").map((word) => (word.startsWith("~") ? { text: word.slice(1), kind: "pseudo" } : { text: word, kind: "word" }));

describe("recorded: figures", () => {
  const recorded = fixture("math.json");
  it("levels from the XP total (soft-linear-v1)", () => {
    for (const l of recorded.levels) expect(levelFromTotalV1(l.total)).toEqual({ level: l.level, withinLevel: l.withinLevel, threshold: l.threshold });
  });
  it("goal forecast", () => {
    for (const c of recorded.forecasts) expect(goalForecast(c.lessons, c.goal)).toEqual(c.forecast);
  });
});

/** plays a recorded scenario again: same seed, same typist, same clock */
function replay(name: string) {
  const sc = fixture(`scenario-${name}.json`);
  const data = loadData(sc.lang);
  const chance = seeded(sc.seed);
  const records: LessonRecord[] = [];
  let xp = 0;
  sc.steps.forEach((step: any, i: number) => {
    const issued = planLesson(data, sc.settings, records, chance);
    const tokens = recordedTokens(step.text);
    const start = withoutId({ lessonId: "x", ...issued.start, tokens });
    expect(hash(start), `${name}, plan of step ${i}`).toBe(step.startHash);
    const active: ActiveLesson = { id: `L${i}`, targetCpm: issued.targetCpm, open: issued.open, focused: issued.focused, tokens, startedAt: step.startedAt, activeMs: 0, charsTyped: 0, errors: 0 };
    if (step.kind === "abort") {
      records.push(abortedRecord(active, step.abort, step.at));
      return;
    }
    const done = completeLesson(data, sc.settings, records, active, { ...step.request, wordErrors: honestWordErrors(tokens, step.request, sc.lang) }, Date.parse(step.at), sc.timezone);
    const result = withoutId(done.result);
    if (step.full) expect({ start, result }).toEqual(step.full);
    expect(hash(result), `${name}, report of step ${i}`).toBe(step.resultHash);
    records.push(done.record);
    xp += lessonXpV1(lessonText(tokens).length);
  });
  return { sc, data, records, xp };
}

for (const name of ["default", "custom"]) {
  describe(`recorded: scenario ${name}`, () => {
    const { sc, data, records, xp } = replay(name);
    const stats = (days: number | null) => buildStats(data, sc.settings, records, { days, timezone: sc.timezone, now: new Date(sc.endAt) });
    it("is a course with finished and interrupted lessons that opens letters (plans and reports are compared while it is played)", () => {
      expect(records.filter((r) => r.status === "completed").length).toBeGreaterThan(30);
      expect(records.filter((r) => r.status === "interrupted").length).toBeGreaterThan(2);
      expect(sc.overview.openKeys).toBeGreaterThan(9);
    });
    it("XP, level and overview at the end", () => {
      expect(xp).toBe(sc.xpTotal);
      expect(levelFromTotalV1(xp)).toEqual(sc.levelAtEnd);
      expect(keysOverview(data, sc.settings, records)).toEqual(sc.overview);
    });
    it("statistics for all time, 7 and 30 days", () => {
      expect(stats(null)).toEqual(sc.analytics.all);
      expect([hash(stats(7)), hash(stats(30))]).toEqual([sc.analytics.d7, sc.analytics.d30]);
    });
    it("the colours of the opening order use the same goal readiness as the keyboard of the statistics", () => {
      const { summary, keyboard } = stats(null);
      for (const key of summary.keyBuilder.keys) expect(key.goalReadiness).toBe(keyboard.keys.find((item) => item.letter === key.letter)!.readiness);
    });
  });
}
