/** The rules of the Key Builder, each with examples that can be checked by hand: what a lesson takes its words from, what opens a letter, what is in focus. */
import { describe, expect, it } from "vitest";
import { accuracyOutlook, accuracyScore, emptyTally, foldKey, goalForecast, keyLessonText, lessonKeysOf, maxPseudoLength, MAX_PSEUDO_LEN, MAX_PSEUDO_SHARE, pseudoShare, RARE_RANK, realWordPool, type OpeningRules } from "../src/index.js";
import { figuresOf, loadData, otherOrder, seeded } from "./helpers.js";

describe("lesson model data", () => {
  const data = loadData();
  it("loads the word list with the whole alphabet in the opening order", () => {
    expect(data.letterOrder).toHaveLength(26);
    expect(data.words.length).toBeGreaterThan(40000);
    expect(data.wordSet.has("colour")).toBe(true); // Australian spelling
    expect(data.wordSet.has("don")).toBe(false); // half of "don't"
  });
  it("mixes real words and marked pseudo-words", () => {
    const letters = new Set(otherOrder.slice(0, 6));
    const filter = { letters, focused: null };
    const tokens = keyLessonText(data, filter, 300, seeded(3));
    expect(tokens).toHaveLength(300);
    for (const t of tokens) expect(t.kind === "word" ? data.wordSet.has(t.text) : !data.wordSet.has(t.text)).toBe(true);
    const pseudo = tokens.filter((t) => t.kind === "pseudo").length / tokens.length;
    expect(pseudo).toBeGreaterThan(0.25);
    expect(pseudo).toBeLessThanOrEqual(MAX_PSEUDO_SHARE);
    for (const t of tokens) if (t.kind === "pseudo") expect(t.text.length).toBeLessThanOrEqual(maxPseudoLength(6));
    for (let i = 1; i < tokens.length; i++) expect(tokens[i]!.text).not.toBe(tokens[i - 1]!.text);
    expect(realWordPool(data.words, filter).every((w) => w.length <= 6)).toBe(true); // short words while few keys are open
  });
  it("keeps pseudo-words short and draws real words by frequency", () => {
    const letters = new Set(otherOrder.slice(0, 20));
    const focused = otherOrder[19]!;
    const rank = new Map(data.words.map((w, i) => [w, i]));
    const tokens = keyLessonText(data, { letters, focused }, 2000, seeded(5));
    expect(maxPseudoLength(20)).toBe(MAX_PSEUDO_LEN);
    for (const t of tokens) if (t.kind === "pseudo") expect(t.text.length).toBeLessThanOrEqual(MAX_PSEUDO_LEN);
    // an explicit 0% share: every token is a picked word
    const picked = keyLessonText(data, { letters, focused }, 2000, seeded(5), { percent: 0, focusShare: 1 });
    const ranks = picked.map((t) => rank.get(t.text)!).sort((a, b) => a - b);
    const pool = realWordPool(data.words, { letters, focused });
    // the rare tail of a large pool stays out; the median word is far more frequent than the median fitting word
    expect(ranks.every((r) => r < RARE_RANK)).toBe(true);
    expect(ranks[ranks.length >> 1]!).toBeLessThan(rank.get(pool[pool.length >> 1]!)! / 2);
  });
  it("pseudo share falls as the real-word pool grows", () => {
    expect(pseudoShare(0)).toBe(0.35);
    expect(pseudoShare(1500)).toBe(0.2);
    expect(pseudoShare(5000)).toBe(0.2);
  });
  it("honours an explicit pseudo-word share and falls back when no real word fits", () => {
    const all = { letters: new Set(otherOrder), focused: null };
    const real = keyLessonText(data, all, 80, seeded(31), { percent: 0 });
    expect(real).toHaveLength(80);
    expect(real.every((token) => token.kind === 'word')).toBe(true);
    const invented = keyLessonText(data, all, 80, seeded(31), { percent: 100 });
    expect(invented).toHaveLength(80);
    expect(invented.filter((token) => token.kind === 'pseudo').length).toBeGreaterThan(40);
    const mixed = keyLessonText(data, all, 300, seeded(31), { percent: 50 });
    expect(mixed.filter((token) => token.kind === 'pseudo').length).toBeGreaterThan(110);
    expect(mixed.filter((token) => token.kind === 'pseudo').length).toBeLessThan(190);
    const sparse = { letters: new Set(otherOrder.slice(0, 6)), focused: null };
    expect(keyLessonText({ words: [], pseudo: data.pseudo }, sparse, 20, seeded(32), { percent: 0 })).toHaveLength(20);
    // two fitting words would only repeat each other: at 0 % marked pseudo-words fill in
    const two = keyLessonText({ words: ["ten", "net"], pseudo: data.pseudo }, { letters: new Set(["e", "n", "t", "a", "i", "s"]), focused: null }, 80, seeded(33), { percent: 0 });
    expect(two).toHaveLength(80);
    expect(two.filter((t) => t.kind === "pseudo").length).toBeGreaterThan(40);
    expect(two.every((t) => (t.kind === "word") === (t.text === "ten" || t.text === "net"))).toBe(true);
  });
});

