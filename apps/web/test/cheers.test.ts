import { afterEach, describe, expect, it, vi } from "vitest";
import type { TypingKeysResult } from "@typeguru/contracts";
import { adoptMarks, cheerLesson, emptyMarks, onCheer, lessonCheers, levelCheer, pickCheer, QUICK_GAP, standingDue, toastQueue, type Cheer, type CheerContext } from "../src/components/cheers";
import { resources } from "../src/i18n/allResources";

const result = (over: Partial<TypingKeysResult> = {}) =>
  ({ newKeys: [], lessonNumber: 7, wpm: 30, cpm: 150, previousCpm: 150, accuracy: 0.95, errors: 5, lessonsToday: 2, highlights: { speedRecord: false, accuracyRecord: false, charsBefore: 100, charsTotal: 200 }, ...over }) as TypingKeysResult;
const names = (r: TypingKeysResult) => lessonCheers(r).map((c) => c.text);
const context = (over: Partial<CheerContext> = {}): CheerContext => ({ marks: emptyMarks("g", "d"), lang: "en", dailyGoal: 15, sinceQuick: 0, ...over });
const figures = (over: Partial<NonNullable<TypingKeysResult["highlights"]>>) => ({ speedRecord: false, accuracyRecord: false, charsBefore: 100, charsTotal: 200, ...over });

