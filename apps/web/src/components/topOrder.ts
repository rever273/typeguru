import type { TestFilter, TestRow } from "@typeguru/contracts";

/** a row of a board that carries its places: one per order it is among the first in */
interface Ranked {
  seed: string;
  langs: readonly string[];
  ranks: Partial<Record<string, number>>;
}

interface View {
  /** the last place first (with `layoutName`: the groups from the last name; inside a group the first place stays first) */
  ascending?: boolean;
  /** groups the rows by layout */
  layoutName?: (lang: string) => string;
}

/** The rows of one order: the people who have a place in it. The places are the server's and stay those of the order itself, however shown. */
export function inOrder<R extends Ranked>(rows: readonly R[], order: string, { ascending = false, layoutName }: View = {}): R[] {
  const placed = rows.filter((r) => r.ranks[order] !== undefined).sort((a, b) => a.ranks[order]! - b.ranks[order]!);
  if (!layoutName) return ascending ? placed.reverse() : placed;
  const name = (r: R) => r.langs.map(layoutName).join(", ");
  return placed.sort((a, b) => name(a).localeCompare(name(b)) * (ascending ? -1 : 1));
}

/** the caller's row for the foot of the table: only when the list has none of theirs; the one with a place first */
export function ownLast<R extends Ranked>(listed: readonly R[], me: readonly R[], order: string, mySeed: string | null): R | null {
  if (listed.some((r) => r.seed === mySeed)) return null;
  return me.find((r) => r.ranks[order] !== undefined) ?? me[0] ?? null;
}

export interface Shown {
  wpm: number;
  accuracy: number;
  /** the tests that count under the filter */
  tests: number;
  /** the text of this best test had anything added to small letters */
  extra: boolean;
}

/** the best test under a filter, with the number of tests there */
export function testCell(cells: TestRow["tests"]["words"], filter: TestFilter): Shown | null {
  const plain = cells.plain && { ...cells.plain, extra: false };
  const extra = cells.extra && { ...cells.extra, extra: true };
  if (filter !== "all") return filter === "plain" ? plain : extra;
  if (!plain || !extra) return plain ?? extra;
  const best = extra.wpm > plain.wpm || (extra.wpm === plain.wpm && extra.accuracy > plain.accuracy) ? extra : plain;
  return { ...best, tests: plain.tests + extra.tests };
}

/** the best words and the best books under a filter, weighed by the number of tests of each (as the server ranks them), or the one there is */
export function testAverage(tests: TestRow["tests"], filter: TestFilter): { wpm: number; accuracy: number; tests: number } | null {
  const found = [testCell(tests.words, filter), testCell(tests.books, filter)].filter((c) => c !== null);
  const count = found.reduce((sum, c) => sum + c.tests, 0);
  if (!count) return null;
  const mean = (of: (c: Shown) => number) => found.reduce((sum, c) => sum + of(c) * c.tests, 0) / count;
  return { wpm: mean((c) => c.wpm), accuracy: mean((c) => c.accuracy), tests: count };
}
