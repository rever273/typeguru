import type { Context } from "hono";
import { ApiError } from "../errors.js";
import { guestOwner, issueGuest } from "../guest.js";
import { hit, LIMITS } from "../limits.js";
import { accountOf, liveGuest, mergedGuard, writeOwner as resolveWriteOwner, type Owner } from "../owner.js";
import type { AppEnv } from "../types.js";

/** The owner of a write that may create a guest (owner.ts says who owns a request; here the creation is limited and the checks ride along). */

// a write: the signed-in account, else the guest of the cookie. A request that would create a NEW guest row is limited per IP (D24):
// the limiter counts only requests without a valid guest cookie, so a returning guest or an account is never affected.
export async function writeOwner(c: Context<AppEnv>): Promise<Owner> {
  if (!(await accountOf(c)) && !(await liveGuest(c))) {
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.newGuestPerIp, ip, c.get("deps").now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many new visitors from this network. Try again later.");
  }
  return resolveWriteOwner(c);
}

// a write whose first batch is a read of the route: the owner checks ride in that batch (an account that is being deleted takes no writes, a guest
// merged away is replaced), so a known owner costs no extra round trip (TG_006b, D94). Only the READ is in the batch; nothing is written before the guards pass.
export async function writeBatch(c: Context<AppEnv>, build: (owner: string) => D1PreparedStatement[]): Promise<{ owner: Owner; results: Array<D1Result<Record<string, unknown>>> }> {
  const s = c.get("store");
  const account = await accountOf(c);
  if (account) {
    const [guard, ...results] = await s.batch([s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", account.id), ...build(account.id)]);
    if (guard!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    return { owner: { id: account.id, kind: "user" }, results };
  }
  const id = await guestOwner(c);
  if (id) {
    const [guard, ...results] = await s.batch([mergedGuard(s, id), ...build(id)]);
    const row = guard!.results[0];
    if (row && row.merged_into == null) {
      await issueGuest(c);
      return { owner: { id, kind: "guest" }, results };
    }
  }
  // A missing, malformed or retired guest cookie starts a new guest (limited per IP).
  const owner = await writeOwner(c);
  return { owner, results: await s.batch(build(owner.id)) };
}
