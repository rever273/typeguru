import { describe, expect, it } from "vitest";
import { recommendTraining, trainingConfiguration, type TrainingSample } from "../src/index.js";

const alphabet = [..."abcdefghijklmnopqrstuvwxyz"];
const config = trainingConfiguration({});
const sample = (i: number, wpm: number, open = "abcdef", errors = 0, configuration = config): TrainingSample => ({
  id: String(i), configuration, open, wpm, chars: 150, errors, letters: [...open].map((letter) => [letter, wpm * 5]),
});
const decide = (samples: TrainingSample[], complete = false, settings = {}) => recommendTraining(samples, settings,
  trainingConfiguration(settings), { lang: "en", alphabet, complete }, samples.at(-1)!.id);

describe("training recommendations", () => {
  it("offers a reachable starting threshold for a slow typist before 20 lessons", () => {
    expect(decide([sample(1, 10), sample(2, 10.2), sample(3, 10.5)])?.changes).toEqual([
      { field: "typingKeysTargetWpm", current: 40, proposed: 11 },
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

  it("catches fast expanding practice, bounds the increase with key evidence and respects accuracy", () => {
    const speeds = [68, 72, 60, 68, 73];
    const fast = speeds.map((wpm, i) => sample(i, wpm, alphabet.slice(0, Math.min(9, i + 6)).join("")));
    for (const lesson of fast) lesson.letters = lesson.letters.map(([letter]) => [letter, letter === "a" ? 290 : 328]);
    expect(decide(fast)?.changes).toEqual([{ field: "typingKeysTargetWpm", current: 40, proposed: 68 }]);
    expect(decide(fast.map((lesson) => ({ ...lesson, errors: 20 })))).toBeNull();
  });

  it("uses real letter coverage before proposing a higher goal", () => {
    const full = Array.from({ length: 10 }, (_, i) => sample(i, 81, alphabet.join("")));
    expect(decide(full, true)?.changes).toEqual([{ field: "typingKeysGoalWpm", current: 75, proposed: 89 }]);
    expect(decide(full.map((lesson) => ({ ...lesson, letters: lesson.letters.slice(0, 8) })), true)).toBeNull();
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
