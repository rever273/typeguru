import type { Context, Hono } from "hono";
import { WorldBanRequestSchema, WorldClearBlocksRequestSchema, WorldBuildCelebrationSchema, type WorldBuildCelebration, type WorldLastBuild, WorldPresenceSchema, WorldPerfReportSchema, type WorldPerfReport, type WorldPerfReportRow, WorldBuildRequestSchema, WorldDestroyRequestSchema, WorldUndoRequestSchema, WorldLeaveRequestSchema, type WorldActionResult, type WorldAdminUser, type WorldBlockInfo, type WorldChangeTuple, type WorldChanges, type WorldChunks, type WorldFigures, type WorldMode, type WorldState, type WorldTile, type WorldTileIndex, type WorldWallet, WORLD_TILE_CHUNKS } from "@typeguru/contracts";
import { ACHIEVEMENTS, communityRot, sharedRule, blockType, letterPayment, buildFactor, isSpecial, isUnlocked, unlockNeed, type UnlockProgress, buildPrice, buildShapeError, CATALOG_VERSION, CARE, cellKey, chunkOf, flatError, isProtectedType, mayTakeOffBuilding, holdsDecor, isWallDecor, packChunk, isLandBump, removalAllowance, removalKind, removalPrice, slotOf, wallBehind, wallError, floatingTypeIds, isFloating, SEA_PIECE_REACH, wouldFloat, WORLD, type Neighbour, type NeighbourAt, type PlacedBlock } from "@typeguru/core";
import type { ZodType } from "zod";
import { isAdmin } from "./admin.js";
import { communityForgetStatements, communityMergeStatements, sharedWorld } from "./community.js";
import { clearBlocksOf } from "./worldAdminClear.js";
import { afterAnswer, bumpAround, bumpIdeas, communityIdeaRoutes, ideasAt } from "./worldCommunityIdeas.js";
import { careRoutes, isOpenAuthor, marksSince, MATURE_SQL, matureBefore, removalRight } from "./worldCare.js";
import { homeRoutes } from "./worldHomes.js";
import { letterRoutes } from "./worldLetters.js";
import { signRoutes } from "./worldSigns.js";
import { ApiError } from "./errors.js";
import { hit, LIMITS } from "./limits.js";
import { PROGRESS_SQL, progressOf } from "./worldProgress.js";
import { towerRoutes } from "./worldTower.js";
import { recapRoutes } from "./worldRecap.js";
import { accountOf, liveGuest, readBatch, readOwner } from "./owner.js";
import { guestDisplayName } from "./seed.js";
import type { Store } from "./store.js";
import type { AppEnv, Deps, TileCache } from "./types.js";

/**
 * TypeWorld (D126, migration 0020). Reads are open to everybody (the map has no personal data); a paid change needs an account. The rules
 * live in the trigger of world_actions: this module validates the payload, prices it from the catalog and maps the trigger's refusal to a code.
 */

/** chunks one request may ask for, changes one poll returns, land chunks the first view looks at */
const WORLD_LIMITS = { chunksPerRequest: 64, changesPerPoll: 500, landChunks: 2000, tilesPerIndex: 64 } as const;
/**
 * the first part of every tile key. A tile key is (last action id in the tile, its block count): unique as long as action ids only grow. After
 * a whole-world rollback (D1 Time Travel) ids are given again, so raise this number in the same deploy: every cached tile is then left behind.
 */
const WORLD_TILE_EPOCH = 1;
/** how long a browser and the edge keep a tile under its key (it never changes under that key; the epoch covers a rollback) */
const WORLD_TILE_MAX_AGE = 7 * 86_400;
/** the per-data-centre cache of tiles (the Cache API of Cloudflare; tests replace it) */
const cloudflareTileCache: TileCache = {
  async match(key) {
    try {
      const hit = await caches.default.match(new Request(key));
      return hit ? new Response(hit.body, hit) : undefined;
    } catch {
      return undefined;
    }
  },
  async put(key, res) {
    try {
      await caches.default.put(new Request(key), res);
    } catch {
      /* unavailable cache: the next request reads D1 */
    }
  },
};

/**
 * "Last build": the newest hand-built blocks looked at, the half width of the square round one, and how many hand-built blocks that square
 * must hold (the block itself included), so one block stuck in the ground never counts
 */
const LAST_BUILD = { candidates: 30, reach: 3, together: 5, maxAge: 60 } as const;
const around = (column: string): string => Array.from({ length: 2 * LAST_BUILD.reach + 1 }, (_, i) => `${column} + ${i - LAST_BUILD.reach}`).join(", ");
/**
 * one statement, bounded: the newest hand builds by their partial index (0044), the block of each by its id, the square round it by the cell
 * index (7 columns of 7), stopped at the fifth block
 */
const LAST_BUILD_SQL = `SELECT b.x, b.z FROM (SELECT id FROM world_actions WHERE kind = 'build' AND community = 0 ORDER BY id DESC LIMIT ${LAST_BUILD.candidates}) c
  CROSS JOIN world_blocks b ON b.id = c.id
  WHERE (SELECT COUNT(*) FROM (SELECT 1 FROM world_blocks o JOIN world_actions h ON h.id = o.id AND h.kind = 'build' AND h.community = 0
    WHERE o.x IN (${around("b.x")}) AND o.z BETWEEN b.z - ${LAST_BUILD.reach} AND b.z + ${LAST_BUILD.reach} LIMIT ${LAST_BUILD.together})) >= ${LAST_BUILD.together}
  ORDER BY c.id DESC LIMIT 1`;
const MAX_BODY_BYTES = 2048;
/** the changes of a closing page: up to WORLD_LEAVE_MAX of them, and the pause between two (the trigger takes 8 in 2 s) */
const LEAVE_BODY_BYTES = 24 * 1024;
const LEAVE_GAP_MS = 260;
const LEAVE_RETRY_MS = 2100;
/** a page counts as online for 150 s after its heartbeat; its row is kept 10 minutes; at most this many fresh rows are accepted */
const PRESENCE_ONLINE_MS = 150_000;
const PRESENCE_KEEP_MS = 600_000;
const PRESENCE_MAX = 3000;
/** D157: a lag report carries up to 24 request timings, and the cap on all reports of the last day */
const REPORT_BODY_BYTES = 8192;
const REPORTS_PER_DAY = 300;

/** the award of a completed lesson, in its completion batch: once per lesson (UNIQUE xp_events.lesson_id), only after activation */
export function worldAwardStatements(s: Store, owner: string, chars: number, nowIso: string): D1PreparedStatement[] {
  if (!Number.isInteger(chars) || chars <= 0) return [];
  return [
    s.prepare(
      `INSERT INTO world_wallet(owner_id, balance, earned, updated_at) SELECT ?1, ?2, ?2, ?3 WHERE ?3 >= (SELECT activation_at FROM world_meta WHERE id = 1)
       ON CONFLICT(owner_id) DO UPDATE SET balance = balance + excluded.balance, earned = earned + excluded.earned, updated_at = excluded.updated_at`,
      owner,
      chars,
      nowIso,
    ),
    s.prepare("UPDATE world_meta SET typed = typed + ?1 WHERE id = 1 AND ?2 >= activation_at", chars, nowIso),
  ];
}

/** the merge's final batch: the guest's points join the account's (guarded by the merge being done; the guest row goes in the same batch) */
export function worldMergeStatements(s: Store, guestId: string, userId: string, nowIso: string, doneGuard: string): D1PreparedStatement[] {
  return [
    s.prepare(
      `INSERT INTO world_wallet(owner_id, balance, earned, build_spent, destroy_spent, built, destroyed, acted, active_ms, gaps, last_build_ms, updated_at)
       SELECT ?2, balance, earned, build_spent, destroy_spent, built, destroyed, acted, active_ms, gaps, last_build_ms, ?3 FROM world_wallet WHERE owner_id = ?1 AND ${doneGuard}
       ON CONFLICT(owner_id) DO UPDATE SET balance = balance + excluded.balance, earned = earned + excluded.earned, build_spent = build_spent + excluded.build_spent,
         destroy_spent = destroy_spent + excluded.destroy_spent, built = built + excluded.built, destroyed = destroyed + excluded.destroyed, acted = MAX(acted, excluded.acted), active_ms = active_ms + excluded.active_ms, gaps = gaps + excluded.gaps,
         last_build_ms = MAX(COALESCE(last_build_ms, 0), COALESCE(excluded.last_build_ms, 0)), updated_at = excluded.updated_at`,
      guestId,
      userId,
      nowIso,
    ),
    s.prepare(`DELETE FROM world_wallet WHERE owner_id = ?1 AND ${doneGuard}`, guestId),
    s.prepare(`UPDATE world_blocks SET creator_id = ?2 WHERE creator_id = ?1 AND ${doneGuard}`, guestId, userId),
    // D209: a ban is never escaped by signing in: the account is stopped too (an account stopped already stays so); the guest's own row goes
    s.prepare(`INSERT OR IGNORE INTO world_blocked(owner_id, created_at) SELECT ?2, created_at FROM world_blocked WHERE owner_id = ?1 AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?2 AND role = 'admin') AND ${doneGuard}`, guestId, userId),
    s.prepare(`DELETE FROM world_blocked WHERE owner_id = ?1 AND ${doneGuard}`, guestId),
    // D211: a person who left a community build stays out of it
    s.prepare(`INSERT OR IGNORE INTO community_idea_optout(owner_id, idea_id, created_at) SELECT ?2, idea_id, created_at FROM community_idea_optout WHERE owner_id = ?1 AND ${doneGuard}`, guestId, userId),
    s.prepare(`DELETE FROM community_idea_optout WHERE owner_id = ?1 AND ${doneGuard}`, guestId),
    ...communityMergeStatements(s, guestId, userId, doneGuard),
  ];
}

