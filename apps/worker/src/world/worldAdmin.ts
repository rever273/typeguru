import type { Hono } from "hono";
import { WorldBanRequestSchema, type WorldAdminUser } from "@typeguru/contracts";
import { CARE } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { n, type Row } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { marksSince } from "../worldCare.js";
import { administrator, smallBody } from "./worldRequest.js";

/** D151: administrators stop (and let again) the edits of an account or a guest; everybody else gets the unknown-route answer. */

const adminUserOf = (r: Row): WorldAdminUser => ({ id: String(r.id), name: r.name == null ? "" : String(r.name), built: n(r.built), banned: r.since != null, ...(r.since != null ? { since: String(r.since) } : {}), ...(n(r.guest) === 1 ? { guest: true } : {}), ...(n(r.marks) >= CARE.complaints ? { paused: true } : {}), ...(n(r.admin) === 1 ? { admin: true } : {}) });
// D209: a guest's name on the Top boards and in the world: "Guest-" and the first ten characters of its seed, upper case (see seed.ts guestDisplayName)
const GUEST_NAME_SQL = "('Guest-' || upper(substr(l.seed, 2, 10)))";

export function banRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // accounts and guests whose display name contains the text (the busiest builders first). A part of a guest's name (its id on the Top
  // boards) finds it too; D209: the ban window used to look at accounts only
  app.get("/api/v1/world/admin/users", async (c) => {
    await administrator(c);
    const q = (c.req.query("q") ?? "").trim().slice(0, 40);
    if (!q) return c.json({ users: [] });
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const s = c.get("store");
    const [accounts, guests] = await s.batch([
      s.prepare(
        `SELECT u.id, u.name, COALESCE(w.built, 0) AS built, b.created_at AS since, 0 AS guest, (SELECT COUNT(*) FROM world_removal_marks m WHERE m.owner_id = u.id AND m.created_ms > ?2) AS marks, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin') AS admin FROM "user" u LEFT JOIN world_wallet w ON w.owner_id = u.id
         LEFT JOIN world_blocked b ON b.owner_id = u.id WHERE u.name LIKE ?1 ESCAPE '\\' ORDER BY built DESC, u.name LIMIT 12`,
        like,
        marksSince(deps.now().getTime()),
      ),
      s.prepare(
        `SELECT l.user_id AS id, ${GUEST_NAME_SQL} AS name, COALESCE(w.built, 0) AS built, b.created_at AS since, 1 AS guest FROM leaderboard l
         JOIN owners o ON o.id = l.user_id AND o.kind = 'guest' AND o.merged_into IS NULL AND o.deleting_at IS NULL
         LEFT JOIN world_wallet w ON w.owner_id = l.user_id LEFT JOIN world_blocked b ON b.owner_id = l.user_id
         WHERE l.seed GLOB 'g*' AND ${GUEST_NAME_SQL} LIKE ?1 ESCAPE '\\' ORDER BY built DESC, name LIMIT 12`,
        like,
      ),
    ]);
    const users = [...accounts!.results, ...guests!.results].sort((a, b) => n(b.built) - n(a.built) || String(a.name).localeCompare(String(b.name))).slice(0, 12);
    return c.json({ users: users.map(adminUserOf) });
  });

  // the people that are stopped now (accounts and guests), the newest first
  app.get("/api/v1/world/admin/bans", async (c) => {
    await administrator(c);
    const rows = await c
      .get("store")
      .prepare(
        `SELECT b.owner_id AS id, COALESCE(u.name, CASE WHEN l.seed GLOB 'g*' THEN ${GUEST_NAME_SQL} END) AS name, COALESCE(w.built, 0) AS built, b.created_at AS since, u.id IS NULL AS guest
         FROM world_blocked b LEFT JOIN "user" u ON u.id = b.owner_id LEFT JOIN leaderboard l ON l.user_id = b.owner_id
         LEFT JOIN world_wallet w ON w.owner_id = b.owner_id ORDER BY b.created_at DESC LIMIT 500`,
      )
      .all<Row>();
    // D226: and the people whose removals are paused: they wait for an administrator's word, so they are listed first
    const paused = await c
      .get("store")
      .prepare(
        `SELECT p.id, u.name, COALESCE(w.built, 0) AS built, p.marks FROM (SELECT owner_id AS id, COUNT(*) AS marks FROM world_removal_marks WHERE created_ms > ?1 GROUP BY owner_id HAVING COUNT(*) >= ${CARE.complaints}) p
         LEFT JOIN "user" u ON u.id = p.id LEFT JOIN world_wallet w ON w.owner_id = p.id LIMIT 100`,
        marksSince(deps.now().getTime()),
      )
      .all<Row>();
    const waiting = new Set(paused.results.map((r) => String(r.id)));
    return c.json({ users: [...paused.results.filter((r) => !rows.results.some((b) => b.id === r.id)), ...rows.results.map((r) => ({ ...r, marks: waiting.has(String(r.id)) ? CARE.complaints : 0 }))].map(adminUserOf) });
  });

  // stops or lets again; an administrator cannot be stopped. D209: a guest can be stopped too (its ban moves to its account in the merge)
  app.post("/api/v1/world/admin/ban", async (c) => {
    const me = await administrator(c);
    const body = await smallBody(c, WorldBanRequestSchema);
    const s = c.get("store");
    if (!body.banned) {
      await s.prepare("DELETE FROM world_blocked WHERE owner_id = ?1", body.userId).run();
      return c.json({ ok: true });
    }
    const [user, role] = await s.batch([
      s.prepare("SELECT 1 AS yes WHERE EXISTS (SELECT 1 FROM \"user\" WHERE id = ?1) OR EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND kind = 'guest' AND merged_into IS NULL AND deleting_at IS NULL)", body.userId),
      s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", body.userId),
    ]);
    if (!user!.results.length) throw new ApiError(404, "USER_NOT_FOUND", "There is no such account or guest");
    if (role!.results.length || body.userId === me) throw new ApiError(403, "FORBIDDEN", "An administrator cannot be stopped");
    await s.prepare("INSERT OR IGNORE INTO world_blocked(owner_id, created_at) VALUES (?1, ?2)", body.userId, deps.now().toISOString()).run();
    return c.json({ ok: true });
  });
}
