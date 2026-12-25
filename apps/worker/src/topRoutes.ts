import type { Context, Hono } from "hono";
import { emptyState, foldRecords, levelFromTotal, statsFrom } from "@typeguru/core";
import { BUILDERS_MIN_GAPS, PRACTICE_MIN_LESSONS, PRACTICE_ORDERS, PrivacyUpdateSchema, settingsForLayout, STANDING_MIN_PEOPLE, TEST_FILTERS, TEST_KINDS, TEST_SCORES, TOP_ROWS, TYPING_LANGUAGES, TypingLanguageSchema, type BuilderRow, type BuildersResponse, type PracticeBoard, type PracticeOrder, type PracticeRow, type Standing, type TestBoard, type TestFilter, type TestKind, type TestOrder, type TestRow, type TestScore, type TopProfile, type TypingLanguage } from "@typeguru/contracts";
import { ApiError } from "./errors.js";
import { accountOf, mergedGuard } from "./owner.js";
import { guestOwner } from "./guest.js";
import { guestDisplayName } from "./seed.js";
import { buildersAheadStatement, buildersStatement, cardLessonsStatement, parseSettings, peopleStatement, practiceFiguresStatement, practiceOwnStatement, practiceStatement, recordOf, saveShowCountryStatement, settingsStatement, stateOfRow, stateStatement, testCellsStatement, testPeopleStatement, testOwnStatement, type Store } from "./store.js";
import { keyData } from "./keyData.js";
import type { AppEnv, Deps, TopCache } from "./types.js";

/** Per-data-centre cache. The D1 epoch in its key invalidates it across all data centres. */
export const TOP_CACHE_SECONDS = 60;
/**
 * How long the figures are kept that the place of a person outside the first hundred is counted from, and the most people read for it (those with
 * the most XP: with more people than that, the places by speed, accuracy and time leave the others out).
 */
export const PLACES_CACHE_SECONDS = 600;
const PLACES_ROWS = 20_000;
/**
 * The Test board reads its whole table: the larger it is, the longer the results are kept (a minute up to 1200, ten from 12,000). Only the results:
 * who the people are, and whether they are hidden, is read again every TOP_CACHE_SECONDS.
 */
const testCacheSeconds = (cells: number): number => Math.round(Math.min(PLACES_CACHE_SECONDS, Math.max(TOP_CACHE_SECONDS, cells / 20)));
const cloudflareTopCache: TopCache = {
  async get(key) {
    try { return (await caches.default.match(new Request(key)))?.text() ?? null; } catch { return null; }
  },
  async put(key, value, seconds) {
    try {
      await caches.default.put(new Request(key), new Response(value, { headers: { "Cache-Control": `public, max-age=${seconds}`, "Content-Type": "application/json" } }));
    } catch { /* unavailable cache: the next request reads D1 */ }
  },
};

/** ISO country code of a request (Cloudflare's own answer); "XX" (unknown) and "T1" (Tor) and anything else odd is no country */
export function countryOf(request: Request): string | null {
  const code = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  return typeof code === "string" && /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}

/** how long the speeds of a layout are kept at the edge, and the most of them read */
const STANDING_CACHE_SECONDS = 3600;
const STANDING_ROWS = 5000;

/** the card's chart draws the last week of practice: at least the latest 30 lessons, at most this many */
const CARD_LESSONS = 30;
const CARD_LESSONS_MOST = 200;

const round1 = (n: number | null): number | null => (n == null ? null : Math.round(n * 10) / 10);

type Raw = Record<string, unknown>;

/** what every row says about its person */
function personOf(r: Raw) {
  const totalXp = Number(r.xp_total);
  return {
    seed: String(r.seed), hasAvatar: r.has_avatar === 1, name: r.is_guest === 1 ? guestDisplayName(String(r.seed)) : String(r.name), guest: r.is_guest === 1, demo: r.is_demo === 1,
    country: typeof r.country === "string" && r.show_country !== 0 ? r.country : null, level: levelFromTotal(totalXp).level, totalXp,
  };
}

