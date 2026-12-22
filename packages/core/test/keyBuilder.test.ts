// Ported from the source app (tests/unit/typing/keyBuilder.test.ts): the progression rules of Key Builder.
import { describe, expect, it } from "vitest";
import { accuracyOutlook, accuracyScore, confidence, DEFAULT_TARGET_CPM, emptyKeyAcc, foldKey, goalForecast, keyStats, learningRate, lessonKeys, polynomialRegression, r2, keyLessonText, pseudoShare, realWordPool, maxPseudoLength, MAX_PSEUDO_LEN, RARE_RANK, type KeyLessonRow } from "../src/index.js";
import { loadData, seeded } from "./helpers.js";

const target = 60000 / DEFAULT_TARGET_CPM; // ms per key at the target

describe("lesson model data", () => {
  const data = loadData();
  it("loads the English model with letters in frequency order and the word list", () => {
    expect(data.lettersByFrequency).toHaveLength(26);
    expect(data.lettersByFrequency.slice(0, 3)).toContain("e");
    expect(data.words.length).toBeGreaterThan(40000);
    expect(data.wordSet.has("colour")).toBe(true); // Australian spelling
    expect(data.wordSet.has("don")).toBe(false); // half of "don't"
  });
  it("pseudo-words use only open letters, contain the focused one and are 3+ letters", () => {
    const letters = new Set(data.lettersByFrequency.slice(0, 6));
    const focused = data.lettersByFrequency[5]!;
    const rnd = seeded(7);
    for (let i = 0; i < 200; i++) {
      const w = data.model.nextWord({ letters, focused }, rnd);
      expect(w.length).toBeGreaterThanOrEqual(3);
      expect([...w].every((c) => letters.has(c))).toBe(true);
      expect(w).toContain(focused);
    }
  });
  it("mixes real words and marked pseudo-words; few open letters give mostly pseudo-words", () => {
    const letters = new Set(data.lettersByFrequency.slice(0, 6));
    const filter = { letters, focused: null };
    const tokens = keyLessonText(data.words, data.wordSet, data.model, filter, 300, seeded(3));
    expect(tokens).toHaveLength(300);
    for (const t of tokens) expect(t.kind === "word" ? data.wordSet.has(t.text) : !data.wordSet.has(t.text)).toBe(true);
    const pseudo = tokens.filter((t) => t.kind === "pseudo").length / tokens.length;
    expect(pseudo).toBeGreaterThan(0.2); // ~0.7 generated; short ones often turn out to be real words
    for (const t of tokens) if (t.kind === "pseudo") expect(t.text.length).toBeLessThanOrEqual(maxPseudoLength(6));
    for (let i = 1; i < tokens.length; i++) expect(tokens[i]!.text).not.toBe(tokens[i - 1]!.text);
    expect(realWordPool(data.words, filter).every((w) => w.length <= 6)).toBe(true); // short words while few keys are open
  });
  it("keeps pseudo-words short and draws real words by frequency", () => {
    const letters = new Set(data.lettersByFrequency.slice(0, 20));
    const focused = data.lettersByFrequency[19]!;
    const rank = new Map(data.words.map((w, i) => [w, i]));
    const tokens = keyLessonText(data.words, data.wordSet, data.model, { letters, focused }, 2000, seeded(5));
    expect(maxPseudoLength(20)).toBe(MAX_PSEUDO_LEN);
    for (const t of tokens) if (t.kind === "pseudo") expect(t.text.length).toBeLessThanOrEqual(MAX_PSEUDO_LEN);
    // an explicit 0% share: every token is a picked word (a generated string may be a rare real word)
    const picked = keyLessonText(data.words, data.wordSet, data.model, { letters, focused }, 2000, seeded(5), 0);
    const ranks = picked.map((t) => rank.get(t.text)!).sort((a, b) => a - b);
    const pool = realWordPool(data.words, { letters, focused });
    // the rare tail of a large pool stays out; the median word is far more frequent than the median fitting word
    expect(ranks.every((r) => r < RARE_RANK)).toBe(true);
    expect(ranks[ranks.length >> 1]!).toBeLessThan(rank.get(pool[pool.length >> 1]!)! / 2);
  });
  it("pseudo share falls as the real-word pool grows", () => {
    expect(pseudoShare(0)).toBe(0.5);
    expect(pseudoShare(1500)).toBe(0.2);
    expect(pseudoShare(5000)).toBe(0.2);
  });
  it("honours an explicit pseudo-word share and falls back when no real word fits", () => {
    const all = { letters: new Set(data.lettersByFrequency), focused: null };
    const real = keyLessonText(data.words, data.wordSet, data.model, all, 80, seeded(31), 0);
    expect(real).toHaveLength(80);
    expect(real.every((token) => token.kind === 'word')).toBe(true);
    const invented = keyLessonText(data.words, data.wordSet, data.model, all, 80, seeded(31), 100);
    expect(invented).toHaveLength(80);
    expect(invented.filter((token) => token.kind === 'pseudo').length).toBeGreaterThan(40);
    const mixed = keyLessonText(data.words, data.wordSet, data.model, all, 300, seeded(31), 50);
    expect(mixed.filter((token) => token.kind === 'pseudo').length).toBeGreaterThan(110);
    expect(mixed.filter((token) => token.kind === 'pseudo').length).toBeLessThan(190);
    const sparse = { letters: new Set(data.lettersByFrequency.slice(0, 6)), focused: null };
    expect(keyLessonText([], new Set(), data.model, sparse, 20, seeded(32), 0)).toHaveLength(20);
    // two fitting words would only repeat each other: at 0 % marked pseudo-words fill in
    const two = keyLessonText(["ten", "net"], new Set(["ten", "net"]), data.model, { letters: new Set(["e", "n", "t", "a", "i", "s"]), focused: null }, 80, seeded(33), 0);
    expect(two).toHaveLength(80);
    expect(two.filter((t) => t.kind === "pseudo").length).toBeGreaterThan(40);
    expect(two.every((t) => (t.kind === "word") === (t.text === "ten" || t.text === "net"))).toBe(true);
  });
});

