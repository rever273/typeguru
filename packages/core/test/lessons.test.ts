import { describe, expect, it } from "vitest";
import { abortCounters, buildStats, completeLesson, currentKeysOf, emptyKeyAcc, emptyState, foldKey, lessonResult, lessonsToOpen, openingProgress, FORECAST_LIMIT, keyStatsOf, type LessonKey, lessonText, LessonRuleError, offlineLessonTokens, planLesson, stateOf, statsFrom, validateCompletion, type ActiveLesson, type LessonRecord } from "../src/index.js";
import { loadData, seeded } from "./helpers.js";

const data = loadData();
const T0 = Date.parse("2026-03-02T12:00:00Z");

/** a lesson planned for an empty history and the request of a clean run at `ms` per key press */
function setup(ms = 300) {
  const plan = planLesson(data, {}, [], seeded(5));
  const active: ActiveLesson = { id: "a1", targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: new Date(T0).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
  const text = lessonText(plan.tokens);
  const counts = new Map<string, number>();
  for (const ch of text) if (ch !== " ") counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const req = { activeMs: text.length * ms, charsTyped: text.length, errors: 0, keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: ms })), wordErrors: plan.tokens.map(() => 0) };
  return { plan, active, text, req, now: T0 + req.activeMs + 500 };
}

