import type { Store } from "./store.js";

/**
 * The shared, guarded way to remove the history of owners: used by account deletion (one owner) and by the guest clean-up (a few dozen owners at
 * once). Finished lessons and XP rows can only be deleted while their owner row carries `deleting_at` (the triggers of migration 0003), so the caller
 * marks the owners FIRST; this function then removes the history in bounded chunks. It never touches an owner it was not given, and every
 * statement reaches the rows through an index (the owner list travels as ONE json array parameter, so a chunk costs one round trip).
 */
export interface EraseTuning {
  /** rows removed per statement */
  chunk: number;
  /** statement batches that removed something, at most, in one call (D1 Free allows 50 queries per invocation) */
  rounds: number;
}

/**
 * No ORDER BY: a sort over the lessons of the owners would read the whole history for every chunk. The XP rows of a chunk of finished lessons go
 * first (reached through the lesson index); then the lessons that have no XP row any more (finished ones that never paid XP, and the ones whose XP
 * has just gone). Neither statement needs the other to pick the same lessons, so the order of the walk does not matter, and each chunk reads only
 * its own rows through key_lessons_owner_finished.
 */
const OWNERS = "owner_id IN (SELECT value FROM json_each(?1))";
export const ERASE_XP_SQL = `DELETE FROM xp_events WHERE lesson_id IN (SELECT id FROM key_lessons WHERE ${OWNERS} AND status <> 'active' LIMIT ?2)`;
export const ERASE_LESSONS_SQL = `DELETE FROM key_lessons WHERE id IN (SELECT id FROM key_lessons WHERE ${OWNERS} AND status <> 'active' AND NOT EXISTS (SELECT 1 FROM xp_events x WHERE x.lesson_id = key_lessons.id) LIMIT ?2)`;
export const ERASE_ACTIVE_SQL = "DELETE FROM key_lessons WHERE owner_id IN (SELECT value FROM json_each(?1)) AND status = 'active'";
/** the Test mode results (D134): no XP rows hang on them, so they go in plain chunks */
export const ERASE_TESTS_SQL = "DELETE FROM typing_tests WHERE id IN (SELECT id FROM typing_tests WHERE owner_id IN (SELECT value FROM json_each(?1)) LIMIT ?2)";
export const ERASE_DAILY_SQL = "DELETE FROM owner_daily WHERE (owner_id, lang, day) IN (SELECT owner_id, lang, day FROM owner_daily WHERE owner_id IN (SELECT value FROM json_each(?1)) LIMIT ?2)";

export interface EraseResult {
  /** every XP row, lesson and daily row of these owners is gone */
  finished: boolean;
  /** finished lessons removed by this call */
  lessons: number;
}

/**
 * Removes the XP ledger and lessons (finished ones in chunks, the active one with the first chunk), then the daily rows, of the given owners.
 * Returns early with `finished: false` when `rounds` is used up or `canContinue()` says no; the caller continues on its next request / run.
 */
export async function eraseHistory(s: Store, owners: readonly string[], tuning: EraseTuning, canContinue: () => boolean = () => true): Promise<EraseResult> {
  const ids = JSON.stringify(owners);
  let rounds = 0;
  let lessons = 0;
  // only a batch that removed rows uses up the budget; an empty one just moves on to the next stage
  for (;;) {
    if (rounds >= tuning.rounds || !canContinue()) return { finished: false, lessons };
    const res = await s.batch([s.prepare(ERASE_XP_SQL, ids, tuning.chunk), s.prepare(ERASE_LESSONS_SQL, ids, tuning.chunk), s.prepare(ERASE_ACTIVE_SQL, ids), s.prepare(ERASE_TESTS_SQL, ids, tuning.chunk)]);
    const xp = res[0]!.meta.changes ?? 0;
    const removed = res[1]!.meta.changes ?? 0;
    lessons += removed;
    // nothing left in this batch (no XP row, no lesson, no active lesson, no test): the lessons are gone
    if (xp === 0 && removed === 0 && (res[2]!.meta.changes ?? 0) === 0 && (res[3]!.meta.changes ?? 0) === 0) break;
    rounds++;
  }
  for (;;) {
    if (rounds >= tuning.rounds || !canContinue()) return { finished: false, lessons };
    const [res] = await s.batch([s.prepare(ERASE_DAILY_SQL, ids, tuning.chunk)]);
    const removed = res!.meta.changes ?? 0;
    if (removed === 0) break;
    rounds++;
    if (removed < tuning.chunk) break;
  }
  return { finished: true, lessons };
}
