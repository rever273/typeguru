import type { Hono } from "hono";
import type { WorldBlockInfo, WorldChanges, WorldMode, WorldState } from "@typeguru/contracts";
import { CATALOG_VERSION, removalAllowance } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { LIMITS } from "../limits.js";
import { accountOf, readOwner } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import { guestDisplayName } from "../seed.js";
import type { AppEnv, Deps } from "../types.js";
import { isOpenAuthor, matureBefore, matureSql } from "../worldCare.js";
import { ipLimit } from "./worldRequest.js";
import { changeOf, figuresOf, META_SQL, readWorld, RESTORED_FOR_SQL, RESTORED_SQL } from "./worldRows.js";

/** What a page of TypeWorld reads beside the map: its state when it opens, who built a block, the changes since a revision. */

/** changes one poll returns, land chunks the first view looks at */
const CHANGES_PER_POLL = 500;
const LAND_CHUNKS = 2000;

export function stateRoute(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/world/state", async (c) => {
    const s = c.get("store");
    const coast = c.req.query("coast") === "1";
    const account = await accountOf(c);
    const shared = [s.prepare(META_SQL)];
    // an account: moderation, admin mode and its last standing hand build for the first view
    if (account) shared.push(s.prepare(
      `SELECT EXISTS(SELECT 1 FROM world_blocked WHERE owner_id = ?1) AS blocked,
         CASE WHEN EXISTS(SELECT 1 FROM world_wallet WHERE owner_id = ?1 AND (acted > 0 OR earned > 0))
           THEN 0 ELSE (
             NOT EXISTS(SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND chars_typed > 0)
             AND NOT EXISTS(SELECT 1 FROM typing_tests WHERE owner_id = ?1 AND chars_typed > 0)
           ) END AS album_hint, ${matureSql("?1", "?2")} AS mature`,
      account.id,
      matureBefore(deps.now().getTime()),
    ), s.prepare("SELECT 1 AS admin FROM user_roles WHERE user_id = ?1 AND role = 'admin'", account.id));
    if (account && coast) shared.push(s.prepare(
      // its newest hand build that still stands: a monument's blocks signed with the account are not its home (by the partial index of 0034)
      "SELECT b.x, b.z FROM world_blocks b JOIN world_actions a ON a.id = b.id WHERE b.creator_id = ?1 AND a.kind = 'build' AND a.community = 0 ORDER BY b.id DESC LIMIT 1",
      account.id,
    ));
    if (coast) shared.push(s.prepare("SELECT cx, cz, land FROM world_chunks WHERE land > 0 LIMIT ?1", LAND_CHUNKS));
    const { shared: rows, wallet, progress } = await readWorld(c, shared, true);
    const meta = rows[0]!.results[0];
    const mode = (meta?.mode as WorldMode | undefined) ?? "open";
    const accountFlags = account ? rows[1]!.results[0] : undefined;
    const blocked = n(accountFlags?.blocked) === 1;
    // D226: how many of other people's blocks the account may remove a day
    const allowance = account ? removalAllowance(n(accountFlags?.mature)) : { loose: 0, solid: 0 };
    const admin = account ? rows[2]!.results.length > 0 : false;
    const state: WorldState = {
      revision: n(meta?.revision),
      figures: figuresOf(meta),
      wallet,
      signedIn: Boolean(account),
      canEdit: !blocked && (mode !== "read_only" || admin),
      blocked,
      admin,
      progress,
      mode,
      catalogVersion: CATALOG_VERSION,
      foreignDestroyLimit: Math.min(allowance.loose, n(meta?.foreign_destroy_limit)),
      solidDestroyLimit: Math.min(allowance.solid, n(meta?.foreign_destroy_limit)),
    };
    if (account && n(accountFlags?.album_hint) === 1) {
      const key = await s.publicSeed(account.id);
      if (key) state.albumHintKey = key;
    }
    const home = account && coast ? rows[3]!.results[0] : undefined;
    if (home) state.home = [n(home.x), n(home.z)];
    if (coast) state.landChunks = rows[rows.length - 1]!.results.map((r) => [n(r.cx), n(r.cz), n(r.land)]);
    return c.json(state);
  });
}

