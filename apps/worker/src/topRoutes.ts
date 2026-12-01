import type { Context, Hono } from "hono";
import { levelFromTotal } from "@typeguru/core";
import { PrivacyUpdateSchema, TopBoardSchema, TOP_ROWS, type TopBoard, type TopResponse, type TopRow, type TypingLanguage } from "@typeguru/contracts";
import { ApiError } from "./errors.js";
import { accountOf, mergedGuard } from "./owner.js";
import { guestOwner } from "./guest.js";
import { ownRowStatement, saveShowCountryStatement, topStatement } from "./store.js";
import type { AppEnv, Deps, TopCache } from "./types.js";

/** Per-data-centre cache. The D1 epoch in its key invalidates it across all data centres. */
export const TOP_CACHE_SECONDS = 60;
export const cloudflareTopCache: TopCache = {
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

const round1 = (n: number | null): number | null => (n == null ? null : Math.round(n * 10) / 10);

/** the order of each board (the same as its index); used to number the rows, whatever order the join returned them in */
const compare = (board: TopBoard) => (a: Record<string, unknown>, b: Record<string, unknown>): number => {
  const num = (r: Record<string, unknown>, k: string) => (r[k] == null ? -Infinity : Number(r[k]));
  const keys: Array<[string, 1 | -1]> = board === "level" ? [["xp", -1]] : board === "speed" ? [["wpm", -1], ["acc", -1]] : [["acc", -1], ["wpm", -1]];
  for (const [k, dir] of keys) if (num(a, k) !== num(b, k)) return num(a, k) < num(b, k) ? -dir : dir;
  if (board === "level" && a.at !== b.at) return String(a.at) < String(b.at) ? -1 : 1;
  return String(a.seed) < String(b.seed) ? -1 : String(a.seed) > String(b.seed) ? 1 : 0;
};

function rowOf(r: Record<string, unknown>, rank: number): TopRow {
  const country = typeof r.country === "string" && r.show_country !== 0 ? r.country : null;
  const xp = Number(r.xp);
  return { rank, seed: String(r.seed), hasAvatar: r.has_avatar === 1, name: r.is_guest === 1 ? `Guest-${String(r.seed).slice(1, 11).toUpperCase()}` : String(r.name), guest: r.is_guest === 1, demo: r.is_demo === 1, country, level: levelFromTotal(xp).level, xp, wpm: round1(r.wpm == null ? null : Number(r.wpm)), accuracy: round1(r.acc == null ? null : Number(r.acc)), open: r.open == null ? null : Number(r.open), at: String(r.at), langs: String(r.langs ?? "en").split(",") as TypingLanguage[] };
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
    const cacheKey = `https://top.typeguru.invalid/v7/${version.epoch}/${board}/${hideGuests ? "accounts" : "all"}`;
    const cached = await cache.get(cacheKey);
    let rows: TopRow[];
    let own: Record<string, unknown> | undefined;
    if (cached) {
      rows = JSON.parse(cached) as TopRow[];
      if (mySeed && !rows.some((r) => r.seed === mySeed)) own = guestRow ?? (account ? (await s.batch([ownRowStatement(s, board, account.id)]))[0]!.results[0] : undefined);
    } else {
      const statements = [topStatement(s, board, TOP_ROWS, hideGuests)];
      if (account && mySeed) statements.push(ownRowStatement(s, board, account.id));
      const [found, ownFound] = await s.batch(statements);
      rows = found!.results.sort(compare(board)).map((r, i) => rowOf(r, i + 1));
      await cache.put(cacheKey, JSON.stringify(rows), TOP_CACHE_SECONDS);
      if (mySeed && !rows.some((r) => r.seed === mySeed)) own = guestRow ?? ownFound?.results[0];
    }
    let me: TopResponse["me"] = null;
    if (own) {
      const last = rows.length >= TOP_ROWS ? rows[rows.length - 1]! : null;
      const figure = !last ? null : board === "level" ? last.xp : board === "speed" ? last.wpm : last.accuracy;
      me = { row: rowOf(own, 0), entryRequirement: figure };
    }
    const body: TopResponse = { board, rows, me, mySeed };
    return c.json(body, 200, { "Cache-Control": "no-store" });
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