/** one lesson of a key: [hits, misses, mean ms] */
type L = readonly [number, number, number];
const times = (n: number, lesson: L): L[] => Array.from({ length: n }, () => lesson);
const TARGET = 200; // characters a minute: 300 ms a press
const FAST: L = [20, 0, 250];
const SLOW: L = [20, 0, 400];
const LETTERS = [..."abcdefghijklm"];
/** the letters the rules open and the one in focus, given what every letter has done so far (a letter not named has never been typed) */
const judge = (history: Readonly<Record<string, readonly L[]>>, rules: Partial<OpeningRules> = {}, letters = LETTERS) => {
  const keys = lessonKeysOf(letters, (letter) => figuresOf(letter, history[letter] ?? []), { targetCpm: TARGET, ...rules });
  return { open: keys.filter((k) => k.open).map((k) => k.letter).join(""), focus: keys.find((k) => k.focused)?.letter ?? null, keys };
};
const all = (letters: string, lessons: readonly L[]) => Object.fromEntries([...letters].map((letter) => [letter, lessons]));

describe("which letters are open", () => {
  it("six from the start, whatever they can do", () => {
    expect(judge({}).open).toBe("abcdef");
    expect(judge(all("abcdef", times(9, SLOW))).open).toBe("abcdef");
  });
  it("the next one when every open key is at the target speed: one slow key holds it back", () => {
    expect(judge(all("abcdef", [FAST])).open).toBe("abcdefg");
    expect(judge({ ...all("abcdef", [FAST]), c: [SLOW] }).open).toBe("abcdef");
    // a key that has not come up in a lesson yet is not at the target
    expect(judge(all("abdef", [FAST])).open).toBe("abcdef");
  });
  it("after one timed lesson with every key while 6 to 8 are open, two with 9 or 10, three from 11 on", () => {
    for (const [open, lessons] of [[6, 1], [8, 1], [9, 2], [10, 2], [11, 3], [12, 3]] as const) {
      const letters = LETTERS.slice(0, open).join("");
      const everOpen = new Set(letters);
      const newest = letters.at(-1)!;
      expect(judge({ ...all(letters, times(3, FAST)), [newest]: times(lessons - 1, FAST) }, { everOpen }).open, `${open} keys, a lesson too few`).toHaveLength(open);
      expect(judge({ ...all(letters, times(3, FAST)), [newest]: times(lessons, FAST) }, { everOpen }).open, `${open} keys`).toHaveLength(open + 1);
    }
  });
  it("only while the whole keyboard is accurate: 5% beyond chance", () => {
    const fast = all("abcdef", times(3, FAST));
    expect(judge(fast, { errors: { wrong: 40, tried: 1000 } }).open).toBe("abcdefg");
    // 5.5% of 1000 presses can still be the luck of somebody at 5%; 6% of them cannot, nor 5.5% of 5000
    expect(judge(fast, { errors: { wrong: 55, tried: 1000 } }).open).toBe("abcdefg");
    expect(judge(fast, { errors: { wrong: 60, tried: 1000 } }).open).toBe("abcdef");
    expect(judge(fast, { errors: { wrong: 275, tried: 5000 } }).open).toBe("abcdef");
    // the learner may ask for less
    expect(judge(fast, { errors: { wrong: 60, tried: 1000 }, minAccuracy: 0.9 }).open).toBe("abcdefg");
  });
  it("one key that is often wrong does not hold the next letter back while the keyboard is accurate", () => {
    expect(judge({ ...all("abcdef", times(3, FAST)), b: times(3, [20, 4, 250]) }, { errors: { wrong: 12, tried: 372 } }).open).toBe("abcdefg");
  });
  it("a letter that has ever been open stays open, also under a higher target", () => {
    expect(judge(all("abcdefgh", [SLOW]), { everOpen: new Set("abcdefgh") }).open).toBe("abcdefgh");
    expect(judge(all("abcdefgh", [FAST]), { everOpen: new Set("abcdefgh"), targetCpm: 400 }).open).toBe("abcdefgh");
    expect(judge({}, { everOpen: new Set("k") }).open).toBe("abcdefk");
  });
});

