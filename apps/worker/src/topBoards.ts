import { BUILDER_ORDERS, BUILDERS_MIN_GAPS, PRACTICE_ORDERS, TEST_FILTERS, TEST_KINDS, TEST_SCORES, TOP_ROWS, type BuilderOrder, type BuilderRow, type PracticeOrder, type PracticeRow, type TestFilter, type TestKind, type TestOrder, type TestRow, type TestScore, type TypingLanguage } from "@typeguru/contracts";
import { levelFromTotal } from "@typeguru/core";
import { guestDisplayName } from "./seed.js";
import { boardPeopleStatement, type Store } from "./store.js";

/**
 * The boards of Top (D266). All three work the same way: the figures of everybody are read once, every order sorts and numbers all of them here, and only
 * then the people of the first hundred of each order are read. An order never leaves anybody out: whoever lacks its figure comes after the others.
 */

/** a row of D1: the figures (`user_id`, `seed` and what the board counts) or a person */
export type Raw = Record<string, unknown>;

/** one line of a board: a person, on Test a person and a layout */
interface Entry {
  key: string;
  seed: string;
}
interface Order {
  id: string;
  entries: (figures: readonly Raw[]) => readonly Entry[];
  compare: (a: never, b: never) => number;
}
interface Ranked {
  seed: string;
  ranks: Partial<Record<string, number>>;
}
export interface Board<Row extends Ranked> {
  orders: readonly Order[];
  keyOf: (figures: Raw) => string;
  /** the row of a line from all its figures and its person, without places */
  rowOf: (figures: readonly Raw[], person: Raw) => Row;
}

/** guests have a seed that begins with g */
const isGuest = (seed: unknown): boolean => String(seed).startsWith("g");
const compareOf = (order: Order) => order.compare as (a: Entry, b: Entry) => number;

const readPeople = async (s: Store, figures: readonly Raw[]): Promise<readonly Raw[]> =>
  figures.length ? (await s.batch([boardPeopleStatement(s, [...new Set(figures.map((f) => String(f.user_id)))])]))[0]!.results : [];

/** the lines of the figures as rows; who is hidden or gone since the figures were read has none */
function rowsOf<Row extends Ranked>(board: Board<Row>, figures: readonly Raw[], people: readonly Raw[]): Map<string, Row> {
  const known = new Map(people.map((p) => [String(p.user_id), p]));
  const lines = new Map<string, Raw[]>();
  for (const f of figures) {
    // an account that was deleted may leave its Level row for a moment; a guest has nothing else
    if (!(isGuest(f.seed) ? known.has(String(f.user_id)) : known.get(String(f.user_id))?.has_account === 1)) continue;
    const key = board.keyOf(f);
    const line = lines.get(key);
    if (line) line.push(f);
    else lines.set(key, [f]);
  }
  return new Map([...lines].map(([key, line]) => [key, board.rowOf(line, { ...known.get(String(line[0]!.user_id)), seed: line[0]!.seed })]));
}

/** everybody among the first TOP_ROWS of any order, with the places */
export async function boardRows<Row extends Ranked>(s: Store, board: Board<Row>, figures: readonly Raw[]): Promise<Row[]> {
  const firsts = board.orders.map((order) => ({ id: order.id, keys: [...order.entries(figures)].sort(compareOf(order)).slice(0, TOP_ROWS).map((e) => e.key) }));
  const listed = new Set(firsts.flatMap(({ keys }) => keys));
  const shown = figures.filter((f) => listed.has(board.keyOf(f)));
  const rows = rowsOf(board, shown, await readPeople(s, shown));
  for (const { id, keys } of firsts) keys.filter((key) => rows.has(key)).forEach((key, i) => { rows.get(key)!.ranks[id] = i + 1; });
  return [...rows.values()];
}

