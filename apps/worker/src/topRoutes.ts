import type { Context, Hono } from "hono";
import { emptyState, foldRecords, statsFrom } from "@typeguru/core";
import { PRACTICE_MIN_LESSONS, PrivacyUpdateSchema, settingsForLayout, STANDING_MIN_PEOPLE, TYPING_LANGUAGES, TypingLanguageSchema, type BuildersResponse, type PracticeBoard, type Standing, type TestBoard, type TopProfile, type TypingLanguage } from "@typeguru/contracts";
import { ApiError } from "./errors.js";
import { accountOf, mergedGuard } from "./owner.js";
import { guestOwner } from "./guest.js";
import { boardRows, BUILDERS_BOARD, ownRows, PRACTICE_BOARD, TEST_BOARD, type Board, type Raw } from "./topBoards.js";
import { englishFirst, boardPeopleStatement, buildersFiguresStatement, cardLessonsStatement, parseSettings, peopleStatement, practiceFiguresStatement, practiceOwnStatement, recordOf, saveShowCountryStatement, settingsStatement, stateOfRow, stateStatement, testFiguresStatement, type Store } from "./store.js";
import { keyData } from "./keyData.js";
import type { AppEnv, Deps, TopCache } from "./types.js";

/** Per-data-centre cache. The D1 epoch in its key invalidates it across all data centres. */
export const TOP_CACHE_SECONDS = 60;
/** the most people a board is made from (those with the most XP or blocks; the Test board reads its whole small table) */
const FIGURES_ROWS = 20_000;
/**
 * A board reads the figures of everybody: the more there are, the longer they are kept (a minute up to 1200, ten from 12,000). Only the figures: who the
 * people are, and whether they are hidden, is read again every TOP_CACHE_SECONDS.
 */
export const figuresCacheSeconds = (figures: number): number => Math.round(Math.min(600, Math.max(TOP_CACHE_SECONDS, figures / 20)));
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
    return `https://top.typeguru.invalid/v14/${String(version.epoch)}/${path}`;
  };

  /** from the cache, or made now and kept */
  const kept = async <T,>(key: string, seconds: (made: T) => number, make: () => Promise<T>): Promise<T> => {
    const found = await cache.get(key);
    if (found) return JSON.parse(found) as T;
    const made = await make();
    await cache.put(key, JSON.stringify(made), seconds(made));
    return made;
  };

  /** a board with all its orders in one answer: the page sorts without another request. `figures` reads everybody, or one person */
  const answer = async <Row extends { seed: string; ranks: Partial<Record<string, number>> }>(c: C, board: Board<Row>, path: string, guests: boolean, figures: (s: Store, owner?: string) => D1PreparedStatement) => {
    const s = c.get("store");
    const account = await accountOf(c);
    const guestId = !account && guests ? await guestOwner(c) : null;
    const owner = account?.id ?? guestId;
    const first = await s.batch([epochStatement(s), ...(owner ? [figures(s, owner), boardPeopleStatement(s, [owner])] : []), ...(guestId ? [mergedGuard(s, guestId)] : [])]);
    // a merged or deleted guest is nobody
    const own = guestId && first[3]!.results[0]?.merged_into != null ? [] : (first[1]?.results ?? []);
    const mySeed = own.length ? String(own[0]!.seed) : account ? await s.publicSeed(account.id) : null;
    const key = keyOf(first[0], path);
    let read: Promise<Raw[]> | null = null;
    const everybody = (): Promise<Raw[]> => (read ??= kept(`${key}/results`, (found) => figuresCacheSeconds(found.length), async () => (await s.batch([figures(s)]))[0]!.results));
    const rows = await kept(key, () => TOP_CACHE_SECONDS, async () => boardRows(s, board, await everybody()));
    return { rows, me: await ownRows(board, rows, own, first[2]?.results ?? [], everybody), mySeed };
  };
  const send = (c: C, body: PracticeBoard | TestBoard | BuildersResponse) => c.json(body, 200, { "Cache-Control": "no-store" });

  app.get("/api/v1/top/practice", async (c: C) => {
    const lang = layoutOf(c);
    const hide = c.req.query("hideGuests");
    if (hide !== undefined && hide !== "1" && hide !== "0") throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const hideGuests = hide === "1";
    const board = await answer(c, PRACTICE_BOARD, `practice/${hideGuests ? "accounts" : "all"}/${lang ?? "all"}`, !hideGuests, (s, owner) => (owner ? practiceOwnStatement(s, owner, lang) : practiceFiguresStatement(s, lang, hideGuests, FIGURES_ROWS)));
    return send(c, { ...board, me: board.me[0] ?? null });
  });

  // Accounts only. One row per person and layout with the best test of each kind and group.
  app.get("/api/v1/top/test", async (c: C) => {
    const lang = layoutOf(c);
    return send(c, await answer(c, TEST_BOARD, `test/${lang ?? "all"}`, false, (s, owner) => testFiguresStatement(s, lang, owner)));
  });

  // The TypeWorld builders.
  app.get("/api/v1/top/builders", async (c: C) => {
    const board = await answer(c, BUILDERS_BOARD, "builders", true, (s, owner) => buildersFiguresStatement(s, owner ? 1 : FIGURES_ROWS, owner));
    return send(c, { ...board, me: board.me[0] ?? null });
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
    const languages = found ? (JSON.parse(found.languages) as TypingLanguage[]).sort(englishFirst) : [];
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