describe("guided keys", () => {
  const letters = ["e", "t", "a", "o", "i", "n", "s", "h"];
  const rows = (letter: string, times: number[]): KeyLessonRow[] => times.map((ms, i) => ({ lessonIndex: i, at: i * 60000, letter, hits: 20, misses: 1, meanMs: ms }));

  it("replays of v4 lessons: a plain mean, then smoothing with alpha 0.1; the best counts from the third lesson; errors are smoothed too", () => {
    const twelve = keyStats("e", Array.from({ length: 12 }, (_, i) => ({ lessonIndex: i, at: i, letter: "e", hits: 19, misses: i < 10 ? 1 : 0, meanMs: i === 0 ? 1000 : 300 })), true);
    const mean10 = (1000 + 9 * 300) / 10; // a slow first lesson weighs 1/10, not 100% falling by 10% a lesson
    expect(twelve.samples[9]!.filteredTimeToType).toBeCloseTo(mean10);
    expect(twelve.timeToType).toBeCloseTo(0.1 * 300 + 0.9 * (0.1 * 300 + 0.9 * mean10));
    // misses and presses are smoothed separately (weight 0.9 per later lesson), so a lesson counts by its presses
    const w = (i: number) => 0.9 ** (11 - i);
    const m = [...Array(10).keys()].reduce((a, i) => a + w(i), 0);
    const p = [...Array(12).keys()].reduce((a, i) => a + 20 * w(i), 0);
    expect(twelve.errorRate).toBeCloseTo(m / p);
    expect(twelve.errorBound!).toBeLessThan(twelve.errorRate!);
  });
  it("keeps the old example's raw data in order", () => {
    const s = keyStats("e", rows("e", [500, 300, 1000, 30 /* invalid, ignored */]));
    expect(s.samples).toHaveLength(3);
    expect(s.timeToType).toBeCloseTo((500 + 300 + 1000) / 3);
    expect(s.bestTimeToType).toBeCloseTo((500 + 300 + 1000) / 3); // only from the third lesson on
    expect(confidence(target, DEFAULT_TARGET_CPM)).toBeCloseTo(1);
  });
  it("opens six keys first, the seventh only when all six reached the target, and focuses the weakest", () => {
    const start = lessonKeys(letters, [], { targetCpm: DEFAULT_TARGET_CPM });
    expect(start.filter((k) => k.included).map((k) => k.letter)).toEqual(letters.slice(0, 6));
    expect(start.find((k) => k.focused)?.letter).toBe("e"); // all at 0: the first of them

    const fast = letters.slice(0, 6).flatMap((l) => rows(l, [target * 0.9, target * 0.9, target * 0.9]));
    const slowN = [...fast.filter((r) => r.letter !== "n"), ...rows("n", [target * 1.5, target * 1.5, target * 1.5])];
    const k1 = lessonKeys(letters, slowN, { targetCpm: DEFAULT_TARGET_CPM });
    expect(k1.filter((k) => k.included)).toHaveLength(6);
    expect(k1.find((k) => k.focused)?.letter).toBe("n");

    const k2 = lessonKeys(letters, fast, { targetCpm: DEFAULT_TARGET_CPM });
    expect(k2.filter((k) => k.included).map((k) => k.letter)).toEqual(letters.slice(0, 7));
    expect(k2.find((k) => k.focused)?.letter).toBe("s"); // the new key has no data yet

    // a key without a valid timed lesson cannot open the seventh key
    const young = [...fast.filter((r) => r.letter !== "n")];
    const k3 = lessonKeys(letters, young, { targetCpm: DEFAULT_TARGET_CPM });
    expect(k3.filter((k) => k.included)).toHaveLength(6);
    expect(k3.find((k) => k.letter === "n")!.readiness).toBeLessThan(1);
  });
  it("uses one, two and three timed lessons at the 6–8, 9–10 and 11+ key stages", () => {
    const alphabet = "abcdefghijkl".split("");
    for (const [openCount, required] of [[6, 1], [7, 1], [8, 1], [9, 2], [10, 2], [11, 3]] as const) {
      const opened = alphabet.slice(0, openCount);
      const others = opened.slice(0, -1).flatMap((letter) => rows(letter, [target * 0.8, target * 0.8, target * 0.8]));
      const last = opened[opened.length - 1]!;
      const options = { targetCpm: DEFAULT_TARGET_CPM, alreadyOpen: new Set(opened) };
      const notEnough = lessonKeys(alphabet, [...others, ...rows(last, Array(required - 1).fill(target * 0.8))], options);
      expect(notEnough.filter((k) => k.included), `${openCount} keys, too few lessons`).toHaveLength(openCount);
      expect(notEnough.find((k) => k.letter === last)!.readiness).toBeLessThan(1);
      const enough = lessonKeys(alphabet, [...others, ...rows(last, Array(required).fill(target * 0.8))], options);
      expect(enough.filter((k) => k.included), `${openCount} keys, enough lessons`).toHaveLength(openCount + 1);
    }
  });
  it("chooses focus using mostly speed and also smoothed errors without changing the opening gate", () => {
    const order = ["r", "t", "a", "o", "i", "n", "s"];
    const make = (letter: string, cpm: number, misses: number) => Array.from({ length: 10 }, (_, i) => ({
      lessonIndex: i, at: i, letter, hits: 100 - misses, misses, meanMs: 60000 / cpm,
    }));
    const other = order.slice(2, 6).flatMap((l) => make(l, 250, 0));
    const input = [...other, ...make("r", 218, 15), ...make("t", 214, 2)];
    const keys = lessonKeys(order, input, { targetCpm: 225 });
    expect(keys.find((k) => k.focused)?.letter).toBe("r");
    expect(keys.filter((k) => k.included)).toHaveLength(6);
    // A much slower key still takes priority over the error difference.
    const slower = lessonKeys(order, [...other, ...make("r", 218, 15), ...make("t", 160, 2)], { targetCpm: 225 });
    expect(slower.find((k) => k.focused)?.letter).toBe("t");
  });
});

