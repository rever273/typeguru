import { TOP_ROWS, type TestFilter, type TestRow } from "@typeguru/contracts";

/** a row of a board that carries its places: one per order it is among the first in */
export interface Ranked {
  seed: string;
  langs: readonly string[];
  ranks: Partial<Record<string, number>>;
}

export interface BoardLine<R> {
  row: R;
  /** the number in front of the row */
  place: number;
  mine: boolean;
  /** the caller's own row from beyond the list, under it */
  foot?: boolean;
}

interface View<R> {
  /** the last place first (with `layoutName`: the groups from the last name; inside a group the first place stays first) */
  ascending?: boolean;
  /** groups the rows by layout and numbers them anew: there is no place by layout */
  layoutName?: (lang: string) => string;
  /** a row without the figure of the order stays after the others, whichever way the list is turned */
  hasFigure?: (row: R) => boolean;
}

/** The lines of a board in one order. The places are the server's, made from everybody; every row of the order has one. */
export function boardLines<R extends Ranked>(rows: readonly R[], me: readonly R[], order: string, mySeed: string | null, { ascending = false, layoutName, hasFigure = () => true }: View<R> = {}): BoardLine<R>[] {
  const line = (row: R): BoardLine<R> => ({ row, place: row.ranks[order]!, mine: row.seed === mySeed });
  let lines = rows.filter((r) => r.ranks[order] !== undefined).map(line).sort((a, b) => a.place - b.place);
  let own = lines.some((l) => l.mine) ? undefined : me.filter((r) => r.ranks[order] !== undefined).map(line)[0];
  // the list is some minutes old, the own row is not: with a place inside the list it stands there and the others move down
  if (own && own.place <= Math.min(lines.length + 1, TOP_ROWS)) {
    lines = [...lines.slice(0, own.place - 1), own, ...lines.slice(own.place - 1)].slice(0, TOP_ROWS).map((l, i) => ({ ...l, place: i + 1 }));
    own = undefined;
  }
  if (layoutName) {
    const name = (l: BoardLine<R>) => l.row.langs.map(layoutName).join(", ");
    lines = lines.sort((a, b) => name(a).localeCompare(name(b)) * (ascending ? -1 : 1)).map((l, i) => ({ ...l, place: i + 1 }));
  } else if (ascending) lines = [...lines.filter((l) => hasFigure(l.row)).reverse(), ...lines.filter((l) => !hasFigure(l.row))];
  return own ? [...lines, { ...own, foot: true }] : lines;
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