/** the caller's rows for the orders in which `rows` has none of theirs, with the places counted from the figures of everybody */
export async function ownRows<Row extends Ranked>(board: Board<Row>, rows: readonly Row[], own: readonly Raw[], person: readonly Raw[], everybody: () => Promise<readonly Raw[]>): Promise<Row[]> {
  const seed = own[0]?.seed;
  const missing = board.orders.flatMap((order) => {
    const [best] = [...order.entries(own)].sort(compareOf(order));
    return best && !rows.some((r) => r.seed === seed && r.ranks[order.id] !== undefined) ? [{ order, best }] : [];
  });
  if (!missing.length) return [];
  const figures = await everybody();
  const places = new Map<string, Record<string, number>>();
  for (const { order, best } of missing) {
    const compare = compareOf(order);
    const place = order.entries(figures).filter((e) => e.seed !== seed && compare(e, best) < 0).length + 1;
    places.set(best.key, { ...places.get(best.key), [order.id]: place });
  }
  const mine = rowsOf(board, own.filter((f) => places.has(board.keyOf(f))), person);
  for (const [key, row] of mine) Object.assign(row.ranks, places.get(key));
  return [...mine.values()];
}

const round1 = (n: unknown): number | null => (n == null ? null : Math.round(Number(n) * 10) / 10);
const down = (a: unknown, b: unknown): number => Number(b) - Number(a);
const up = (a: unknown, b: unknown): number => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const langsOf = (person: Raw) => String(person.langs ?? "en").split(",") as TypingLanguage[];

/** what every row says about its person */
function personOf(p: Raw) {
  const totalXp = Number(p.xp_total);
  const guest = isGuest(p.seed);
  return {
    seed: String(p.seed), hasAvatar: p.has_avatar === 1, name: guest ? guestDisplayName(String(p.seed)) : String(p.name), guest, demo: p.is_demo === 1,
    country: typeof p.country === "string" && p.show_country !== 0 ? p.country : null, level: levelFromTotal(totalXp).level, totalXp,
  };
}

/** a board with one row of figures per person, ordered by columns, the largest first; the public seed decides the last ties */
function columnsBoard<Row extends Ranked, O extends string>(orders: readonly O[], compare: Record<O, (a: Raw, b: Raw) => number>, rowOf: (figures: Raw, person: Raw) => Row): Board<Row> {
  const entries = (figures: readonly Raw[]) => figures.map((f) => ({ ...f, key: String(f.seed), seed: String(f.seed) }));
  return {
    orders: orders.map((id) => ({ id, entries, compare: (a: Raw, b: Raw) => compare[id](a, b) || up(a.seed, b.seed) })),
    keyOf: (f) => String(f.seed),
    rowOf: ([f], person) => rowOf(f!, person),
  };
}

export const PRACTICE_BOARD = columnsBoard<PracticeRow, PracticeOrder>(PRACTICE_ORDERS, {
  xp: (a, b) => down(a.xp, b.xp) || up(a.at, b.at),
  time: (a, b) => down(a.active_ms, b.active_ms),
  speed: (a, b) => down(a.wpm, b.wpm) || down(a.acc, b.acc),
  accuracy: (a, b) => down(a.acc, b.acc) || down(a.wpm, b.wpm),
  lessons: (a, b) => down(a.lessons, b.lessons) || down(a.xp, b.xp),
}, (f, person) => ({
  // `lang` is '' for all layouts together
  ...personOf(person), langs: f.lang ? [f.lang as TypingLanguage] : langsOf(person), xp: Number(f.xp), activeMs: Number(f.active_ms), lessons: Number(f.lessons), wpm: round1(f.wpm), accuracy: round1(f.acc), ranks: {},
}));

export const BUILDERS_BOARD = columnsBoard<BuilderRow, BuilderOrder>(BUILDER_ORDERS, {
  blocks: (a, b) => down(a.built, b.built),
  time: (a, b) => down(a.active_ms, b.active_ms) || down(a.built, b.built),
}, (f, person) => {
  const { totalXp: _, ...who } = personOf(person);
  const gaps = Number(f.gaps), buildMs = Number(f.active_ms);
  return { ...who, langs: langsOf(person), blocks: Number(f.built), buildMs, pace: gaps >= BUILDERS_MIN_GAPS && buildMs > 0 ? round1((gaps * 60000) / buildMs) : null, ranks: {} };
});

