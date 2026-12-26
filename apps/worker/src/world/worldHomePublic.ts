import type { Hono } from "hono";
import { WorldPresenceSchema, type TypingLanguage, type WorldHomePlaque, type WorldHomePlots, type WorldHomeVisitResult } from "@typeguru/contracts";
import { isLetterLang, LETTER_SPOTS, LETTER_TTL_MS, levelFromTotal } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { hit, LIMITS } from "../limits.js";
import { readOwner } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { plaqueOf, styleOf, treeOf, type HomeRow } from "./worldHomeState.js";
import { PRESENCE_ONLINE_MS } from "./worldPresence.js";
import { askedChunks, chunkKeys, ipLimit, smallBody } from "./worldRequest.js";
import { ruleError } from "./worldRules.js";

/** What everybody sees of the homes: the plots in view, the plaque of a finished home, and a guest's visit to it. */

/** TG_013 stage 10: an earned mailbox finish other than plain, drawn on the mailboxes of a finished home for everybody */
const FINISHES = new Set(["bronze", "silver", "gold", "crystal"]);
const PRACTICE_RECENT_MS = 15 * 60_000;
/** the UTC day number of a time (guests count per UTC day) */
const utcDay = (ms: number): number => Math.floor(ms / 86_400_000);
/** TG_013 stage 9: how many pages of the owner are open (people at home) and how long ago a lesson was finished (warm windows, smoke); nothing else */
function lifeOf(r: Row, nowMs: number): { residents?: number; practisedAgo?: number } {
  const out: { residents?: number; practisedAgo?: number } = {};
  if (n(r.pages) > 0) out.residents = Math.min(n(r.pages), 9);
  const at = typeof r.practised === "string" ? Date.parse(r.practised) : NaN;
  if (Number.isFinite(at) && nowMs - at >= -60_000 && nowMs - at <= PRACTICE_RECENT_MS) out.practisedAgo = Math.max(0, Math.round((nowMs - at) / 1000));
  return out;
}
/** TG_014: the letters lying around a home, from the read's JSON array (only valid rows, at most LETTER_SPOTS) */
function lettersOf(v: unknown): { letters?: NonNullable<WorldHomePlots["plots"][number]["letters"]> } {
  if (typeof v !== "string") return {};
  let rows: unknown;
  try {
    rows = JSON.parse(v);
  } catch {
    return {};
  }
  if (!Array.isArray(rows)) return {};
  const letters = rows
    .filter((x): x is [number, TypingLanguage, string] => Array.isArray(x) && Number.isSafeInteger(x[0]) && isLetterLang(x[1]) && typeof x[2] === "string")
    .slice(0, LETTER_SPOTS);
  return letters.length ? { letters } : {};
}

export function plotsRoute(app: Hono<AppEnv>, deps: Deps): void {
  // the protecting plots of the asked chunks: a key and a rectangle each, no owner and nothing private
  // the public reads are throttled per address like the block info route
  app.get("/api/v1/world/homes", async (c) => {
    await ipLimit(c, LIMITS.worldInfoPerIp);
    const keys = chunkKeys(askedChunks(c));
    const rows = await c
      .get("store")
      .prepare(
        `SELECT DISTINCT h.home_key, h.min_x, h.min_z, h.max_x, h.max_z, h.status, h.revision, h.tree_species, h.tree_x, h.tree_z, h.tree_chars_hw, h.plaque_x, h.plaque_y, h.plaque_z, h.plaque_rot, h.plaque_style,
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN h.mailbox_finish END AS mailbox_finish,
           -- TG_013 stage 9: only for a finished home whose owner is on the board and not hidden (anything unknown counts as hidden)
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT COUNT(*) FROM world_presence p WHERE p.home_key = h.home_key AND p.seen_ms >= ?3) END AS pages,
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT MAX(s.last_ended_at) FROM owner_state s WHERE s.owner_id = h.owner_id) END AS practised,
           -- TG_014: the letters lying around the home, under the same visibility rule (the letter and place only)
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT json_group_array(json_array(d.id, d.lang, d.letter)) FROM world_letter_drops d WHERE d.home_id = h.id AND d.created_ms >= ?4) END AS letters
         FROM json_each(?1) k
         JOIN world_home_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')
         JOIN world_homes h ON h.id = c.home_id JOIN owners o ON o.id = h.owner_id LEFT JOIN leaderboard l ON l.user_id = h.owner_id
         WHERE h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > ?2) LIMIT 500`,
        JSON.stringify(keys),
        deps.now().getTime(),
        deps.now().getTime() - PRESENCE_ONLINE_MS,
        deps.now().getTime() - LETTER_TTL_MS,
      )
      .all<Row>();
    const out: WorldHomePlots = {
      plots: rows.results.map((r) => {
        const row = r as unknown as HomeRow;
        return { key: String(r.home_key), plot: [n(r.min_x), n(r.min_z), n(r.max_x), n(r.max_z)], status: r.status === "completed" ? "completed" : "building", ...(r.status === "building" && n(r.revision) > 9 ? { hideOutline: true as const } : {}), tree: treeOf(row), ...(plaqueOf(row) ? { plaque: { ...plaqueOf(row)!, style: styleOf(r.plaque_style) } } : {}), ...lifeOf(r, deps.now().getTime()), ...(r.status === "completed" && FINISHES.has(String(r.mailbox_finish)) ? { mailbox: String(r.mailbox_finish) as "bronze" } : {}), ...lettersOf(r.letters) };
      }),
    };
    return c.json(out);
  });
}