describe("planLesson", () => {
  it("revisits a previously fast key when its current speed drops, without closing unlocked keys", () => {
    const state = emptyState();
    state.openEver = data.lettersByFrequency.slice(0, 6);
    state.mostOpen = 6;
    for (const [index, letter] of state.openEver.entries()) {
      const key = state.keys[letter] = emptyKeyAcc();
      // the first key slows down for good after three fast lessons
      for (let i = 0; i < 40; i++) foldKey(key, { lessonIndex: i, at: T0 + i * 60000, open: 6, hits: 20, misses: 0, meanMs: index === 0 && i >= 3 ? 800 : 100 });
    }
    const now = currentKeysOf(data, {}, state);
    expect(now.keys.filter((key) => key.included).map((key) => key.letter)).toEqual(state.openEver);
    expect(now.keys.find((key) => key.focused)?.letter).toBe(state.openEver[0]);
    expect(now.keys[0]!.bestConfidence).toBeGreaterThan(1);
    expect(now.keys[0]!.confidence).toBeLessThan(1);
    const analytics = statsFrom(data, {}, { state, recent: [], daily: null, rebuilding: false }, { days: null, timezone: "UTC", now: new Date(T0) });
    expect(analytics.keyboard.keys[0]!.readiness).toBeLessThan(1);
    expect(analytics.keyboard.keys[0]!.bestConfidence).toBeGreaterThan(1);
  });

  it("tells where the learner stands: nothing typed yet before the first lesson, figures from the history after it", () => {
    const { plan, active, req, now } = setup();
    expect(plan.start.outlook).toEqual({ currentCpm: null, minAccuracy: 0.95, errorRate: null, accuracyReached: true, lessonsToNext: null, lessonsToGoal: null });
    const done = completeLesson(data, {}, [], active, req, now, "UTC");
    expect(done.result.progressPolicy).toBe("recover-current-v1");
    const after = planLesson(data, {}, [done.record], seeded(6)).start.outlook!;
    expect(after.currentCpm).toBe(done.result.cpm);
    expect(after.errorRate).toBe(0);
    expect(after.accuracyReached).toBe(true);
    // the report and the next plan say the same
    expect(after.lessonsToNext).toBe(done.result.nextKey.lessonsToNext);
    expect(after.lessonsToNext).toBeGreaterThanOrEqual(1);
  });

  it("shows over the lesson the same error figure the next letter is judged by", () => {
    const { active, req, now } = setup();
    const { plan } = setup();
    // one wrong press on the first letter of each of the first words
    const wrong = plan.tokens.slice(0, 8).map((t) => t.text[0]!);
    const keys = req.keys.map((k) => ({ ...k, misses: wrong.filter((c) => c === k.letter).length }));
    const wordErrors = plan.tokens.map((_, i) => (i < wrong.length ? 1 : 0));
    const done = completeLesson(data, {}, [], active, { ...req, errors: wrong.length, charsTyped: req.charsTyped + wrong.length, keys, wordErrors }, now, "UTC");
    const outlook = planLesson(data, {}, [done.record], seeded(6)).start.outlook!;
    expect(outlook.errorRate).toBe(done.result.nextKey.accuracy.errorBound);
    expect(outlook.errorRate).toBeLessThan(done.result.nextKey.accuracy.errorRate!);
  });

  it("forecasts the lessons to the next letter: the longest of speed, lessons with each key and accuracy, always with an answer", () => {
    /** a key typed at `cpm` a lesson, `misses` wrong presses in 20 */
    const key = (letter: string, cpm: readonly number[], misses = 0): LessonKey => {
      const acc = emptyKeyAcc();
      cpm.forEach((v, i) => foldKey(acc, { lessonIndex: i, at: i, open: 6, hits: 20, misses, meanMs: 60000 / v }));
      const stats = keyStatsOf(letter, acc, 6);
      return { letter, stats, confidence: stats.timeToType == null ? null : 60000 / 200 / stats.timeToType, bestConfidence: null, readiness: 0, included: true, focused: false };
    };
    const left = (keys: LessonKey[], misses = 0, minimumLessons = 1) =>
      lessonsToOpen(keys, { targetCpm: 200, minAccuracy: 0.95, minimumLessons, lessons: 12, recent: () => Array.from({ length: 10 }, () => [20, misses] as const) });
    const flat = (v: number) => Array.from({ length: 12 }, () => v);
    const fast = key("a", flat(240));
    // everything reached: the next lesson opens it
    expect(left([fast, fast])).toBe(1);
    // the slowest key decides, and the farther it is the longer
    const near = left([fast, key("b", flat(190))]), far = left([fast, key("b", flat(190)), key("c", flat(130))]);
    expect(near).toBeGreaterThan(1);
    expect(far).toBeGreaterThan(near * 3);
    // a key that gets faster is ready sooner than one that stands still at the same speed now
    const rising = key("b", Array.from({ length: 12 }, (_, i) => 90 + i * 6));
    const still = key("b", flat(60000 / rising.stats.timeToType!));
    expect(left([fast, rising])).toBeLessThan(left([fast, still]));
    // a letter not typed yet: soon for a fast typist, the stage's lessons at least
    expect(left([fast, fast, key("d", [])], 0, 3)).toBeLessThan(20);
    expect(left([key("a", flat(400)), key("d", [])], 0, 3)).toBe(3);
    // errors above the limit hold it back, and hopeless figures still give a number
    const sloppy = [key("a", flat(240), 3), key("b", flat(240), 3)];
    expect(left(sloppy, 3)).toBeGreaterThan(5);
    expect(left([key("a", flat(20))])).toBe(FORECAST_LIMIT);
    // the bar: full use of its length, back when the letter gets farther
    expect(openingProgress(1)).toBeGreaterThan(0.9);
    expect(openingProgress(10)).toBe(0.5);
    expect(openingProgress(60)).toBeLessThan(0.2);
  });

  it("starts with six open keys, text only from them, pseudo-words marked, about 150 characters", () => {
    const { plan } = setup();
    expect(plan.open).toHaveLength(6);
    expect(plan.start.lessonNumber).toBe(1);
    expect(plan.start.targetCpm).toBe(200);
    expect(plan.start.goalCpm).toBe(375);
    for (const t of plan.tokens) {
      expect([...t.text].every((c) => plan.open.includes(c))).toBe(true);
      expect(t.kind === "word" || t.kind === "pseudo").toBe(true);
      expect(Object.keys(t).sort()).toEqual(["kind", "text"]);
    }
    expect(lessonText(plan.tokens).length).toBeGreaterThan(140);
    expect(lessonText(plan.tokens).length).toBeLessThan(180);
  });
  it("is deterministic for a seed", () => {
    expect(planLesson(data, {}, [], seeded(9)).tokens).toEqual(planLesson(data, {}, [], seeded(9)).tokens);
  });
});