const down = (a: unknown, b: unknown): number => Number(b) - Number(a);
const up = (a: unknown, b: unknown): number => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
/** the same orders as the indexes the statement walks */
const PRACTICE_COMPARE: Record<PracticeOrder, (a: Raw, b: Raw) => number> = {
  xp: (a, b) => down(a.xp, b.xp) || up(a.at, b.at) || up(a.seed, b.seed),
  time: (a, b) => down(a.active_ms, b.active_ms) || up(a.seed, b.seed),
  speed: (a, b) => down(a.wpm, b.wpm) || down(a.acc, b.acc) || up(a.seed, b.seed),
  accuracy: (a, b) => down(a.acc, b.acc) || down(a.wpm, b.wpm) || up(a.seed, b.seed),
};
/** a place by speed or accuracy needs PRACTICE_MIN_LESSONS */
const hasPlace = (order: PracticeOrder, r: Raw): boolean => order === "xp" || order === "time" || Number(r.lessons) >= PRACTICE_MIN_LESSONS;

/** the figure an order goes by first, as the rows show it */
const PRACTICE_FIGURE: Record<PracticeOrder, (r: PracticeRow) => number> = { xp: (r) => r.xp, time: (r) => r.activeMs, speed: (r) => r.wpm ?? 0, accuracy: (r) => r.accuracy ?? 0 };

const practiceRowOf = (r: Raw, lang: TypingLanguage | undefined): PracticeRow => ({
  ...personOf(r), langs: lang ? [lang] : (String(r.langs ?? "en").split(",") as TypingLanguage[]), xp: Number(r.xp), activeMs: Number(r.active_ms), lessons: Number(r.lessons),
  wpm: round1(r.wpm == null ? null : Number(r.wpm)), accuracy: round1(r.acc == null ? null : Number(r.acc)), ranks: {},
});

function practiceRows(found: Raw[], lang: TypingLanguage | undefined): PracticeRow[] {
  const rows = new Map(found.map((r) => [r, practiceRowOf(r, lang)]));
  for (const order of PRACTICE_ORDERS) {
    found.filter((r) => hasPlace(order, r)).sort(PRACTICE_COMPARE[order]).slice(0, TOP_ROWS).forEach((r, i) => { rows.get(r)!.ranks[order] = i + 1; });
  }
  return [...rows.values()];
}

const TEST_ORDERS = TEST_SCORES.flatMap((score) => TEST_FILTERS.map((filter) => ({ score, filter, order: `${score}-${filter}` as const })));
/** a row of the board: the person (by the public seed) and the layout */
const testKey = (c: Raw): string => `${String(c.seed)}|${String(c.lang)}`;
interface Result { key: string; seed: string; wpm: number; acc: number; tests: number }
const byResult = (a: Result, b: Result): number => b.wpm - a.wpm || b.acc - a.acc || up(a.seed, b.seed) || up(a.key, b.key);
/** the results of an order, the best first, one per row (person and layout) */
function resultsOf(cells: Raw[], score: TestScore, filter: TestFilter): Result[] {
  if (score === "average") {
    const [words, books] = TEST_KINDS.map((kind) => new Map(resultsOf(cells, kind, filter).map((r) => [r.key, r])));
    return [...new Set([...words!.keys(), ...books!.keys()])].map((key) => {
      const a = words!.get(key), b = books!.get(key);
      if (!a || !b) return (a ?? b)!;
      const tests = a.tests + b.tests;
      return { ...a, wpm: (a.wpm * a.tests + b.wpm * b.tests) / tests, acc: (a.acc * a.tests + b.acc * b.tests) / tests, tests };
    }).sort(byResult);
  }
  const best = new Map<string, Result>();
  const found = cells.filter((c) => c.kind === score && (filter === "all" || (c.has_extra === 1) === (filter === "extra")))
    .map((c) => ({ key: testKey(c), seed: String(c.seed), wpm: Number(c.wpm), acc: Number(c.acc), tests: Number(c.tests) })).sort(byResult);
  // the best of both groups, with the tests of both
  for (const r of found) {
    const first = best.get(r.key);
    if (first) first.tests += r.tests;
    else best.set(r.key, { ...r });
  }
  return [...best.values()];
}

/** the board from every result: the first hundred of each order, then who they are */
async function testBoardRows(s: Store, cells: Raw[]): Promise<TestRow[]> {
  const firsts = TEST_ORDERS.map(({ score, filter, order }) => ({ order, keys: resultsOf(cells, score, filter).slice(0, TOP_ROWS).map((r) => r.key) }));
  const listed = new Set(firsts.flatMap(({ keys }) => keys));
  if (!listed.size) return [];
  const shown = cells.filter((c) => listed.has(testKey(c)));
  const people = new Map((await s.batch([testPeopleStatement(s, [...new Set(shown.map((c) => String(c.user_id)))])]))[0]!.results.map((p) => [String(p.seed), p]));
  const rows = testRowsOf(shown.flatMap((c) => { const person = people.get(String(c.seed)); return person ? [{ ...person, ...c }] : []; }));
  for (const { order, keys } of firsts) keys.filter((key) => rows.has(key)).forEach((key, i) => { rows.get(key)!.ranks[order] = i + 1; });
  return [...rows.values()];
}