/** account deletion: the points go, the blocks stay without an author, the audit forgets the person */
export function worldForgetStatements(s: Store, owner: string): D1PreparedStatement[] {
  return [
    s.prepare("DELETE FROM world_wallet WHERE owner_id = ?1", owner),
    s.prepare("DELETE FROM world_blocked WHERE owner_id = ?1", owner),
    s.prepare("DELETE FROM world_removal_marks WHERE owner_id = ?1 OR author_id = ?1", owner),
    s.prepare("DELETE FROM community_idea_optout WHERE owner_id = ?1", owner),
    s.prepare("UPDATE world_blocks SET creator_id = NULL WHERE creator_id = ?1", owner),
    s.prepare("UPDATE world_actions SET owner_id = NULL WHERE owner_id = ?1", owner),
    s.prepare("UPDATE world_actions SET block_creator = NULL WHERE block_creator = ?1", owner),
    s.prepare("DELETE FROM world_perf_reports WHERE owner_id = ?1", owner),
    // D196: the texts the account wrote on name boards (the boards stay, empty)
    s.prepare("DELETE FROM world_sign_texts WHERE author_id = ?1", owner),
    // TG_013: the account's home plot and its chunk rows go (its blocks stay, anonymised above); a public marker disappears with the row
    // TG_014: the letter album, its progress and the letters lying around the home
    s.prepare("DELETE FROM world_letter_drops WHERE owner_id = ?1", owner),
    s.prepare("DELETE FROM world_letter_album WHERE owner_id = ?1", owner),
    s.prepare("DELETE FROM world_letter_progress WHERE owner_id = ?1", owner),
    s.prepare("DELETE FROM world_letter_spends WHERE owner_id = ?1", owner),
    // guests (0046): the person's visits to other homes and the visits to their home
    s.prepare("DELETE FROM world_home_visits WHERE visitor = ?1", owner),
    s.prepare("DELETE FROM world_home_visits WHERE home_id IN (SELECT id FROM world_homes WHERE owner_id = ?1)", owner),
    s.prepare("DELETE FROM world_home_chunks WHERE home_id IN (SELECT id FROM world_homes WHERE owner_id = ?1)", owner),
    s.prepare("DELETE FROM world_homes WHERE owner_id = ?1", owner),
    ...communityForgetStatements(s, owner),
  ];
}

/** `typed` is the all-time total of the typing tower (site_stats, wrong keys included), so both show one number (D235); world_meta.typed counts points */
const META_SQL = "SELECT revision, land, blocks, (SELECT chars FROM site_stats WHERE day = 'total') AS typed, builders, built_total, destroyed_total, mode, foreign_destroy_limit FROM world_meta WHERE id = 1";
const WALLET_SQL = "SELECT balance, earned, build_spent, destroy_spent, built, destroyed FROM world_wallet WHERE owner_id = ?1";

const n = (v: unknown): number => Number(v ?? 0);
const figuresOf = (r: Record<string, unknown> | undefined): WorldFigures => ({ land: n(r?.land), blocks: n(r?.blocks), typed: n(r?.typed), builders: n(r?.builders), builtTotal: n(r?.built_total), destroyedTotal: n(r?.destroyed_total) });
const walletOf = (r: Record<string, unknown> | undefined): WorldWallet => ({ balance: n(r?.balance), earned: n(r?.earned), buildSpent: n(r?.build_spent), destroySpent: n(r?.destroy_spent), built: n(r?.built), destroyed: n(r?.destroyed) });
/** an undo is a removal for everybody who watches the map */
// D226: a block put back keeps the id it always had (its age counts, D151); the action that put it back names it after the colon
const RESTORED_SQL = "CASE WHEN a.kind = 'build' AND a.rule = 'restore' THEN CAST(substr(a.request_id, instr(a.request_id, ':') + 1) AS INTEGER) END AS restored";
const changeOf = (r: Record<string, unknown>): WorldChangeTuple => [n(r.id), r.kind === "build" ? "build" : "destroy", n(r.x), n(r.y), n(r.z), String(r.type), n(r.rot), r.kind === "build" ? n(r.restored ?? r.id) : n(r.block_id)];

/** the codes the trigger raises, and their HTTP status */
const RULE_STATUS: Record<string, 403 | 409 | 422 | 429> = {
  GUEST_BUILD_LIMIT: 403,
  GUEST_FOREIGN_DESTROY: 403,
  WORLD_OWNER_INACTIVE: 409,
  WORLD_READ_ONLY: 403,
  WORLD_DESTROY_OFF: 403,
  WORLD_BLOCKED: 403,
  WORLD_RATE_LIMITED: 429,
  NOT_ENOUGH_POINTS: 409,
  CELL_OCCUPIED: 409,
  FIRST_BLOCK_AT_CENTRE: 422,
  NO_ADJACENT_LAND: 422,
  NO_FOUNDATION: 422,
  NO_SUPPORT: 422,
  STALE_TARGET: 409,
  FOUNDATION_IN_USE: 409,
  DESTROY_LIMIT: 429,
  UNDO_EXPIRED: 409,
  NOT_ADMIN: 403,
  ROTATION_INVALID: 422,
  BLOCK_LOCKED: 403,
  NOT_ENOUGH_LETTERS: 409,
  TOO_FAR_FROM_LAND: 422,
  ZONE_RESERVED: 403,
  HOME_PROTECTED: 403,
  HOME_FIXTURE: 403,
  TOWER_SITE: 403,
  PLOT_TAKEN: 409,
  COMMUNITY_BLUEPRINT: 403,
  COMMUNITY_LAND: 403,
  PROTECTED_BLOCK: 403,
  REMOVAL_PAUSED: 403,
  LAND_ON_LAND: 422,
};
const RULE_TEXT: Record<string, string> = {
  WORLD_READ_ONLY: "The world is read-only for now",
  WORLD_DESTROY_OFF: "Destroying is switched off for now",
  WORLD_BLOCKED: "Editing the world is stopped for this account",
  WORLD_RATE_LIMITED: "Too many changes at once. Slow down a little.",
  NOT_ENOUGH_POINTS: "Not enough points",
  CELL_OCCUPIED: "This cell is taken",
  FIRST_BLOCK_AT_CENTRE: "The first block of the world goes to the centre",
  NO_ADJACENT_LAND: "New land must touch existing land on a side",
  NO_FOUNDATION: "There is no land under this cell",
  NO_SUPPORT: "A block must touch another block",
  STALE_TARGET: "This block has changed meanwhile",
  FOUNDATION_IN_USE: "Remove what stands on this land first",
  DESTROY_LIMIT: "You have destroyed enough of other people's blocks for today",
  UNDO_EXPIRED: "It is too late to undo this block",
  NOT_ADMIN: "Only an administrator can do that",
  ROTATION_INVALID: "This block cannot be turned that way",
  BLOCK_LOCKED: "This piece is not open for this account yet",
  NOT_ENOUGH_LETTERS: "Not enough letters in the album for this piece",
  TOO_FAR_FROM_LAND: "A boat or a buoy floats at most 4 cells from land",
  ZONE_RESERVED: "This place belongs to a shared building: build at least one cell away from it",
  HOME_PROTECTED: "This is somebody's protected home plot",
  HOME_FIXTURE: "A home's tree and name plaque are permanent",
  TOWER_SITE: "The typing tower stands here",
  PLOT_TAKEN: "Another home was protected here first",
  COMMUNITY_BLUEPRINT: "This place is kept for the community build: only its own block goes here",
  COMMUNITY_LAND: "The island under the community build stays while it is being built",
  PROTECTED_BLOCK: "Only the person who put this piece here, or the owner of the building it stands on, can remove it",
  REMOVAL_PAUSED: "Authors put their buildings back after you, so you cannot remove other people's blocks for now",
  LAND_ON_LAND: "Land goes at the shore; hills open after a few dozen blocks",
};
/** the trigger's code inside a D1 error message, or null for any other failure */
const ruleCodeOf = (e: unknown): string | null => {
  const text = e instanceof Error ? e.message : String(e);
  return Object.keys(RULE_STATUS).find((code) => text.includes(code)) ?? null;
};
const MAP_RULES: Record<string, string> = {
  ON_FLAT: "Only vehicles stand on a road; furniture and street pieces on a pavement or a floor, a block above one only beside a wall; nothing on a slab or a bridge",
  FLAT_UNDER_BLOCK: "A road, a floor or a slab cannot go under a block",
  NO_WALL: "Wall decor must hang on a wall block behind it",
  HOLDS_DECOR: "Wall decor hangs on this block. Remove the decor first",
  WOULD_FLOAT: "Removing this block would leave blocks hanging in the air",
  NOTHING_ON_TOP: "Nothing can stand on this block",
  TOPLESS_UNDER_BLOCK: "This block cannot go under another block",
  ON_GROUND_ONLY: "This stands only on a block of land",
};
const mapRuleError = (code: string): ApiError => new ApiError(code === "WOULD_FLOAT" || code === "HOLDS_DECOR" ? 409 : 422, code, MAP_RULES[code] ?? code);

/** D144: the four neighbours on a block's level, to see whether wall decor hangs on it (four point reads by the cell index) */
const neighboursRead = (s: Store, x: number, y: number, z: number): D1PreparedStatement =>
  s.prepare("SELECT x, z, type, rot FROM world_blocks WHERE y = ?3 AND ((x = ?1 + 1 AND z = ?2) OR (x = ?1 - 1 AND z = ?2) OR (x = ?1 AND z = ?2 + 1) OR (x = ?1 AND z = ?2 - 1))", x, z, y);
const decorIn = (rows: Array<Record<string, unknown>>, x: number, y: number, z: number): boolean => {
  const at = (a: number, c: number) => rows.find((r) => n(r.x) === a && n(r.z) === c);
  // D154: a cell may hold decor on two walls: every piece is looked at
  const decorRots = (a: number, _b: number, c: number) => rows.filter((r) => n(r.x) === a && n(r.z) === c && isWallDecor(String(r.type))).map((r) => n(r.rot));
  return holdsDecor({ typeAt: (a, _b, c) => (at(a, c) ? String(at(a, c)!.type) : undefined), rotAt: (a, _b, c) => (at(a, c) ? n(at(a, c)!.rot) : undefined), decorRots }, x, y, z);
};

/** D129: the blocks above the ground in the 3×3 chunks around a cell (one round trip of 9 indexed reads), for the floating check */
const FLOAT_READ = 1500;

/**
 * The trigger's cheap refusals, checked before the floating search reads the area, so a removal that would be refused anyway costs a
 * few rows only (the trigger checks them again, atomically).
 */