describe("encouragement after a lesson", () => {
  it("says nothing about an ordinary lesson", () => {
    expect(names(result())).toEqual([]);
  });

  it("praises records only once there is something to compare with", () => {
    const record = figures({ speedRecord: true, accuracyRecord: true });
    expect(names(result({ highlights: record }))).toEqual(["speedRecord", "accuracyRecord"]);
    expect(names(result({ highlights: record, lessonNumber: 2 }))).not.toContain("speedRecord");
  });

  it("notices a leap of a quarter against the previous lesson", () => {
    expect(lessonCheers(result({ cpm: 195 }))[0]).toMatchObject({ text: "faster", values: { percent: 30 } });
    expect(names(result({ cpm: 186 }))).toEqual([]);
  });

  it("puts the rarest first and shows only that one", () => {
    const passed = result({ highlights: figures({ charsBefore: 900, charsTotal: 2600 }) });
    expect(lessonCheers(passed)[0]).toMatchObject({ text: "chars", values: { count: 2500 } });
    const all = result({ newKeys: ["r"], errors: 0, lessonNumber: 10, lessonsToday: 5, highlights: figures({ speedRecord: true, charsBefore: 900, charsTotal: 1100 }) });
    expect(names(all)).toEqual(["newKey", "chars", "lessons", "speedRecord", "today", "flawless"]);
    const c = (text: Cheer["text"]): Cheer => ({ kind: "milestone", icon: "", text });
    expect(pickCheer([c("flawless"), c("level"), c("dailyGoal"), c("speedRecord")])?.text).toBe("level");
    expect(pickCheer([])).toBeUndefined();
  });

  it("keeps a toast on screen until it ends, then shows the rarest of those that came meanwhile", () => {
    const shown: Array<string | null> = [];
    const seen: string[] = [];
    const timers: Array<() => void> = [];
    const tick = () => timers.shift()!();
    const queue = toastQueue<Cheer>((c) => shown.push(c?.text ?? null), (run) => timers.push(run));
    const c = (text: Cheer["text"]): Cheer => ({ kind: "goal", icon: "", text, seen: () => seen.push(text) });
    queue.offer(c("dailyGoal"));
    tick();
    queue.offer(c("today"));
    queue.offer(c("level"));
    queue.offer(c("flawless"));
    expect([shown, seen]).toEqual([["dailyGoal"], ["dailyGoal"]]);
    tick(); // the daily goal ends
    expect(shown).toEqual(["dailyGoal", "level"]);
    tick();
    expect([shown, seen]).toEqual([["dailyGoal", "level", null], ["dailyGoal", "level"]]);
  });

  it("lets nothing that still waits come in the middle of the next lesson", () => {
    const shown: Array<string | null> = [];
    const timers: Array<() => void> = [];
    const queue = toastQueue<Cheer>((c) => shown.push(c?.text ?? null), (run) => timers.push(run));
    const c = (text: Cheer["text"]): Cheer => ({ kind: "goal", icon: "", text });
    queue.offer(c("today"));
    queue.typing(); // the lesson's own toast is still being gathered: it stays
    timers.shift()!();
    queue.offer(c("level"));
    queue.typing();
    timers.shift()!();
    expect(shown).toEqual(["today", null]);
  });

  describe("what this browser remembers", () => {
    afterEach(() => vi.unstubAllGlobals());
    const said = async (owner: string) => {
      const list: string[] = [];
      const off = onCheer((c) => (list.push(c.text), c.seen?.()));
      await cheerLesson(result({ highlights: figures({ averageWpm: 46 }) }), { lang: "en", owner, dailyGoal: 0 });
      off();
      return list;
    };
    it("keeps each person's marks apart, and a guest's go on with the account", async () => {
      const kept = new Map<string, string>();
      vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
      expect(await said("guest")).toEqual(["averageSpeed"]);
      expect(await said("guest")).toEqual([]);
      expect(await said("other")).toEqual(["averageSpeed"]);
      expect(await said("guest")).toEqual([]);
      adoptMarks("account", ["guest"]);
      expect(await said("account")).toEqual([]);
      // the form of the version before: one person only
      kept.set("tg_cheer_marks", JSON.stringify({ ...emptyMarks("old", "d"), wpm: { en: 45 } }));
      expect(await said("old")).toEqual([]);
    });
    it("says no milestone when the storage throws: it could not be remembered as said", async () => {
      vi.stubGlobal("localStorage", { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } });
      expect(await said("guest")).toEqual([]);
    });
  });

  it("says the daily goal and the minute marks until each has been shown once that day", () => {
    const r = result({ highlights: figures({ todayActiveMs: 31 * 60_000 }) });
    const marks = emptyMarks("g", "d");
    const first = lessonCheers(r, context({ marks }));
    expect(first.map((c) => c.text)).toEqual(["dailyGoal", "minutes"]);
    first[0]!.remember!(marks);
    expect(lessonCheers(r, context({ marks })).map((c) => c.text)).toEqual(["minutes"]);
    lessonCheers(r, context({ marks }))[0]!.remember!(marks);
    expect(lessonCheers(r, context({ marks }))).toEqual([]);
    // a goal of 30 minutes covers the 30 minute mark; no goal, no goal toast
    const same = emptyMarks("g", "d");
    lessonCheers(r, context({ marks: same, dailyGoal: 30 }))[0]!.remember!(same);
    expect(lessonCheers(r, context({ marks: same, dailyGoal: 30 }))).toEqual([]);
    expect(lessonCheers(r, context({ dailyGoal: 0 })).map((c) => c.text)).toEqual(["minutes"]);
  });

  it("says each average mark once per layout, after a few lessons", () => {
    const r = result({ highlights: figures({ averageWpm: 46.2, averageAccuracy: 95.4 }) });
    const marks = emptyMarks("g", "d");
    const list = lessonCheers(r, context({ marks }));
    expect(list.map((c) => [c.text, c.values])).toEqual([["averageSpeed", { wpm: 45 }], ["averageAccuracy", { accuracy: 95 }]]);
    for (const c of list) c.remember!(marks);
    expect(lessonCheers(r, context({ marks }))).toEqual([]);
    expect(lessonCheers(r, context({ marks, lang: "ru" }))).toHaveLength(2);
    expect(lessonCheers(result({ lessonNumber: 4, highlights: r.highlights }), context())).toEqual([]);
  });

  it("asks for the place among typists rarely", () => {
    const now = 30 * 86_400_000;
    expect(standingDue(10, emptyMarks(), now)).toBe(true);
    expect(standingDue(9, emptyMarks(), now)).toBe(false);
    expect(standingDue(10, { ...emptyMarks(), standingAsked: now - 3600_000 }, now)).toBe(false);
    expect(standingDue(10, { ...emptyMarks(), standingShown: now - 6 * 86_400_000 }, now)).toBe(false);
  });

  it("works with a report saved before there were highlights", () => {
    expect(names(result({ highlights: undefined, errors: 0 }))).toEqual(["flawless"]);
  });

  it("cheers a newcomer's first lessons with something true about each", () => {
    const first = { lessonNumber: 1, previousCpm: null, activeMs: 45_000, highlights: undefined };
    // the speed of the first lesson before the word about it being the first
    expect(names(result({ ...first, wpm: 42, errors: 2, accuracy: 0.97 }))).toEqual(["beginnerTypist", "firstLesson", "beginnerAccurate"]);
    expect(names(result({ ...first, wpm: 22, activeMs: 90_000 }))[0]).toBe("beginnerAboveAverage");
    expect(names(result({ ...first, wpm: 9, accuracy: 0.8, activeMs: 90_000 }))[0]).toBe("beginnerStart");
    expect(lessonCheers(result({ lessonNumber: 3, cpm: 160, previousCpm: 150, accuracy: 0.9, activeMs: 90_000 }))).toContainEqual(expect.objectContaining({ text: "beginnerFaster", values: { percent: 7 } }));
    expect(names(result({ lessonNumber: 3, accuracy: 0.9, activeMs: 90_000 }))).toEqual(["beginnerAboveAverage", "beginnerHabit"]);
    // the invitations to TypeWorld follow the points (worldInvites), never a lesson number
    expect(names(result({ lessonNumber: 2, accuracy: 0.9, activeMs: 90_000 }))).not.toContain("worldInvite");
    expect(names(result({ lessonNumber: 4, activeMs: 30_000 }))).toEqual([]);
  });

  it("says how quick a lesson was only well above the usual pace, after a few lessons, and not after every one", () => {
    const quick = (over: Partial<TypingKeysResult>, since = QUICK_GAP) => lessonCheers(result({ lessonNumber: 4, activeMs: 30_000, currentCpm: 150, ...over }), context({ sinceQuick: since })).map((c) => c.text);
    expect(quick({ cpm: 170 })).toEqual(["beginnerQuick"]);
    // faster than the last lesson is not enough: it has to beat the typist's own median by a tenth
    expect(quick({ cpm: 160, previousCpm: 140 })).toEqual([]);
    expect(quick({ cpm: 170, activeMs: 70_000 })).toEqual([]);
    expect(quick({ cpm: 170, lessonNumber: 2, accuracy: 0.9 })).not.toContain("beginnerQuick");
    // a pause after the last one, and none without a count at all
    expect(quick({ cpm: 170 }, QUICK_GAP - 1)).toEqual([]);
    expect(names(result({ lessonNumber: 4, activeMs: 30_000, currentCpm: 150, cpm: 170 }))).toEqual([]);
    // a minor one gives way to anything else
    expect(quick({ lessonNumber: 7, cpm: 170, errors: 0, lessonsToday: 5 })).toEqual(["today", "flawless", "beginnerQuick"]);
  });

  it("speaks of every new level with its title", () => {
    expect(levelCheer(4, 5, "Eager Beginner")).toMatchObject({ icon: "pi-trophy", values: { level: 5, rank: "Eager Beginner" } });
    expect(levelCheer(5, 6, "X")).toMatchObject({ icon: "pi-star-fill", values: { level: 6 } });
    expect(levelCheer(8, 11, "X")?.values).toMatchObject({ level: 11 });
    expect(levelCheer(6, 6, "X")).toBeNull();
  });

  it("has a title and a text for every cheer in every language", () => {
    const keys = Object.keys(resources.en.translation.cheers);
    for (const { translation } of Object.values(resources)) {
      expect(Object.keys(translation.cheers)).toEqual(keys);
      for (const entry of Object.values(translation.cheers)) expect(Boolean(entry.title && entry.text)).toBe(true);
    }
  });
});