describe("the letter in focus", () => {
  it("is the weakest open key; before any lesson the first", () => {
    expect(judge({}).focus).toBe("a");
    expect(judge({ ...all("abcdef", times(3, [20, 0, 320])), d: times(3, SLOW) }).focus).toBe("d");
  });
  it("is a new letter for its first three timed lessons, even a fast one; the first six are not new letters", () => {
    const history = { ...all("abcdef", times(3, FAST)), b: times(3, SLOW) };
    const everOpen = new Set("abcdefg");
    for (const seen of [0, 1, 2]) expect(judge({ ...history, g: times(seen, FAST) }, { everOpen }).focus).toBe("g");
    expect(judge({ ...history, g: times(3, FAST) }, { everOpen }).focus).toBe("b");
    expect(judge({ ...all("abcdef", times(3, FAST)), f: [FAST], b: times(3, SLOW) }).focus).toBe("b");
  });
  it("counts speed four fifths and errors one fifth: a speed above the target does not make up for errors", () => {
    // below the target by a tenth with 1% errors: 0.8 x 0.9 + 0.2 x 0.99 = 0.92; at the target with 15% errors: 0.8 + 0.2 x 0.85 = 0.97
    const slower: L = [198, 2, 333];
    const wrong: L = [170, 30, 100];
    expect(judge({ ...all("abcdef", times(3, FAST)), b: times(3, slower), e: times(3, wrong) }).focus).toBe("b");
    // within 1% of the target the errors decide
    expect(judge({ ...all("abcdef", times(3, FAST)), b: times(3, [198, 2, 303]), e: times(3, wrong) }).focus).toBe("e");
  });
  it("allows for chance: one slip on a rare key does not take the focus from a key that is often wrong", () => {
    const everOpen = new Set(LETTERS);
    const history = { ...all("acdefghijklm", times(12, FAST)), b: times(12, [23, 2, 250]), m: [...times(11, [1, 0, 250]), [1, 1, 250]] as L[] };
    expect(judge(history, { everOpen, allOpen: true }).focus).toBe("b");
  });
  it("with every letter open and at the goal there is none, unless a key is often wrong or the keyboard is", () => {
    const rules = { allOpen: true };
    const history = all(LETTERS.join(""), times(3, FAST));
    expect(judge(history, rules).focus).toBeNull();
    expect(judge({ ...history, h: times(3, [17, 3, 250]) }, rules).focus).toBe("h");
    expect(judge({ ...history, h: times(3, [17, 3, 250]) }, { errors: { wrong: 80, tried: 1000 }, allOpen: true }).focus).toBe("h");
    // before that, a letter that is only often wrong is no reason: the next one opens
    expect(judge({ ...all("abcdef", times(3, FAST)), c: times(3, [17, 3, 250]) }).focus).toBe("g");
  });
});