async function cheapRefusal(s: Store, owner: string, price: number, foreign: boolean, nowMs: number, destroying: boolean): Promise<string | null> {
  const [wallet, blocked, meta, recent] = await s.batch([
    s.prepare("SELECT balance FROM world_wallet WHERE owner_id = ?1", owner),
    s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
    s.prepare("SELECT mode, foreign_destroy_limit FROM world_meta WHERE id = 1"),
    s.prepare("SELECT COUNT(*) AS c FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND created_ms > ?2", owner, nowMs - 86_400_000),
  ]);
  const m = meta!.results[0];
  if (m?.mode === "read_only") return "WORLD_READ_ONLY";
  if (blocked!.results.length) return "WORLD_BLOCKED";
  if (price > 0 && n(wallet!.results[0]?.balance) < price) return "NOT_ENOUGH_POINTS";
  if (destroying && m?.mode === "no_destroy") return "WORLD_DESTROY_OFF";
  if (foreign && n(recent!.results[0]?.c) >= n(m?.foreign_destroy_limit)) return "DESTROY_LIMIT";
  return null;
}

/** why removing the block at (x, y, z) would break the map: decor hanging on it (D144) or blocks left in the air (D129); one round trip */
async function removalRefusal(s: Store, x: number, y: number, z: number): Promise<"HOLDS_DECOR" | "WOULD_FLOAT" | null> {
  if (y < 1) return null;
  const cx = chunkOf(x);
  const cz = chunkOf(z);
  const reads: D1PreparedStatement[] = [];
  // at most FLOAT_READ blocks per chunk: a chunk denser than that is not searched (treated as connected), so the read stays bounded
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) reads.push(s.prepare("SELECT x, y, z FROM world_blocks WHERE cx = ?1 AND cz = ?2 AND y >= 1 LIMIT ?3", cx + dx, cz + dz, FLOAT_READ + 1));
  const cells = new Set<string>();
  const dense = new Set<string>();
  const [around, ...results] = await s.batch([neighboursRead(s, x, y, z), ...reads]);
  if (decorIn(around!.results, x, y, z)) return "HOLDS_DECOR";
  // D154: a cell holding two pieces of decor stays taken when one goes
  let here = 0;
  results.forEach((r, i) => {
    if (r.results.length > FLOAT_READ) dense.add(`${cx + Math.floor(i / 3) - 1}:${cz + (i % 3) - 1}`);
    for (const b of r.results) {
      cells.add(cellKey(n(b.x), n(b.y), n(b.z)));
      if (n(b.x) === x && n(b.y) === y && n(b.z) === z) here++;
    }
  });
  if (here > 1) return null;
  const inside = (a: number, c: number): boolean => Math.abs(chunkOf(a) - cx) <= 1 && Math.abs(chunkOf(c) - cz) <= 1 && !dense.has(`${chunkOf(a)}:${chunkOf(c)}`);
  return wouldFloat({ has: (a, b, c) => cells.has(cellKey(a, b, c)) }, x, y, z, inside) ? "WOULD_FLOAT" : null;
}

