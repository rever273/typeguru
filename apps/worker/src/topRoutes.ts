import type { Context, Hono } from "hono";
import { emptyState, foldRecords, levelFromTotal, statsFrom } from "@typeguru/core";
import { BUILDERS_MIN_GAPS, PrivacyUpdateSchema, settingsForLayout, TopBoardSchema, TOP_ROWS, TYPING_LANGUAGES, TypingLanguageSchema, type BuilderRow, type BuildersResponse, type TopBoard, type TopProfile, type TopResponse, type TopRow, type TypingLanguage } from "@typeguru/contracts";
import { ApiError } from "./errors.js";
import { accountOf, mergedGuard } from "./owner.js";
import { guestOwner } from "./guest.js";
import { guestDisplayName } from "./seed.js";
import { buildersStatement, latestFinishedStatement, ownRowStatement, parseSettings, recordOf, saveShowCountryStatement, settingsStatement, stateOfRow, stateStatement, topStatement } from "./store.js";
import { keyData } from "./keyData.js";
import type { AppEnv, Deps, TopCache } from "./types.js";

/** Per-data-centre cache. The D1 epoch in its key invalidates it across all data centres. */
export const TOP_CACHE_SECONDS = 60;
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
/** an average over fewer lessons than this says nothing */
const STANDING_MIN_LESSONS = 10;

/** the latest lessons the card's chart draws */
const CARD_LESSONS = 30;

const round1 = (n: number | null): number | null => (n == null ? null : Math.round(n * 10) / 10);

/** the order of each board (the same as its index); used to number the rows, whatever order the join returned them in */
const compare = (board: TopBoard) => (a: Record<string, unknown>, b: Record<string, unknown>): number => {
  const num = (r: Record<string, unknown>, k: string) => (r[k] == null ? -Infinity : Number(r[k]));
  const keys: Array<[string, 1 | -1]> = board === "level" ? [["xp", -1]] : board === "speed" || board === "test" ? [["wpm", -1], ["acc", -1]] : [["acc", -1], ["wpm", -1]];
  for (const [k, dir] of keys) if (num(a, k) !== num(b, k)) return num(a, k) < num(b, k) ? -dir : dir;
  if (board === "level" && a.at !== b.at) return String(a.at) < String(b.at) ? -1 : 1;
  return String(a.seed) < String(b.seed) ? -1 : String(a.seed) > String(b.seed) ? 1 : 0;
};

function rowOf(r: Record<string, unknown>, rank: number): TopRow {
  const country = typeof r.country === "string" && r.show_country !== 0 ? r.country : null;
  const xp = Number(r.xp);
  return { rank, seed: String(r.seed), hasAvatar: r.has_avatar === 1, name: r.is_guest === 1 ? guestDisplayName(String(r.seed)) : String(r.name), guest: r.is_guest === 1, demo: r.is_demo === 1, country, level: levelFromTotal(xp).level, xp, wpm: round1(r.wpm == null ? null : Number(r.wpm)), accuracy: round1(r.acc == null ? null : Number(r.acc)), open: r.open == null ? null : Number(r.open), ...(r.lessons == null ? {} : { lessons: Number(r.lessons) }), at: String(r.at), langs: String(r.langs ?? "en").split(",") as TypingLanguage[] };
}

function builderOf(r: Record<string, unknown>, rank: number): BuilderRow {
  const country = typeof r.country === "string" && r.show_country !== 0 ? r.country : null;
  const gaps = Number(r.gaps);
  const buildMs = Number(r.active_ms);
  return { rank, seed: String(r.seed), hasAvatar: r.has_avatar === 1, name: r.is_guest === 1 ? guestDisplayName(String(r.seed)) : String(r.name), guest: r.is_guest === 1, demo: r.is_demo === 1, country, level: levelFromTotal(Number(r.xp)).level, langs: String(r.langs ?? "en").split(",") as TypingLanguage[], blocks: Number(r.built), buildMs, pace: gaps >= BUILDERS_MIN_GAPS && buildMs > 0 ? round1((gaps * 60000) / buildMs) : null };
}