describe("speed forecast", () => {
  it("fits a polynomial exactly to exact data", () => {
    const xs = [1, 2, 3, 4, 5, 6];
    const ys = xs.map((x) => 2 + 3 * x - 0.5 * x * x);
    const m = polynomialRegression(xs, ys, 2);
    expect(m.eval(10)).toBeCloseTo(2 + 30 - 50);
    expect(r2(xs, ys, m)).toBeCloseTo(1);
  });
  it("predicts the lessons left to reach the target from a steady improvement", () => {
    const s = keyStats("e", Array.from({ length: 14 }, (_, i) => ({ lessonIndex: i, at: i * 60000, letter: "e", hits: 30, misses: 0, meanMs: 600 - i * 15 })));
    const lr = learningRate(s.samples, DEFAULT_TARGET_CPM);
    expect(lr).not.toBeNull();
    expect(lr!.cpmPerLesson).toBeGreaterThan(0);
    expect(lr!.remainingLessons).toBeGreaterThan(0);
  });
  it("forecasts lessons and hours to the goal from a straight line through recent lessons", () => {
    const lessons = Array.from({ length: 20 }, (_, i) => ({ cpm: 150 + i * 2, activeMs: 60_000 }));
    const f = goalForecast(lessons, 275)!;
    expect(f.cpmPerLesson).toBeCloseTo(2);
    expect(f.lessonsToGoal).toBe(Math.ceil((275 - 188) / 2));
    expect(f.hoursToGoal).toBeCloseTo((f.lessonsToGoal! * 60_000) / 3_600_000, 1);
    expect(goalForecast(lessons.slice(0, 9), 275)).toBeNull();
    expect(goalForecast(lessons.map((l, i) => ({ ...l, cpm: 200 - i })), 275)!.lessonsToGoal).toBeNull();
  });
  it("keys opened earlier stay open under a higher target", () => {
    const keys = lessonKeys(["e", "t", "a", "o", "i", "n", "s", "h"], [], { targetCpm: 300, alreadyOpen: new Set(["s"]) });
    expect(keys.filter((k) => k.included).map((k) => k.letter)).toEqual(["e", "t", "a", "o", "i", "n", "s"]);
  });
  it("accuracy is judged over all open keys together: one sloppy key does not hold the next letter back", () => {
    const letters = ["e", "t", "a", "o", "i", "n", "s"];
    const fastMs = target * 0.8;
    const make = (misses: (l: string) => number) => letters.slice(0, 6).flatMap((l) => Array.from({ length: 3 }, (_, i) => ({ lessonIndex: i, at: i, letter: l, hits: 20, misses: misses(l), meanMs: fastMs })));
    const oneBad = lessonKeys(letters, make((l) => (l === "t" ? 3 : 0)), { targetCpm: DEFAULT_TARGET_CPM });
    expect(oneBad.filter((k) => k.included)).toHaveLength(7); // t alone is 13% wrong, all keys together about 2%
    const allBad = lessonKeys(letters, make((l) => (l === "t" ? 6 : 2)), { targetCpm: DEFAULT_TARGET_CPM });
    expect(allBad.filter((k) => k.included)).toHaveLength(6); // about 9% wrong overall: s stays closed
    expect(allBad.find((k) => k.focused)?.letter).toBe("t"); // the key with the most wrong presses is practised
    expect(lessonKeys(letters, make((l) => (l === "t" ? 6 : 2)), { targetCpm: DEFAULT_TARGET_CPM, minAccuracy: 0.8 }).filter((k) => k.included)).toHaveLength(7);
  });
});