export function guestRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // TG_013 stage 7: the public plaque of a completed home (read-only navigation). A display name appears only where the leaderboard would show
  // it (not hidden); the typing highlights only with the owner's explicit consent and the board's own metrics; no id, e-mail or label ever.
  app.get("/api/v1/world/home/:key/plaque", async (c) => {
    const key = c.req.param("key");
    if (!/^[0-9a-f]{24}$/.test(key)) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    await ipLimit(c, LIMITS.worldInfoPerIp);
    const r = await c
      .get("store")
      .prepare(
        `SELECT h.home_key, h.completed_ms, h.min_x, h.min_z, h.max_x, h.max_z, h.tree_species, h.tree_x, h.tree_z, h.tree_chars_hw, h.plaque_style, h.plaque_stats,
           u.name, l.hidden AS board_hidden, l.xp_total, l.speed_wpm, l.speed_acc,
           (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = h.owner_id) AS chars,
           (SELECT COALESCE(SUM(errors_total), 0) FROM owner_state WHERE owner_id = h.owner_id) AS errors,
           h.guests_total, (SELECT COUNT(*) FROM world_home_visits v WHERE v.home_id = h.id AND v.day = ?2) AS guests_today,
           (SELECT COALESCE(SUM(count), 0) FROM world_letter_album a WHERE a.owner_id = h.owner_id)
             + (SELECT COALESCE(SUM(j.value), 0) FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.owner_id = h.owner_id) AS letters
         FROM world_homes h JOIN owners o ON o.id = h.owner_id LEFT JOIN "user" u ON u.id = h.owner_id LEFT JOIN leaderboard l ON l.user_id = h.owner_id
         WHERE h.home_key = ?1 AND h.status = 'completed' AND o.deleting_at IS NULL AND o.merged_into IS NULL`,
        key,
        utcDay(deps.now().getTime()),
      )
      .first<Row>();
    if (!r) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    const hidden = n(r.board_hidden) === 1;
    const out: WorldHomePlaque = {
      key,
      name: hidden || r.name == null || String(r.name).trim() === "" ? null : String(r.name),
      completedAt: new Date(n(r.completed_ms)).toISOString(),
      style: styleOf(r.plaque_style),
      plot: [n(r.min_x), n(r.min_z), n(r.max_x), n(r.max_z)],
      guests: { today: n(r.guests_today), total: n(r.guests_total) },
      letters: n(r.letters),
    };
    const tree = treeOf(r as unknown as HomeRow);
    if (tree) out.tree = tree;
    if (n(r.plaque_stats) === 1 && r.board_hidden !== null && !hidden) {
      out.stats = { chars: n(r.chars), wpm: r.speed_wpm == null ? null : Math.round(n(r.speed_wpm)), accuracy: n(r.chars) > 0 ? Math.round(((n(r.chars) - n(r.errors)) / n(r.chars)) * 1000) / 10 : null, level: n(r.xp_total) > 0 ? levelFromTotal(n(r.xp_total)).level : null };
    }
    return c.json(out, 200, { "Cache-Control": "no-store" });
  });

  // Guests (migration 0046): a page reports that ITS OWN walker went into a finished home it happened to pass. The visitor is the session owner
  // (an account or a guest who has finished a lesson), never an id from the body; the body's viewer must be an open world page (a heartbeat
  // in the online window), so a visit needs a live page. One counts per visitor, home and UTC day (the primary key); the owner's own home,
  // a blocked or deleting visitor and an unfinished home never count. The answer says only whether it counted.
  app.post("/api/v1/world/home/:key/visit", async (c) => {
    const key = c.req.param("key");
    if (!/^[0-9a-f]{24}$/.test(key)) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    const { viewer } = await smallBody(c, WorldPresenceSchema, 256);
    const visitor = await readOwner(c);
    if (!visitor) return c.json({ counted: false } satisfies WorldHomeVisitResult);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    if (!(await hit(s, LIMITS.worldVisitPerOwner, visitor, nowMs, c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const day = utcDay(nowMs);
    const [, saved] = await s.batch([
      // only the last two days are ever needed (today's dedup and count); older rows go a bounded chunk at a time
      s.prepare(
        "DELETE FROM world_home_visits WHERE (home_id, day, visitor) IN (SELECT home_id, day, visitor FROM world_home_visits WHERE day < ?1 LIMIT 200)",
        day - 1,
      ),
      s.prepare(
        `INSERT OR IGNORE INTO world_home_visits(home_id, visitor, day)
         SELECT h.id, ?2, ?3 FROM world_homes h JOIN owners o ON o.id = h.owner_id
         WHERE h.home_key = ?1 AND h.status = 'completed' AND h.owner_id <> ?2 AND o.deleting_at IS NULL AND o.merged_into IS NULL
           AND EXISTS (SELECT 1 FROM world_presence p WHERE p.viewer = ?4 AND p.seen_ms >= ?5)
           AND EXISTS (SELECT 1 FROM owners me WHERE me.id = ?2 AND me.deleting_at IS NULL AND me.merged_into IS NULL)
           AND NOT EXISTS (SELECT 1 FROM world_blocked b WHERE b.owner_id = ?2)`,
        key,
        visitor,
        day,
        viewer,
        nowMs - PRESENCE_ONLINE_MS,
      ),
    ]);
    return c.json({ counted: (saved!.meta.changes ?? 0) > 0 } satisfies WorldHomeVisitResult);
  });
}