/**
 * The Top boards (SPEC 8, TG_006): the best TOP_ROWS accounts of a board, cached by the shared D1 privacy epoch, and - for a signed-in
 * caller outside them - its own row and the figure of the last row (no rank is counted, D93). No e-mail and no id leave the Worker: a row is keyed by its public avatar seed only.
 */
export function topRoutes(app: Hono<AppEnv>, deps: Deps): void {
  type C = Context<AppEnv>;

  app.get("/api/v1/top", async (c: C) => {
    const parsed = TopBoardSchema.safeParse(c.req.query("board") ?? "level");
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const board = parsed.data;
    const layout = TypingLanguageSchema.optional().safeParse(c.req.query("lang"));
    if (!layout.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const lang = board === "level" ? undefined : layout.data;
    const hideParam = c.req.query("hideGuests");
    if (hideParam !== undefined && hideParam !== "1" && hideParam !== "0") throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const hideGuests = board === "level" && hideParam === "1";
    const s = c.get("store");
    const account = await accountOf(c);
    // a guest has a place on the Level board only; a merged or deleted one is nobody
    const guestId = !account && board === "level" && !hideGuests ? await guestOwner(c) : null;
    // This single D1 row is shared by data centres. Its triggers run in the same transaction as profile changes.
    // A guest's own check and row ride in the same round trip.
    const first = await s.batch([s.prepare("SELECT epoch FROM top_cache_epoch WHERE id = 1"), ...(guestId ? [mergedGuard(s, guestId), ownRowStatement(s, board, guestId)] : [])]);
    const guestRow = guestId && first[1]!.results[0]?.merged_into == null ? first[2]!.results[0] : undefined;
    const mySeed = account ? await s.publicSeed(account.id) : guestRow ? String(guestRow.seed) : null;
    const version = first[0]!.results[0];
    if (!version) throw new ApiError(503, "TOP_UNAVAILABLE", "The leaderboard is temporarily unavailable.");
    const cache = deps.topCache ?? cloudflareTopCache;
    const cacheKey = `https://top.typeguru.invalid/v8/${version.epoch}/${board}/${hideGuests ? "accounts" : "all"}${lang ? "/" + lang : ""}`;
    const cached = await cache.get(cacheKey);
    let rows: TopRow[];
    let own: Record<string, unknown> | undefined;
    if (cached) {
      rows = JSON.parse(cached) as TopRow[];
      if (mySeed && !rows.some((r) => r.seed === mySeed)) own = guestRow ?? (account ? (await s.batch([ownRowStatement(s, board, account.id, lang)]))[0]!.results[0] : undefined);
    } else {
      const statements = [topStatement(s, board, TOP_ROWS, hideGuests, lang)];
      if (account && mySeed) statements.push(ownRowStatement(s, board, account.id, lang));
      const [found, ownFound] = await s.batch(statements);
      rows = found!.results.sort(compare(board)).map((r, i) => rowOf(r, i + 1));
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
      if (mySeed && !rows.some((r) => r.seed === mySeed)) own = guestRow ?? ownFound?.results[0];
    }
    let me: TopResponse["me"] = null;
    if (own) {
      const last = rows.length >= TOP_ROWS ? rows[rows.length - 1]! : null;
      const figure = !last ? null : board === "level" ? last.xp : board === "speed" || board === "test" ? last.wpm : last.accuracy;
      me = { row: rowOf(own, 0), entryRequirement: figure };
    }
    const body: TopResponse = { board, rows, me, mySeed };
    return c.json(body, 200, { "Cache-Control": "no-store" });
  });

  // "You are faster than N typists": the caller's own speed against the Speed board of one layout. The board's speeds are read once an
  // hour per data centre; the page asks rarely, never with a lesson's result.
  app.get("/api/v1/top/standing", async (c: C) => {
    const lang = TypingLanguageSchema.safeParse(c.req.query("lang"));
    if (!lang.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const s = c.get("store");
    const account = await accountOf(c);
    const owner = account?.id ?? (await guestOwner(c));
    const none = () => c.json(null, 200, { "Cache-Control": "no-store" });
    if (!owner) return none();
    // the account's own row of the board when it has one, else the average of all its lessons on the layout (a guest is never on the board)
    const [mine, average] = await s.batch([
      s.prepare("SELECT speed_wpm AS wpm FROM leaderboard_lang WHERE user_id = ?1 AND lang = ?2 AND hidden = 0", owner, lang.data),
      s.prepare("SELECT 12000.0 * chars_correct_total / active_ms_total AS wpm FROM owner_state WHERE owner_id = ?1 AND lang = ?2 AND lessons_done >= ?3 AND active_ms_total > 0", owner, lang.data, STANDING_MIN_LESSONS),
    ]);
    const onBoard = mine!.results[0]?.wpm;
    const wpm = Number(onBoard ?? average!.results[0]?.wpm ?? NaN);
    if (!Number.isFinite(wpm)) return none();
    const cache = deps.topCache ?? cloudflareTopCache;
    const cacheKey = `https://top.typeguru.invalid/speeds-v2/${lang.data}`;
    // with whose they are: the caller's own row, up to an hour old, is no other typist
    let speeds: Array<[number, string]>;
    const cached = await cache.get(cacheKey);
    if (cached) speeds = JSON.parse(cached) as Array<[number, string]>;
    else {
      const found = await s.batch([s.prepare("SELECT speed_wpm AS wpm, user_id AS id FROM leaderboard_lang WHERE lang = ?1 AND hidden = 0 AND speed_wpm IS NOT NULL ORDER BY speed_wpm DESC LIMIT ?2", lang.data, STANDING_ROWS)]);
      speeds = found[0]!.results.map((r) => [Math.round(Number(r.wpm) * 10) / 10, String(r.id)]);
      await cache.put(cacheKey, JSON.stringify(speeds), STANDING_CACHE_SECONDS);
    }
    const mineRounded = Math.round(wpm * 10) / 10;
    return c.json({ faster: speeds.filter(([v, id]) => v < mineRounded && id !== owner).length }, 200, { "Cache-Control": "no-store" });
  });

  // The second table of Top: the TypeWorld builders. Cached per D1 epoch (a hidden or deleted account) for a minute; the caller's own row rides outside the cache.
  app.get("/api/v1/top/builders", async (c: C) => {
    const s = c.get("store");
    const account = await accountOf(c);
    const guestId = account ? null : await guestOwner(c);
    const owner = account?.id ?? guestId;
    const version = (await s.batch([s.prepare("SELECT epoch FROM top_cache_epoch WHERE id = 1")]))[0]!.results[0];
    if (!version) throw new ApiError(503, "TOP_UNAVAILABLE", "The leaderboard is temporarily unavailable.");
    const cache = deps.topCache ?? cloudflareTopCache;
    const cacheKey = `https://top.typeguru.invalid/builders-v1/${version.epoch}`;
    const cached = await cache.get(cacheKey);
    let rows: BuilderRow[];
    if (cached) rows = JSON.parse(cached) as BuilderRow[];
    else {
      const found = (await s.batch([buildersStatement(s, TOP_ROWS)]))[0]!.results;
      rows = found.map((r) => builderOf(r, 0)).sort((a, b) => b.blocks - a.blocks || b.level - a.level || (a.seed < b.seed ? -1 : 1)).map((r, i) => ({ ...r, rank: i + 1 }));
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
    }
    let mine: BuilderRow | null = null;
    if (owner) {
      const own = (await s.batch([buildersStatement(s, 1, owner)]))[0]!.results[0];
      if (own) mine = builderOf(own, 0);
    }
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
    const parts = { rings: false, pairs: false };
    const [settingsRows, stateRows, latest, days] = await s.batch([
      settingsStatement(s, owner), stateStatement(s, owner, language, parts),
      latestFinishedStatement(s, owner, language, CARD_LESSONS, true),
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
      // Aggregate only numeric columns for this owner and layout; decode at most CARD_LESSONS facts for the chart and pace.
      const totals = await s.prepare(
        `SELECT COUNT(*) AS completed, SUM(active_ms) AS active_ms, SUM(chars_typed) AS chars,
                SUM(MAX(0, chars_typed - errors)) AS correct, SUM(errors) AS errors,
                MAX(best_char_streak) AS streak,
                MAX(CASE WHEN active_ms > 0 THEN 12000.0 * MAX(0, chars_typed - errors) / active_ms ELSE 0 END) AS best_wpm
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