describe("accuracy outlook", () => {
  const row = (i: number, hits: number, misses: number): KeyLessonRow => ({ lessonIndex: i, at: i, letter: "a", hits, misses, meanMs: 300 });
  it("counts clean lessons to the limit and gives no usual estimate when recent accuracy is above it", () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(i, 46, 4)); // 8% wrong every lesson
    const o = accuracyOutlook("a", rows, 0.95);
    expect(o.recentErrorRate).toBeCloseTo(0.08);
    expect(o.usualLessons).toBeNull();
    // lower bound of 8% over ~500 smoothed presses is ~6.8%; two clean lessons of 50 presses bring it under 5%
    expect(o.cleanLessons).toBe(2);
  });
  it("does not hold a key back for one wrong press in a short lesson (within chance)", () => {
    const st = keyStats("a", [row(0, 14, 1), row(1, 14, 1), row(2, 14, 1)]); // 6.7% wrong over 45 presses
    expect(st.errorRate!).toBeGreaterThan(0.05);
    expect(st.errorBound!).toBeLessThan(0.05);
    expect(accuracyScore(st.errorBound, 0.95)).toBeGreaterThanOrEqual(1);
  });
  it("weighs a miss by how many keys were open: clean easy lessons do not hide misses made with more keys", () => {
    const easy = (i: number, misses: number): KeyLessonRow => ({ lessonIndex: i, at: i, openKeys: 6, letter: "n", hits: 20 - misses, misses, meanMs: 300 });
    const hard = (i: number, misses: number): KeyLessonRow => ({ lessonIndex: i, at: i, openKeys: 24, letter: "n", hits: 20 - misses, misses, meanMs: 300 });
    // 5 clean lessons with 6 keys, then 5 lessons with 24 keys at 10% wrong: plain smoothing gives ~6.3%
    const rows = [...[0, 1, 2, 3, 4].map((i) => easy(i, 0)), ...[5, 6, 7, 8, 9].map((i) => hard(i, 2))];
    const plain = keyStats("n", rows.map(({ openKeys: _o, ...r }) => r));
    const weighted = keyStats("n", rows);
    expect(plain.errorRate!).toBeLessThan(0.065);
    expect(weighted.errorRate!).toBeGreaterThan(0.08);
    // with every lesson at the same number of keys the weights cancel
    const same = keyStats("n", rows.map((r) => ({ ...r, openKeys: 10 })));
    expect(same.errorRate).toBeCloseTo(plain.errorRate!, 10);
  });
  it("is 0 when the key is already within the limit", () => {
    const o = accuracyOutlook("a", Array.from({ length: 5 }, (_, i) => row(i, 99, 1)), 0.95);
    expect(o).toMatchObject({ cleanLessons: 0, usualLessons: 0 });
  });
});

