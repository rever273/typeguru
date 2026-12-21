import type { Context, Hono } from "hono";
import { levelFromTotal } from "@typeguru/core";
import { z } from "zod";
import { CHAT_MAX_WPM, CHAT_PAGE, ChatRoleSchema, type ChatHistory } from "@typeguru/contracts";
import { CHAT_REAUTH_MS, signIdentity, STAFF_MAX, type ChatIdentity } from "./chat.js";
import type { Env } from "./env.js";
import { ApiError } from "./errors.js";
import { hit, LIMITS, type Limit } from "./limits.js";
import { accountOf } from "./owner.js";
import type { AppEnv, Deps } from "./types.js";

export const CHAT_WS_PATH = "/api/v1/chat/ws";
const ROOM = "global";
const unavailable = (): ApiError => new ApiError(503, "CHAT_UNAVAILABLE", "Chat is not available right now");

function room(env: Env): DurableObjectStub {
  if (!env.CHAT) throw unavailable();
  return env.CHAT.get(env.CHAT.idFromName(ROOM));
}

/** tells the room that an account signed out, best effort: the room also stops listening to the identity at its own expiry */
export async function chatRevoke(env: Env, seed: string | null): Promise<void> {
  if (!seed || !env.CHAT) return;
  try {
    await room(env).fetch("https://chat.internal/revoke", { method: "POST", body: JSON.stringify({ seed }) });
  } catch {
    console.error(JSON.stringify({ chat: "revoke failed" }));
  }
}

/** removes a deleted account's messages, reports and sanctions from the room and closes its sockets; throws when the room did not do it (D87) */
export async function chatPurge(env: Env, seed: string | null): Promise<void> {
  if (!seed || !env.CHAT) return;
  const res = await room(env).fetch("https://chat.internal/purge", { method: "POST", body: JSON.stringify({ seed }) });
  if (!res.ok) throw new Error("chat purge refused");
}

/** puts a moderator's removal of a picture into the room's log and tells the open chats; best effort, the picture is already gone */
async function chatAvatarRemoved(env: Env, by: string, seed: string): Promise<void> {
  if (!env.CHAT) return;
  try {
    const res = await room(env).fetch("https://chat.internal/avatar-removed", { method: "POST", body: JSON.stringify({ by, seed }) });
    if (!res.ok) throw new Error("refused");
  } catch {
    console.error(JSON.stringify({ chat: "avatar log failed" }));
  }
}

/**
 * The chat endpoints (TG_007). The browser never talks to the room directly: the Worker checks the origin, limits connection attempts per IP,
 * resolves the account from the session cookie and hands the room a SIGNED identity (public seed, name, level, role, permission end). The room
 * trusts nothing else. A guest connects read-only.
 */
