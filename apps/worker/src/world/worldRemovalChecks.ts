import { cellKey, chunkOf, holdsDecor, isWallDecor, wouldFloat, type Neighbour } from "@typeguru/core";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import { mapRuleError, ruleError } from "./worldRules.js";

/** What a removal or an undo looks at on the map before it is written, and the row of an undo. */

/** D144: the four neighbours on a block's level, to see whether wall decor hangs on it (four point reads by the cell index) */
const neighboursRead = (s: Store, x: number, y: number, z: number): D1PreparedStatement =>
  s.prepare("SELECT x, z, type, rot FROM world_blocks WHERE y = ?3 AND ((x = ?1 + 1 AND z = ?2) OR (x = ?1 - 1 AND z = ?2) OR (x = ?1 AND z = ?2 + 1) OR (x = ?1 AND z = ?2 - 1))", x, z, y);
const decorIn = (rows: Row[], x: number, y: number, z: number): boolean => {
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
export async function cheapRefusal(s: Store, owner: string, price: number, foreign: boolean, nowMs: number, destroying: boolean): Promise<string | null> {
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
export async function removalRefusal(s: Store, x: number, y: number, z: number): Promise<"HOLDS_DECOR" | "WOULD_FLOAT" | null> {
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
export const undoInsert = (s: Store, owner: string, requestId: string, target: Row | null, price: number, actionId: number, now: Date, rule: unknown): D1PreparedStatement =>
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
export async function undoCheck(s: Store, owner: string, target: Row | null, now: Date): Promise<void> {
  if (!target || n(target.y) < 1) return;
  const cheap = await cheapRefusal(s, owner, 0, false, now.getTime(), false);
  if (cheap) throw ruleError(cheap);
  const broken = await removalRefusal(s, n(target.x), n(target.y), n(target.z));
  if (broken) throw mapRuleError(broken);
}

/** D151: the blocks next to a change (below it and on its four sides) as the person acting sees them */
export const neighbourOf = (r: Row | undefined, owner: string): Neighbour | undefined => (r ? { id: n(r.id), mine: r.creator_id != null && String(r.creator_id) === owner } : undefined);