describe("speed of a key over its latest presses (keys-guided-v9)", () => {
  /** `steady` lessons at 200 ms (300 CPM) with five presses, then the given lessons */
  const after = (steady: number, last: Array<[presses: number, meanMs: number, misses?: number]>, plain = false) => {
    const lessons: Array<[number, number, number?]> = [...Array.from({ length: steady }, (): [number, number] => [5, 200]), ...last];
    const rows = lessons.map(([hits, meanMs, misses = 0], i) => ({ lessonIndex: i, at: i, letter: "k", hits, misses, meanMs }));
    return keyStats("k", rows, plain).timeToType!;
  };
  it("is the plain mean of every press until there are a hundred", () => {
    expect(after(0, [[1, 2000], [5, 200], [5, 200], [5, 200]])).toBeCloseTo((2000 + 15 * 200) / 16, 9);
    expect(after(0, [[3, 300], [1, 100]])).toBeCloseTo((3 * 300 + 100) / 4, 9);
  });
  it("one hesitated press moves the key by its share of the presses, not of the lessons", () => {
    const t = after(40, [[1, 2000]]);
    expect(t).toBeGreaterThan(200 + 1800 / 200);
    expect(t).toBeLessThan(200 + 1800 / 100);
    // the smoothing per lesson before keys-guided-v7 let that one press weigh a tenth of everything
    expect(after(40, [[1, 2000]], true)).toBeCloseTo(380, 6);
  });
  it("counts the clean presses: missed positions do not", () => {
    expect(after(0, [[5, 200], [5, 400, 3]])).toBeCloseTo((5 * 200 + 2 * 400) / 7, 9);
  });
  it("200 presses at a new speed show exactly that speed, slower or faster", () => {
    expect(after(40, Array.from({ length: 10 }, (): [number, number] => [20, 300]))).toBeCloseTo(300, 9);
    expect(after(40, Array.from({ length: 10 }, (): [number, number] => [20, 150]))).toBeCloseTo(150, 9);
  });
  it("older presses past the newest hundred fade by lesson", () => {
    // 100 presses at 200 ms, before them 100 at 400 ms (one lesson): the older lesson weighs 0.9
    expect(after(0, [[100, 400], [100, 200]])).toBeCloseTo((100 * 200 + 0.9 * 100 * 400) / (100 + 0.9 * 100), 9);
  });
  it("splits a lesson across the hundred and keeps only the lessons of the latest 200 presses", () => {
    expect(after(0, [[150, 300], [60, 200]])).toBeCloseTo((60 * 200 + 40 * 300 + 0.9 * 100 * 300) / (100 + 0.9 * 100), 9);
    expect(after(0, [[50, 400], [100, 300], [100, 200]])).toBeCloseTo((100 * 200 + 0.9 * 100 * 300) / (100 + 0.9 * 100), 9);
    const acc = emptyKeyAcc();
    for (const [i, [hits, meanMs]] of ([[50, 400], [100, 300], [100, 200]] as const).entries()) foldKey(acc, { lessonIndex: i, at: i, open: 6, hits, misses: 0, meanMs });
    expect(acc.presses.map(([index]) => index)).toEqual([1, 2]);
  });
  it("is neither faster nor slower than the presses, whether a key is met once a lesson or thirty times", () => {
    for (const presses of [1, 3, 30]) {
      let shown = 0;
      let real = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const random = seeded(seed * 7919);
        const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
        const rows: KeyLessonRow[] = [];
        let sum = 0;
        let count = 0;
        for (let i = 0; i < 300; i++) {
          let total = 0;
          for (let k = 0; k < presses; k++) {
            // a skewed press time with an occasional hesitation, as typing is
            let ms = 250 * Math.exp(0.35 * gauss());
            if (random() < 0.03) ms += 300 + random() * 1500;
            total += Math.min(ms, 3000);
          }
          rows.push({ lessonIndex: i, at: i, letter: "k", hits: presses, misses: 0, meanMs: total / presses });
          sum += total;
          count += presses;
        }
        shown += 60000 / keyStats("k", rows).timeToType!;
        real += 60000 / (sum / count);
      }
      expect(Math.abs(shown / real - 1)).toBeLessThan(0.02);
    }
  });
});

