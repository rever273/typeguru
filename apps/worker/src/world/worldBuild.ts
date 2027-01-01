import type { Context, Hono } from "hono";
import { WorldBuildRequestSchema, type WorldBuildRequest } from "@typeguru/contracts";
import { ACHIEVEMENTS, blockType, buildFactor, buildPrice, buildShapeError, CATALOG_VERSION, chunkOf, communityRot, flatError, floatingTypeIds, isFloating, isLandBump, isSpecial, isUnlocked, isWallDecor, letterPayment, SEA_PIECE_REACH, sharedRule, slotOf, unlockNeed, wallBehind, wallError, type BlockType, type LetterPrice, type NeighbourAt } from "@typeguru/core";
import { isAdmin } from "../admin.js";
import { sharedWorld } from "../community.js";
import { ApiError } from "../errors.js";
import { accountOf } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import type { AppEnv, Deps } from "../types.js";
import { isOpenAuthor } from "../worldCare.js";
import { afterAnswer, bumpIdeas, ideasAt } from "../worldCommunityIdeas.js";
import { act, actor, limited } from "./worldEdits.js";
import { letterDebit } from "../worldLetters.js";
import { PROGRESS_SQL, progressOf } from "../worldProgress.js";
import { neighbourOf } from "./worldRemovalChecks.js";
import { smallBody } from "./worldRequest.js";
import { adminOnly, mapRuleError, ruleError } from "./worldRules.js";

/** Building a block of TypeWorld: what the map, the album and the achievements say about it, its price, and the paid change itself. */

/** the texts of buildShapeError; any other of its codes: the block cannot go there */
const SHAPE_TEXT: Record<string, string> = {
  BLOCK_TYPE_INVALID: "Unknown block type",
  TERRAIN_ONLY_AT_GROUND: "Only land can be placed at sea level",
  BRIDGE_AT_SEA_LEVEL: "A bridge is built at sea level",
  ON_WATER_ONLY: "Boats and buoys go on the water next to land",
};