/** an undo (D127) or a free removal of one's fresh block (D148): the build is taken back and its price returned; the trigger checks the time */
const undoInsert = (s: Store, owner: string, requestId: string, target: Record<string, unknown> | null, price: number, actionId: number, now: Date, rule: unknown): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, block_created_at, foreign_destroy, created_at, created_ms, rule)
     VALUES (?1, ?2, 'undo', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?1, ?12, 0, ?13, ?14, ?15)`,
    owner,
    requestId,
    n(target?.x),
    n(target?.y),
    n(target?.z),
    chunkOf(n(target?.x)),
    chunkOf(n(target?.z)),
    String(target?.type ?? ""),
    n(target?.rot),
    price,
    actionId,
    target?.created_at ?? null,
    now.toISOString(),
    now.getTime(),
    // D151: an undo keeps the rule of its build (an admin build gives no points back)
    rule === "admin" ? "admin" : null,
  );
/** the refusals of an undo that need the map: read before the insert, so a refused one costs a few rows only */
async function undoCheck(s: Store, owner: string, target: Record<string, unknown> | null, now: Date): Promise<void> {
  if (!target || n(target.y) < 1) return;
  const cheap = await cheapRefusal(s, owner, 0, false, now.getTime(), false);
  if (cheap) throw ruleError(cheap);
  const broken = await removalRefusal(s, n(target.x), n(target.y), n(target.z));
  if (broken) throw mapRuleError(broken);
}

/**
 * D191: a rare piece's letters leave the album in the build's own batch, after the action insert. A letter the album no longer has is
 * written as -1 and an overdraft goes below zero: either breaks `CHECK (count >= 0)` and the whole build is rolled back. What was paid is
 * kept for an undo. `paid` is "lang:letter" -> count (letterPayment).
 */
const letterDebit = (s: Store, owner: string, requestId: string, paid: Record<string, number>, nowMs: number): D1PreparedStatement[] => {
  const json = JSON.stringify(paid);
  return [
    s.prepare(
      `INSERT INTO world_letter_album(owner_id, lang, letter, count)
       SELECT ?1, substr(j.key, 1, 2), substr(j.key, 4), -1 FROM json_each(?2) j
       WHERE NOT EXISTS (SELECT 1 FROM world_letter_album a WHERE a.owner_id = ?1 AND a.lang = substr(j.key, 1, 2) AND a.letter = substr(j.key, 4))`,
      owner, json,
    ),
    s.prepare(
      `UPDATE world_letter_album SET count = count - (SELECT j.value FROM json_each(?2) j WHERE j.key = world_letter_album.lang || ':' || world_letter_album.letter)
       WHERE owner_id = ?1 AND lang || ':' || letter IN (SELECT key FROM json_each(?2))`,
      owner, json,
    ),
    s.prepare("INSERT INTO world_letter_spends(action_id, owner_id, paid_json, created_ms) SELECT id, owner_id, ?3, ?4 FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId, json, nowMs),
  ];
};
/** D191: an undo of a rare piece's build gives its letters back to whoever paid them (nothing for any other build) */
const letterRefund = (s: Store, actionId: number): D1PreparedStatement[] => [
  s.prepare(
    `UPDATE world_letter_album SET count = count + (SELECT j.value FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.action_id = ?1 AND j.key = world_letter_album.lang || ':' || world_letter_album.letter)
     WHERE owner_id = (SELECT owner_id FROM world_letter_spends WHERE action_id = ?1)
       AND lang || ':' || letter IN (SELECT j.key FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.action_id = ?1)`,
    actionId,
  ),
  s.prepare("DELETE FROM world_letter_spends WHERE action_id = ?1", actionId),
];
/** the album's own CHECK (count >= 0) broken by a debit; any other constraint failure stays an error */
const isOverdraft = (e: unknown): boolean => /CHECK constraint failed: count >= 0/i.test(e instanceof Error ? e.message : String(e));

/** D151: the blocks next to a change (below it and on its four sides) as the person acting sees them */
const neighbourOf = (r: Record<string, unknown> | undefined, owner: string): Neighbour | undefined => (r ? { id: n(r.id), mine: r.creator_id != null && String(r.creator_id) === owner } : undefined);
const adminOnly = (): ApiError => new ApiError(403, "NOT_ADMIN", RULE_TEXT.NOT_ADMIN!);

const ruleError = (code: string, details?: unknown): ApiError => new ApiError(RULE_STATUS[code] ?? 409, code, RULE_TEXT[code] ?? code, details);

async function smallBody<T>(c: Context<AppEnv>, schema: ZodType<T>, max = MAX_BODY_BYTES): Promise<T> {
  if (Number(c.req.header("Content-Length") ?? 0) > max) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  const text = await c.req.text();
  if (text.length > max) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "The request body is not valid JSON");
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid");
  return r.data;
}

/** the owner reads of a world route, plus the shared ones; the wallet (and with `progress` the learned letters) of nobody is empty */
async function readWorld(c: Context<AppEnv>, shared: D1PreparedStatement[], progress = false): Promise<{ owner: string | null; shared: Array<D1Result<Record<string, unknown>>>; wallet: WorldWallet; progress: UnlockProgress }> {
  const s = c.get("store");
  const { owner, results } = await readBatch(c, (o) => [...shared, s.prepare(WALLET_SQL, o), ...(progress ? [s.prepare(PROGRESS_SQL, o)] : [])]);
  if (owner) return { owner, shared: results.slice(0, shared.length), wallet: walletOf(results[shared.length]!.results[0]), progress: progressOf(progress ? results[shared.length + 1]!.results : undefined) };
  return { owner: null, shared: shared.length ? await s.batch(shared) : [], wallet: walletOf(undefined), progress: progressOf(undefined) };
}

export function worldRoutes(app: Hono<AppEnv>, deps: Deps): void {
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
           ) END AS album_hint, ${MATURE_SQL("?1", "?2")} AS mature`,
      account.id,
      matureBefore(deps.now().getTime()),
    ), s.prepare("SELECT 1 AS admin FROM user_roles WHERE user_id = ?1 AND role = 'admin'", account.id));
    if (account && coast) shared.push(s.prepare(
      // its newest hand build that still stands: a monument's blocks signed with the account are not its home (by the partial index of 0034)
      "SELECT b.x, b.z FROM world_blocks b JOIN world_actions a ON a.id = b.id WHERE b.creator_id = ?1 AND a.kind = 'build' AND a.community = 0 ORDER BY b.id DESC LIMIT 1",
      account.id,
    ));
    if (coast) shared.push(s.prepare("SELECT cx, cz, land FROM world_chunks WHERE land > 0 LIMIT ?1", WORLD_LIMITS.landChunks));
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

  // the blocks of the chunks in view: one consistent snapshot (one batch), every chunk complete up to `revision`
  app.get("/api/v1/world/chunks", async (c) => {
    const raw = (c.req.query("keys") ?? "").split(",").filter(Boolean);
    if (raw.length === 0 || raw.length > WORLD_LIMITS.chunksPerRequest) throw new ApiError(400, "VALIDATION_ERROR", "Ask for 1 to 64 chunks");
    // whole chunks are the dearest read of the world: limited per network (a page asks only when the view moves to new chunks)
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldChunksPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const limit = Math.ceil(WORLD.maxXZ / WORLD.chunk) + 1;
    const keys = [...new Set(raw)].map((k) => {
      const m = /^(-?\d{1,6}):(-?\d{1,6})$/.exec(k);
      const cx = Number(m?.[1]);
      const cz = Number(m?.[2]);
      if (!m || Math.abs(cx) > limit || Math.abs(cz) > limit) throw new ApiError(400, "VALIDATION_ERROR", "A chunk key is invalid");
      return [cx, cz] as const;
    });
    const s = c.get("store");
    const json = JSON.stringify(keys);
    // D151: the signed-in person learns which of these blocks are theirs (prices depend on it); nobody learns anybody else's. The session
    // and the blocks are read side by side (one round trip less); the creator is compared here and never leaves the Worker
    const [owner, [meta, blocks]] = await Promise.all([
      readOwner(c),
      s.batch([
        s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
        s.prepare("SELECT b.id, b.x, b.y, b.z, b.cx, b.cz, b.type, b.rot, b.creator_id FROM json_each(?1) k JOIN world_blocks b ON b.cx = json_extract(k.value, '$[0]') AND b.cz = json_extract(k.value, '$[1]')", json),
      ]),
    ]);
    const revision = n(meta!.results[0]?.revision);
    const byChunk = new Map<string, PlacedBlock[]>(keys.map(([cx, cz]) => [`${cx}:${cz}`, []]));
    const mine: number[] = [];
    for (const r of blocks!.results) {
      byChunk.get(`${n(r.cx)}:${n(r.cz)}`)?.push({ id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), type: String(r.type), rot: n(r.rot) });
      if (owner && String(r.creator_id) === owner) mine.push(n(r.id));
    }
    const out: WorldChunks = { revision, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision, ...packChunk(cx, cz, byChunk.get(`${cx}:${cz}`)!) })) };
    if (owner) out.mine = mine;
    return c.json(out);
  });

  // ---------- tiles: the cacheable way to read the map (2026-12-07, typeworld-performance-plan.md Phase 2) ----------

  /** the chunk keys of a tile, as the JSON the joins below read */
  const tileChunks = (tx: number, tz: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < WORLD_TILE_CHUNKS; i++) for (let j = 0; j < WORLD_TILE_CHUNKS; j++) out.push([tx * WORLD_TILE_CHUNKS + i, tz * WORLD_TILE_CHUNKS + j]);
    return out;
  };
  const tileLimit = Math.ceil((WORLD.maxXZ / WORLD.chunk + 1) / WORLD_TILE_CHUNKS) + 1;
  const tileOf = (k: string): readonly [number, number] => {
    const m = /^(-?\d{1,6}):(-?\d{1,6})$/.exec(k);
    const tx = Number(m?.[1]);
    const tz = Number(m?.[2]);
    if (!m || Math.abs(tx) > tileLimit || Math.abs(tz) > tileLimit) throw new ApiError(400, "VALIDATION_ERROR", "A tile key is invalid");
    return [tx, tz] as const;
  };
  /** a tile's key from its chunks' rows: the last action in it and its block count (a hand restore changes the count) */
  const tileKey = (rev: unknown, blocks: unknown): string => `${WORLD_TILE_EPOCH}.${n(rev)}.${n(blocks)}`;

  // the keys of the asked tiles (never cached: it is what tells a page which cached tiles are still current) and the person's own blocks
  app.get("/api/v1/world/tiles", async (c) => {
    const raw = [...new Set((c.req.query("tiles") ?? "").split(",").filter(Boolean))];
    if (raw.length === 0 || raw.length > WORLD_LIMITS.tilesPerIndex) throw new ApiError(400, "VALIDATION_ERROR", `Ask for 1 to ${WORLD_LIMITS.tilesPerIndex} tiles`);
    const tiles = raw.map(tileOf);
    const chunks = tiles.flatMap(([tx, tz]) => tileChunks(tx, tz));
    const s = c.get("store");
    const txs = tiles.map(([tx]) => tx);
    const tzs = tiles.map(([, tz]) => tz);
    const asked = new Set(tiles.map(([tx, tz]) => `${tx}:${tz}`));
    // D151: the signed-in person learns which blocks of these tiles are theirs (prices depend on it); nobody learns anybody else's. Read by
    // the creator index (their own blocks only) within the bounds of the asked tiles, side by side with the keys
    const mineRead = readOwner(c).then((owner) =>
      owner
        ? s.batch([
            s.prepare(
              "SELECT id, cx, cz FROM world_blocks WHERE creator_id = ?1 AND cx BETWEEN ?2 AND ?3 AND cz BETWEEN ?4 AND ?5",
              owner,
              Math.min(...txs) * WORLD_TILE_CHUNKS,
              Math.max(...txs) * WORLD_TILE_CHUNKS + WORLD_TILE_CHUNKS - 1,
              Math.min(...tzs) * WORLD_TILE_CHUNKS,
              Math.max(...tzs) * WORLD_TILE_CHUNKS + WORLD_TILE_CHUNKS - 1,
            ),
          ])
        : null,
    );
    const [mineRows, [meta, rows]] = await Promise.all([
      mineRead,
      s.batch([
        s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
        s.prepare("SELECT c.cx, c.cz, c.revision, c.blocks FROM json_each(?1) k JOIN world_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')", JSON.stringify(chunks)),
      ]),
    ]);
    const byTile = new Map<string, { tx: number; tz: number; rev: number; blocks: number }>();
    for (const r of rows!.results) {
      const tx = Math.floor(n(r.cx) / WORLD_TILE_CHUNKS);
      const tz = Math.floor(n(r.cz) / WORLD_TILE_CHUNKS);
      const t = byTile.get(`${tx}:${tz}`) ?? { tx, tz, rev: Number.MIN_SAFE_INTEGER, blocks: 0 };
      t.rev = Math.max(t.rev, n(r.revision));
      t.blocks += n(r.blocks);
      byTile.set(`${tx}:${tz}`, t);
    }
    const out: WorldTileIndex = { revision: n(meta!.results[0]?.revision), tiles: [...byTile.values()].map((t) => [t.tx, t.tz, tileKey(t.rev, t.blocks)]) };
    if (mineRows) out.mine = mineRows[0]!.results.filter((r) => asked.has(`${Math.floor(n(r.cx) / WORLD_TILE_CHUNKS)}:${Math.floor(n(r.cz) / WORLD_TILE_CHUNKS)}`)).map((r) => n(r.id));
    return c.json(out);
  });

  /**
   * one tile under its key: the same answer for everybody and never different under that key, so the browser and the edge keep it (no
   * database read for a tile already seen). An old key is sent on to the tile's current key.
   */
  app.get("/api/v1/world/tile/:tx/:tz/:key", async (c) => {
    const [tx, tz] = tileOf(`${c.req.param("tx")}:${c.req.param("tz")}`);
    const key = c.req.param("key");
    if (!/^\d{1,4}\.-?\d{1,16}\.-?\d{1,9}$/.test(key)) throw new ApiError(400, "VALIDATION_ERROR", "A tile key is invalid");
    const cache = deps.tileCache ?? cloudflareTileCache;
    const url = new URL(c.req.url);
    const cacheKey = `https://world-tiles.typeguru.invalid${url.pathname}`;
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    // a tile not seen in this data centre: whole chunks are the dearest read of the world, limited per network
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldTilesPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const s = c.get("store");
    const json = JSON.stringify(tileChunks(tx, tz));
    const [meta, keyRow, blocks] = await s.batch([
      s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
      s.prepare("SELECT MAX(c.revision) AS rev, SUM(c.blocks) AS blocks, COUNT(*) AS n FROM json_each(?1) k JOIN world_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')", json),
      s.prepare("SELECT b.id, b.x, b.y, b.z, b.cx, b.cz, b.type, b.rot FROM json_each(?1) k JOIN world_blocks b ON b.cx = json_extract(k.value, '$[0]') AND b.cz = json_extract(k.value, '$[1]')", json),
    ]);
    const k = keyRow!.results[0];
    const current = n(k?.n) > 0 ? tileKey(k!.rev, k!.blocks) : null;
    if (current === null) throw new ApiError(404, "NOT_FOUND", "This tile is empty");
    // the tile changed since the page read its key: the current one (that answer is cached under its own address)
    if (current !== key) return c.redirect(`/api/v1/world/tile/${tx}/${tz}/${current}`, 307);
    const revision = n(meta!.results[0]?.revision);
    const byChunk = new Map<string, PlacedBlock[]>(tileChunks(tx, tz).map(([cx, cz]) => [`${cx}:${cz}`, []]));
    for (const r of blocks!.results) byChunk.get(`${n(r.cx)}:${n(r.cz)}`)?.push({ id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), type: String(r.type), rot: n(r.rot) });
    const out: WorldTile = { tx, tz, key, revision, chunks: tileChunks(tx, tz).map(([cx, cz]) => ({ cx, cz, revision, ...packChunk(cx, cz, byChunk.get(`${cx}:${cz}`)!) })) };
    const res = new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${WORLD_TILE_MAX_AGE}, immutable` } });
    const put = cache.put(cacheKey, res.clone());
    try {
      c.executionCtx.waitUntil(put);
    } catch {
      await put;
    }
    return res;
  });

  // where people built last (the page's "Last build" button): a place only, the same for everybody, kept about a minute
  app.get("/api/v1/world/last-build", async (c) => {
    const cache = deps.tileCache ?? cloudflareTileCache;
    const cacheKey = "https://world-last.typeguru.invalid/last-build";
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    const row = await c.get("store").prepare(LAST_BUILD_SQL).first<Record<string, unknown>>();
    const out: WorldLastBuild = row ? { x: n(row.x), z: n(row.z) } : null;
    const res = new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${LAST_BUILD.maxAge}` } });
    const put = cache.put(cacheKey, res.clone());
    try {
      c.executionCtx.waitUntil(put);
    } catch {
      await put;
    }
    return res;
  });

  // who built a block and when: the public display name (as in the leaderboard) and the time; nothing else about the account
  app.get("/api/v1/world/block/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id === 0) throw new ApiError(400, "VALIDATION_ERROR", "A block id is needed");
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldInfoPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    // D151: a block an administrator built in admin mode is signed "admin" (the build action of the block has the same id)
    // the block and the session side by side (one round trip less)
    const [row, owner] = await Promise.all([
      c.get("store").prepare('SELECT b.id, b.y, b.type, b.created_at, b.creator_id, u.name, o.kind, l.seed, a.rule, a.community, a.id AS action_id FROM world_blocks b LEFT JOIN "user" u ON u.id = b.creator_id LEFT JOIN owners o ON o.id = b.creator_id AND u.id IS NULL LEFT JOIN leaderboard l ON l.user_id = o.id LEFT JOIN world_actions a ON a.id = b.id WHERE b.id = ?1', id).first<Record<string, unknown>>(),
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

  // what happened after `since`: a primary-key range of the action log (nothing read when nothing changed), with the figures and the wallet
  app.get("/api/v1/world/changes", async (c) => {
    const since = Number(c.req.query("since"));
    if (!Number.isSafeInteger(since) || since < 0) throw new ApiError(400, "VALIDATION_ERROR", "since must be a revision");
    const s = c.get("store");
    const { owner, shared, wallet } = await readWorld(c, [
      s.prepare(META_SQL),
      // the builder's public display name rides with a hand build (a primary-key read per build), for the page's short activity highlight
      s.prepare(
        `SELECT a.id, a.kind, a.x, a.y, a.z, a.type, a.rot, a.block_id, a.owner_id, a.community, a.rule, u.name, ${RESTORED_SQL} FROM world_actions a
         LEFT JOIN "user" u ON a.kind = 'build' AND a.community = 0 AND u.id = a.owner_id
           AND NOT EXISTS (SELECT 1 FROM leaderboard l WHERE l.user_id = u.id AND l.hidden = 1)
         WHERE a.id > ?1 ORDER BY a.id LIMIT ?2`,
        since,
        WORLD_LIMITS.changesPerPoll + 1,
      ),
    ]);
    const rows = shared[1]!.results;
    const more = rows.length > WORLD_LIMITS.changesPerPoll;
    const kept = rows.slice(0, WORLD_LIMITS.changesPerPoll);
    const changes = kept.map(changeOf);
    const meta = shared[0]!.results[0];
    const out: WorldChanges = { revision: more ? changes[changes.length - 1]![0] : Math.max(since, n(meta?.revision)), changes, more, figures: figuresOf(meta), wallet };
    const who = kept
      .filter((r) => r.kind === "build" && n(r.community) === 0 && r.owner_id != null && String(r.owner_id) !== owner)
      .map((r): [number, string | null] => [n(r.id), r.rule === "admin" || r.name == null ? null : String(r.name)]);
    if (who.length > 0) out.who = who;
    return c.json(out);
  });

  /**
   * the session owner of a paid change; permanent home writes require an account. D152: its request limit is counted while the route reads (one round trip
   * less for every change): `act` waits for it before anything is written. The promise never rejects (it resolves to the refusal), so a
   * route that ends before `act` leaves no unhandled rejection.
   */
  const gates = new WeakMap<Request, Promise<ApiError | null>>();
  const actor = async (c: Context<AppEnv>, allowGuest = false): Promise<string> => {
    const account = await accountOf(c);
    const owner = account?.id ?? (allowGuest ? await liveGuest(c) : null);
    if (!owner) throw new ApiError(401, "SIGN_IN_REQUIRED", "Finish a typing lesson to earn building points, or log in");
    const s = c.get("store");
    const ip = c.req.header("CF-Connecting-IP");
    const now = deps.now().getTime();
    const secret = c.env.BETTER_AUTH_SECRET;
    const allowed = !account && ip
      ? hit(s, LIMITS.worldGuestPerIp, ip, now, secret).then((ok) => ok && hit(s, LIMITS.worldPerAccount, owner, now, secret))
      : hit(s, LIMITS.worldPerAccount, owner, now, secret);
    const gate = allowed.then(
      (ok) => (ok ? null : ruleError("WORLD_RATE_LIMITED")),
      (e: unknown) => (e instanceof ApiError ? e : new ApiError(500, "INTERNAL_ERROR", "The request limit could not be checked")),
    );
    gates.set(c.req.raw, gate);
    // the counter is written even when the route answers before waiting for it
    try {
      c.executionCtx.waitUntil(gate);
    } catch {
      /* no execution context (tests) */
    }
    return owner;
  };
  /** D152: a change refused before `act` (a wrong block, a bad shape) still answers the request limit first when it is reached */
  const limited = async (c: Context<AppEnv>, route: () => Promise<Response>): Promise<Response> => {
    try {
      return await route();
    } catch (e) {
      const over = await (gates.get(c.req.raw) ?? Promise.resolve(null));
      throw over ?? e;
    }
  };
  /** the account's request limit, awaited before a write of a route that has no `act` (home start, plant and settings) */
  const gate = async (c: Context<AppEnv>): Promise<void> => {
    const over = await (gates.get(c.req.raw) ?? Promise.resolve(null));
    if (over) throw over;
  };
  // TG_013 stage 4: protected home plots
  homeRoutes(app, deps, { actor, limited, smallBody, ruleError, gate });
  // TG_014: the letter album
  letterRoutes(app, deps, ruleError);
  // D196: name board texts
  signRoutes(app, deps, (c, schema) => smallBody(c, schema));
  // TG_013 stage 11: the typing tower
  towerRoutes(app, deps, ruleError);
  recapRoutes(app, deps, ruleError);
  // D211: community ideas
  communityIdeaRoutes(app, deps, smallBody);

  /**
   * One paid change: the guard, an earlier record of the same request id, the target; then ONE insert (the trigger checks and applies it)
   * with the wallet and figures read in the same transaction. A refusal changes nothing and costs nothing.
   */
  const act = async (
    c: Context<AppEnv>,
    owner: string,
    requestId: string,
    same: (r: Record<string, unknown>) => boolean | Promise<boolean>,
    insert: () => D1PreparedStatement,
    check: () => void | Promise<void> = () => {},
    // D191: writes that belong to the change (letters paid or given back), in the same transaction right after the insert
    extra: () => D1PreparedStatement[] = () => [],
    // D226: the insert may carry a limit of its own and then add nothing; what to answer in that case
    over: () => Promise<unknown> = async () => new Error("the change was not written"),
  ): Promise<WorldActionResult> => {
    const s = c.get("store");
    const stored = async (): Promise<WorldActionResult | null> => {
      const [guard, prior, wallet, meta] = await s.batch([s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner), s.prepare("SELECT id, kind, x, y, z, type, rot, block_id FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId), s.prepare(WALLET_SQL, owner), s.prepare(META_SQL)]);
      // an account that is being deleted takes no more writes
      if (guard!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
      const row = prior!.results[0];
      if (!row) return null;
      if (!(await same(row))) throw new ApiError(409, "REQUEST_REUSED", "This request id was used for another change");
      return { replayed: true, change: changeOf(row), wallet: walletOf(wallet!.results[0]), figures: figuresOf(meta!.results[0]) };
    };
    // D152: the request limit, the stored outcome of this request id and the route's own reads of the map run side by side (one round
    // trip instead of three). A retry of a change that went through is answered with its stored outcome even if the price changed since
    // (the check's refusal is then ignored); a new change must pass the check
    const [limited, earlier, refused] = await Promise.all([
      gates.get(c.req.raw) ?? Promise.resolve(null),
      stored(),
      (async () => {
        await check();
      })().then(
        () => null,
        (e: unknown) => e,
      ),
    ]);
    if (limited) throw limited;
    if (earlier) return earlier;
    if (refused) throw refused;
    let results: Array<D1Result<Record<string, unknown>>>;
    const extras = extra();
    try {
      results = await s.batch([insert(), ...extras, s.prepare("SELECT id, kind, x, y, z, type, rot, block_id FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId), s.prepare(WALLET_SQL, owner), s.prepare(META_SQL)]);
    } catch (e) {
      const code = ruleCodeOf(e);
      // a parallel copy of this very request may have committed first (the trigger runs before the UNIQUE check): its stored outcome
      if (code) {
        const parallel = await stored();
        if (parallel) return parallel;
      }
      if (code === "DESTROY_LIMIT") {
        const oldest = await s.prepare("SELECT created_ms FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND created_ms > ?2 ORDER BY created_ms LIMIT 1", owner, deps.now().getTime() - 86_400_000).first<{ created_ms: number }>();
        throw ruleError(code, { retryAt: oldest ? new Date(oldest.created_ms + 86_400_000).toISOString() : null });
      }
      if (code === "NOT_ENOUGH_POINTS") {
        const w = await s.prepare(WALLET_SQL, owner).first<Record<string, unknown>>();
        throw ruleError(code, { balance: n(w?.balance) });
      }
      if (code) throw ruleError(code);
      // the same request id committed by a parallel call (UNIQUE owner + request): its stored outcome
      const again = await stored();
      if (again) return again;
      // D191: the album no longer held the letters (spent by a parallel build)
      if (extras.length && isOverdraft(e)) throw ruleError("NOT_ENOUGH_LETTERS");
      throw e;
    }
    const [action, wallet, meta] = results.slice(-3);
    if (!action!.results.length) throw await over();
    return { replayed: false, change: changeOf(action!.results[0]!), wallet: walletOf(wallet!.results[0]), figures: figuresOf(meta!.results[0]) };
  };

  app.post("/api/v1/world/build", (c) =>
    limited(c, async () => {
    const body = await smallBody(c, WorldBuildRequestSchema);
    const owner = await actor(c, true);
    const shape = buildShapeError(body.type, body.x, body.y, body.z, body.rot);
    if (shape) throw new ApiError(422, shape, shape === "BLOCK_TYPE_INVALID" ? "Unknown block type" : shape === "TERRAIN_ONLY_AT_GROUND" ? "Only land can be placed at sea level" : shape === "BRIDGE_AT_SEA_LEVEL" ? "A bridge is built at sea level" : shape === "ON_WATER_ONLY" ? "Boats and buoys go on the water next to land" : "This block cannot go there");
    const type = blockType(body.type)!;
    const s = c.get("store");
    // D151: admin mode builds without points and may start land anywhere; the role is checked here and again by the trigger
    const admin = body.admin === true;
    if (admin && !(await isAdmin(s, owner))) throw adminOnly();
    // D151: twice the price on top of somebody else's block (or decor on their wall); known after the read of the cells around
    let price = buildPrice(type);
    const now = deps.now();
    // D191: the letters a rare piece takes from the album (worked out from the album read in the check; none in admin mode)
    let paid: Record<string, number> | null = null;
    // D211: the blueprints being built are read beside the other reads of the change (an administrator in admin mode builds anywhere)
    const sharedRead = sharedWorld(s);
    sharedRead.catch(() => undefined);
    const ideasRead = sharedRead.then((w) => w.ideas.filter((i) => i.active));
    // ... and a block of the blueprint is never "on top of somebody else's building": everybody builds it together at the plain price
    let toBlueprint = false;
    // D226: a block added to a building whose author left costs the plain price; the page may still have named the double one
    let named = 0;
    const result = await act(
      c,
      owner,
      body.requestId,
      async (r) => r.kind === "build" && n(r.x) === body.x && n(r.y) === body.y && n(r.z) === body.z && r.type === body.type && (n(r.rot) === body.rot || (!admin && communityRot((await sharedRead).ideas, body.x, body.y, body.z, body.type) === n(r.rot))),
      () =>
        s.prepare(
          "INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms, rule, slot) VALUES (?1, ?2, 'build', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
          owner,
          body.requestId,
          body.x,
          body.y,
          body.z,
          chunkOf(body.x),
          chunkOf(body.z),
          body.type,
          body.rot,
          price,
          now.toISOString(),
          now.getTime(),
          admin ? "admin" : null,
          // D154: wall decor takes the place of its wall in the cell (the trigger lets decor on another wall share it)
          slotOf(body.type, body.rot),
        ),
      async () => {
        const ideas = await ideasRead;
        // D237: the one rule of the shared buildings (core sharedBuildings.ts), the page's too; the trigger knows a part of it only
        const why = admin ? null : sharedRule((await sharedRead).buildings, { kind: "build", x: body.x, y: body.y, z: body.z, type: body.type });
        if (why) throw ruleError(why.code, why.code === "COMMUNITY_BLUEPRINT" ? { type: why.wanted, x: body.x, y: body.y, z: body.z } : undefined);
        // (a wrong turn is no reason to refuse: the blueprint's turn is set)
        const rot = admin ? null : communityRot(ideas, body.x, body.y, body.z, body.type);
        if (rot !== null) body.rot = rot;
        toBlueprint = ideasAt(ideas, body.x, body.z).length > 0;
        // D226: a newcomer's land on top of land is nearly always a bump left by mistake
        if (!admin && !toBlueprint && type.terrain && body.y >= 1 && isLandBump(body.type, body.y, n((await s.prepare("SELECT built FROM world_wallet WHERE owner_id = ?1", owner).first<Record<string, unknown>>())?.built))) throw ruleError("LAND_ON_LAND");
        // D167: a special piece needs its group of letters (an administrator builds anything); the progress only grows, so a check before
        // the insert is enough
        // a boat or a buoy floats at most SEA_PIECE_REACH cells from land (a bridge counts as land, another boat or buoy does not)
        if (isFloating(body.type) && !admin) {
          const ids = floatingTypeIds();
          const land = await s
            .prepare(
              `SELECT 1 FROM world_blocks WHERE y = 0 AND x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4 AND type NOT IN (SELECT value FROM json_each(?5)) LIMIT 1`,
              body.x - SEA_PIECE_REACH,
              body.x + SEA_PIECE_REACH,
              body.z - SEA_PIECE_REACH,
              body.z + SEA_PIECE_REACH,
              JSON.stringify(ids),
            )
            .first();
          if (!land) throw ruleError("TOO_FAR_FROM_LAND");
        }
        if (type.letters && !admin) {
          // D191: an account's album pays (a guest has none); the build's batch takes them again, atomically
          const rows = (await accountOf(c))
            ? (await s.prepare("SELECT lang, letter, count FROM world_letter_album WHERE owner_id = ?1 AND count > 0", owner).all<Record<string, unknown>>()).results
            : [];
          const album: Record<string, number> = {};
          for (const r of rows) album[`${String(r.lang)}:${String(r.letter)}`] = n(r.count);
          paid = letterPayment(album, type.letters);
          if (!paid) {
            const have = Object.values(album);
            throw ruleError("NOT_ENOUGH_LETTERS", { need: type.letters, have: { total: have.reduce((a, b) => a + b, 0), kinds: have.length } });
          }
        }
        if (isSpecial(type) && !type.letters && !admin) {
          const progress = progressOf((await s.prepare(PROGRESS_SQL, owner).all<Record<string, unknown>>()).results);
          if (!isUnlocked(type, progress))
            throw ruleError("BLOCK_LOCKED", {
              ...(type.achievement ? { achievement: type.achievement, need: ACHIEVEMENTS[type.achievement].need } : { group: type.unlock, need: unlockNeed(type.unlock!) }),
              progress,
            });
        }
        // D129: nothing on a thin block, no thin block under a block
        if (body.y >= 1) {
          // D143: wall decor also reads the wall behind it, in the same round trip
          const [dx, dz] = wallBehind(body.rot);
          const decor = isWallDecor(body.type);
          const [around, sides, wall] = await s.batch([
            s.prepare("SELECT y, type, id, creator_id FROM world_blocks WHERE x = ?1 AND z = ?2 AND y IN (?3, ?4)", body.x, body.z, body.y - 1, body.y + 1),
            // D206: the four cells beside it and beside the cell above, for a block hanging on a wall over a floor tile
            s.prepare(
              "SELECT x, y, z, type FROM world_blocks WHERE y IN (?3, ?3 + 1) AND ((x = ?1 - 1 AND z = ?2) OR (x = ?1 + 1 AND z = ?2) OR (x = ?1 AND z = ?2 - 1) OR (x = ?1 AND z = ?2 + 1))",
              body.x,
              body.z,
              body.y,
            ),
            ...(decor ? [s.prepare("SELECT type, id, creator_id FROM world_blocks WHERE x = ?1 AND z = ?2 AND y = ?3", body.x + dx, body.z + dz, body.y)] : []),
          ]);
          const typeAt = (a: number, b: number, cz: number) =>
            (a === body.x && cz === body.z
              ? around!.results.find((r) => n(r.y) === b)?.type
              : sides!.results.find((r) => n(r.x) === a && n(r.y) === b && n(r.z) === cz)?.type) as string | undefined;
          const flat = flatError({ typeAt }, body.type, body.x, body.y, body.z);
          if (flat) throw mapRuleError(flat);
          // the wall rule is checked here, like the thin-block rules; the trigger keeps the rest
          const behind = wall?.results[0]?.type;
          const hang = decor ? wallError({ has: () => false, typeAt: () => (behind === undefined ? undefined : String(behind)) }, body.type, body.x, body.y, body.z, body.rot) : null;
          if (hang) throw mapRuleError(hang);
          const at: NeighbourAt = (a, b, cz) =>
            a === body.x && cz === body.z ? neighbourOf(around!.results.find((r) => n(r.y) === b), owner) : decor && a === body.x + dx && cz === body.z + dz && b === body.y ? neighbourOf(wall!.results[0], owner) : undefined;
          price = toBlueprint ? buildPrice(type) : buildPrice(type) * buildFactor(body.type, body.x, body.y, body.z, body.rot, at);
          if (!admin && price > buildPrice(type)) {
            const on = decor ? wall!.results[0] : around!.results.find((r) => n(r.y) === body.y - 1);
            if (await isOpenAuthor(s, on?.creator_id == null ? null : String(on.creator_id), now.getTime())) {
              named = price;
              price = buildPrice(type);
            }
          }
        }
        // an admin pays nothing, so the page's price is not compared (the action keeps the plain price for the audit)
        if (admin) price = buildPrice(type);
        else if (price !== body.price && named !== body.price) throw new ApiError(409, "PRICE_CHANGED", "The price has changed", { price, catalogVersion: CATALOG_VERSION });
      },
      () => (paid ? letterDebit(s, owner, body.requestId, paid, now.getTime()) : []),
    );
    // D211: a block inside a blueprint's area moves its progress (counted by the server from the blocks that stand)
    if (!result.replayed) await afterAnswer(c, ideasRead.then((ideas) => bumpIdeas(s, ideas, [{ x: body.x, y: body.y, z: body.z, type: body.type, rot: body.rot, delta: 1 }], now.toISOString())));
    return c.json(result, result.replayed ? 200 : 201);
    }),
  );

  app.post("/api/v1/world/destroy", (c) =>
    limited(c, async () => {
    const body = await smallBody(c, WorldDestroyRequestSchema);
    const owner = await actor(c, true);
    const s = c.get("store");
    const admin = body.admin === true;
    // D237: read beside the block, so the rule costs no wait
    const sharedRead = admin ? null : sharedWorld(s);
    sharedRead?.catch(() => undefined);
    // the block as stored (its type sets the price, its creator decides whether it counts against the daily limit) and, in the same round
    // trip, the blocks below it and on its sides (D151: who built them decides whether a removal restores one's own building)
    const [targetRows, aroundRows, roleRows] = await s.batch([
      s.prepare("SELECT id, x, y, z, type, rot, creator_id, created_at FROM world_blocks WHERE id = ?1", body.blockId),
      s.prepare(
        "SELECT x, y, z, id, type, creator_id FROM world_blocks WHERE (x = ?1 AND z = ?3 AND y = ?2 - 1) OR (y = ?2 AND ((x = ?1 + 1 AND z = ?3) OR (x = ?1 - 1 AND z = ?3) OR (x = ?1 AND z = ?3 + 1) OR (x = ?1 AND z = ?3 - 1)))",
        body.x,
        body.y,
        body.z,
      ),
      ...(admin ? [s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", owner)] : []),
    ]);
    if (admin && !roleRows!.results.length) throw adminOnly();
    const target = targetRows!.results[0] ?? null;
    // D148: a free removal is stored as an undo of the build
    const same = (r: Record<string, unknown>) => (r.kind === "destroy" || r.kind === "undo") && n(r.block_id) === body.blockId;
    if (!target || n(target.x) !== body.x || n(target.y) !== body.y || n(target.z) !== body.z) {
      // a retry of a destroy that already went through finds the block gone: its stored outcome
      const prior = await s.prepare("SELECT 1 AS found FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, body.requestId).first();
      if (!prior) throw ruleError("STALE_TARGET");
    }
    const type = target ? blockType(String(target.type)) : undefined;
    // a stored block of a type this catalog does not know is never priced by the client
    if (target && !type) throw ruleError("STALE_TARGET");
    const creator = target?.creator_id == null ? null : String(target.creator_id);
    const around = aroundRows!.results;
    const at: NeighbourAt = (a, b, cz) => neighbourOf(around.find((r) => n(r.x) === a && n(r.y) === b && n(r.z) === cz), owner);
    // D215: a protected piece (a name board) goes only by its builder's hand, or an administrator's in admin mode; the builder is the stored
    // creator against the session's owner (a guest's pieces move to the account in the merge). Its type never changes under its id.
    // D219: also by the owner of the building it was put on
    if (target && !admin && creator !== owner && isProtectedType(String(target.type))) {
      const under = around.find((r) => n(r.y) === body.y - 1);
      const below = neighbourOf(under, owner);
      if (!mayTakeOffBuilding({ id: n(target.id), y: body.y }, below && { ...below, type: String(under!.type) })) throw ruleError("PROTECTED_BLOCK");
    }
    if (target && creator !== owner && !(await accountOf(c))) throw ruleError("GUEST_FOREIGN_DESTROY");
    const now = deps.now();
    // D148: one's own block of the last minute goes as an undo: free, its build price returned (a mistake costs nothing)
    // (also in admin mode: a fresh block paid with points gets them back; a fresh admin block is undone with its own rule, for nothing)
    if (target && creator === owner) {
      const build = await s.prepare("SELECT price, created_ms, rule FROM world_actions WHERE id = ?1 AND kind = 'build' AND community = 0", body.blockId).first<Record<string, unknown>>();
      if (build && n(build.created_ms) >= now.getTime() - WORLD.freeRemovalMs - WORLD.freeRemovalGraceMs) {
        const result = await act(c, owner, body.requestId, same, () => undoInsert(s, owner, body.requestId, target, n(build.price), body.blockId, now, build.rule), () => undoCheck(s, owner, target, now), () => letterRefund(s, body.blockId));
        if (!result.replayed) await afterAnswer(c, bumpAround(s, [{ x: body.x, y: body.y, z: body.z, type: String(target.type), rot: n(target.rot), delta: -1 }], now.toISOString()));
        return c.json(result, result.replayed ? 200 : 201);
      }
    }
    // one's own block is cheap to take down (D140); somebody else's addition to one's building costs its build price (D151); any other
    // block of somebody else (or of nobody) costs the full rate and counts against the daily limit; an admin pays nothing (D151)
    const kind = target && type ? removalKind({ id: n(target.id), x: body.x, y: body.y, z: body.z, type: type.id, rot: n(target.rot) }, creator === owner, at) : "foreign";
    const rule = admin ? "admin" : kind === "restore" ? "restore" : null;
    const foreign = !admin && kind === "foreign";
    // D226: how many of others' blocks a person may remove a day depends on what the block is part of, and on what the person built
    const right = foreign && target ? await removalRight(s, owner, { x: body.x, y: body.y, z: body.z, author: creator, createdAt: target.created_at }, now.getTime()) : null;
    const price = admin ? (type ? buildPrice(type) : body.price) : type ? (right?.open ? buildPrice(type) : removalPrice(type, kind)) : body.price;
    const dayAgo = now.getTime() - 86_400_000;
    const overLimit = async (): Promise<ApiError> => {
      const oldest = await s.prepare("SELECT created_ms FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND solid = ?2 AND created_ms > ?3 ORDER BY created_ms LIMIT 1", owner, right?.solid ? 1 : 0, dayAgo).first<{ created_ms: number }>();
      return ruleError("DESTROY_LIMIT", { retryAt: oldest ? new Date(oldest.created_ms + 86_400_000).toISOString() : null, limit: right?.cap ?? 0, solid: right?.solid === true });
    };
    const result = await act(
      c,
      owner,
      body.requestId,
      same,
      () =>
        s.prepare(
          `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, block_created_at, foreign_destroy, created_at, created_ms, rule, solid)
         SELECT ?1, ?2, 'destroy', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18
         WHERE ?14 = 0 OR (SELECT COUNT(*) FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND solid = ?18 AND created_ms > ?19) < ?20`,
          owner,
          body.requestId,
          body.x,
          body.y,
          body.z,
          chunkOf(body.x),
          chunkOf(body.z),
          String(target?.type ?? ""),
          n(target?.rot),
          price,
          body.blockId,
          creator,
          target?.created_at ?? null,
          foreign ? 1 : 0,
          now.toISOString(),
          now.getTime(),
          rule,
          right?.solid ? 1 : 0,
          dayAgo,
          right?.cap ?? 0,
        ),
      async () => {
        // D237: the one rule of the shared buildings, the page's too
        const why = sharedRule((await sharedRead)?.buildings ?? [], { kind: "destroy", x: body.x, y: body.y, z: body.z, type: String(target?.type ?? ""), rot: n(target?.rot) });
        if (why) throw ruleError(why.code);
        if (right?.paused) throw ruleError("REMOVAL_PAUSED");
        if (!admin && price !== body.price) throw new ApiError(409, "PRICE_CHANGED", "The price has changed", { price, catalogVersion: CATALOG_VERSION });
        if (body.y >= 1) {
          if (!admin) {
            const cheap = await cheapRefusal(s, owner, price, foreign, now.getTime(), true);
            if (cheap === "WORLD_DESTROY_OFF" || (cheap && cheap !== "DESTROY_LIMIT" && cheap !== "NOT_ENOUGH_POINTS")) throw ruleError(cheap);
            // the trigger answers these two with their details (balance, time the limit ends)
            if (cheap) return;
          }
          const broken = await removalRefusal(s, body.x, body.y, body.z);
          if (broken) throw mapRuleError(broken);
        }
      },
      undefined,
      overLimit,
    );
    if (!result.replayed && target) await afterAnswer(c, bumpAround(s, [{ x: body.x, y: body.y, z: body.z, type: String(target.type), rot: n(target.rot), delta: -1 }], now.toISOString()));
    return c.json(result, result.replayed ? 200 : 201);
    }),
  );

  /**
   * D243: what a closing page still had to send, in one request. Each change goes through its own route, in order (a refused one does not stop the
   * rest), at the pace the rate rule allows; the request ids make a change that also came the usual way count once. The page is not there to read answers.
   */
  app.post("/api/v1/world/leave", async (c) => {
    const { changes } = await smallBody(c, WorldLeaveRequestSchema, LEAVE_BODY_BYTES);
    const owner = await actor(c, true);
    await gate(c);
    const s = c.get("store");
    const headers = new Headers(c.req.raw.headers);
    headers.delete("Content-Length");
    let ctx: ExecutionContext | undefined;
    try {
      ctx = c.executionCtx as ExecutionContext;
    } catch {
      /* no execution context (tests) */
    }
    const all = (async () => {
      const send = async (kind: string, body: unknown): Promise<number> => {
        const res = await app.fetch(new Request(new URL(`/api/v1/world/${kind}`, c.req.url), { method: "POST", headers, body: JSON.stringify(body) }), c.env, ctx);
        await res.body?.cancel();
        return res.status;
      };
      for (const change of changes) {
        await deps.pause(LEAVE_GAP_MS);
        let { kind, body }: { kind: string; body: unknown } = change;
        if (change.kind === "undo-of") {
          const build = await s.prepare("SELECT id FROM world_actions WHERE owner_id = ?1 AND request_id = ?2 AND kind = 'build'", owner, change.body.build).first<{ id: number }>();
          if (!build) continue;
          kind = "undo";
          body = { requestId: change.body.requestId, actionId: n(build.id) };
        }
        if ((await send(kind, body)) !== 429) continue;
        // changes of another tab beside these: once more after the 2 s of the rate rule; still refused, the request limit is reached
        await deps.pause(LEAVE_RETRY_MS);
        if ((await send(kind, body)) === 429) break;
      }
    })().catch((e: unknown) => console.error(JSON.stringify({ world: "leave", error: String(e).slice(0, 200) })));
    if (ctx) ctx.waitUntil(all);
    else await all;
    return c.json({ accepted: changes.length }, 202);
  });

  // takes back one's own build of the last seconds (D127): the block goes and its price comes back; checked again by the trigger
  app.post("/api/v1/world/undo", (c) =>
    limited(c, async () => {
    const body = await smallBody(c, WorldUndoRequestSchema);
    const owner = await actor(c, true);
    const s = c.get("store");
    const target = await s.prepare("SELECT b.id, b.x, b.y, b.z, b.type, b.rot, b.created_at, a.price, a.created_ms, a.rule FROM world_actions a JOIN world_blocks b ON b.id = a.id WHERE a.id = ?1 AND b.creator_id = ?2 AND a.kind = 'build' AND a.community = 0", body.actionId, owner).first<Record<string, unknown>>();
    if (!target) {
      const prior = await s.prepare("SELECT 1 AS found FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, body.requestId).first();
      if (!prior) throw ruleError("UNDO_EXPIRED");
    }
    const now = deps.now();
    const result = await act(
      c,
      owner,
      body.requestId,
      (r) => r.kind === "undo" && n(r.block_id) === body.actionId,
      () => undoInsert(s, owner, body.requestId, target, n(target?.price), body.actionId, now, target?.rule),
      async () => {
        // an undo past its time is refused before the area is read (D152: the page takes back up to five builds of the last minute; the
        // trigger allows the same minute plus the grace for the network)
        if (target && n(target.created_ms) < now.getTime() - (WORLD.freeRemovalMs + WORLD.freeRemovalGraceMs)) throw ruleError("UNDO_EXPIRED");
        await undoCheck(s, owner, target, now);
      },
      () => letterRefund(s, body.actionId),
    );
    if (!result.replayed && target) await afterAnswer(c, bumpAround(s, [{ x: n(target.x), y: n(target.y), z: n(target.z), type: String(target.type), rot: n(target.rot), delta: -1 }], now.toISOString()));
    return c.json(result, result.replayed ? 200 : 201);
    }),
  );

  // ---------- D157: lag reports, sent only when a person presses "Lag report" ----------

  // one validated report: numbers measured by the browser, the owner of the session (nothing is created for a visitor without a cookie),
  // and Cloudflare's country and data centre; at most 3 per IP in 10 minutes and 300 a day in all, kept 30 days (cleanup.ts)
  app.post("/api/v1/world/report", async (c) => {
    const body = await smallBody(c, WorldPerfReportSchema, REPORT_BODY_BYTES);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    const ip = c.req.header("CF-Connecting-IP");
    const [allowed, owner] = await Promise.all([ip ? hit(s, LIMITS.worldReportPerIp, ip, nowMs, c.env.BETTER_AUTH_SECRET) : Promise.resolve(true), readOwner(c)]);
    if (!allowed) throw ruleError("WORLD_RATE_LIMITED");
    const cf = (c.req.raw as Request & { cf?: { country?: unknown; colo?: unknown } }).cf;
    const code = (v: unknown, re: RegExp): string | null => (typeof v === "string" && re.test(v) ? v : null);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const [res] = await s.batch([
      s.prepare(
        `INSERT INTO world_perf_reports(id, owner_id, created_at, country, colo, report) SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE (SELECT COUNT(*) FROM world_perf_reports WHERE created_at >= ?7) < ?8`,
        id,
        owner,
        new Date(nowMs).toISOString(),
        code(cf?.country, /^[A-Z]{2}$/),
        code(cf?.colo, /^[A-Z]{3,4}$/),
        JSON.stringify(body),
        new Date(nowMs - 86_400_000).toISOString(),
        REPORTS_PER_DAY,
      ),
    ]);
    if (!res!.meta.changes) throw ruleError("WORLD_RATE_LIMITED");
    return c.json({ id });
  });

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

  // the newest reports for an administrator (everybody else gets the unknown-route answer)
  app.get("/api/v1/world/admin/reports", async (c) => {
    await administrator(c);
    const rows = await c
      .get("store")
      .prepare(
        `SELECT r.id, r.created_at, r.country, r.colo, r.report, o.kind, u.name FROM world_perf_reports r LEFT JOIN owners o ON o.id = r.owner_id
         LEFT JOIN "user" u ON u.id = r.owner_id ORDER BY r.created_at DESC LIMIT 100`,
      )
      .all<Record<string, unknown>>();
    const reports: WorldPerfReportRow[] = rows.results.map((r) => {
      let report: WorldPerfReport | null = null;
      try {
        report = WorldPerfReportSchema.parse(JSON.parse(String(r.report)));
      } catch {
        /* a report of an older shape: shown without its numbers */
      }
      return { id: String(r.id), at: String(r.created_at), name: r.name == null ? "" : String(r.name), kind: r.kind === "user" ? "user" : r.kind === "guest" ? "guest" : "none", country: r.country == null ? null : String(r.country), colo: r.colo == null ? null : String(r.colo), report };
    });
    return c.json({ reports });
  });

  // ---------- D151: administrators stop (and let again) the edits of an account; everybody else gets the unknown-route answer ----------

  const administrator = async (c: Context<AppEnv>): Promise<string> => {
    const account = await accountOf(c);
    if (!account || !(await isAdmin(c.get("store"), account.id))) throw new ApiError(404, "NOT_FOUND", "Unknown API route");
    return account.id;
  };
  const adminUserOf = (r: Record<string, unknown>): WorldAdminUser => ({ id: String(r.id), name: r.name == null ? "" : String(r.name), built: n(r.built), banned: r.since != null, ...(r.since != null ? { since: String(r.since) } : {}), ...(n(r.guest) === 1 ? { guest: true } : {}), ...(n(r.marks) >= CARE.complaints ? { paused: true } : {}), ...(n(r.admin) === 1 ? { admin: true } : {}) });
  // D209: a guest's name on the Top boards and in the world: "Guest-" and the first ten characters of its seed, upper case (see seed.ts guestDisplayName)
  const GUEST_NAME_SQL = "('Guest-' || upper(substr(l.seed, 2, 10)))";

  // accounts and guests whose display name contains the text (the busiest builders first). A part of a guest's name (its id on the Top
  // boards) finds it too; D209: the ban window used to look at accounts only
  app.get("/api/v1/world/admin/users", async (c) => {
    await administrator(c);
    const q = (c.req.query("q") ?? "").trim().slice(0, 40);
    if (!q) return c.json({ users: [] });
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const s = c.get("store");
    const [accounts, guests] = await s.batch([
      s.prepare(
        `SELECT u.id, u.name, COALESCE(w.built, 0) AS built, b.created_at AS since, 0 AS guest, (SELECT COUNT(*) FROM world_removal_marks m WHERE m.owner_id = u.id AND m.created_ms > ?2) AS marks, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin') AS admin FROM "user" u LEFT JOIN world_wallet w ON w.owner_id = u.id
         LEFT JOIN world_blocked b ON b.owner_id = u.id WHERE u.name LIKE ?1 ESCAPE '\\' ORDER BY built DESC, u.name LIMIT 12`,
        like,
        marksSince(deps.now().getTime()),
      ),
      s.prepare(
        `SELECT l.user_id AS id, ${GUEST_NAME_SQL} AS name, COALESCE(w.built, 0) AS built, b.created_at AS since, 1 AS guest FROM leaderboard l
         JOIN owners o ON o.id = l.user_id AND o.kind = 'guest' AND o.merged_into IS NULL AND o.deleting_at IS NULL
         LEFT JOIN world_wallet w ON w.owner_id = l.user_id LEFT JOIN world_blocked b ON b.owner_id = l.user_id
         WHERE l.seed GLOB 'g*' AND ${GUEST_NAME_SQL} LIKE ?1 ESCAPE '\\' ORDER BY built DESC, name LIMIT 12`,
        like,
      ),
    ]);
    const users = [...accounts!.results, ...guests!.results].sort((a, b) => n(b.built) - n(a.built) || String(a.name).localeCompare(String(b.name))).slice(0, 12);
    return c.json({ users: users.map(adminUserOf) });
  });

  // the people that are stopped now (accounts and guests), the newest first
  app.get("/api/v1/world/admin/bans", async (c) => {
    await administrator(c);
    const rows = await c
      .get("store")
      .prepare(
        `SELECT b.owner_id AS id, COALESCE(u.name, CASE WHEN l.seed GLOB 'g*' THEN ${GUEST_NAME_SQL} END) AS name, COALESCE(w.built, 0) AS built, b.created_at AS since, u.id IS NULL AS guest
         FROM world_blocked b LEFT JOIN "user" u ON u.id = b.owner_id LEFT JOIN leaderboard l ON l.user_id = b.owner_id
         LEFT JOIN world_wallet w ON w.owner_id = b.owner_id ORDER BY b.created_at DESC LIMIT 500`,
      )
      .all<Record<string, unknown>>();
    // D226: and the people whose removals are paused: they wait for an administrator's word, so they are listed first
    const paused = await c
      .get("store")
      .prepare(
        `SELECT p.id, u.name, COALESCE(w.built, 0) AS built, p.marks FROM (SELECT owner_id AS id, COUNT(*) AS marks FROM world_removal_marks WHERE created_ms > ?1 GROUP BY owner_id HAVING COUNT(*) >= ${CARE.complaints}) p
         LEFT JOIN "user" u ON u.id = p.id LEFT JOIN world_wallet w ON w.owner_id = p.id LIMIT 100`,
        marksSince(deps.now().getTime()),
      )
      .all<Record<string, unknown>>();
    const waiting = new Set(paused.results.map((r) => String(r.id)));
    return c.json({ users: [...paused.results.filter((r) => !rows.results.some((b) => b.id === r.id)), ...rows.results.map((r) => ({ ...r, marks: waiting.has(String(r.id)) ? CARE.complaints : 0 }))].map(adminUserOf) });
  });

  // stops or lets again; an administrator cannot be stopped. D209: a guest can be stopped too (its ban moves to its account in the merge)
  app.post("/api/v1/world/admin/ban", async (c) => {
    const me = await administrator(c);
    const body = await smallBody(c, WorldBanRequestSchema);
    const s = c.get("store");
    if (!body.banned) {
      await s.prepare("DELETE FROM world_blocked WHERE owner_id = ?1", body.userId).run();
      return c.json({ ok: true });
    }
    const [user, role] = await s.batch([
      s.prepare("SELECT 1 AS yes WHERE EXISTS (SELECT 1 FROM \"user\" WHERE id = ?1) OR EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'guest' AND merged_into IS NULL AND deleting_at IS NULL)", body.userId),
      s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", body.userId),
    ]);
    if (!user!.results.length) throw new ApiError(404, "USER_NOT_FOUND", "There is no such account or guest");
    if (role!.results.length || body.userId === me) throw new ApiError(403, "FORBIDDEN", "An administrator cannot be stopped");
    await s.prepare("INSERT OR IGNORE INTO world_blocked(owner_id, created_at) VALUES (?1, ?2)", body.userId, deps.now().toISOString()).run();
    return c.json({ ok: true });
  });

  // D226: the history of a place, putting removed blocks back, a paused person allowed again
  careRoutes(app, deps, administrator, smallBody);

  // D209: removes every block a person placed (a count only with `count`), only on an administrator's explicit request
  app.post("/api/v1/world/admin/clear-blocks", async (c) => {
    const me = await administrator(c);
    const body = await smallBody(c, WorldClearBlocksRequestSchema);
    if (body.userId === me) throw new ApiError(403, "FORBIDDEN", "An administrator cannot clear their own blocks here");
    const s = c.get("store");
    const role = await s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", body.userId).first();
    if (role) throw new ApiError(403, "FORBIDDEN", "An administrator's blocks are not cleared here");
    return c.json(await clearBlocksOf(s, me, body.userId, deps.now(), body.count === true, body.after));
  });
}
