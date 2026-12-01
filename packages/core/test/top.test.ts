import { describe, expect, it } from "vitest";
import {
  completeLesson,
  deserializeState,
  emptyState,
  emptyTop,
  foldRecords,
  foldTop,
  implausibleKeys,
  LessonRuleError,
  lessonXpV1,
  lessonXpV2,
  levelFromTotal,
  scalarsOf,
  serializeState,
  TOP_ACCURACY_MIN_WPM,
  TOP_MIN_OPEN,
  TOP_WINDOW,
  validateWordErrors,
  validateWordMisses,
  MAX_LEVEL,
  totalForLevel,
  xpForLevel,
  xpWordsOf,
  type ActiveLesson,
  type LessonRecord,
} from "../src/index.js";
import { TypingKeysCompleteRequestSchema } from "@typeguru/contracts";
import { honestWordErrors, loadData } from "./helpers.js";

const T0 = Date.parse("2026-03-01T08:00:00Z");
const at = (i: number) => new Date(T0 + i * 600_000).toISOString();

/** a finished lesson with `open` keys at the given speed (WPM) and accuracy (percent) over 300 characters */
function lesson(i: number, o: { open?: number; wpm?: number; acc?: number; meanMs?: number } = {}): LessonRecord {
  const open = o.open ?? 14;
  const wpm = o.wpm ?? 40;
  const acc = o.acc ?? 97;
  const chars = 300;
  const errors = Math.round(chars * (1 - acc / 100));
  const correct = chars - errors;
  const activeMs = Math.round((correct / 5 / wpm) * 60000);
  const keys = "etaoinshrdlcumwfgypbvk".slice(0, open).split("");
  return { id: `l${String(i).padStart(4, "0")}`, status: "completed", startedAt: at(i), endedAt: at(i), targetCpm: 200, open: keys, focused: null, activeMs, charsTyped: chars, errors, bestCharStreak: null, letters: keys.map((letter) => ({ letter, hits: 5, misses: 0, meanMs: o.meanMs ?? 250 })), pairs: [] };
}

describe("XP rule typing-keys-xp-v2", () => {
  it("pays +3 a clean word, +1 with one wrong key, -1 with two or more", () => {
    expect(lessonXpV2([0, 0, 0])).toBe(9);
    expect(lessonXpV2([0, 1, 2])).toBe(3 + 1 - 1);
    expect(lessonXpV2([1, 1])).toBe(2);
    expect(xpWordsOf([0, 0, 1, 2, 5])).toEqual({ clean: 2, one: 1, many: 2 });
  });
  it("never pays below zero for a lesson", () => {
    expect(lessonXpV2([3, 4, 9])).toBe(0);
    expect(lessonXpV2([])).toBe(0);
  });
  it("counts pseudo-words like real words", () => {
    const tokens = [{ text: "the", kind: "word" as const }, { text: "xqz", kind: "pseudo" as const }];
    const words = tokens.map(() => 0);
    expect(lessonXpV2(words)).toBe(6);
  });
  it("leaves rule v1 as it was", () => {
    expect(lessonXpV1(150)).toBe(15);
    expect(lessonXpV1(3)).toBe(1);
  });
});