interface Result { wpm: number; acc: number; tests: number }
/** the results of a person on a layout under one filter; without a test there is no line */
interface TestEntry extends Entry, Record<TestKind, Result | null> { average: Result }

const bySpeed = (a: Result, b: Result): number => b.wpm - a.wpm || b.acc - a.acc;
const byAccuracy = (a: Result, b: Result): number => b.acc - a.acc || b.wpm - a.wpm;
/** the result an order goes by; the accuracy is that of the fastest test, as the row shows it */
const TEST_BY: Record<TestScore, [result: "average" | TestKind, compare: (a: Result, b: Result) => number]> = {
  average: ["average", bySpeed], words: ["words", bySpeed], books: ["books", bySpeed],
  wordsAccuracy: ["words", byAccuracy], booksAccuracy: ["books", byAccuracy], tests: ["average", (a, b) => b.tests - a.tests || bySpeed(a, b)],
};
const testKey = (f: Raw): string => `${String(f.seed)}|${String(f.lang)}`;

/** the fastest of two, with the tests of both */
const better = (a: Result | null, b: Result): Result => (a ? { ...(bySpeed(a, b) <= 0 ? a : b), tests: a.tests + b.tests } : b);
/** the lines of the figures under a filter; the average is weighed by the number of tests of each kind */
function testEntries(figures: readonly Raw[], filter: TestFilter): readonly TestEntry[] {
  const lines = new Map<string, Omit<TestEntry, "average">>();
  for (const f of figures) {
    if (filter !== "all" && (f.has_extra === 1) !== (filter === "extra")) continue;
    const key = testKey(f);
    let line = lines.get(key);
    if (!line) lines.set(key, (line = { key, seed: String(f.seed), words: null, books: null }));
    const kind = f.kind as TestKind;
    line[kind] = better(line[kind], { wpm: Number(f.wpm), acc: Number(f.acc), tests: Number(f.tests) });
  }
  return [...lines.values()].map((line) => {
    const found = TEST_KINDS.flatMap((kind) => line[kind] ?? []);
    const tests = found.reduce((n, r) => n + r.tests, 0);
    const mean = (of: "wpm" | "acc") => found.reduce((n, r) => n + r[of] * r.tests, 0) / tests;
    return { ...line, average: found.length === 1 ? found[0]! : { wpm: mean("wpm"), acc: mean("acc"), tests } };
  });
}
/** the six orders of a filter sort the same lines */
const madeEntries = new WeakMap<readonly Raw[], Partial<Record<TestFilter, readonly TestEntry[]>>>();
function keptEntries(figures: readonly Raw[], filter: TestFilter): readonly TestEntry[] {
  const made = madeEntries.get(figures) ?? {};
  madeEntries.set(figures, made);
  return (made[filter] ??= testEntries(figures, filter));
}

export const TEST_BOARD: Board<TestRow> = {
  orders: TEST_SCORES.flatMap((score) => TEST_FILTERS.map((filter) => {
    const [result, compare] = TEST_BY[score];
    return {
      id: `${score}-${filter}` satisfies TestOrder,
      entries: (figures: readonly Raw[]) => keptEntries(figures, filter),
      compare: (a: TestEntry, b: TestEntry) => {
        const x = a[result], y = b[result];
        return (x && y ? compare(x, y) : x ? -1 : y ? 1 : 0) || bySpeed(a.average, b.average) || up(a.key, b.key);
      },
    };
  })),
  keyOf: testKey,
  rowOf: (figures, person) => {
    const row: TestRow = { ...personOf(person), langs: [figures[0]!.lang as TypingLanguage], tests: { words: { plain: null, extra: null }, books: { plain: null, extra: null } }, ranks: {} };
    for (const f of figures) row.tests[f.kind as TestKind][f.has_extra === 1 ? "extra" : "plain"] = { wpm: round1(f.wpm)!, accuracy: round1(f.acc)!, tests: Number(f.tests) };
    return row;
  },
};
