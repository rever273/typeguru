import { CARE, isAbandoned, isSolid, removalAllowance } from "@typeguru/core";
import { n, type Row } from "./routes/rows.js";
import type { Store } from "./store.js";
import { DAY } from "./world/worldCells.js";

/**
 * D226: the world looks after itself. Who may remove how many of other people's blocks (by what the block is part of, not by who asks alone),
 * buildings whose author left (here), putting removed blocks back (worldRestore.ts), and the daily removal of guests' loose blocks
 * (worldSweep.ts). The numbers are core's CARE.
 */

/** a list of integers computed here (never text of a request), so the planner seeks the cell index for every pair */
export const span = (at: number, reach: number): string => Array.from({ length: 2 * reach + 1 }, (_, i) => at - reach + i).join(", ");

// (the + keeps the planner off the index by time, which would read the owner's whole history: it takes world_actions_hand_builds, oldest first)
/** the hand-placed blocks of an owner that still stand and were placed before a time (both are parameters of the query), counted up to the number that makes a builder (oldest first): the allowance of core removalAllowance */
export const matureSql = (owner: string, before: string): string =>
  `(SELECT COUNT(*) FROM (SELECT 1 FROM world_actions a JOIN world_blocks b ON b.id = a.id WHERE a.owner_id = ${owner} AND a.kind = 'build' AND a.community = 0
     AND +a.created_ms <= ${before} AND b.creator_id = ${owner} ORDER BY a.id LIMIT ${CARE.builderBlocks}))`;

export const matureBefore = (nowMs: number): number => nowMs - CARE.matureDays * DAY;

/** has the author of a block left it (see core isAbandoned)? A block of nobody has no author to wait for; an administrator never leaves. */
const AUTHOR_SQL = `SELECT (SELECT last_seen_at FROM owners WHERE id = ?1) AS seen,
  (SELECT created_ms FROM world_actions WHERE owner_id = ?1 AND kind = 'build' AND community = 0 ORDER BY id DESC LIMIT 1) AS built,
  (SELECT COUNT(*) FROM (SELECT 1 FROM world_actions a JOIN world_blocks b ON b.id = a.id WHERE a.owner_id = ?1 AND a.kind = 'build' AND a.community = 0 AND b.creator_id = ?1 LIMIT ${CARE.smallAuthor + 1})) AS blocks,
  EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?1 AND role = 'admin') AS admin,
  ${matureSql("?1", "?2")} AS mature`;
const openOf = (author: string | null, r: Row | undefined, nowMs: number): boolean => {
  if (author === null) return true;
  if (n(r?.admin) === 1) return false;
  const last = Math.max(r?.seen ? Date.parse(String(r.seen)) || 0 : 0, n(r?.built));
  // an author this database knows nothing about (no time at all) is not declared gone
  return last > 0 && isAbandoned({ idleMs: nowMs - last, blocks: n(r?.blocks) });
};
export async function isOpenAuthor(s: Store, author: string | null, nowMs: number): Promise<boolean> {
  if (author === null) return true;
  return openOf(author, (await s.prepare(AUTHOR_SQL, author, matureBefore(nowMs)).first<Row>()) ?? undefined, nowMs);
}

/** complaints older than this are forgotten */
export const marksSince = (nowMs: number): number => nowMs - CARE.restoreDays * DAY;

interface RemovalRight {
  /** part of a standing building of an author who is around */
  solid: boolean;
  /** the author left: anybody may finish the building (the plain price, more removals for who builds there) */
  open: boolean;
  /** how many of this kind the person may remove in 24 hours */
  cap: number;
  /** authors put their buildings back after this person: no more removals of others' blocks until an administrator allows it */
  paused: boolean;
}

/** what the rules say about one person removing one block of somebody else (one round trip) */
export async function removalRight(s: Store, owner: string, t: { x: number; y: number; z: number; author: string | null; createdAt: unknown }, nowMs: number): Promise<RemovalRight> {
  const before = matureBefore(nowMs);
  const [near, author, own, bonus, marks] = await s.batch([
    s.prepare(`SELECT COUNT(*) AS c FROM world_blocks WHERE x IN (${span(t.x, 2)}) AND z IN (${span(t.z, 2)}) AND y BETWEEN ?1 AND ?2 AND creator_id IS ?3`, Math.max(1, t.y - 2), t.y + 2, t.author),
    s.prepare(AUTHOR_SQL, t.author, before),
    s.prepare(`SELECT ${matureSql("?1", "?2")} AS mature`, owner, before),
    s.prepare(
      `SELECT COUNT(*) AS c FROM world_actions a JOIN world_blocks b ON b.id = a.id WHERE a.owner_id = ?1 AND a.created_ms > ?2 AND a.kind = 'build' AND a.community = 0
         AND a.x BETWEEN ?3 AND ?4 AND a.z BETWEEN ?5 AND ?6`,
      owner, nowMs - DAY, t.x - CARE.bonusReach, t.x + CARE.bonusReach, t.z - CARE.bonusReach, t.z + CARE.bonusReach,
    ),
    s.prepare("SELECT COUNT(*) AS c FROM world_removal_marks WHERE owner_id = ?1 AND created_ms > ?2", owner, marksSince(nowMs)),
  ]);
  const a = author!.results[0];
  // the ground is common land: it is nobody's building, so nobody can have left it
  const open = t.y >= 1 && openOf(t.author, a, nowMs);
  const solid = isSolid({
    y: t.y,
    // the block itself is one of them
    near: n(near!.results[0]?.c) - 1,
    ageMs: nowMs - (Date.parse(String(t.createdAt ?? "")) || 0),
    authorIsBuilder: n(a?.mature) >= CARE.builderBlocks,
    open,
  });
  const allowed = removalAllowance(n(own!.results[0]?.mature));
  return { solid, open, cap: solid ? allowed.solid : allowed.loose + (open ? Math.min(CARE.bonusMax, n(bonus!.results[0]?.c)) : 0), paused: n(marks!.results[0]?.c) >= CARE.complaints };
}

export { raiseRemovalCeiling, sweepGuestBlocks } from "./world/worldSweep.js";
