import type { Context } from "hono";
import { deleteCookie } from "hono/cookie";
import { SESSION_COOKIE_NAME } from "./auth.js";
import { clearGuestCookie } from "./guest.js";
import { chatPurge } from "./chatRoutes.js";
import { eraseHistory } from "./ownerErase.js";
import { worldForgetStatements } from "./world.js";
import { publicSeed } from "./seed.js";
import { eventsOn, goneStatements } from "./events.js";
import type { Account } from "./owner.js";
import type { AppEnv } from "./types.js";

/** rows removed per statement, and statements per request (D1 Free allows 50 queries per invocation; a bigger account takes more requests) */
const DELETE_TUNING = { chunk: 500, rounds: 12 };

/**
 * Deletes an account and everything of its owner. Resumable and idempotent: the owner is first marked (owners.deleting_at), which is the only
 * thing that lets the append-only triggers of migration 0003 allow a delete; then the data goes in bounded chunks (XP ledger with lessons,
 * then the daily rows) and finally, in one atomic batch, the state, settings, sessions, sign-in methods, pending codes, the user and the
 * owner row. Returns false when the budget of this request ran out: the client calls again until it is true. The account stays signed in
 * until the very end, so an interrupted deletion can always be continued by the same person.
 */
export async function deleteAccount(c: Context<AppEnv>, account: Account, nowIso: string, tuning = DELETE_TUNING): Promise<boolean> {
  const s = c.get("store");
  const id = account.id;
  await s.batch([
    s.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at, deleting_at) VALUES (?1, 'user', ?2, ?2, ?2) ON CONFLICT(id) DO UPDATE SET deleting_at = COALESCE(deleting_at, ?2)", id, nowIso),
  ]);
  // the shared guarded erase (ownerErase.ts): XP and lessons chosen through the lesson index (xp_events has no owner index, so the old
  // "xp_events WHERE owner_id" chunks scanned the whole ledger, TG_008), then the daily rows
  if (!(await eraseHistory(s, [id], tuning)).finished) return false;
  // the chat room forgets this person BEFORE the account goes: if the room cannot do it the deletion is not finished (it is resumable and the
  // client repeats the call), so a message never outlives a deleted account
  try {
    await chatPurge(c.env, await publicSeed(c.env, id));
  } catch {
    console.error(JSON.stringify({ chat: "purge failed" }));
    return false;
  }
  const email = account.email.toLowerCase();
  await s.batch([
    // a merge that has not finished is cancelled: the guest's rows that were not moved yet stay with it, and it is a guest again (D60)
    // lag reports this person sent as a guest before logging in (D157; the merge leaves them on the guest id)
    s.prepare("DELETE FROM world_perf_reports WHERE owner_id IN (SELECT guest_id FROM merges WHERE user_id = ?1)", id),
    // home visits this person made as a guest before logging in (D189; the merge leaves them on the guest id)
    s.prepare("DELETE FROM world_home_visits WHERE visitor IN (SELECT guest_id FROM merges WHERE user_id = ?1)", id),
    s.prepare("UPDATE owners SET merged_into = NULL WHERE merged_into = ?1 AND merged_at IS NULL AND id IN (SELECT guest_id FROM merges WHERE user_id = ?1 AND status <> 'done')", id),
    s.prepare("DELETE FROM merges WHERE user_id = ?1 AND status <> 'done'", id),
    s.prepare("DELETE FROM owner_settings WHERE owner_id = ?1", id),
    s.prepare("DELETE FROM owner_state WHERE owner_id = ?1", id),
    // the outside service forgets the person too (D204)
    ...(eventsOn(c.env) ? goneStatements(s, id, "erase", nowIso) : []),
    // TypeWorld (D126): points go, blocks stay without an author, the audit forgets the person
    ...worldForgetStatements(s, id),
    s.prepare("DELETE FROM leaderboard_lang WHERE user_id = ?1", id),
    s.prepare("DELETE FROM leaderboard_test WHERE user_id = ?1", id),
    s.prepare("DELETE FROM leaderboard_tests WHERE user_id = ?1", id),
    // takes the Practice board rows along (foreign key)
    s.prepare("DELETE FROM leaderboard WHERE user_id = ?1", id),
    // an account with tests alone has no row there whose trigger would do it: the cached boards forget the person at once
    s.prepare("UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1"),
    s.prepare("DELETE FROM user_profile WHERE user_id = ?1", id),
    s.prepare("DELETE FROM user_roles WHERE user_id = ?1", id),
    s.prepare("DELETE FROM session WHERE userId = ?1", id),
    s.prepare("DELETE FROM account WHERE userId = ?1", id),
    // exactly the library identifier of this address ("sign-in-otp-" + e-mail): never a pattern, so other people codes cannot match
    s.prepare("DELETE FROM verification WHERE identifier = 'sign-in-otp-' || ?1", email),
    s.prepare('DELETE FROM "user" WHERE id = ?1', id),
    s.prepare("DELETE FROM owners WHERE id = ?1", id),
  ]);
  // the browser forgets the session and the guest of this computer
  const secure = new URL(c.req.url).protocol === "https:";
  deleteCookie(c, `${secure ? "__Secure-" : ""}tg.${SESSION_COOKIE_NAME}`, { path: "/", secure });
  clearGuestCookie(c);
  return true;
}
