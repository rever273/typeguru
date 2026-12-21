import { describe, expect, it } from "vitest";
import type { TypingKeysResult } from "@typeguru/contracts";
import { CHEERS_AT_ONCE, dailyGoalCheer, lessonCheers, levelCheer, MOST_CHEERS_AT_ONCE, pickCheers, QUICK_GAP, type Cheer } from "../src/components/cheers";
import { resources } from "../src/i18n/allResources";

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
    expect(names(result({ highlights: record, lessonNumber: 5 }))).toEqual(["speedRecord", "accuracyRecord"]);
    expect(names(result({ highlights: record, lessonNumber: 2 }))).not.toContain("speedRecord");
  });

  it("notices a leap of a quarter against the previous lesson", () => {
    expect(lessonCheers(result({ cpm: 195 }))[0]).toMatchObject({ text: "faster", values: { percent: 30 } });
    expect(names(result({ cpm: 186 }))).toEqual([]);
  });

  it("marks the biggest total passed, and keeps to a few at once", () => {
    const passed = result({ highlights: { speedRecord: false, accuracyRecord: false, charsBefore: 900, charsTotal: 2600 } });
    expect(lessonCheers(passed)[0]).toMatchObject({ text: "chars", values: { count: 2500 } });
    const all = result({ newKeys: ["r"], errors: 0, lessonNumber: 10, lessonsToday: 5, highlights: { speedRecord: true, accuracyRecord: true, charsBefore: 900, charsTotal: 1100 } });
    // two of rank 1 and the rest of rank 2: two are shown
    expect(names(all)).toEqual(["newKey", "speedRecord"]);
    expect(lessonCheers(all)).toHaveLength(CHEERS_AT_ONCE);
  });

  it("works with a report saved before there were highlights", () => {
    expect(names(result({ highlights: undefined, errors: 0 }))).toEqual(["flawless"]);
  });

  it("cheers a newcomer's first lessons with something true about each", () => {
    const first = { lessonNumber: 1, previousCpm: null, activeMs: 45_000, highlights: undefined };
    // the newcomer hears the two things that matter; how quick the lesson was is not one of them
    expect(names(result({ ...first, wpm: 42, errors: 2, accuracy: 0.97 }))).toEqual(["firstLesson", "beginnerTypist"]);
    expect(names(result({ ...first, wpm: 22, activeMs: 90_000 }))).toEqual(["firstLesson", "beginnerAboveAverage"]);
    expect(names(result({ ...first, wpm: 9, accuracy: 0.8, activeMs: 90_000 }))).toEqual(["firstLesson", "beginnerStart"]);
    expect(lessonCheers(result({ lessonNumber: 3, cpm: 160, previousCpm: 150, accuracy: 0.9, activeMs: 90_000 }))).toContainEqual(expect.objectContaining({ text: "beginnerFaster", values: { percent: 7 } }));
    expect(names(result({ lessonNumber: 3, accuracy: 0.9, activeMs: 90_000 }))).toEqual(["beginnerAboveAverage", "beginnerHabit"]);
    // the invitations to TypeWorld follow the points (worldInvites), never a lesson number
    expect(names(result({ lessonNumber: 2, accuracy: 0.9, activeMs: 90_000 }))).not.toContain("worldInvite");
    // three only when all three are of rank 1
    expect(names(result({ ...first, newKeys: ["r"], errors: 0, wpm: 45, lessonsToday: 5 }))).toEqual(["newKey", "firstLesson", "beginnerTypist"]);
    expect(names(result({ lessonNumber: 4, activeMs: 30_000 }))).toEqual([]);
  });

  it("says how quick a lesson was only well above the usual pace, after a few lessons, and not after every one", () => {
    const quick = (over: Partial<TypingKeysResult>, since = QUICK_GAP) => lessonCheers(result({ lessonNumber: 4, activeMs: 30_000, currentCpm: 150, ...over }), since).map((c) => c.text);
    expect(quick({ cpm: 170 })).toEqual(["beginnerQuick"]);
    // faster than the last lesson is not enough: it has to beat the typist's own median by a tenth
    expect(quick({ cpm: 160, previousCpm: 140 })).toEqual([]);
    expect(quick({ cpm: 170, activeMs: 70_000 })).toEqual([]);
    expect(quick({ cpm: 170, lessonNumber: 2, accuracy: 0.9 })).not.toContain("beginnerQuick");
    // a pause after the last one, and none without a count at all
    expect(quick({ cpm: 170 }, QUICK_GAP - 1)).toEqual([]);
    expect(names(result({ lessonNumber: 4, activeMs: 30_000, currentCpm: 150, cpm: 170 }))).toEqual([]);
    // a minor one gives way to anything else
    expect(quick({ lessonNumber: 7, cpm: 170, errors: 0, lessonsToday: 5 })).toEqual(["flawless", "today"]);
  });

  it("keeps the toasts of a lesson, a level and the daily goal together to the most important few", () => {
    const c = (text: Cheer["text"]): Cheer => ({ kind: "milestone", icon: "", text });
    expect(pickCheers([c("beginnerQuick"), c("flawless"), c("newKey")]).map((x) => x.text)).toEqual(["newKey", "flawless"]);
    expect(pickCheers([c("flawless"), c("newKey"), c("level"), c("dailyGoal")]).map((x) => x.text)).toEqual(["newKey", "level", "dailyGoal"]);
    expect(pickCheers([c("newKey"), c("level"), c("flawless")])).toHaveLength(CHEERS_AT_ONCE);
    expect(pickCheers([c("newKey"), c("level"), c("dailyGoal"), c("firstLesson")])).toHaveLength(MOST_CHEERS_AT_ONCE);
  });

  it("speaks of every new level with its title, and of the daily goal once", () => {
    expect(levelCheer(4, 5, "Eager Beginner")).toMatchObject({ icon: "pi-trophy", values: { level: 5, rank: "Eager Beginner" } });
    expect(levelCheer(5, 6, "X")).toMatchObject({ icon: "pi-star-fill", values: { level: 6 } });
    expect(levelCheer(8, 11, "X")?.values).toMatchObject({ level: 11 });
    expect(levelCheer(6, 6, "X")).toBeNull();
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