it("filters implausible speeds before lesson and history reports while keeping the raw facts and lesson result", () => {
  const { active, req, now } = setup();
  const timings = [3, 4, 39, 40, 150, 0];
  const keys = req.keys.map((key, i) => ({ ...key, meanMs: timings[i]! }));
  const done = completeLesson(data, {}, [], active, { ...req, keys }, now, "UTC");
  const plain = completeLesson(data, {}, [], active, req, now, "UTC");
  const stats = buildStats(data, {}, [done.record], { days: null, timezone: "UTC", now: new Date(now) });
  const expected = [null, null, null, 1500, 400, null];
  for (const [i, key] of keys.entries()) {
    expect(done.result.nextKey.keys.find((k) => k.letter === key.letter)?.lesson).toEqual({ cpm: expected[i], hits: key.hits, misses: 0 });
    expect(stats.keyboard.grid[0]?.keys.find((k) => k.letter === key.letter)?.cpm).toBe(expected[i]);
    const analytics = stats.keyboard.keys.find((k) => k.letter === key.letter);
    expect(analytics).toMatchObject({ cpm: expected[i], bestCpm: expected[i] });
    expect(analytics?.curve.map((sample) => [sample.cpm, sample.smoothed])).toEqual(expected[i] == null ? [] : [[expected[i], expected[i]]]);
  }
  expect(done.record.letters).toEqual(keys);
  expect(done.result).toMatchObject({ wpm: plain.result.wpm, xpAwarded: plain.result.xpAwarded, accuracy: plain.result.accuracy });

  const state = stateOf([done.record], "UTC");
  const letter = keys[3]!.letter;
  const accumulated = state.keys[letter]!;
  accumulated.filtered = 3;
  accumulated.best = 4;
  accumulated.samples.push({ ...accumulated.samples[0]!, timeToType: 3, filteredTimeToType: 4 });
  const fromStored = statsFrom(data, {}, { state, recent: [done.record], daily: null, rebuilding: false }, { days: null, timezone: "UTC", now: new Date(now) });
  const analytics = fromStored.keyboard.keys.find((k) => k.letter === letter);
  expect(analytics).toMatchObject({ cpm: null, bestCpm: null });
  expect(analytics?.curve).toEqual([{ at: done.record.endedAt, cpm: 1500, smoothed: 1500 }]);
});

describe("completeLesson", () => {
  it("pays XP by word (rule v2) and returns a report that matches a replay", () => {
    const { active, req, now } = setup();
    const done = completeLesson(data, {}, [], active, req, now, "UTC");
    expect(done.xp).toBe(3 * active.tokens.length);
    expect(done.result.xpAwarded).toBe(done.xp);
    expect(done.result.lessonNumber).toBe(1);
    expect(done.result.lessonsToday).toBe(1);
    expect(done.record.status).toBe("completed");
    // the same report is rebuilt from the stored facts alone
    // the replay knows only the record, hence the old XP rule; every other figure is the same
    const { xpAwarded: _x, xpWords: _w, ...same } = done.result;
    expect(lessonResult(data, {}, [done.record], done.record.id, done.record.letters, "UTC")).toMatchObject(same);
  });
  it("ignores nothing the client claims about XP or level: there is no such field to send", () => {
    const { active, req, now } = setup();
    const done = completeLesson(data, {}, [], active, { ...req, xp: 99999, level: 50 } as typeof req, now, "UTC");
    expect(done.result.xpAwarded).toBe(3 * active.tokens.length);
  });
  it("caps the active time by the time the lesson was open and refuses an inhuman speed", () => {
    const { active, req } = setup();
    // 1 s of wall time after the lesson was issued cannot hold a 45 s active clock: the time is capped, then judged too fast
    expect(() => completeLesson(data, {}, [], active, req, T0 + 1000, "UTC")).toThrow(LessonRuleError);
    const slow = setup(1000);
    const done = completeLesson(data, {}, [], slow.active, slow.req, slow.now, "UTC");
    expect(done.record.activeMs).toBe(slow.req.activeMs);
  });
  it("lessons today counts the learner's calendar day in the given zone", () => {
    const first = setup();
    const a = completeLesson(data, {}, [], first.active, first.req, first.now, "UTC");
    const second = setup();
    const later = first.now + 3_600_000;
    const b = completeLesson(data, {}, [a.record], { ...second.active, id: "a2", startedAt: new Date(later - second.req.activeMs - 500).toISOString() }, second.req, later, "UTC");
    expect(b.result.lessonsToday).toBe(2);
    // in a zone where the second lesson falls on the next day it is the day's first
    const near = Date.parse("2026-03-02T23:30:00Z");
    const c = completeLesson(data, {}, [{ ...a.record, endedAt: "2026-03-02T13:00:00.000Z" }], { ...second.active, id: "a3", startedAt: new Date(near - second.req.activeMs - 500).toISOString() }, second.req, near, "Australia/Brisbane");
    expect(c.result.lessonsToday).toBe(1);
  });
});