export function blockRoute(app: Hono<AppEnv>, deps: Deps): void {
  // who built a block and when: the public display name (as in the leaderboard) and the time; nothing else about the account
  app.get("/api/v1/world/block/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id === 0) throw new ApiError(400, "VALIDATION_ERROR", "A block id is needed");
    await ipLimit(c, LIMITS.worldInfoPerIp);
    // D151: a block an administrator built in admin mode is signed "admin" (the build action of the block has the same id)
    // the block and the session side by side (one round trip less)
    const [row, owner] = await Promise.all([
      c.get("store").prepare('SELECT b.id, b.y, b.type, b.created_at, b.creator_id, u.name, o.kind, l.seed, a.rule, a.community, a.id AS action_id FROM world_blocks b LEFT JOIN "user" u ON u.id = b.creator_id LEFT JOIN owners o ON o.id = b.creator_id AND u.id IS NULL LEFT JOIN leaderboard l ON l.user_id = o.id LEFT JOIN world_actions a ON a.id = b.id WHERE b.id = ?1', id).first<Row>(),
      readOwner(c),
    ]);
    if (!row) throw new ApiError(404, "STALE_TARGET", "This block is gone");
    // `mine` lets the page show the price of removing it (D140); the creator is compared with the current session
    // a block with no build action at all (id above 0) was put into the table by the operator, as a seeded landscape: it is signed "admin" too
    const byAdmin = row.rule === "admin" || (id > 0 && row.action_id == null);
    const info: WorldBlockInfo = { id, type: String(row.type), createdAt: String(row.created_at), creatorName: row.name == null || byAdmin ? null : String(row.name), island: id < 0, mine: Boolean(owner && String(row.creator_id) === owner) };
    // a guest has no display name: the Top boards' guest name when it has a row there, otherwise just "a guest" (a deleted guest's blocks lose their creator)
    if (!byAdmin && row.name == null && row.kind === "guest") {
      info.guest = true;
      if (typeof row.seed === "string" && row.seed.startsWith("g")) info.creatorName = guestDisplayName(row.seed);
    }
    if (byAdmin) info.admin = true;
    // D226: a building its author left (the price of a removal follows it, so the page is told)
    if (n(row.y) >= 1 && !info.mine && !byAdmin && Number(row.community) !== 1 && (await isOpenAuthor(c.get("store"), row.creator_id == null ? null : String(row.creator_id), deps.now().getTime()))) info.open = true;
    if (Number(row.community) === 1) info.community = true;
    return c.json(info);
  });
}

export function changesRoute(app: Hono<AppEnv>): void {
  // what happened after `since`: a primary-key range of the action log (nothing read when nothing changed), with the figures and the wallet
  app.get("/api/v1/world/changes", async (c) => {
    const since = Number(c.req.query("since"));
    if (!Number.isSafeInteger(since) || since < 0) throw new ApiError(400, "VALIDATION_ERROR", "since must be a revision");
    const s = c.get("store");
    const { owner, shared, wallet } = await readWorld(c, [
      s.prepare(META_SQL),
      // the builder's public display name rides with a hand build (a primary-key read per build), for the page's short activity highlight
      s.prepare(
        `SELECT a.id, a.kind, a.x, a.y, a.z, a.type, a.rot, a.block_id, a.owner_id, a.community, a.rule, u.name, ${RESTORED_SQL}, ${RESTORED_FOR_SQL} FROM world_actions a
         LEFT JOIN "user" u ON a.kind = 'build' AND a.community = 0 AND u.id = a.owner_id
           AND NOT EXISTS (SELECT 1 FROM leaderboard l WHERE l.user_id = u.id AND l.hidden = 1)
         WHERE a.id > ?1 ORDER BY a.id LIMIT ?2`,
        since,
        CHANGES_PER_POLL + 1,
      ),
    ]);
    const rows = shared[1]!.results;
    const more = rows.length > CHANGES_PER_POLL;
    const kept = rows.slice(0, CHANGES_PER_POLL);
    const changes = kept.map(changeOf);
    const meta = shared[0]!.results[0];
    const out: WorldChanges = { revision: more ? changes[changes.length - 1]![0] : Math.max(since, n(meta?.revision)), changes, more, figures: figuresOf(meta), wallet };
    const who = kept
      .filter((r) => r.kind === "build" && n(r.community) === 0 && r.owner_id != null && String(r.owner_id) !== owner)
      .map((r): [number, string | null] => [n(r.id), r.rule === "admin" || r.name == null ? null : String(r.name)]);
    if (who.length > 0) out.who = who;
    const mine = owner ? kept.filter((r) => r.kind === "build" && (r.owner_id === owner || r.restored_for === owner)).map((r) => changeOf(r)[7]) : [];
    if (mine.length > 0) out.mine = mine;
    return c.json(out);
  });
}