describe("a key's time and errors over its latest presses (KEY_WINDOW)", () => {
  /** the time a key shows, and its share of wrong presses in percent */
  const shown = (...lessons: L[]) => {
    const { pressMs, errorRate } = figuresOf("k", lessons);
    return { ms: pressMs, wrong: errorRate == null ? null : errorRate * 100 };
  };
  it("up to a hundred presses: their plain mean, whatever lessons they came in", () => {
    expect(shown([1, 0, 2000], ...times(3, [5, 0, 200])).ms).toBeCloseTo((2000 + 15 * 200) / 16, 9);
    expect(shown([30, 0, 300], [8, 2, 300]).wrong).toBeCloseTo((2 / 40) * 100, 9);
  });
  it("the hundred before the newest hundred weigh a tenth less for every lesson they are older", () => {
    expect(shown([100, 0, 400], [100, 0, 200]).ms).toBeCloseTo((100 * 200 + 0.9 * 100 * 400) / (100 + 0.9 * 100), 9);
    // five lessons of 50 presses, the first two wrong in 10 of 50: the oldest is out of reach, the next weighs 0.81
    expect(shown([40, 10, 0], [40, 10, 0], [50, 0, 0], [50, 0, 0], [50, 0, 0]).wrong).toBeCloseTo((0.81 * 10) / (100 + 0.9 * 50 + 0.81 * 50) * 100, 9);
  });
  it("a lesson can lie across the hundred", () => {
    expect(shown([150, 0, 300], [60, 0, 200]).ms).toBeCloseTo((60 * 200 + 40 * 300 + 0.9 * 100 * 300) / (100 + 0.9 * 100), 9);
  });
  it("two hundred presses of a new kind show exactly that, better or worse", () => {
    expect(shown(...times(40, [18, 2, 200]), ...times(11, [20, 0, 300]))).toEqual({ ms: expect.closeTo(300, 9), wrong: 0 });
    expect(shown(...times(40, [20, 0, 200]), ...times(13, [18, 2, 150])).wrong).toBeCloseTo(10, 9);
  });
  it("one slow or wrong press moves the key by its share of the presses, also when the letter comes once in a lesson", () => {
    const steady = times(120, [1, 0, 200]);
    const slip = shown(...steady, [1, 1, 200]);
    expect(slip.wrong).toBeGreaterThan(100 / 200);
    expect(slip.wrong).toBeLessThan(100 / 100);
    const pause = shown(...times(40, [5, 0, 200]), [1, 0, 2000]).ms!;
    expect(pause).toBeGreaterThan(200 + 1800 / 200);
    expect(pause).toBeLessThan(200 + 1800 / 100);
  });
  it("only clean presses are timed: a missed position is not", () => {
    expect(shown([5, 0, 200], [5, 3, 400]).ms).toBeCloseTo((5 * 200 + 2 * 400) / 7, 9);
    // a mean outside 40 ms to 12 s says nothing about the speed; its presses still count for the errors
    expect(shown([20, 0, 300], [15, 5, 30])).toEqual({ ms: expect.closeTo(300, 9), wrong: expect.closeTo(12.5, 9) });
  });
  it("the best counts from the third timed lesson on", () => {
    expect(figuresOf("k", [[20, 0, 100], [20, 0, 300]]).bestPressMs).toBeCloseTo(200, 9);
    expect(figuresOf("k", [[20, 0, 100], [20, 0, 300], [20, 0, 500], [20, 0, 700]]).bestPressMs).toBeCloseTo(300, 9);
  });
  it("keeps the lessons its window reaches, at least ten", () => {
    const tally = emptyTally();
    for (let i = 0; i < 40; i++) foldKey(tally, { index: i, at: i, hits: 10, misses: 0, meanMs: 200 });
    expect(tally.lessons.map(([index]) => index)).toEqual(Array.from({ length: 20 }, (_, i) => 20 + i));
    for (let i = 40; i < 60; i++) foldKey(tally, { index: i, at: i, hits: 100, misses: 0, meanMs: 200 });
    expect(tally.lessons).toHaveLength(10);
  });
  it("is neither faster nor slower than the presses, whether a key is met once a lesson or thirty times", () => {
    for (const presses of [1, 3, 30]) {
      let shownCpm = 0;
      let real = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const random = seeded(seed * 7919);
        const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
        const lessons: L[] = [];
        let sum = 0;
        for (let i = 0; i < 300; i++) {
          let total = 0;
          for (let k = 0; k < presses; k++) {
            // a skewed press time with an occasional hesitation, as typing is
            let ms = 250 * Math.exp(0.35 * gauss());
            if (random() < 0.03) ms += 300 + random() * 1500;
            total += Math.min(ms, 3000);
          }
          lessons.push([presses, 0, total / presses]);
          sum += total;
        }
        shownCpm += 60000 / figuresOf("k", lessons).pressMs!;
        real += (60000 * 300 * presses) / sum;
      }
      expect(Math.abs(shownCpm / real - 1)).toBeLessThan(0.02);
    }
  });
});

