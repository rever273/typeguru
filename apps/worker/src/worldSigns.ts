import type { Context, Hono } from "hono";
import { WorldSignRequestSchema, type WorldSign, type WorldSignTexts } from "@typeguru/contracts";
import { isNameBoard } from "@typeguru/core";
import { MONUMENTS } from "@typeguru/core/community";
import { isAdmin } from "./admin.js";
import { ApiError } from "./errors.js";
import { hit, LIMITS } from "./limits.js";
import { accountOf, type Account } from "./owner.js";
import { checkSignText } from "@typeguru/core/bad-words";
import type { AppEnv, Deps } from "./types.js";
import { smallBody } from "./world/worldRequest.js";

/**
 * D196: the texts of name boards (migration 0051). Anybody reads them; the first signed-in account with a confirmed address writes a board's
 * text and is then the only one who may change or erase it (an administrator may erase any). The writer comes from the session only. The text
 * is checked here (@typeguru/core/bad-words) and refused, never masked. Removing the board deletes its text (ON DELETE CASCADE).
 */

/** boards whose texts one request may ask for (the page asks for the boards in view, in batches) */
const SIGN_TEXTS_PER_REQUEST = 60;

/** D261: the writer of the name boards of finished wonders (community.ts): nobody changes or erases these, an administrator included */
export const SHARED_AUTHOR = "community";

const ID = /^[1-9][0-9]{0,15}$/;