export function chatRoutes(app: Hono<AppEnv>, deps: Deps): void {
  type C = Context<AppEnv>;
  const ipLimit = async (c: C, limit: Limit): Promise<void> => {
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), limit, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many attempts. Try again later.");
  };

  app.get(CHAT_WS_PATH, async (c: C) => {
    if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.text("Expected a WebSocket", 426);
    const secret = c.env.BETTER_AUTH_SECRET;
    if (!secret || secret.length < 32 || !c.env.APP_URL) throw unavailable();
    // a browser always sends Origin on a WebSocket: only this site's own pages may connect
    if (c.req.header("Origin") !== new URL(c.env.APP_URL).origin) throw new ApiError(403, "FORBIDDEN_ORIGIN", "Cross-site requests are not allowed");
    const stub = room(c.env);
    await ipLimit(c, LIMITS.chatConnectPerIp);
    // real time, not the injected clock: the room compares it with its own clock
    const now = Date.now();
    const account = await accountOf(c);
    let identity: ChatIdentity = { seed: null, name: "Guest", level: 0, role: null, canSend: false, exp: null, iat: now };
    if (account) {
      const s = c.get("store");
      // a language whose state is being rebuilt holds only the lessons folded so far: its XP is the ledger's and its speed waits
      const row = (await s.batch([s.prepare("SELECT (SELECT COALESCE(SUM(xp_total), 0) FROM owner_state WHERE owner_id = ?1 AND rebuild_cursor IS NULL) + (SELECT COALESCE(SUM(x.amount), 0) FROM owner_state o JOIN key_lessons l ON l.owner_id = o.owner_id AND l.lang = o.lang AND l.status = 'completed' JOIN xp_events x ON x.lesson_id = l.id WHERE o.owner_id = ?1 AND o.rebuild_cursor IS NOT NULL) AS xp, (SELECT MAX(chars_correct_total * 12000.0 / active_ms_total) FROM owner_state WHERE owner_id = ?1 AND active_ms_total > 0 AND rebuild_cursor IS NULL) AS wpm, (SELECT role FROM user_roles WHERE user_id = ?1) AS role, (SELECT deleting_at FROM owners WHERE id = ?1) AS deleting", account.id)]))[0]!.results[0];
      const role = ChatRoleSchema.safeParse(row?.role);
      const wpm = Math.round(Number(row?.wpm ?? 0));
      identity = {
        seed: await s.publicSeed(account.id),
        name: account.name,
        level: levelFromTotal(Number(row?.xp ?? 0)).level,
        role: role.success ? role.data : null,
        // the average practice speed of the fastest language (the figure the profile shows as the average), not one lesson's
        ...(wpm >= 1 ? { wpm: Math.min(CHAT_MAX_WPM, wpm) } : {}),
        // writing needs a verified identity and an account that is not being deleted
        canSend: account.emailVerified && !row?.deleting,
        // a session end that cannot be read counts as now: the person reconnects at once and is checked again
        exp: Math.min(Number.isFinite(account.sessionExpiresAt) ? account.sessionExpiresAt : now, now + CHAT_REAUTH_MS),
        iat: now,
      };
      if (!identity.seed) throw unavailable();
      // a moderator also gets the seeds of everybody who holds a role, so the room can refuse to sanction staff who are offline (D91)
      if (identity.role) {
        const staff = (await s.batch([s.prepare("SELECT user_id FROM user_roles WHERE user_id <> ?1 LIMIT ?2", account.id, STAFF_MAX)]))[0]!.results;
        identity.staff = (await Promise.all(staff.map((x) => s.publicSeed(String(x.user_id))))).filter((x): x is string => x !== null);
      }
    }
    const headers = new Headers({ Upgrade: "websocket", "X-Chat-Identity": await signIdentity(secret, identity) });
    // the room sees nothing of the request but the upgrade and the signed identity (no cookie, no address)
    return stub.fetch("https://chat.internal/ws", { headers });
  });

  // a moderator takes somebody's picture away. The role is read from the database now (not from a chat identity), the person is named by the
  // public seed, and staff cannot be targeted (D91). The mode "default" also keeps the Google picture from coming back at the next sign-in.
  app.post("/api/v1/moderation/avatar/remove", async (c: C) => {
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in first");
    const s = c.get("store");
    const mine = (await s.batch([s.prepare("SELECT r.role FROM user_roles r JOIN owners o ON o.id = r.user_id WHERE r.user_id = ?1 AND o.deleting_at IS NULL", account.id)]))[0]!.results[0];
    if (!ChatRoleSchema.safeParse(mine?.role).success) throw new ApiError(403, "FORBIDDEN", "Only moderators can do that");
    const body = z.object({ seed: z.string().regex(/^[0-9a-f]{24}$/) }).strict().safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "VALIDATION_ERROR", "Request is invalid");
    const { seed } = body.data;
    const target = (await s.batch([s.prepare("SELECT p.user_id, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = p.user_id) AS staff FROM user_profile p JOIN owners o ON o.id = p.user_id WHERE p.avatar_seed = ?1 AND o.deleting_at IS NULL", seed)]))[0]!.results[0];
    if (!target) throw new ApiError(404, "NOT_FOUND", "Unknown person");
    if (target.staff) throw new ApiError(403, "FORBIDDEN", "You cannot moderate a moderator");
    const now = deps.now().toISOString();
    // only somebody who has a picture and is not being deleted is touched (the profile first: its guard reads the picture)
    const guard = 'EXISTS (SELECT 1 FROM "user" u JOIN owners o ON o.id = u.id WHERE u.id = ?1 AND u.image IS NOT NULL AND o.deleting_at IS NULL)';
    const results = await s.batch([
      s.prepare(`UPDATE user_profile SET avatar_mode = 'default', updated_at = ?2 WHERE user_id = ?1 AND ${guard}`, String(target.user_id), now),
      s.prepare(`UPDATE "user" SET image = NULL, updatedAt = ?2 WHERE id = ?1 AND ${guard}`, String(target.user_id), now),
    ]);
    const removed = Boolean(results[1]?.meta.changes);
    const by = await s.publicSeed(account.id);
    if (removed && by) await chatAvatarRemoved(c.env, by, seed);
    return c.json({ removed });
  });

  // the newest page, or the page before a message id: public, small, and the only way to read when the room is full
  app.get("/api/v1/chat/history", async (c: C) => {
    const raw = c.req.query("before");
    if (raw !== undefined && !/^\d{1,15}$/.test(raw)) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
    const stub = room(c.env);
    await ipLimit(c, LIMITS.chatHistoryPerIp);
    // an exhausted quota or a fault of the room is a plain 503; the page shows the status and practice is unaffected
    const body = await stub
      .fetch(`https://chat.internal/history${raw ? `?before=${raw}` : ""}`)
      .then((res) => (res.ok ? (res.json() as Promise<ChatHistory>) : Promise.reject(new Error("room"))))
      .catch(() => {
        throw unavailable();
      });
    return c.json({ messages: body.messages.slice(-CHAT_PAGE), more: body.more } satisfies ChatHistory);
  });
}
