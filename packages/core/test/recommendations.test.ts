import { describe, expect, it } from "vitest";
import { recommendTraining, trainingConfiguration, type TrainingSample } from "../src/index.js";

const alphabet = [..."abcdefghijklmnopqrstuvwxyz"];
const config = trainingConfiguration({});
const sample = (i: number, wpm: number, open = "abcdef", errors = 0, configuration = config): TrainingSample => ({
  id: String(i), configuration, open, wpm, chars: 150, errors, letters: [...open].map((letter) => [letter, wpm * 5]),
});
const decide = (samples: TrainingSample[], complete = false, settings = {}, unlockBestCpm?: Record<string, number | null>) => recommendTraining(samples, settings,
  trainingConfiguration(settings), { lang: "en", alphabet, complete, unlockBestCpm }, samples.at(-1)!.id);

describe("training recommendations", () => {
  it("offers a reachable starting threshold for a slow typist before 20 lessons", () => {
    expect(decide([sample(1, 10), sample(2, 10.2), sample(3, 10.5)])?.changes).toEqual([
      { field: "typingKeysTargetWpm", current: 40, proposed: 11 },
      { field: "typingKeysGoalWpm", current: 75, proposed: 25, options: [25, 30, 35] },
    ]);
    expect(decide([sample(1, 7), sample(2, 7), sample(3, 7)])).toBeNull();
  });

  it("waits for sufficient evidence and avoids lowering during improvement or a new letter", () => {
    expect(decide([sample(1, 10), sample(2, 10)])).toBeNull();
    expect(decide([sample(1, 8), sample(2, 10), sample(3, 13)])).toBeNull();
    const mixed = [sample(1, 12), sample(2, 11), sample(3, 9, "abcdefg")];
    expect(decide(mixed)).toBeNull();
    mixed[2]!.configuration = "different exercise";
    expect(decide(mixed)).toBeNull();
  });

  it("catches fast expanding practice and bounds the increase with key evidence", () => {
    const speeds = [68, 72, 60, 68, 73];
    const fast = speeds.map((wpm, i) => sample(i, wpm, alphabet.slice(0, Math.min(9, i + 6)).join("")));
    for (const lesson of fast) lesson.letters = lesson.letters.map(([letter]) => [letter, letter === "a" ? 290 : 328]);
    expect(decide(fast)?.changes).toEqual([{ field: "typingKeysTargetWpm", current: 40, proposed: 66, practiceLetters: ["a", "b", "c", "d"] }]);
    expect(decide(fast.map((lesson) => ({ ...lesson, letters: lesson.letters.slice(0, 2) })))).toBeNull();
  });

  it("raises a clearly low unlock threshold even when practice accuracy is below the configured requirement", () => {
    const settings = { typingKeysTargetWpm: 15, typingKeysGoalWpm: 40, typingKeysMinAccuracy: 97 };
    const rows = [38, 51, 46, 44, 47].map((tempo, i) => sample(i, tempo, "eniarltosud", [23, 10, 10, 15, 12][i], trainingConfiguration(settings)));
    const letterWpm = [58, 67, 50, 50, 44, 65, 44, 55, 44.5, 51, 37];
    for (const row of rows) row.letters = row.letters.map(([letter], i) => [letter, letterWpm[i]! * 5]);
    const best = Object.fromEntries(rows[0]!.letters.map(([letter]) => [letter, letter === "d" ? 200 : 280]));
    expect(decide(rows, false, settings, best)?.changes).toEqual([
      { field: "typingKeysTargetWpm", current: 15, proposed: 45, practiceLetters: ["d", "r", "t", "s"] },
      { field: "typingKeysGoalWpm", current: 40, proposed: 75, options: [75, 80] },
    ]);
  });

  it("skips a threshold the learner has already passed when a stronger one would be out of reach", () => {
    const rows = [47, 48, 49].map((tempo, i) => sample(i, tempo));
    expect(decide(rows, false, {}, { a: 300, b: 300, c: 300, d: 300, e: 300, f: 300 })).toBeNull();
  });

  it("revisits a low starter threshold when there is progress and leaves it alone while pace is stable", () => {
    const settings = { typingKeysTargetWpm: 11, typingKeysGoalWpm: 30 };
    const rows = (pace: number) => Array.from({ length: 3 }, (_, i) => sample(i, pace, "abcdefg", 0, trainingConfiguration(settings)));
    expect(decide(rows(11), false, settings)).toBeNull();
    expect(decide(rows(15), false, settings, { a: 75, b: 75, c: 75, d: 75, e: 75, f: 75, g: 75 })?.changes[0]).toMatchObject({ field: "typingKeysTargetWpm", proposed: 16 });
  });

  it("can propose a higher long-term goal on early practice with clear evidence of a large gap", () => {
    const settings = { typingKeysTargetWpm: 55, typingKeysGoalWpm: 40, typingKeysMinAccuracy: 97 };
    const rows = [59, 60, 61].map((tempo, i) => sample(i, tempo, undefined, 14, trainingConfiguration(settings)));
    expect(decide(rows, false, settings)?.changes).toEqual([{ field: "typingKeysGoalWpm", current: 40, proposed: 105, options: [105, 110] }]);
  });

  it("uses real letter coverage before proposing a higher goal", () => {
    const full = Array.from({ length: 10 }, (_, i) => sample(i, 81, alphabet.join(""), 15));
    expect(decide(full, true)?.changes).toEqual([{ field: "typingKeysGoalWpm", current: 75, proposed: 105, options: [105, 110] }]);
    expect(decide(full.map((lesson) => ({ ...lesson, letters: lesson.letters.slice(0, 8) })), true)).toBeNull();
    const advanced = Array.from({ length: 10 }, (_, i) => sample(i, 83, alphabet.join("")));
    expect(decide(advanced, true)?.changes).toEqual([{ field: "typingKeysGoalWpm", current: 75, proposed: 110, options: [110, 115] }]);
  });

  it("offers a smaller accuracy step only after a sustained material shortfall, alongside speed when warranted", () => {
    const settings = { typingKeysTargetWpm: 15, typingKeysGoalWpm: 75, typingKeysMinAccuracy: 97 };
    const rows = Array.from({ length: 20 }, (_, i) => sample(i, 45, "eniarltosud", 14, trainingConfiguration(settings)));
    expect(decide(rows.slice(0, 8), false, settings)?.changes.map((change) => change.field)).toEqual(["typingKeysTargetWpm"]);
    expect(decide(rows, false, settings)?.changes).toEqual([
      { field: "typingKeysTargetWpm", current: 15, proposed: 46, practiceLetters: ["e", "n", "i", "a"] }, { field: "typingKeysMinAccuracy", current: 97, proposed: 92 },
    ]);
    expect(decide(rows.map((row, i) => ({ ...row, errors: i < 10 ? 16 : 13 })), false, settings)?.changes.map((change) => change.field)).toEqual(["typingKeysTargetWpm"]);
  });

  it("offers accuracy independently and honours the five-WPM minimum", () => {
    const settings = { typingKeysTargetWpm: 40, typingKeysMinAccuracy: 80 };
    const rows = Array.from({ length: 3 }, (_, i) => sample(i, 43, undefined, 4, trainingConfiguration(settings)));
    expect(decide(rows, false, settings)?.changes).toEqual([{ field: "typingKeysMinAccuracy", current: 80, proposed: 95 }]);
    const higher = { typingKeysMinAccuracy: 92 };
    const accurate = Array.from({ length: 3 }, (_, i) => sample(i, 43, undefined, 1, trainingConfiguration(higher)));
    expect(decide(accurate, false, higher)?.changes).toEqual([{ field: "typingKeysMinAccuracy", current: 92, proposed: 95 }]);
  });
});