export function signRoutes(app: Hono<AppEnv>, deps: Deps): void {
  const perIp = async (c: Context<AppEnv>): Promise<void> => {
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldInfoPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "WORLD_RATE_LIMITED", "Too many requests");
  };

  /** the board as the session sees it; null when the block is gone or is not a name board */
  const view = async (c: Context<AppEnv>, id: number, account: Account | null): Promise<WorldSign | null> => {
    const s = c.get("store");
    const [board, person] = await s.batch([
      s.prepare('SELECT b.type, b.x, b.y, b.z, t.text, t.author_id, u.name FROM world_blocks b LEFT JOIN world_sign_texts t ON t.block_id = b.id LEFT JOIN "user" u ON u.id = t.author_id WHERE b.id = ?1', id),
      s.prepare(
        "SELECT EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = ?1) AS blocked, EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?1 AND role = 'admin') AS admin, (SELECT mode FROM world_meta WHERE id = 1) AS mode",
        account?.id ?? "",
      ),
    ]);
    const row = board!.results[0];
    if (!row || !isNameBoard(String(row.type))) return null;
    const p = person!.results[0] ?? {};
    const text = row.text == null ? null : String(row.text);
    // by its place too: a wonder's board that lost its text (an administrator took it away and put another there) is nobody's to claim
    const wonders = MONUMENTS.some(({ board }) => board?.x === Number(row.x) && board.y === Number(row.y) && board.z === Number(row.z));
    if (wonders || (text !== null && row.author_id === SHARED_AUTHOR)) return { id, text, author: null, mine: false, canWrite: false, canErase: false, reason: "SIGN_TAKEN", shared: true };
    const mine = Boolean(account && text !== null && String(row.author_id) === account.id);
    const admin = Boolean(account && Number(p.admin) === 1);
    const reason: WorldSign["reason"] = !account
      ? "SIGN_IN_REQUIRED"
      : !account.emailVerified
        ? "EMAIL_NOT_VERIFIED"
        : Number(p.blocked) === 1 || p.mode === "read_only"
          ? "WORLD_BLOCKED"
          : text !== null && !mine
            ? "SIGN_TAKEN"
            : undefined;
    return { id, text, author: text === null || row.name == null ? null : String(row.name), mine, canWrite: reason === undefined, canErase: text !== null && (mine || admin), ...(reason ? { reason } : {}) };
  };

  // the texts of the boards in view: ids=1,2,3 (at most SIGN_TEXTS_PER_REQUEST); boards without a text are left out
  app.get("/api/v1/world/signs", async (c) => {
    const ids = [...new Set((c.req.query("ids") ?? "").split(",").filter(Boolean))];
    if (ids.length === 0 || ids.length > SIGN_TEXTS_PER_REQUEST || !ids.every((v) => ID.test(v))) throw new ApiError(400, "VALIDATION_ERROR", `ids must be 1-${SIGN_TEXTS_PER_REQUEST} block ids`);
    await perIp(c);
    const rows = await c
      .get("store")
      .prepare("SELECT block_id, text FROM world_sign_texts WHERE block_id IN (SELECT value FROM json_each(?1))", JSON.stringify(ids.map(Number)))
      .all<{ block_id: number; text: string }>();
    const out: WorldSignTexts = { signs: rows.results.map((r) => [Number(r.block_id), String(r.text)]) };
    return c.json(out);
  });

  // one board, with what the session may do with it
  app.get("/api/v1/world/sign/:id", async (c) => {
    const raw = c.req.param("id");
    if (!ID.test(raw)) throw new ApiError(400, "VALIDATION_ERROR", "A block id is needed");
    await perIp(c);
    const sign = await view(c, Number(raw), await accountOf(c));
    if (!sign) throw new ApiError(404, "STALE_TARGET", "This board is gone");
    return c.json(sign);
  });

  // write, change or erase (an empty text) a board's text
  app.post("/api/v1/world/sign", async (c) => {
    const body = await smallBody(c, WorldSignRequestSchema);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "SIGN_IN_REQUIRED", "Log in to write on a board");
    const s = c.get("store");
    if (!(await hit(s, LIMITS.worldSignPerAccount, account.id, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "WORLD_RATE_LIMITED", "Too many changes. Try again later");
    const verdict = checkSignText(body.text);
    if (!verdict.ok) throw new ApiError(422, verdict.code, verdict.code === "SIGN_TEXT_BLOCKED" ? "This text is not allowed on a board" : "Use up to 32 letters, digits and simple punctuation, without links");
    const before = await view(c, body.id, account);
    if (!before) throw new ApiError(404, "STALE_TARGET", "This board is gone");
    const owner = await s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", account.id).first<{ deleting_at: string | null }>();
    if (owner?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    const now = deps.now().toISOString();
    if (!verdict.text) {
      // erase: the author, or an administrator (moderation); a board without a text is already empty
      if (before.text === null) return c.json(before);
      if (!before.canErase) throw new ApiError(403, "SIGN_TAKEN", "Somebody else wrote on this board");
      const admin = !before.mine;
      if (admin && !(await isAdmin(s, account.id))) throw new ApiError(403, "SIGN_TAKEN", "Somebody else wrote on this board");
      await s.prepare("DELETE FROM world_sign_texts WHERE block_id = ?1 AND (author_id = ?2 OR ?3 = 1)", body.id, account.id, admin ? 1 : 0).run();
    } else {
      if (!before.canWrite) throw new ApiError(403, before.reason ?? "FORBIDDEN", "You cannot write on this board");
      // the first writer wins: a parallel first text of somebody else leaves this upsert without a change (checked below)
      const res = await s
        .prepare(
          `INSERT INTO world_sign_texts(block_id, text, author_id, created_at, updated_at) SELECT ?1, ?2, ?3, ?4, ?4 WHERE EXISTS (SELECT 1 FROM world_blocks WHERE id = ?1)
             AND EXISTS (SELECT 1 FROM "user" WHERE id = ?3) AND NOT EXISTS (SELECT 1 FROM owners WHERE id = ?3 AND deleting_at IS NOT NULL)
           ON CONFLICT(block_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at WHERE world_sign_texts.author_id = excluded.author_id`,
          body.id,
          verdict.text,
          account.id,
          now,
        )
        .run();
      if (!res.meta.changes) {
        const after = await view(c, body.id, account);
        if (!after) throw new ApiError(404, "STALE_TARGET", "This board is gone");
        throw new ApiError(403, "SIGN_TAKEN", "Somebody else wrote on this board");
      }
    }
    const after = await view(c, body.id, account);
    if (!after) throw new ApiError(404, "STALE_TARGET", "This board is gone");
    return c.json(after);
  });
}
