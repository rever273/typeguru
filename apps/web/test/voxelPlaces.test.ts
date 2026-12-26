import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import { cubesOf, goalBlocks } from "../src/components/GoalBlocks";
import { monumentOf } from "../src/components/LetterMonument";

it("has the monument of every letter a lesson can open", () => {
  for (const lang of TYPING_LANGUAGES) for (const letter of TYPING_PROFILES[lang].alphabet) expect(existsSync(new URL(`../public${monumentOf(letter)}`, import.meta.url)), `${lang} ${letter} ${monumentOf(letter)}`).toBe(true);
});

it("sets a block a minute when the minute has passed, more minutes a block for a long goal", () => {
  for (let minute = 0; minute <= 15; minute++) expect(goalBlocks(minute * 60, 15)).toEqual({ blocks: 15, laid: minute });
  expect(goalBlocks(59, 15).laid).toBe(0);
  expect(goalBlocks(60 * 3 - 1, 60)).toEqual({ blocks: 20, laid: 0 });
  expect(goalBlocks(60 * 30, 60).laid).toBe(10);
  expect(goalBlocks(9999, 5)).toEqual({ blocks: 5, laid: 5 });
});

it("gives everybody a row of their own, the same all day, of different blocks with pictures", () => {
  expect(cubesOf(5, 20)).toEqual(cubesOf(5, 20));
  expect(cubesOf(5, 20)).not.toEqual(cubesOf(6, 20));
  for (const seed of [1, 77, 123456789]) {
    const row = cubesOf(seed, 20);
    expect(new Set(row).size).toBe(20);
    for (const block of row) expect(existsSync(new URL(`../public/blocks/${block}.webp`, import.meta.url)), block).toBe(true);
  }
});