describe("levels curve-v3", () => {
  it("every level costs more than the previous one (100 + 10 n^2)", () => {
    expect([1, 2, 3, 4, 5, 10].map(xpForLevel)).toEqual([110, 140, 190, 260, 350, 1100]);
    for (let n = 1; n < 200; n++) expect(xpForLevel(n + 1)).toBeGreaterThan(xpForLevel(n));
  });
  it("derives the level from the total at the exact thresholds", () => {
    expect(levelFromTotal(0)).toEqual({ level: 1, withinLevel: 0, threshold: 110 });
    expect(levelFromTotal(109)).toEqual({ level: 1, withinLevel: 109, threshold: 110 });
    expect(levelFromTotal(110)).toEqual({ level: 2, withinLevel: 0, threshold: 140 });
    expect(levelFromTotal(249)).toEqual({ level: 2, withinLevel: 139, threshold: 140 });
    expect(levelFromTotal(250).level).toBe(3);
    expect(totalForLevel(10)).toBe(3750);
    expect(levelFromTotal(3749).level).toBe(9);
    expect(levelFromTotal(3750).level).toBe(10);
  });
  it("agrees with the plain sum of the steps and is capped", () => {
    let sum = 0;
    for (let level = 1; level <= 300; level++) {
      expect(totalForLevel(level)).toBe(sum);
      expect(levelFromTotal(sum).level).toBe(level);
      expect(levelFromTotal(sum + xpForLevel(level) - 1).level).toBe(level);
      sum += xpForLevel(level);
    }
    expect(levelFromTotal(Number.MAX_SAFE_INTEGER).level).toBe(MAX_LEVEL);
    // at the cap the part of the level never exceeds its width
    const capped = levelFromTotal(Number.MAX_SAFE_INTEGER);
    expect(capped.withinLevel).toBe(capped.threshold);
    expect(levelFromTotal(totalForLevel(MAX_LEVEL) + 5).withinLevel).toBe(5);
  });
  it("reads a total earned under an older curve through this one", () => {
    expect(levelFromTotal(440).level).toBe(4);
  });
});