/** a boat or a buoy floats at most SEA_PIECE_REACH cells from land (a bridge counts as land, another boat or buoy does not) */
async function checkLandNear(s: Store, body: WorldBuildRequest): Promise<void> {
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

/** the letters of the owner's album a rare piece takes */
async function lettersFor(c: Context<AppEnv>, owner: string, need: LetterPrice): Promise<Record<string, number>> {
  const s = c.get("store");
  // D191: an account's album pays (a guest has none); the build's batch takes them again, atomically
  const rows = (await accountOf(c))
    ? (await s.prepare("SELECT lang, letter, count FROM world_letter_album WHERE owner_id = ?1 AND count > 0", owner).all<Row>()).results
    : [];
  const album: Record<string, number> = {};
  for (const r of rows) album[`${String(r.lang)}:${String(r.letter)}`] = n(r.count);
  const paid = letterPayment(album, need);
  if (!paid) {
    const have = Object.values(album);
    throw ruleError("NOT_ENOUGH_LETTERS", { need, have: { total: have.reduce((a, b) => a + b, 0), kinds: have.length } });
  }
  return paid;
}

/** D167: a special piece needs its group of letters or its achievement; the progress only grows, so a check before the insert is enough */
async function checkUnlocked(s: Store, owner: string, type: BlockType): Promise<void> {
  const progress = progressOf((await s.prepare(PROGRESS_SQL, owner).all<Row>()).results);
  if (!isUnlocked(type, progress))
    throw ruleError("BLOCK_LOCKED", {
      ...(type.achievement ? { achievement: type.achievement, need: ACHIEVEMENTS[type.achievement].need } : { group: type.unlock, need: unlockNeed(type.unlock!) }),
      progress,
    });
}

/**
 * The cells around a block above the ground: the rules of the map (D129: nothing on a thin block, no thin block under a block), then its price.
 * `named` is another price the page may still have named.
 */
async function priceAround(s: Store, owner: string, body: WorldBuildRequest, type: BlockType, plain: { admin: boolean; toBlueprint: boolean }, nowMs: number): Promise<{ price: number; named?: number }> {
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
  const flat = flatError({ typeAt }, body.type, body.x, body.y, body.z, true);
  if (flat) throw mapRuleError(flat);
  // the wall rule is checked here, like the thin-block rules; the trigger keeps the rest
  const behind = wall?.results[0]?.type;
  const hang = decor ? wallError({ has: () => false, typeAt: () => (behind === undefined ? undefined : String(behind)) }, body.type, body.x, body.y, body.z, body.rot) : null;
  if (hang) throw mapRuleError(hang);
  const at: NeighbourAt = (a, b, cz) =>
    a === body.x && cz === body.z ? neighbourOf(around!.results.find((r) => n(r.y) === b), owner) : decor && a === body.x + dx && cz === body.z + dz && b === body.y ? neighbourOf(wall!.results[0], owner) : undefined;
  // D151: twice the price on top of somebody else's block (or decor on their wall)
  const price = plain.toBlueprint ? buildPrice(type) : buildPrice(type) * buildFactor(body.type, body.x, body.y, body.z, body.rot, at);
  if (plain.admin || price <= buildPrice(type)) return { price };
  // D226: a block added to a building whose author left costs the plain price; the page may still have named the double one
  const on = decor ? wall!.results[0] : around!.results.find((r) => n(r.y) === body.y - 1);
  return (await isOpenAuthor(s, on?.creator_id == null ? null : String(on.creator_id), nowMs)) ? { price: buildPrice(type), named: price } : { price };
}

export function buildRoute(app: Hono<AppEnv>, deps: Deps): void {
  app.post("/api/v1/world/build", (c) =>
    limited(c, async () => {
      const body = await smallBody(c, WorldBuildRequestSchema);
      const owner = await actor(c, true);
      const shape = buildShapeError(body.type, body.x, body.y, body.z, body.rot);
      if (shape) throw new ApiError(422, shape, SHAPE_TEXT[shape] ?? "This block cannot go there");
      const type = blockType(body.type)!;
      const s = c.get("store");
      // D151: admin mode builds without points and may start land anywhere; the role is checked here and again by the trigger
      const admin = body.admin === true;
      if (admin && !(await isAdmin(s, owner))) throw adminOnly();
      // known after the read of the cells around
      let price = buildPrice(type);
      const now = deps.now();
      // D191: the letters a rare piece takes from the album (worked out from the album read in the check; none in admin mode)
      let paid: Record<string, number> | null = null;
      // D211: the blueprints being built are read beside the other reads of the change (an administrator in admin mode builds anywhere)
      const sharedRead = sharedWorld(s);
      sharedRead.catch(() => undefined);
      const ideasRead = sharedRead.then((w) => w.ideas.filter((i) => i.active));

      const check = async (): Promise<void> => {
        const ideas = await ideasRead;
        // D237: the one rule of the shared buildings (core sharedBuildings.ts), the page's too; the trigger knows a part of it only
        const why = admin ? null : sharedRule((await sharedRead).buildings, { kind: "build", x: body.x, y: body.y, z: body.z, type: body.type });
        if (why) throw ruleError(why.code, why.code === "COMMUNITY_BLUEPRINT" ? { type: why.wanted, x: body.x, y: body.y, z: body.z } : undefined);
        // (a wrong turn is no reason to refuse: the blueprint's turn is set)
        const rot = admin ? null : communityRot(ideas, body.x, body.y, body.z, body.type);
        if (rot !== null) body.rot = rot;
        // a block of the blueprint is never "on top of somebody else's building": everybody builds it together at the plain price
        const toBlueprint = ideasAt(ideas, body.x, body.z).length > 0;
        // (an administrator builds anything)
        if (!admin) {
          // D226: a newcomer's land on top of land is nearly always a bump left by mistake
          if (!toBlueprint && type.terrain && body.y >= 1 && isLandBump(body.type, body.y, n((await s.prepare("SELECT built FROM world_wallet WHERE owner_id = ?1", owner).first<Row>())?.built))) throw ruleError("LAND_ON_LAND");
          if (isFloating(body.type)) await checkLandNear(s, body);
          if (type.letters) paid = await lettersFor(c, owner, type.letters);
          else if (isSpecial(type)) await checkUnlocked(s, owner, type);
        }
        let named: number | undefined;
        if (body.y >= 1) ({ price, named } = await priceAround(s, owner, body, type, { admin, toBlueprint }, now.getTime()));
        // an admin pays nothing, so the page's price is not compared (the action keeps the plain price for the audit)
        if (admin) price = buildPrice(type);
        else if (price !== body.price && named !== body.price) throw new ApiError(409, "PRICE_CHANGED", "The price has changed", { price, catalogVersion: CATALOG_VERSION });
      };

      const result = await act(c, {
        owner,
        requestId: body.requestId,
        same: async (r) => r.kind === "build" && n(r.x) === body.x && n(r.y) === body.y && n(r.z) === body.z && r.type === body.type && (n(r.rot) === body.rot || (!admin && communityRot((await sharedRead).ideas, body.x, body.y, body.z, body.type) === n(r.rot))),
        check,
        insert: () =>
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
        extra: () => (paid ? letterDebit(s, owner, body.requestId, paid, now.getTime()) : []),
      });
      // D211: a block inside a blueprint's area moves its progress (counted by the server from the blocks that stand)
      if (!result.replayed) await afterAnswer(c, ideasRead.then((ideas) => bumpIdeas(s, ideas, [{ x: body.x, y: body.y, z: body.z, type: body.type, rot: body.rot, delta: 1 }], now.toISOString())));
      return c.json(result, result.replayed ? 200 : 201);
    }),
  );
}
