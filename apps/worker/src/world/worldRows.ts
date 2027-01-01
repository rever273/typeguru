import type { Context } from "hono";
import type { WorldChangeTuple, WorldFigures, WorldWallet } from "@typeguru/contracts";
import type { UnlockProgress } from "@typeguru/core";
import { readBatch } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { AppEnv } from "../types.js";
import { PROGRESS_SQL, progressOf } from "../worldProgress.js";

/** The rows every answer of TypeWorld is made of: the figures of the world, a wallet, a change. */

/** `typed` is the all-time total of the typing tower (site_stats, wrong keys included), so both show one number (D235); world_meta.typed counts points */
export const META_SQL = "SELECT revision, land, blocks, (SELECT chars FROM site_stats WHERE day = 'total') AS typed, builders, built_total, destroyed_total, mode, foreign_destroy_limit FROM world_meta WHERE id = 1";
export const WALLET_SQL = "SELECT balance, earned, build_spent, destroy_spent, built, destroyed FROM world_wallet WHERE owner_id = ?1";

export const figuresOf = (r: Row | undefined): WorldFigures => ({ land: n(r?.land), blocks: n(r?.blocks), typed: n(r?.typed), builders: n(r?.builders), builtTotal: n(r?.built_total), destroyedTotal: n(r?.destroyed_total) });
export const walletOf = (r: Row | undefined): WorldWallet => ({ balance: n(r?.balance), earned: n(r?.earned), buildSpent: n(r?.build_spent), destroySpent: n(r?.destroy_spent), built: n(r?.built), destroyed: n(r?.destroyed) });
/** an undo is a removal for everybody who watches the map */
// D226: a block put back keeps the id it always had (its age counts, D151); the action that put it back names it after the colon
const RESTORED_ID = "CAST(substr(a.request_id, instr(a.request_id, ':') + 1) AS INTEGER)";
export const RESTORED_SQL = `CASE WHEN a.kind = 'build' AND a.rule = 'restore' THEN ${RESTORED_ID} END AS restored`;
/** and whose it is: the action itself has no actor */
export const RESTORED_FOR_SQL = `CASE WHEN a.kind = 'build' AND a.rule = 'restore' THEN (SELECT b.creator_id FROM world_blocks b WHERE b.id = ${RESTORED_ID}) END AS restored_for`;
export const changeOf = (r: Row): WorldChangeTuple => [n(r.id), r.kind === "build" ? "build" : "destroy", n(r.x), n(r.y), n(r.z), String(r.type), n(r.rot), r.kind === "build" ? n(r.restored ?? r.id) : n(r.block_id)];

/** the owner reads of a world route, plus the shared ones; the wallet (and with `progress` the learned letters) of nobody is empty */
export async function readWorld(c: Context<AppEnv>, shared: D1PreparedStatement[], progress = false): Promise<{ owner: string | null; shared: Array<D1Result<Row>>; wallet: WorldWallet; progress: UnlockProgress }> {
  const s = c.get("store");
  const { owner, results } = await readBatch(c, (o) => [...shared, s.prepare(WALLET_SQL, o), ...(progress ? [s.prepare(PROGRESS_SQL, o)] : [])]);
  if (owner) return { owner, shared: results.slice(0, shared.length), wallet: walletOf(results[shared.length]!.results[0]), progress: progressOf(progress ? results[shared.length + 1]!.results : undefined) };
  return { owner: null, shared: shared.length ? await s.batch(shared) : [], wallet: walletOf(undefined), progress: progressOf(undefined) };
}
