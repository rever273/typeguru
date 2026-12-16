import type { Context } from "hono";
import { ApiError } from "./errors.js";
import { SESSION_COOKIE_NAME } from "./auth.js";
import { guestOwner, issueGuest } from "./guest.js";
import type { Store } from "./store.js";
import type { AppEnv } from "./types.js";

/** who owns the private data of a request: resolved from the server session only, never from an id in the URL or the body */
export interface Owner {
  id: string;
  kind: "guest" | "user";
}

/** the signed-in person; the owner id of an account is its user id */
export interface Account {
  id: string;
  name: string;
  email: string;
  image: string | null;
  /** the address was confirmed (Google or a code): needed to write in the chat */
  emailVerified: boolean;
  /** when the session ends, epoch ms */
  sessionExpiresAt: number;
}

const memo = new WeakMap<Request, Promise<Account | null>>();

/** The account of the request's session cookie, or null (no cookie, expired, revoked, deleted). One lookup per request. */
export function accountOf(c: Context<AppEnv>): Promise<Account | null> {
  let found = memo.get(c.req.raw);
  if (!found) {
    found = lookup(c);
    memo.set(c.req.raw, found);
  }
  return found;
}

async function lookup(c: Context<AppEnv>): Promise<Account | null> {
  // a guest (no session cookie) costs no query at all
  if (!(c.req.header("Cookie") ?? "").includes(SESSION_COOKIE_NAME) || !c.env.BETTER_AUTH_SECRET) return null;
  try {
    const r = await c.var.auth().api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    // a refreshed session cookie goes back to the browser
    for (const cookie of r.headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
    const user = r.response?.user;
    const session = r.response?.session;
    return user && session ? { id: user.id, name: user.name, email: user.email, image: user.image ?? null, emailVerified: user.emailVerified === true, sessionExpiresAt: new Date(session.expiresAt).getTime() } : null;
  } catch {
    // a session cookie is present but the lookup failed: never fall back to the guest (a signed-in write would land in guest data)
    throw new ApiError(503, "AUTH_UNAVAILABLE", "Could not check your sign-in right now. Try again in a moment.");
  }
}

const guests = new WeakMap<Request, Promise<string | null>>();

/**
 * The guest of the cookie, unless it was merged into an account (D58): then the cookie is dead and the request is nobody's, so an old copy of
 * the cookie never reads the history that now belongs to the account. One primary-key read per guest request (none without a cookie).
 */
export function liveGuest(c: Context<AppEnv>): Promise<string | null> {
  let found = guests.get(c.req.raw);
  if (!found) {
    found = (async () => {
      const id = await guestOwner(c);
      if (!id) return null;
      const s = c.get("store");
      const row = (await s.batch([mergedGuard(s, id)]))[0]!.results[0];
      return row && row.merged_into == null ? id : null;
    })();
    guests.set(c.req.raw, found);
  }
  return found;
}

/** The owner of a read: the account of the session, else the live guest of the cookie, else nobody (nothing is created). */
export async function readOwner(c: Context<AppEnv>): Promise<string | null> {
  return (await accountOf(c))?.id ?? liveGuest(c);
}

/** The owner of a write: the account, else the cookie's guest or a new one (its cookie is set on the response). */
export async function writeOwner(c: Context<AppEnv>): Promise<Owner> {
  const account = await accountOf(c);
  if (!account) {
    // a cookie whose guest was merged away is replaced by a fresh guest
    const live = await liveGuest(c);
    return { id: await issueGuest(c, live === null), kind: "guest" };
  }
  // an account that is being deleted takes no more writes (they would only create rows the deletion can no longer remove)
  const row = await c.get("store").prepare("SELECT deleting_at FROM owners WHERE id = ?1", account.id).first<{ deleting_at: string | null }>();
  if (row?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
  return { id: account.id, kind: "user" };
}

/**
 * the guard of a guest owner that rides in the first batch of a route: a guest merged into an account (D58) is nobody, and so is a guest the
 * clean-up has started to remove (deleting_at, TG_008); the column keeps its name, any non-null value means "not live"
 */
export const mergedGuard = (s: Store, id: string): D1PreparedStatement => s.prepare("SELECT COALESCE(merged_into, deleting_at) AS merged_into FROM owners WHERE id = ?1", id);

/**
 * The owner of a read and the route's own read statements in ONE round trip (TG_006b, D94). An account needs no extra query. A guest with a
 * cookie carries the merged-guest check (liveGuest) as the first statement of the same batch and is nobody when it was merged: its results are
 * thrown away unread. No cookie or no valid owner costs no query at all; `build` is not called then.
 */
export async function readBatch(c: Context<AppEnv>, build: (owner: string) => D1PreparedStatement[]): Promise<{ owner: string | null; results: Array<D1Result<Record<string, unknown>>> }> {
  const s = c.get("store");
  const account = await accountOf(c);
  if (account) return { owner: account.id, results: await s.batch(build(account.id)) };
  const id = await guestOwner(c);
  if (!id) return { owner: null, results: [] };
  const [guard, ...results] = await s.batch([mergedGuard(s, id), ...build(id)]);
  const row = guard!.results[0];
  return row && row.merged_into == null ? { owner: id, results } : { owner: null, results: [] };
}
