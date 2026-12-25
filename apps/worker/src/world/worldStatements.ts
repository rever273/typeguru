import { communityForgetStatements, communityMergeStatements } from "../community.js";
import type { Store } from "../store.js";

/** The statements TypeWorld adds to the batches of others: a completed lesson, the guest merge, the deletion of an account. */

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
