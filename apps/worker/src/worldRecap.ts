import type { Context, Hono } from "hono";
import type { WorldRecap } from "@typeguru/contracts";
import { RECAP, recapStops, type RecapBlock } from "@typeguru/core";
import { ApiError } from "./errors.js";
import { hit, LIMITS } from "./limits.js";
import { readOwner } from "./owner.js";
import type { AppEnv, Deps } from "./types.js";

/**
 * TG_013 stage 8: "While you were away". Read-only: the newest hand builds after the viewer's last seen revision (at most RECAP.scan of them,
 * through a partial index of hand builds, so monument work is never walked), only those whose block still stands and that somebody else
 * built (excluding the current session's standing blocks), grouped into at most five stops. No per-viewer history is stored:
 * the client keeps its own last visit.
 */
const n = (v: unknown): number => Number(v ?? 0);

export function recapRoutes(app: Hono<AppEnv>, deps: Deps, ruleError: (code: string) => ApiError): void {
  app.get("/api/v1/world/recap", async (c: Context<AppEnv>) => {
    const since = Number(c.req.query("since"));
    if (!Number.isSafeInteger(since) || since < 0) throw new ApiError(400, "VALIDATION_ERROR", "since must be a revision");
    const s = c.get("store");
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(s, LIMITS.worldRecapPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const me = await readOwner(c);
    const [meta, rows, home] = await s.batch([
      s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
      s.prepare(
        `SELECT b.x, b.y, b.z, b.creator_id FROM (SELECT id FROM world_actions INDEXED BY world_actions_hand_recent
            WHERE kind = 'build' AND community = 0 AND id > ?1 ORDER BY id DESC LIMIT ?2) a
         LEFT JOIN world_blocks b ON b.id = a.id`,
        since,
        RECAP.scan + 1,
      ),
      s.prepare("SELECT min_x, min_z, max_x, max_z FROM world_homes WHERE owner_id = ?1 AND status IN ('building', 'completed')", me),
    ]);
    // one row more than the sample tells that the read was cut short; a removed block comes back without a cell
    const all = rows!.results;
    const sampled = all.length > RECAP.scan;
    const blocks: RecapBlock[] = all
      .slice(0, RECAP.scan)
      .filter((r) => r.x !== null && (me === null || r.creator_id !== me))
      .map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z) }));
    const h = home!.results[0];
    const out: WorldRecap = {
      revision: Math.max(since, n(meta!.results[0]?.revision)),
      stops: recapStops(blocks, h ? [n(h.min_x), n(h.min_z), n(h.max_x), n(h.max_z)] : null),
      sampled,
    };
    return c.json(out, 200, { "Cache-Control": "no-store" });
  });
}