describe("errors and chance", () => {
  it("one wrong press in fifteen, three lessons in a row, is still within 5%", () => {
    const { errorRate, errorBound } = figuresOf("a", times(3, [14, 1, 300]));
    expect(errorRate).toBeCloseTo(3 / 45, 9);
    expect(errorBound!).toBeLessThan(0.05);
    expect(accuracyScore(errorBound, 0.95)).toBeGreaterThanOrEqual(1);
  });
  it("counts the lessons without a mistake that bring a key back within the limit", () => {
    const outlook = (lessons: readonly L[]) => {
      const tally = emptyTally();
      lessons.forEach(([hits, misses, meanMs], index) => foldKey(tally, { index, at: index, hits, misses, meanMs }));
      return accuracyOutlook(tally, 0.95);
    };
    // 8% of 50 presses wrong in every lesson. One clean lesson: 50 clean and 50 of the old presses in full, 50 at 0.9 and 50 at 0.81 fading:
    // 8% x 135.5 of 185.5 = 5.8%, at least 4.4% allowing for chance
    expect(outlook(times(12, [46, 4, 300]))).toEqual({ recentErrorRate: expect.closeTo(0.08, 9), cleanLessons: 1 });
    expect(outlook(times(5, [99, 1, 300])).cleanLessons).toBe(0);
    // a letter met once a lesson, wrong as often as right: too far to say
    expect(outlook(times(200, [1, 1, 300])).cleanLessons).toBeNull();
    expect(outlook([])).toEqual({ recentErrorRate: null, cleanLessons: null });
  });
});

describe("speed forecast", () => {
  it("forecasts lessons and hours to the goal from a straight line through recent lessons", () => {
    const lessons = Array.from({ length: 20 }, (_, i) => ({ cpm: 150 + i * 2, activeMs: 60_000 }));
    const f = goalForecast(lessons, 275)!;
    expect(f.cpmPerLesson).toBeCloseTo(2);
    expect(f.lessonsToGoal).toBe(Math.ceil((275 - 188) / 2));
    expect(f.hoursToGoal).toBeCloseTo((f.lessonsToGoal! * 60_000) / 3_600_000, 1);
    expect(goalForecast(lessons.slice(0, 9), 275)).toBeNull();
    expect(goalForecast(lessons.map((l, i) => ({ ...l, cpm: 200 - i })), 275)!.lessonsToGoal).toBeNull();
  });
});

describe("the focus in the text", () => {
  const data = loadData();
  it("three words in four carry the focused letter; the others use only the open letters", () => {
    const letters = new Set(otherOrder.slice(0, 20));
    const focused = otherOrder[19]!;
    // (seed 9 of this simple generator runs into a short cycle on a text this long)
    const tokens = keyLessonText(data, { letters, focused }, 2000, seeded(10));
    const share = tokens.filter((t) => t.text.includes(focused)).length / tokens.length;
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.85);
    expect(tokens.every((t) => [...t.text].every((c) => letters.has(c)))).toBe(true);
    for (let i = 1; i < tokens.length; i++) expect(tokens[i]!.text).not.toBe(tokens[i - 1]!.text);
    expect(keyLessonText(data, { letters, focused }, 80, seeded(9), { focusShare: 1 }).every((t) => t.text.includes(focused))).toBe(true);
  });
});