describe("word errors of a completion", () => {
  const tokens = [{ text: "ab" }, { text: "cde" }, { text: "f" }];
  it("accepts one number per word that adds up to the wrong keys", () => {
    expect(() => validateWordErrors(tokens, [1, 0, 2], 3)).not.toThrow();
  });
  it("refuses a wrong length, a wrong sum, negatives, fractions and impossible counts", () => {
    expect(() => validateWordErrors(tokens, [0, 0], 0)).toThrow(LessonRuleError);
    expect(() => validateWordErrors(tokens, [1, 0, 0], 2)).toThrow(LessonRuleError);
    expect(() => validateWordErrors(tokens, [-1, 1, 0], 0)).toThrow(LessonRuleError);
    expect(() => validateWordErrors(tokens, [0.5, 0.5, 0], 1)).toThrow(LessonRuleError);
    // the first word has 2 characters (no leading space): at most 20
    expect(() => validateWordErrors(tokens, [21, 0, 0], 21)).toThrow(LessonRuleError);
    expect(() => validateWordErrors(tokens, [20, 0, 0], 20)).not.toThrow();
  });

  const data = loadData();
  const active: ActiveLesson = { id: "a1", targetCpm: 200, open: ["e", "t"], focused: null, tokens: [{ text: "tee", kind: "word" }, { text: "tet", kind: "pseudo" }], startedAt: new Date(T0).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
  const text = "tee tet";
  const req = (extra: Record<string, unknown>) => ({
    activeMs: 4000,
    charsTyped: text.length + 2,
    errors: 2,
    keys: [{ letter: "e", hits: 3, misses: 1, meanMs: 300 }, { letter: "t", hits: 3, misses: 1, meanMs: 300 }],
    ...extra,
  });
  it("computes the XP on the server from word errors and ignores any client total", () => {
    const done = completeLesson(data, {}, [], active, req({ wordErrors: [1, 1], xp: 9999 }) as never, T0 + 5000, "UTC");
    expect(done.xp).toBe(2);
    expect(done.result.xpAwarded).toBe(2);
    expect(done.result.xpWords).toEqual({ clean: 0, one: 2, many: 0 });
  });
  it("refuses a request without word errors (there is no v1 path)", () => {
    expect(() => completeLesson(data, {}, [], active, req({}) as never, T0 + 5000, "UTC")).toThrow();
    expect(TypingKeysCompleteRequestSchema.safeParse({ activeMs: 4000, charsTyped: 9, errors: 2, keys: [] }).success).toBe(false);
  });
  it("refuses word errors that do not match the lesson", () => {
    expect(() => completeLesson(data, {}, [], active, req({ wordErrors: [0, 0] }) as never, T0 + 5000, "UTC")).toThrow(LessonRuleError);
    expect(() => completeLesson(data, {}, [], active, req({ wordErrors: [1] }) as never, T0 + 5000, "UTC")).toThrow(LessonRuleError);
  });
});

describe("where the wrong keys were put (cross-check with the missed letters)", () => {
  const tokens = [{ text: "abc" }, { text: "def" }, { text: "ghi" }];
  const keys = [{ letter: "a", misses: 1 }, { letter: "d", misses: 1 }, { letter: "g", misses: 1 }];
  it("accepts a lesson whose wrong keys sit in the words of the missed letters", () => {
    expect(() => validateWordMisses(tokens, [1, 1, 1], keys)).not.toThrow();
    // repeated wrong keys on one position and wrong keys on a space are extra and need no letter
    expect(() => validateWordMisses(tokens, [4, 2, 1], keys)).not.toThrow();
    expect(() => validateWordMisses(tokens, [1, 5, 1], [{ letter: "a", misses: 1 }, { letter: "g", misses: 1 }])).not.toThrow();
  });
  it("refuses wrong keys crammed into one word while the missed letters lie in others", () => {
    expect(() => validateWordMisses(tokens, [3, 0, 0], keys)).toThrow(LessonRuleError);
    expect(() => validateWordMisses(tokens, [0, 0, 3], keys)).toThrow(LessonRuleError);
  });
  it("counts the occurrences of a letter in the words that report wrong keys", () => {
    const two = [{ text: "aa" }, { text: "ab" }];
    expect(() => validateWordMisses(two, [1, 0], [{ letter: "a", misses: 2 }])).not.toThrow();
    expect(() => validateWordMisses(two, [0, 1], [{ letter: "a", misses: 2 }])).toThrow(LessonRuleError);
  });
  it("accepts what honestWordErrors makes of any honest request", () => {
    const req = { errors: 9, keys: [{ letter: "a", misses: 2 }, { letter: "e", misses: 1 }] };
    const words = [{ text: "tea" }, { text: "bad" }, { text: "ape" }];
    const w = honestWordErrors(words, req);
    expect(w.reduce((x, y) => x + y, 0)).toBe(9);
    expect(() => validateWordErrors(words, w, 9)).not.toThrow();
    expect(() => validateWordMisses(words, w, req.keys)).not.toThrow();
  });
});

describe("Top windows", () => {
  const feed = (records: LessonRecord[]) => foldRecords(records).top;

  it("has no window until 10 qualifying lessons exist, then exactly the mean of the last 10", () => {
    const nine = feed(Array.from({ length: 9 }, (_, i) => lesson(i, { wpm: 40 })));
    expect(nine.speed).toBeNull();
    const ten = feed(Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 40 })));
    expect(ten.speed!.wpm).toBeCloseTo(40, 0);
    expect(ten.ring).toHaveLength(TOP_WINDOW);
  });
  it("rolls: the best window may be an earlier one", () => {
    const fast = Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 60 }));
    const slow = Array.from({ length: 10 }, (_, i) => lesson(10 + i, { wpm: 30 }));
    const top = feed([...fast, ...slow]);
    expect(top.speed!.wpm).toBeGreaterThan(55);
    expect(top.ring[0]!.wpm).toBeLessThan(35);
  });
  it("qualifies lessons with eight open keys and excludes lessons with seven", () => {
    expect(TOP_MIN_OPEN).toBe(8);
    const records = Array.from({ length: 9 }, (_, i) => lesson(i, { open: 8 }));
    records.push(lesson(9, { open: 7, wpm: 180 }));
    expect(feed(records).speed).toBeNull();
    const top = feed([...records, lesson(10, { open: 8 })]);
    expect(top.ring).toHaveLength(10);
    expect(top.ring.every((s) => s.open === 8)).toBe(true);
    expect(top.speed?.open).toBe(8);
    expect(top.accuracy?.open).toBe(8);
  });
  it("takes WPM, accuracy and open keys of a window from the same lessons", () => {
    const records = Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 40, acc: i < 5 ? 100 : 94, open: 13 + (i === 9 ? 3 : 0) }));
    const top = feed(records);
    expect(top.speed!.acc).toBeCloseTo(97, 0);
    expect(top.speed!.open).toBe(16);
    expect(top.speed!.at).toBe(at(9));
    expect(top.accuracy!.acc).toBe(top.speed!.acc);
    expect(top.accuracy!.wpm).toBe(top.speed!.wpm);
  });
  it("keeps windows under 30 WPM off the Accuracy board but on the Speed board", () => {
    expect(TOP_ACCURACY_MIN_WPM).toBe(30);
    const slow = feed(Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 25 })));
    expect(slow.speed).not.toBeNull();
    expect(slow.accuracy).toBeNull();
  });
  it("replaces a best window only by a strictly better one (ties keep the earlier)", () => {
    const a = feed(Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 40, acc: 97 })));
    const first = a.speed!;
    const b = feed(Array.from({ length: 11 }, (_, i) => lesson(i, { wpm: 40, acc: 97 })));
    expect(b.speed).toEqual(first);
  });
  it("sorts the Speed window by speed then accuracy and the Accuracy window by accuracy then speed", () => {
    const top = emptyTop();
    for (let i = 0; i < 10; i++) foldTop(top, { wpm: 50, acc: 95, open: 14, at: at(i), xp: 50, letters: [] });
    const speedBefore = top.speed!;
    // a window that is faster but less accurate improves Speed, not Accuracy
    for (let i = 10; i < 20; i++) foldTop(top, { wpm: 60, acc: 90, open: 14, at: at(i), xp: 50, letters: [] });
    expect(top.speed!.wpm).toBeGreaterThan(speedBefore.wpm);
    expect(top.accuracy!.acc).toBeGreaterThan(94);
    expect(top.accuracy!.wpm).toBeCloseTo(50, 5);
  });
  it("records when the XP total reached its value: the last lesson that paid XP", () => {
    const top = emptyTop();
    foldTop(top, { wpm: 40, acc: 97, open: 5, at: at(1), xp: 30, letters: [] });
    foldTop(top, { wpm: 40, acc: 97, open: 5, at: at(2), xp: 0, letters: [] });
    expect(top.xpReachedAt).toBe(at(1));
  });
  it("flags an implausible window or lesson (anomaly guard) and never blocks practice", () => {
    expect(feed(Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 210 }))).flagged).toBe(true);
    expect(feed(Array.from({ length: 10 }, (_, i) => lesson(i, { wpm: 190 }))).flagged).toBe(false);
    expect(feed([lesson(0, { meanMs: 30 })]).flagged).toBe(true);
    expect(implausibleKeys([{ meanMs: 30 }, { meanMs: 30 }])).toBe(false);
    expect(implausibleKeys(Array.from({ length: 6 }, (_, i) => ({ meanMs: i < 2 ? 30 : 120 })))).toBe(false);
  });
  it("is identical when rebuilt from the raw lessons or folded one by one, and after storage", () => {
    const records = Array.from({ length: 25 }, (_, i) => lesson(i, { wpm: 30 + (i % 7) * 4, acc: 90 + (i % 5) * 2, open: 12 + (i % 4) }));
    const rebuilt = foldRecords(records);
    const stepwise = emptyState();
    const fold = foldRecords([], undefined, stepwise);
    for (const r of records) foldRecords([r], undefined, fold);
    expect(stepwise.top).toEqual(rebuilt.top);
    expect(deserializeState(scalarsOf(rebuilt), serializeState(rebuilt)).top).toEqual(rebuilt.top);
  });
});