/** the cells of the statement as rows, without places */
function testRowsOf(cells: Raw[]): Map<string, TestRow> {
  const rows = new Map<string, TestRow>();
  for (const c of cells) {
    let row = rows.get(testKey(c));
    if (!row) rows.set(testKey(c), (row = { ...personOf(c), langs: [c.lang as TypingLanguage], tests: { words: { plain: null, extra: null }, books: { plain: null, extra: null } }, ranks: {} }));
    row.tests[c.kind as TestKind][c.has_extra === 1 ? "extra" : "plain"] = { wpm: round1(Number(c.wpm))!, accuracy: round1(Number(c.acc))!, tests: Number(c.tests) };
  }
  return rows;
}

function builderOf(r: Record<string, unknown>, rank: number): BuilderRow {
  const country = typeof r.country === "string" && r.show_country !== 0 ? r.country : null;
  const gaps = Number(r.gaps);
  const buildMs = Number(r.active_ms);
  return { rank, seed: String(r.seed), hasAvatar: r.has_avatar === 1, name: r.is_guest === 1 ? guestDisplayName(String(r.seed)) : String(r.name), guest: r.is_guest === 1, demo: r.is_demo === 1, country, level: levelFromTotal(Number(r.xp)).level, langs: String(r.langs ?? "en").split(",") as TypingLanguage[], blocks: Number(r.built), buildMs, pace: gaps >= BUILDERS_MIN_GAPS && buildMs > 0 ? round1((gaps * 60000) / buildMs) : null };
}

/**
 * Top (SPEC 8, TG_006, D246): Practice, Test and Builders. The people of a board are cached under the shared D1 privacy epoch; the caller's own row
 * and its real place ride outside the cache. No e-mail and no id leave the Worker: a row is keyed by its public avatar seed only.
 */
