import type { Context, Hono } from "hono";
import { WorldDestroyRequestSchema, WorldUndoRequestSchema, type WorldActionResult } from "@typeguru/contracts";
import { blockType, buildPrice, CATALOG_VERSION, chunkOf, isProtectedType, mayTakeOffBuilding, removalKind, removalPrice, sharedRule, WORLD, type NeighbourAt } from "@typeguru/core";
import { sharedWorld } from "../community.js";
import { ApiError } from "../errors.js";
import { accountOf } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import type { AppEnv, Deps } from "../types.js";
import { removalRight } from "../worldCare.js";
import { afterAnswer, bumpAround } from "../worldCommunityIdeas.js";
import { act, actor, limited, limitEnds } from "./worldEdits.js";
import { letterRefund } from "../worldLetters.js";
import { cheapRefusal, neighbourOf, removalRefusal, undoCheck, undoInsert } from "./worldRemovalChecks.js";
import { smallBody } from "./worldRequest.js";
import { adminOnly, mapRuleError, ruleError } from "./worldRules.js";

/** Taking blocks of TypeWorld away: destroying one (one's own, or somebody else's within the rules of D226) and undoing a fresh build. */

/** one's own build of the last minute can still be taken back (the grace is for the network; the trigger allows the same) */
const isFresh = (builtMs: number, now: Date): boolean => builtMs >= now.getTime() - (WORLD.freeRemovalMs + WORLD.freeRemovalGraceMs);

/** the target of a change is gone: only a retry of a change that already went through goes on (to its stored outcome) */
async function checkRetry(s: Store, owner: string, requestId: string, refusal: string): Promise<void> {
  const prior = await s.prepare("SELECT 1 AS found FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId).first();
  if (!prior) throw ruleError(refusal);
}

/** the answer of a removal; the progress of a blueprint the block stood in follows it */
async function removed(c: Context<AppEnv>, result: WorldActionResult, target: Row | null, now: Date): Promise<Response> {
  if (!result.replayed && target) await afterAnswer(c, bumpAround(c.get("store"), [{ x: n(target.x), y: n(target.y), z: n(target.z), type: String(target.type), rot: n(target.rot), delta: -1 }], now.toISOString()));
  return c.json(result, result.replayed ? 200 : 201);
}

export function destroyRoute(app: Hono<AppEnv>, deps: Deps): void {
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
      const same = (r: Row) => (r.kind === "destroy" || r.kind === "undo") && n(r.block_id) === body.blockId;
      if (!target || n(target.x) !== body.x || n(target.y) !== body.y || n(target.z) !== body.z) {
        // a retry of a destroy that already went through finds the block gone: its stored outcome
        await checkRetry(s, owner, body.requestId, "STALE_TARGET");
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
        const build = await s.prepare("SELECT price, created_ms, rule FROM world_actions WHERE id = ?1 AND kind = 'build' AND community = 0", body.blockId).first<Row>();
        if (build && isFresh(n(build.created_ms), now)) {
          const result = await act(c, {
            owner,
            requestId: body.requestId,
            same,
            check: () => undoCheck(s, owner, target, now),
            insert: () => undoInsert(s, owner, body.requestId, target, n(build.price), body.blockId, now, build.rule),
            extra: () => letterRefund(s, body.blockId),
          });
          return removed(c, result, target, now);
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
      const result = await act(c, {
        owner,
        requestId: body.requestId,
        same,
        check: async () => {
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
        insert: () =>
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
        over: async () => {
          const oldest = await s.prepare("SELECT created_ms FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND solid = ?2 AND created_ms > ?3 ORDER BY created_ms LIMIT 1", owner, right?.solid ? 1 : 0, dayAgo).first<{ created_ms: number }>();
          return ruleError("DESTROY_LIMIT", { retryAt: limitEnds(oldest), limit: right?.cap ?? 0, solid: right?.solid === true });
        },
      });
      return removed(c, result, target, now);
    }),
  );
}

export function undoRoute(app: Hono<AppEnv>, deps: Deps): void {
  // takes back one's own build of the last seconds (D127): the block goes and its price comes back; checked again by the trigger
  app.post("/api/v1/world/undo", (c) =>
    limited(c, async () => {
      const body = await smallBody(c, WorldUndoRequestSchema);
      const owner = await actor(c, true);
      const s = c.get("store");
      const target = await s.prepare("SELECT b.id, b.x, b.y, b.z, b.type, b.rot, b.created_at, a.price, a.created_ms, a.rule FROM world_actions a JOIN world_blocks b ON b.id = a.id WHERE a.id = ?1 AND b.creator_id = ?2 AND a.kind = 'build' AND a.community = 0", body.actionId, owner).first<Row>();
      if (!target) await checkRetry(s, owner, body.requestId, "UNDO_EXPIRED");
      const now = deps.now();
      const result = await act(c, {
        owner,
        requestId: body.requestId,
        same: (r) => r.kind === "undo" && n(r.block_id) === body.actionId,
        check: async () => {
          // an undo past its time is refused before the area is read (D152: the page takes back up to five builds of the last minute)
          if (target && !isFresh(n(target.created_ms), now)) throw ruleError("UNDO_EXPIRED");
          await undoCheck(s, owner, target, now);
        },
        insert: () => undoInsert(s, owner, body.requestId, target, n(target?.price), body.actionId, now, target?.rule),
        extra: () => letterRefund(s, body.actionId),
      });
      return removed(c, result, target, now);
    }),
  );
}