describe("validateCompletion", () => {
  const bad = (change: (r: ReturnType<typeof setup>["req"]) => unknown, message: RegExp, code?: string) => {
    const { active, req } = setup();
    try {
      validateCompletion(active.tokens, change(req) as typeof req);
      throw new Error("not refused");
    } catch (e) {
      expect(e).toBeInstanceOf(LessonRuleError);
      expect((e as Error).message).toMatch(message);
      if (code) expect((e as LessonRuleError).code).toBe(code);
    }
  };
  it("refuses an unfinished text and inflated counters", () => {
    bad((r) => ({ ...r, charsTyped: 5 }), /whole text/, "LESSON_INCOMPLETE");
    bad((r) => ({ ...r, charsTyped: 10_000_000 }), /whole text/);
    bad((r) => ({ ...r, activeMs: 500 }), /too short/, "LESSON_INVALID");
  });
  it("refuses invented, missing, doubled and impossible key facts", () => {
    const { req } = setup();
    const absent = "abcdefghijklmnopqrstuvwxyz".split("").find((l) => !req.keys.some((k) => k.letter === l))!;
    bad((r) => ({ ...r, keys: [...r.keys, { letter: absent, hits: 0, misses: 0, meanMs: 40 }] }), /does not match/);
    bad((r) => ({ ...r, keys: r.keys.slice(1) }), /Every letter/);
    bad((r) => ({ ...r, keys: [...r.keys, r.keys[0]!] }), /twice/);
    bad((r) => ({ ...r, keys: r.keys.map((k, i) => (i === 0 ? { ...k, misses: 3 } : k)) }), /misses/);
  });
  it("refuses pairs that are not in the text and a streak longer than the text", () => {
    bad((r) => ({ ...r, keyStats: [{ pair: "qz", count: 1, totalMs: 100, errors: 0 }] }), /Pair qz/);
    bad((r) => ({ ...r, bestCharStreak: 100000 }), /streak/);
  });
});

describe("abortCounters", () => {
  it("counters only grow and the time is bounded by the time the lesson was open", () => {
    const row = { startedAt: new Date(T0).toISOString(), activeMs: 1000, charsTyped: 10, errors: 1 };
    expect(abortCounters(row, { activeMs: 90_000, charsTyped: 5, errors: 0 }, T0 + 4000)).toEqual({ activeMs: 6000, charsTyped: 10, errors: 1 });
  });
});

describe("a history grows the alphabet", () => {
  it("opens the next key once every open key was typed fast enough in three lessons", () => {
    const records: LessonRecord[] = [];
    let at = T0;
    let opened = 6;
    const rnd = seeded(3);
    for (let i = 0; i < 20 && opened === 6; i++) {
      const plan = planLesson(data, {}, records, rnd);
      const text = lessonText(plan.tokens);
      const counts = new Map<string, number>();
      for (const ch of text) if (ch !== " ") counts.set(ch, (counts.get(ch) ?? 0) + 1);
      const ms = 150;
      const req = { activeMs: text.length * ms, charsTyped: text.length, errors: 0, keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: ms })), wordErrors: plan.tokens.map(() => 0) };
      const active: ActiveLesson = { id: `l${i}`, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: new Date(at).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
      at += req.activeMs + 1000;
      const done = completeLesson(data, {}, records, active, req, at, "UTC");
      records.push(done.record);
      opened = done.result.keys.filter((k) => k.included).length;
    }
    expect(opened).toBeGreaterThan(6);
  });
});

describe("offlineLessonTokens (practice without the server)", () => {
  it("makes the same kind of line as a real lesson from the given open keys only, deterministically", () => {
    const plan = planLesson(data, {}, [], seeded(5));
    const a = offlineLessonTokens(data, plan.open, plan.focused, seeded(7));
    expect(a).toEqual(offlineLessonTokens(data, plan.open, plan.focused, seeded(7)));
    expect(a.length).toBeGreaterThan(5);
    const letters = new Set(plan.open);
    for (const t of a) for (const ch of t.text) expect(letters.has(ch)).toBe(true);
    // words are added while the text with a space after each is shorter than LESSON_CHARS, so the text itself may be one shorter
    expect(lessonText(a).length).toBeGreaterThanOrEqual(149);
  });
});