export function topRoutes(app: Hono<AppEnv>, deps: Deps): void {
  type C = Context<AppEnv>;
  const cache = deps.topCache ?? cloudflareTopCache;

  const layoutOf = (c: C): TypingLanguage | undefined => {
    const layout = TypingLanguageSchema.optional().safeParse(c.req.query("lang"));
    if (!layout.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    return layout.data;
  };
  // This single D1 row is shared by data centres. Its triggers run in the same transaction as profile changes.
  const epochStatement = (s: Store) => s.prepare("SELECT epoch FROM top_cache_epoch WHERE id = 1");
  const keyOf = (epoch: { results: Raw[] } | undefined, path: string): string => {
    const version = epoch?.results[0];
    if (!version) throw new ApiError(503, "TOP_UNAVAILABLE", "The leaderboard is temporarily unavailable.");
    return `https://top.typeguru.invalid/v12/${String(version.epoch)}/${path}`;
  };

  /** rows from the cache, or read now and kept */
  const kept = async (key: string, seconds: (rows: Raw[]) => number, read: () => Promise<Raw[]>): Promise<Raw[]> => {
    const found = await cache.get(key);
    if (found) return JSON.parse(found) as Raw[];
    const rows = await read();
    await cache.put(key, JSON.stringify(rows), seconds(rows));
    return rows;
  };

  // All orders of the board in one answer: the page sorts and numbers without another request.
  app.get("/api/v1/top/practice", async (c: C) => {
    const lang = layoutOf(c);
    const hide = c.req.query("hideGuests");
    if (hide !== undefined && hide !== "1" && hide !== "0") throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const hideGuests = hide === "1";
    const s = c.get("store");
    const account = await accountOf(c);
    // a merged or deleted guest is nobody
    const guestId = !account && !hideGuests ? await guestOwner(c) : null;
    const owner = account?.id ?? guestId;
    const first = await s.batch([epochStatement(s), ...(owner ? [practiceOwnStatement(s, owner, lang)] : []), ...(guestId ? [mergedGuard(s, guestId)] : [])]);
    const own = guestId && first[2]!.results[0]?.merged_into != null ? undefined : first[1]?.results[0];
    const mySeed = own ? String(own.seed) : account ? await s.publicSeed(account.id) : null;
    const cacheKey = keyOf(first[0], `practice/${hideGuests ? "accounts" : "all"}/${lang ?? "all"}`);
    const cached = await cache.get(cacheKey);
    let rows = cached ? (JSON.parse(cached) as PracticeRow[]) : null;
    if (!rows) {
      rows = practiceRows((await s.batch([practiceStatement(s, lang, hideGuests, TOP_ROWS)]))[0]!.results, lang);
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
    }
    let me: PracticeRow | null = null;
    if (own) {
      const inRows = rows.find((r) => r.seed === mySeed);
      if (!inRows || PRACTICE_ORDERS.some((order) => inRows.ranks[order] === undefined)) {
        me = practiceRowOf(own, lang);
        me.ranks = { ...inRows?.ranks };
        const missing = PRACTICE_ORDERS.filter((order) => hasPlace(order, own) && me!.ranks[order] === undefined);
        if (missing.length) {
          const others = (await kept(`${cacheKey}/places`, () => PLACES_CACHE_SECONDS, async () => (await s.batch([practiceFiguresStatement(s, lang, hideGuests, PLACES_ROWS)]))[0]!.results)).filter((r) => r.seed !== mySeed);
          for (const order of missing) {
            const place = others.filter((r) => hasPlace(order, r) && PRACTICE_COMPARE[order](r, own) < 0).length + 1;
            // the kept figures may be older than the list: whoever is behind its last row is not inside the first hundred
            const last = rows.find((r) => r.ranks[order] === TOP_ROWS);
            me.ranks[order] = last && PRACTICE_FIGURE[order](me) < PRACTICE_FIGURE[order](last) ? Math.max(place, TOP_ROWS + 1) : place;
          }
        }
      }
    }
    const body: PracticeBoard = { rows, me, mySeed };
    return c.json(body, 200, { "Cache-Control": "no-store" });
  });

  // Accounts only. One row per person and layout with the best test of each kind and group; all orders in one answer.
  app.get("/api/v1/top/test", async (c: C) => {
    const lang = layoutOf(c);
    const s = c.get("store");
    const account = await accountOf(c);
    const first = await s.batch([epochStatement(s), ...(account ? [testOwnStatement(s, account.id, lang)] : [])]);
    const own = first[1]?.results ?? [];
    const mySeed = account ? await s.publicSeed(account.id) : null;
    const cacheKey = keyOf(first[0], `test/${lang ?? "all"}`);
    const cached = await cache.get(cacheKey);
    let rows = cached ? (JSON.parse(cached) as TestRow[]) : null;
    const placed = (order: TestOrder) => rows?.some((r) => r.seed === mySeed && r.ranks[order] !== undefined) ?? false;
    const wanted = TEST_ORDERS.flatMap((o) => { const best = resultsOf(own, o.score, o.filter)[0]; return best ? [{ ...o, best }] : []; });
    let read: Promise<Raw[]> | null = null;
    const cells = (): Promise<Raw[]> => (read ??= kept(`${cacheKey}/results`, (found) => testCacheSeconds(found.length), async () => (await s.batch([testCellsStatement(s, lang)]))[0]!.results));
    if (!rows) {
      rows = await testBoardRows(s, await cells());
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
    }
    const missing = wanted.filter(({ order }) => !placed(order));
    const mine = testRowsOf(own);
    if (missing.length) {
      const all = await cells();
      for (const { score, filter, order, best } of missing) mine.get(best.key)!.ranks[order] = resultsOf(all, score, filter).filter((r) => r.seed !== best.seed && byResult(r, best) < 0).length + 1;
    }
    const body: TestBoard = { rows, me: [...mine.values()].filter((r) => Object.keys(r.ranks).length > 0), mySeed };
    return c.json(body, 200, { "Cache-Control": "no-store" });
  });

  // "You are faster than N typists" and the shares of the Statistics page: the caller's totals on one layout against everybody with enough lessons
  // on it. The others' figures are read once an hour per data centre; the pages ask rarely, never with a lesson's result.
  app.get("/api/v1/top/standing", async (c: C) => {
    const lang = TypingLanguageSchema.safeParse(c.req.query("lang"));
    if (!lang.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const s = c.get("store");
    const account = await accountOf(c);
    const owner = account?.id ?? (await guestOwner(c));
    const none = () => c.json(null, 200, { "Cache-Control": "no-store" });
    if (!owner) return none();
    const mine = (await s.batch([practiceOwnStatement(s, owner, lang.data)]))[0]!.results[0];
    if (!mine || Number(mine.lessons) < PRACTICE_MIN_LESSONS || mine.wpm == null || mine.acc == null) return none();
    const cacheKey = `https://top.typeguru.invalid/people-v1/${lang.data}`;
    // with whose they are: the caller's own row, up to an hour old, is no other typist
    let people: Array<[wpm: number, accuracy: number, activeMs: number, seed: string]>;
    const cached = await cache.get(cacheKey);
    if (cached) people = JSON.parse(cached) as typeof people;
    else {
      const found = await s.batch([peopleStatement(s, lang.data, STANDING_ROWS)]);
      people = found[0]!.results.map((r) => [round1(Number(r.wpm))!, round1(Number(r.acc))!, Number(r.active_ms), String(r.seed)]);
      await cache.put(cacheKey, JSON.stringify(people), STANDING_CACHE_SECONDS);
    }
    const others = people.filter((p) => p[3] !== mine.seed);
    const behind = (column: 0 | 1 | 2, value: number): number => others.filter((p) => p[column] < value).length;
    const share = (n: number): number => Math.floor((100 * n) / others.length);
    const faster = behind(0, round1(Number(mine.wpm))!);
    const body: Standing = {
      faster,
      percent: others.length < STANDING_MIN_PEOPLE ? null : { speed: share(faster), accuracy: share(behind(1, round1(Number(mine.acc))!)), time: share(behind(2, Number(mine.active_ms))) },
    };
    return c.json(body, 200, { "Cache-Control": "no-store" });
  });

  // The second table of Top: the TypeWorld builders. Cached per D1 epoch (a hidden or deleted account) for a minute; the caller's own row rides outside the cache.
  app.get("/api/v1/top/builders", async (c: C) => {
    const s = c.get("store");
    const account = await accountOf(c);
    const guestId = account ? null : await guestOwner(c);
    const owner = account?.id ?? guestId;
    const first = await s.batch([epochStatement(s), ...(owner ? [buildersStatement(s, 1, owner)] : [])]);
    const own = first[1]?.results[0];
    const cacheKey = keyOf(first[0], "builders");
    const cached = await cache.get(cacheKey);
    let rows = cached ? (JSON.parse(cached) as BuilderRow[]) : null;
    const listed = rows?.some((r) => r.seed === own?.seed) ?? false;
    const statements = [...(own && !listed ? [buildersAheadStatement(s, owner!)] : []), ...(rows ? [] : [buildersStatement(s, TOP_ROWS)])];
    const second = statements.length ? await s.batch(statements) : [];
    if (!rows) {
      rows = second.at(-1)!.results.map((r) => builderOf(r, 0)).sort((a, b) => b.blocks - a.blocks || b.level - a.level || (a.seed < b.seed ? -1 : 1)).map((r, i) => ({ ...r, rank: i + 1 }));
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
    }
    const mine = own ? builderOf(own, listed ? 0 : Number(second[0]!.results[0]?.n ?? 0) + 1) : null;
    const mySeed = mine?.seed ?? (account ? await s.publicSeed(account.id) : null);
    const body: BuildersResponse = { rows, me: mine && !rows.some((r) => r.seed === mine!.seed) ? mine : null, mySeed };
    return c.json(body, 200, { "Cache-Control": "no-store" });
  });

  // The short card of a person in Top: totals of the Statistics page, found by the public seed. Only a person who is on the board
  // (visible, with XP, not being deleted or merged) has one; no id, e-mail or letter-level detail leaves the Worker.
  app.get("/api/v1/top/profile", async (c: C) => {
    const seed = c.req.query("seed") ?? "";
    if (!/^g?[0-9a-f]{24}$/.test(seed)) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const asked = TypingLanguageSchema.safeParse(c.req.query("lang"));
    const s = c.get("store");
    // Find available layouts from the completed facts even when the derived state is absent or incomplete.
    const found = await s.prepare(
      `SELECT l.user_id, (SELECT json_group_array(candidate.value) FROM json_each(?2) candidate
         WHERE EXISTS (SELECT 1 FROM key_lessons k WHERE k.owner_id = l.user_id
           AND k.lang = candidate.value AND k.status = 'completed')) AS languages
       FROM leaderboard l JOIN owners o ON o.id = l.user_id
       WHERE l.seed = ?1 AND l.hidden = 0 AND l.xp_total > 0 AND o.deleting_at IS NULL AND o.merged_into IS NULL`,
      seed, JSON.stringify(TYPING_LANGUAGES),
    ).first<{ user_id: string; languages: string }>();
    const languages = found ? (JSON.parse(found.languages) as TypingLanguage[]).sort() : [];
    const language = asked.success && languages.includes(asked.data) ? asked.data : languages[0];
    if (!found || !language) throw new ApiError(404, "NOT_FOUND", "This person has no completed lessons on the board");
    const owner = found.user_id;
    // the current speed comes from the latest lessons kept in the rings; without them it would be the beginner's default
    const parts = { rings: true, pairs: false };
    const [settingsRows, stateRows, latest, days] = await s.batch([
      settingsStatement(s, owner), stateStatement(s, owner, language, parts),
      cardLessonsStatement(s, owner, language, CARD_LESSONS, CARD_LESSONS_MOST),
      // active days: the person's own calendar day of each completed lesson (the UTC date for a lesson that has none stored)
      s.prepare("SELECT COUNT(DISTINCT COALESCE(local_day, substr(ended_at, 1, 10))) AS n FROM key_lessons WHERE owner_id = ?1 AND lang = ?2 AND status = 'completed'", owner, language),
    ]);
    const newest = latest!.results[0];
    if (!newest) throw new ApiError(404, "NOT_FOUND", "This person has no completed lessons on the board");
    const recent = latest!.results.map(recordOf).reverse();
    const row = stateRows!.results[0];
    const resolved = row ? stateOfRow(row, parts) : null;
    const complete = resolved?.current && resolved.state.lastLessonId === newest.id && resolved.state.lessonsDone > 0;
    let profileState = complete ? resolved.state : foldRecords(recent, undefined, emptyState(), () => 0);
    if (!complete) {
      // the best speed in the steps of lessonWpm, or the last digit differs from the state's.
      // Aggregate only numeric columns for this owner and layout; decode at most CARD_LESSONS_MOST facts for the chart and pace.
      const totals = await s.prepare(
        `SELECT COUNT(*) AS completed, SUM(active_ms) AS active_ms, SUM(chars_typed) AS chars,
                SUM(MAX(0, chars_typed - errors)) AS correct, SUM(errors) AS errors,
                MAX(best_char_streak) AS streak,
                MAX(CASE WHEN active_ms > 0 THEN MAX(0, chars_typed - errors) / 5.0 / (active_ms / 60000.0) ELSE 0 END) AS best_wpm
         FROM key_lessons WHERE owner_id = ?1 AND lang = ?2 AND status = 'completed'`,
        owner, language,
      ).first<Record<string, number | null>>();
      if (!totals?.completed) throw new ApiError(404, "NOT_FOUND", "This person has no completed lessons on the board");
      profileState = {
        ...profileState,
        lessonsDone: Number(totals.completed), activeMsTotal: Number(totals.active_ms), charsTotal: Number(totals.chars),
        charsCorrectTotal: Number(totals.correct), errorsTotal: Number(totals.errors),
        bestStreak: totals.streak ?? null, bestWpm: totals.best_wpm ?? null,
      };
    }
    const settings = settingsForLayout(parseSettings(settingsRows!.results), language);
    const stats = statsFrom(keyData(language), settings, { state: profileState, recent, daily: null, rebuilding: false }, { days: null, timezone: "UTC", now: deps.now() });
    const sm = stats.summary;
    const body: TopProfile = { language, languages, attempts: sm.completed, completed: sm.completed, activeDays: Number(days!.results[0]?.n ?? 0), totalActiveMs: sm.totalActiveMs, totalChars: sm.totalChars, bestCharStreak: sm.bestCharStreak, avgWpm: sm.avgWpm, maxWpm: sm.maxWpm, avgAccuracy: sm.avgAccuracy, openKeys: sm.keyBuilder.openKeys, totalKeys: sm.keyBuilder.keys.length, currentCpm: sm.keyBuilder.currentCpm, goalCpm: sm.keyBuilder.goalCpm, keyProgress: stats.series.keyProgress };
    return c.json(body, 200, { "Cache-Control": "public, max-age=60" });
  });

  // "Show my country in Top": the flag of an account is shown unless it turns this off
  app.put("/api/v1/profile/privacy", async (c: C) => {
    const text = await c.req.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "The request body is not valid JSON");
    }
    const r = PrivacyUpdateSchema.safeParse(json);
    if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid");
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to change this setting");
    const s = c.get("store");
    await s.batch([saveShowCountryStatement(s, account.id, r.data.showCountry, deps.now().toISOString())]);
    return c.json({ showCountry: r.data.showCountry });
  });
}


