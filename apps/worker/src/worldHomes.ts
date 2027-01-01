import type { Hono } from "hono";
import { WorldHomeCancelSchema, WorldHomeSettingsSchema, type WorldHomeState } from "@typeguru/contracts";
import { mailboxOptions, plaqueOptions } from "@typeguru/core";
import { ApiError } from "./errors.js";
import { accountOf } from "./owner.js";
import type { AppEnv, Deps } from "./types.js";
import { actor, gate, limited } from "./world/worldEdits.js";
import { plantRoute } from "./world/worldHomePlant.js";
import { guestRoutes, plotsRoute } from "./world/worldHomePublic.js";
import { startRoute } from "./world/worldHomeStart.js";
import { homeOf, homeRead, ownRow, stateOf } from "./world/worldHomeState.js";
import { PROGRESS_SQL, progressOf } from "./worldProgress.js";
import { smallBody } from "./world/worldRequest.js";
import { ruleError } from "./world/worldRules.js";

/**
 * TG_013 stage 4: protected home plots (migration 0036). The Worker rebuilds the plan from a validated recipe, checks the place against the
 * world (foreign structures at any height, monument land, reachable ground, other plots) and stores ONE pending row per account. Protection
 * starts by the trigger of world_actions with the first accepted paid build in the footprint, in the same transaction as that build, so a
 * preview, a refused build or an abandoned choice never reserves anything. Everything private is read from the session, never from a body id.
 */

/** the owner's lifetime validated practice characters: the sum over the languages of the folded lesson state (never read per tree in public answers) */
const LIFETIME_CHARS = "(SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = ?1)";

function ownHomeRoute(app: Hono<AppEnv>, deps: Deps): void {
  // the caller's own home; a visitor without an account has none
  app.get("/api/v1/world/home", async (c) => {
    const account = await accountOf(c);
    if (!account) return c.json({ status: "none", expired: false } satisfies WorldHomeState);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    let row = await ownRow(s, account.id);
    // growth only ever goes up: lift the tree's mark to the owner's lifetime characters now (merged or rebuilt progress included)
    if (row?.tree_species) {
      await s.prepare(`UPDATE world_homes SET tree_chars_hw = ${LIFETIME_CHARS} WHERE owner_id = ?1 AND tree_chars_hw < ${LIFETIME_CHARS}`, account.id).run();
      row = await ownRow(s, account.id);
    }
    // a choice that lost the race for its ground can never start: drop it so the owner may choose again (nothing was built or paid for it)
    if (row?.status === "pending") {
      const taken = await s
        .prepare(
          `SELECT 1 AS t FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
           WHERE c.cx BETWEEN ?1 AND ?2 AND c.cz BETWEEN ?3 AND ?4 AND h.id <> ?5 AND h.status IN ('building', 'completed')
             AND (h.expires_ms IS NULL OR h.expires_ms > ?6)
             AND h.min_x <= ?7 AND h.max_x >= ?8 AND h.min_z <= ?9 AND h.max_z >= ?10 LIMIT 1`,
          row.cx0, row.cx1, row.cz0, row.cz1, row.id, nowMs, row.max_x, row.min_x, row.max_z, row.min_z,
        )
        .first();
      if (taken) {
        await s.batch([
          s.prepare("DELETE FROM world_home_chunks WHERE home_id = ?1 AND EXISTS (SELECT 1 FROM world_homes WHERE id = ?1 AND status = 'pending')", row.id),
          s.prepare("DELETE FROM world_homes WHERE id = ?1 AND status = 'pending'", row.id),
        ]);
        row = null;
      }
    }
    return c.json(await stateOf(s, row, account.id, nowMs));
  });
}

function cancelRoute(app: Hono<AppEnv>, deps: Deps): void {
  // The opaque key protects a newer choice in another tab. The owner comes from the session.
  app.post("/api/v1/world/home/cancel", (c) =>
    limited(c, async () => {
      const { key } = await smallBody(c, WorldHomeCancelSchema, 256);
      const owner = await actor(c);
      await gate(c);
      const s = c.get("store");
      // Chunk references cascade. A concurrent first build makes the deletion a no-op.
      await s.prepare("DELETE FROM world_homes WHERE owner_id = ?1 AND home_key = ?2 AND status = 'pending'", owner, key).run();
      const current = await ownRow(s, owner);
      return c.json(current ? await stateOf(s, current, owner, deps.now().getTime()) : { status: "none", expired: false });
    }),
  );
}

function settingsRoute(app: Hono<AppEnv>, deps: Deps): void {
  // TG_013 stage 7: the owner's home settings: consent to show highlights, the plaque ornament and the mailbox finish; a cosmetic must be earned
  app.put("/api/v1/world/home/settings", (c) =>
    limited(c, async () => {
      const body = await smallBody(c, WorldHomeSettingsSchema, 512);
      const owner = await actor(c);
      await gate(c);
      const s = c.get("store");
      const [rowRes, progressRes, blockedRes, deletingRes] = await s.batch([
        homeRead(s, owner),
        s.prepare(PROGRESS_SQL, owner),
        s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
        s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner),
      ]);
      if (deletingRes!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
      if (blockedRes!.results.length) throw ruleError("WORLD_BLOCKED");
      const row = homeOf(rowRes);
      if (!row || row.status !== "completed") throw new ApiError(409, "HOME_NOT_COMPLETE", "Finish your home first");
      const progress = progressOf(progressRes!.results);
      if (body.plaqueStyle && !plaqueOptions(progress).find((o) => o.id === body.plaqueStyle)?.earned) throw new ApiError(403, "COSMETIC_LOCKED", "This ornament is not earned yet");
      if (body.mailboxFinish && !mailboxOptions(progress).find((o) => o.id === body.mailboxFinish)?.earned) throw new ApiError(403, "COSMETIC_LOCKED", "This finish is not earned yet");
      await s
        .prepare(
          "UPDATE world_homes SET plaque_stats = COALESCE(?2, plaque_stats), plaque_style = COALESCE(?3, plaque_style), mailbox_finish = COALESCE(?4, mailbox_finish), revision = revision + 1 WHERE owner_id = ?1 AND status = 'completed'",
          owner, body.showStats === undefined ? null : body.showStats ? 1 : 0, body.plaqueStyle ?? null, body.mailboxFinish ?? null,
        )
        .run();
      return c.json(await stateOf(s, await ownRow(s, owner), owner, deps.now().getTime()));
    }),
  );
}

export function homeRoutes(app: Hono<AppEnv>, deps: Deps): void {
  ownHomeRoute(app, deps);
  plotsRoute(app, deps);
  cancelRoute(app, deps);
  startRoute(app, deps);
  plantRoute(app, deps);
  guestRoutes(app, deps);
  settingsRoute(app, deps);
}
