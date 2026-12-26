import { describe, expect, it } from "vitest";
import { blocksFor, kindsOf, parseExplorer, sumOf } from "../src/world/explorer";
import { letterWords, maybeWord, typedWord, type LetterCell } from "../src/world/letterWords";

const row = (word: string, x0: number, z: number, y = 1, alongZ = false): LetterCell[] =>
  [...word].map((ch, i) => (alongZ ? { x: x0, y, z: z + i, ch } : { x: x0 + i, y, z, ch }));

describe("explorer's notebook", () => {
  it("starts a new notebook from nothing or a broken record, and keeps only sane counts", () => {
    expect(parseExplorer(null, 1000)).toEqual({ v: 1, since: 1000, seconds: 0, distance: 0, seen: {}, clicks: {}, words: {} });
    expect(parseExplorer("{nope", 1000).since).toBe(1000);
    expect(parseExplorer(JSON.stringify({ v: 2, seconds: 50 }), 1000).seconds).toBe(0);
    const log = parseExplorer(JSON.stringify({ v: 1, since: 500, seconds: 61.5, distance: -3, seen: { whale: 2, cat: "x", hare: -1, frog: 1.7 }, clicks: { bell: 3 }, words: null }), 1000);
    expect(log).toEqual({ v: 1, since: 500, seconds: 61.5, distance: 0, seen: { whale: 2, frog: 1 }, clicks: { bell: 3 }, words: {} });
    // a start in the future (a clock set back) is replaced by now
    expect(parseExplorer(JSON.stringify({ v: 1, since: 5000 }), 1000).since).toBe(1000);
  });

  it("counts the blocks the time spent would have bought at 35 WPM and 15 points a block", () => {
    expect(blocksFor(0)).toBe(0);
    expect(blocksFor(60)).toBe(11); // 175 characters
    expect(blocksFor(600)).toBe(116);
  });

  it("sums and counts kinds", () => {
    const r = { a: 2, b: 0, c: 5 };
    expect(sumOf(r)).toBe(7);
    expect(sumOf(r, ["a", "z"])).toBe(2);
    expect(kindsOf(r, ["a", "b", "c", "d"])).toBe(2);
  });
});

describe("words in letter blocks", () => {
  it("finds runs of 3+ letters along x and z, read both ways, and nothing shorter or broken", () => {
    const cells = [...row("cat", 0, 0), ...row("dog", 10, 5, 2, true), ...row("hi", 0, 9), { x: 3, y: 1, z: 20, ch: "a" }, { x: 5, y: 1, z: 20, ch: "b" }, { x: 6, y: 1, z: 20, ch: "c" }];
    const words = letterWords(cells).map((w) => w.word).sort();
    expect(words).toEqual(["cat", "dog", "god", "tac"]);
  });

  it("keeps letters on other levels apart", () => {
    const cells = [{ x: 0, y: 1, z: 0, ch: "a" }, { x: 1, y: 2, z: 0, ch: "b" }, { x: 2, y: 1, z: 0, ch: "c" }];
    expect(letterWords(cells)).toEqual([]);
  });

  it("matches the end of what was typed, prefers the longest word and says when a word has begun", () => {
    const words = letterWords([...row("type", 0, 0), ...row("pe", 4, 0, 3)]);
    expect(typedWord("xxtyp", words)).toEqual({ match: undefined, started: true });
    expect(typedWord("t", words).started).toBe(false);
    // one letter is not typing yet, but a shortcut on it waits for the second
    expect([maybeWord("t", words), maybeWord("z", words)]).toEqual([true, false]);
    expect(typedWord("qqtype", words).match?.word).toBe("type");
    expect(typedWord("qqtype", words).match?.cells.map((c) => c.x)).toEqual([0, 1, 2, 3]);
    // read the other way round
    expect(typedWord("epyt", words).match?.cells.map((c) => c.x)).toEqual([3, 2, 1, 0]);
    expect(typedWord("zzz", words)).toEqual({ match: undefined, started: false });
  });
});
