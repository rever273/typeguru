import { describe, expect, it } from "vitest";
import type { TypingKeysResult } from "@typeguru/contracts";
import { CHEERS_PER_LESSON, dailyGoalCheer, lessonCheers, levelCheer } from "../src/components/cheers";
import { resources } from "../src/i18n";

const result = (over: Partial<TypingKeysResult> = {}) =>
  ({ newKeys: [], lessonNumber: 7, wpm: 30, cpm: 150, previousCpm: 150, accuracy: 0.95, errors: 5, lessonsToday: 2, highlights: { speedRecord: false, accuracyRecord: false, charsBefore: 100, charsTotal: 200 }, ...over }) as TypingKeysResult;
const names = (r: TypingKeysResult) => lessonCheers(r).map((c) => c.text);

describe("encouragement after a lesson", () => {
  it("says nothing about an ordinary lesson", () => {
    expect(names(result())).toEqual([]);
  });

  it("praises records only once there is something to compare with", () => {
    const record = { speedRecord: true, accuracyRecord: true, charsBefore: 100, charsTotal: 200 };
    expect(names(result({ highlights: record }))).toEqual(["speedRecord", "accuracyRecord"]);
    expect(names(result({ highlights: record, lessonNumber: 2 }))).toEqual([]);
  });

  it("notices a leap of a quarter against the previous lesson", () => {
    expect(lessonCheers(result({ cpm: 195 }))[0]).toMatchObject({ text: "faster", values: { percent: 30 } });
    expect(names(result({ cpm: 186 }))).toEqual([]);
  });

  it("marks the biggest total passed, and keeps to a few at once", () => {
    const passed = result({ highlights: { speedRecord: false, accuracyRecord: false, charsBefore: 900, charsTotal: 2600 } });
    expect(lessonCheers(passed)[0]).toMatchObject({ text: "chars", values: { count: 2500 } });
    const all = result({ newKeys: ["r"], errors: 0, lessonNumber: 10, lessonsToday: 5, highlights: { speedRecord: true, accuracyRecord: true, charsBefore: 900, charsTotal: 1100 } });
    expect(names(all)).toEqual(["newKey", "speedRecord", "flawless"]);
    expect(lessonCheers(all)).toHaveLength(CHEERS_PER_LESSON);
  });

  it("works with a report saved before there were highlights", () => {
    expect(names(result({ highlights: undefined, errors: 0 }))).toEqual(["flawless"]);
  });

  it("speaks of every fifth level and of the daily goal once", () => {
    expect(levelCheer(4, 5)?.values).toEqual({ level: 5 });
    expect(levelCheer(8, 11)?.values).toEqual({ level: 10 });
    expect(levelCheer(5, 6)).toBeNull();
    expect(dailyGoalCheer(14 * 60, 90_000, 15)?.text).toBe("dailyGoal");
    expect([dailyGoalCheer(15 * 60, 90_000, 15), dailyGoalCheer(null, 90_000, 15), dailyGoalCheer(0, 90_000, 0)]).toEqual([null, null, null]);
  });

  it("has a title and a text for every cheer in every language", () => {
    const keys = Object.keys(resources.en.translation.cheers);
    for (const { translation } of Object.values(resources)) {
      expect(Object.keys(translation.cheers)).toEqual(keys);
      for (const entry of Object.values(translation.cheers)) expect(Boolean(entry.title && entry.text)).toBe(true);
    }
  });
});
