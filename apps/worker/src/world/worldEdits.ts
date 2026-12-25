import type { Context } from "hono";
import type { WorldActionResult } from "@typeguru/contracts";
import { ApiError } from "../errors.js";
import { hit, LIMITS } from "../limits.js";
import { accountOf, liveGuest } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import type { AppEnv } from "../types.js";
import { isOverdraft } from "../worldLetters.js";
import { changeOf, figuresOf, META_SQL, WALLET_SQL, walletOf } from "./worldRows.js";
import { ruleCodeOf, ruleError } from "./worldRules.js";

/** The frame of every paid change of TypeWorld: whose it is, its request limit, and its one insert into world_actions. */

/** the request limit of each paid change, being counted while its route reads */
const gates = new WeakMap<Request, Promise<ApiError | null>>();
/** the refusal of the request limit, or null when it is not reached (or the route counts none) */
const overLimit = (c: Context<AppEnv>): Promise<ApiError | null> => gates.get(c.req.raw) ?? Promise.resolve(null);

/**
 * the session owner of a paid change; permanent home writes require an account. D152: its request limit is counted while the route reads (one round trip
 * less for every change): `act` waits for it before anything is written. The promise never rejects (it resolves to the refusal), so a
 * route that ends before `act` leaves no unhandled rejection.
 */
export async function actor(c: Context<AppEnv>, allowGuest = false): Promise<string> {
  const account = await accountOf(c);
  const owner = account?.id ?? (allowGuest ? await liveGuest(c) : null);
  if (!owner) throw new ApiError(401, "SIGN_IN_REQUIRED", "Finish a typing lesson to earn building points, or log in");
  const s = c.get("store");
  const ip = c.req.header("CF-Connecting-IP");
  const now = c.get("deps").now().getTime();
  const secret = c.env.BETTER_AUTH_SECRET;
  const allowed = !account && ip
    ? hit(s, LIMITS.worldGuestPerIp, ip, now, secret).then((ok) => ok && hit(s, LIMITS.worldPerAccount, owner, now, secret))
    : hit(s, LIMITS.worldPerAccount, owner, now, secret);
  const gate = allowed.then(
    (ok) => (ok ? null : ruleError("WORLD_RATE_LIMITED")),
    (e: unknown) => (e instanceof ApiError ? e : new ApiError(500, "INTERNAL_ERROR", "The request limit could not be checked")),
  );
  gates.set(c.req.raw, gate);
  // the counter is written even when the route answers before waiting for it
  try {
    c.executionCtx.waitUntil(gate);
  } catch {
    /* no execution context (tests) */
  }
  return owner;
}
/** D152: a change refused before `act` (a wrong block, a bad shape) still answers the request limit first when it is reached */
export async function limited(c: Context<AppEnv>, route: () => Promise<Response>): Promise<Response> {
  try {
    return await route();
  } catch (e) {
    throw (await overLimit(c)) ?? e;
  }
}
/** the account's request limit, awaited before a write of a route that has no `act` (home start, plant and settings) */
export async function gate(c: Context<AppEnv>): Promise<void> {
  const over = await overLimit(c);
  if (over) throw over;
}

/** one paid change of a route */
interface Edit {
  owner: string;
  requestId: string;
  /** is the stored action of this request id this very change? */
  same: (r: Row) => boolean | Promise<boolean>;
  /** the route's own reads and refusals, before anything is written */
  check: () => Promise<void>;
  insert: () => D1PreparedStatement;
  /** D191: writes that belong to the change (letters paid or given back), in the same transaction right after the insert */
  extra?: () => D1PreparedStatement[];
  /** D226: the insert may carry a limit of its own and then add nothing; what to answer in that case */
  over?: () => Promise<ApiError>;
}

/** the outcome of a request id, if it has one */
const outcomeRead = (s: Store, owner: string, requestId: string): D1PreparedStatement =>
  s.prepare("SELECT id, kind, x, y, z, type, rot, block_id FROM world_actions WHERE owner_id = ?1 AND request_id = ?2", owner, requestId);
const outcome = (replayed: boolean, action: Row, wallet: D1Result<Row>, meta: D1Result<Row>): WorldActionResult =>
  ({ replayed, change: changeOf(action), wallet: walletOf(wallet.results[0]), figures: figuresOf(meta.results[0]) });

/** when a daily limit lets one more removal through: a day after the oldest one it counts */
export const limitEnds = (oldest: { created_ms: number } | null): string | null => (oldest ? new Date(oldest.created_ms + 86_400_000).toISOString() : null);

/**
 * One paid change: the guard, an earlier record of the same request id, the target; then ONE insert (the trigger checks and applies it)
 * with the wallet and figures read in the same transaction. A refusal changes nothing and costs nothing.
 */
export async function act(c: Context<AppEnv>, { owner, requestId, same, check, insert, extra, over }: Edit): Promise<WorldActionResult> {
  const s = c.get("store");
  const stored = async (): Promise<WorldActionResult | null> => {
    const [guard, prior, wallet, meta] = await s.batch([s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner), outcomeRead(s, owner, requestId), s.prepare(WALLET_SQL, owner), s.prepare(META_SQL)]);
    // an account that is being deleted takes no more writes
    if (guard!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    const row = prior!.results[0];
    if (!row) return null;
    if (!(await same(row))) throw new ApiError(409, "REQUEST_REUSED", "This request id was used for another change");
    return outcome(true, row, wallet!, meta!);
  };
  // D152: the request limit, the stored outcome of this request id and the route's own reads of the map run side by side (one round
  // trip instead of three). A retry of a change that went through is answered with its stored outcome even if the price changed since
  // (the check's refusal is then ignored); a new change must pass the check
  const [limited, earlier, refused] = await Promise.all([
    overLimit(c),
    stored(),
    check().then(
      () => null,
      (e: unknown) => e,
    ),
  ]);
  if (limited) throw limited;
  if (earlier) return earlier;
  if (refused) throw refused;
  let results: Array<D1Result<Row>>;
  const extras = extra?.() ?? [];
  try {
    results = await s.batch([insert(), ...extras, outcomeRead(s, owner, requestId), s.prepare(WALLET_SQL, owner), s.prepare(META_SQL)]);
  } catch (e) {
    const code = ruleCodeOf(e);
    // a parallel copy of this very request may have committed first (the trigger runs before the UNIQUE check): its stored outcome
    if (code) {
      const parallel = await stored();
      if (parallel) return parallel;
    }
    if (code === "DESTROY_LIMIT") {
      const oldest = await s.prepare("SELECT created_ms FROM world_actions WHERE owner_id = ?1 AND foreign_destroy = 1 AND created_ms > ?2 ORDER BY created_ms LIMIT 1", owner, c.get("deps").now().getTime() - 86_400_000).first<{ created_ms: number }>();
      throw ruleError(code, { retryAt: limitEnds(oldest) });
    }
    if (code === "NOT_ENOUGH_POINTS") {
      const w = await s.prepare(WALLET_SQL, owner).first<Row>();
      throw ruleError(code, { balance: n(w?.balance) });
    }
    if (code) throw ruleError(code);
    // the same request id committed by a parallel call (UNIQUE owner + request): its stored outcome
    const again = await stored();
    if (again) return again;
    // D191: the album no longer held the letters (spent by a parallel build)
    if (extras.length && isOverdraft(e)) throw ruleError("NOT_ENOUGH_LETTERS");
    throw e;
  }
  const [action, wallet, meta] = results.slice(-3);
  if (!action!.results.length) throw over ? await over() : new Error("the change was not written");
  return outcome(false, action!.results[0]!, wallet!, meta!);
}
