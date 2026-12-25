import type { Hono } from "hono";
import { WorldBuildCelebrationSchema, WorldPresenceSchema, type WorldBuildCelebration } from "@typeguru/contracts";
import { ApiError } from "../errors.js";
import { hit, LIMITS } from "../limits.js";
import { accountOf } from "../owner.js";
import { n } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { smallBody } from "./worldRequest.js";
import { ruleError } from "./worldRules.js";

/** Who is in the world now and what they celebrate: the heartbeat of an open page and the effect of a finished idea. */

/** a page counts as online for 150 s after its heartbeat; its row is kept 10 minutes; at most this many fresh rows are accepted */
export const PRESENCE_ONLINE_MS = 150_000;
const PRESENCE_KEEP_MS = 600_000;
const PRESENCE_MAX = 3000;

export function presenceRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // A saved Ideas guide is local. Its effect can be announced only once per recent, standing hand build
  // of this account and near that block. The event has no owner, rewards or map effects.
  app.post("/api/v1/world/build-celebration", async (c) => {
    const body = await smallBody(c, WorldBuildCelebrationSchema, 256);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "SIGN_IN_REQUIRED", "Sign in to share a build celebration");
    const s = c.get("store");
    const now = deps.now().getTime();
    if (!(await hit(s, LIMITS.worldBuildCelebration, account.id, now, c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const event: WorldBuildCelebration = { id: crypto.randomUUID(), x: body.x, y: body.y, z: body.z };
    const [, , saved] = await s.batch([
      s.prepare(`DELETE FROM world_build_celebrations WHERE id IN (
        SELECT id FROM world_build_celebrations WHERE seen_ms < ?1 ORDER BY seen_ms LIMIT 64
      )`, now - 150_000),
      s.prepare(`INSERT OR IGNORE INTO world_build_celebrations(id, x, y, z, seen_ms, action_id)
        SELECT ?1, ?2, ?3, ?4, ?5, a.id FROM world_actions a
        JOIN world_blocks b ON b.id = a.id JOIN owners o ON o.id = a.owner_id
        WHERE a.id = ?6 AND a.owner_id = ?7 AND b.creator_id = ?7 AND a.kind = 'build'
          AND a.community = 0 AND a.created_ms >= ?5 - 120000 AND o.deleting_at IS NULL
          AND ABS(b.x - ?2) <= 32 AND ABS(b.z - ?4) <= 32 AND ABS(b.y - ?3) <= 32
          AND NOT EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = ?7)`,
        event.id, event.x, event.y, event.z, now, body.actionId, account.id),
      s.prepare("SELECT id, x, y, z FROM world_build_celebrations WHERE action_id = ?1", body.actionId),
    ]);
    return c.json({ event: saved!.results[0] ?? null });
  });

  // "online": the heartbeat of an open page (once a minute) and the number of pages seen in the last 150 seconds
  app.post("/api/v1/world/presence", async (c) => {
    const body = await smallBody(c, WorldPresenceSchema);
    const crowd = c.req.query("crowd") === "1";
    const account = await accountOf(c);
    const digits = account?.id.replace(/\D/g, "").slice(-2);
    const costume = digits ? Number(digits) : account
      ? Array.from(account.id).reduce((v, ch) => (31 * v + ch.charCodeAt(0)) % 100, 0)
      : parseInt(body.viewer.slice(-2), 16) % 100;
    const s = c.get("store");
    const now = deps.now().getTime();
    const [, , count, events, builds] = await s.batch([
      s.prepare("DELETE FROM world_presence WHERE seen_ms < ?1", now - PRESENCE_KEEP_MS),
      s.prepare(
        // TG_013 stage 9: a signed-in owner with a finished home and a visible board entry also leaves that home's public key (null otherwise)
        `INSERT INTO world_presence(viewer, seen_ms, costume, home_key)
           SELECT ?1, ?2, ?5, (SELECT h.home_key FROM world_homes h JOIN leaderboard l ON l.user_id = h.owner_id AND l.hidden = 0
                               WHERE h.owner_id = ?6 AND h.status = 'completed')
           WHERE EXISTS (SELECT 1 FROM world_presence WHERE viewer = ?1) OR (SELECT COUNT(*) FROM world_presence WHERE seen_ms >= ?3) < ?4
         ON CONFLICT(viewer) DO UPDATE SET seen_ms = excluded.seen_ms, costume = excluded.costume, home_key = excluded.home_key`,
        body.viewer,
        now,
        now - PRESENCE_ONLINE_MS,
        PRESENCE_MAX,
        costume,
        account?.id ?? null,
      ),
      s.prepare(crowd ? "SELECT costume, COUNT(*) AS online FROM world_presence WHERE seen_ms >= ?1 GROUP BY costume"
        : "SELECT COUNT(*) AS online FROM world_presence WHERE seen_ms >= ?1", now - PRESENCE_ONLINE_MS),
      ...(crowd ? [s.prepare("SELECT kind, seen_ms, x, y, z FROM world_celebrations WHERE seen_ms >= ?1 ORDER BY seen_ms DESC", now - 150_000)] : []),
      ...(crowd ? [s.prepare("SELECT id, x, y, z FROM world_build_celebrations WHERE seen_ms >= ?1 ORDER BY seen_ms DESC LIMIT 24", now - 150_000)] : []),
    ]);
    if (crowd) {
      const costumes = count!.results.flatMap(row => Array<number>(n(row.online)).fill(n(row.costume)));
      const latestFirework = events!.results.find((row) =>
        n(row.seen_ms) > now - 60_000 && row.x != null && row.y != null && row.z != null);
      return c.json({ online: costumes.length, costumes, you: costume,
        events: Object.fromEntries(events!.results.map(row => [row.kind, n(row.seen_ms)])),
        ...(latestFirework ? { firework: {
          kind: latestFirework.kind, at: n(latestFirework.seen_ms), x: n(latestFirework.x), y: n(latestFirework.y), z: n(latestFirework.z),
        } } : {}),
        ...(builds!.results.length ? { builds: builds!.results } : {}) });
    }
    return c.json({ online: n(count!.results[0]?.online) });
  });
}