describe("focus and lesson text (keys-guided-v8)", () => {
  const data = loadData();
  const order = ["e", "t", "a", "o", "i", "n", "s", "h", "r"];
  const lesson = (letter: string, n: number, meanMs: number, hits = 20, misses = 0) => Array.from({ length: n }, (_, i) => ({ lessonIndex: i, at: i, letter, hits, misses, meanMs }));
  const fast = target * 0.8;
  it("a letter opened by progress is the focus for its first three lessons, even when it is fast", () => {
    const six = order.slice(0, 6).flatMap((l) => lesson(l, 3, l === "t" ? target * 1.2 : fast));
    const opts = { targetCpm: DEFAULT_TARGET_CPM, alreadyOpen: new Set(order.slice(0, 7)), focusV8: true };
    for (const seen of [0, 1, 2]) expect(lessonKeys(order, [...six, ...lesson("s", seen, fast)], opts).find((k) => k.focused)?.letter).toBe("s");
    // after three lessons the weakest key is practised again
    expect(lessonKeys(order, [...six, ...lesson("s", 3, fast)], opts).find((k) => k.focused)?.letter).toBe("t");
    // the older rule moved on at once
    expect(lessonKeys(order, [...six, ...lesson("s", 1, fast)], { ...opts, focusV8: false }).find((k) => k.focused)?.letter).toBe("t");
  });
  it("the first six letters are not new letters", () => {
    const keys = lessonKeys(order, order.slice(0, 5).flatMap((l) => lesson(l, 3, fast)), { targetCpm: DEFAULT_TARGET_CPM, focusV8: true });
    expect(keys.find((k) => k.focused)?.letter).toBe("n"); // the weakest (no data), not forced as new
  });
  it("one slip on a rarely met key does not take the focus from a key that is often wrong", () => {
    const all = order.slice(0, 7);
    const rows = [
      ...all.filter((l) => l !== "s" && l !== "t").flatMap((l) => lesson(l, 12, fast)),
      // t: wrong about 8% over many presses; s: met once a lesson, one slip in the last lesson
      ...lesson("t", 12, fast, 23, 2),
      ...lesson("s", 11, fast, 1, 0), { lessonIndex: 11, at: 11, letter: "s", hits: 1, misses: 1, meanMs: fast },
    ];
    const opts = { targetCpm: DEFAULT_TARGET_CPM, alreadyOpen: new Set(all), focusLetterAccuracy: true };
    expect(lessonKeys(all, rows, { ...opts, focusV8: true }).find((k) => k.focused)?.letter).toBe("t");
    expect(lessonKeys(all, rows, opts).find((k) => k.focused)?.letter).toBe("s");
  });
  it("three words in four carry the focused letter; the others use only the open letters", () => {
    const letters = new Set(data.lettersByFrequency.slice(0, 20));
    const focused = data.lettersByFrequency[19]!;
    const tokens = keyLessonText(data.words, data.wordSet, data.model, { letters, focused }, 2000, seeded(9), undefined, false, 0.75);
    const share = tokens.filter((t) => t.text.includes(focused)).length / tokens.length;
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.85);
    expect(tokens.every((t) => [...t.text].every((c) => letters.has(c)))).toBe(true);
    for (let i = 1; i < tokens.length; i++) expect(tokens[i]!.text).not.toBe(tokens[i - 1]!.text);
    // with the focus in every word the text is exactly the older one
    expect(keyLessonText(data.words, data.wordSet, data.model, { letters, focused }, 80, seeded(9), undefined, false, 1)).toEqual(keyLessonText(data.words, data.wordSet, data.model, { letters, focused }, 80, seeded(9)));
  });
});
