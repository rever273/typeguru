import type { Context, Hono } from "hono";
import { GameBannerSwitchSchema } from "@typeguru/contracts";
import { isValidTimeZone } from "@typeguru/core";
import { isAdmin } from "../admin.js";
import { ApiError } from "../errors.js";
import { accountOf } from "../owner.js";
import { switchStatement, turnSwitchStatement } from "../siteSwitches.js";
import type { AppEnv, Deps } from "../types.js";
import { bodyOf } from "./appRequest.js";

/** The pages of administrators outside the world and the chat: the events service (D204) and the activity of the site. */
export function adminRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // the events service's own pages and reports (D204): for accounts with the role 'admin' only, and everybody else gets the same answer as for a
  // route that does not exist. The request goes on as it came, without cookies: the service trusts this check and is reachable from nowhere else.
  const adminService = async (c: Context<AppEnv>): Promise<Response> => {
    const account = await accountOf(c);
    if (!c.env.EVENTS || !account || !(await isAdmin(c.get("store"), account.id))) throw new ApiError(404, "NOT_FOUND", "Unknown API route");
    const url = new URL(c.req.url);
    const res = await c.env.EVENTS.fetch(`https://events.internal${url.pathname}${url.search}`, { method: "GET", headers: { Accept: c.req.header("accept") ?? "*/*", "Accept-Language": c.req.header("accept-language") ?? "" } });
    const out = new Response(res.body, res);
    out.headers.set("Cache-Control", "no-store");
    out.headers.set("X-Robots-Tag", "noindex");
    return out;
  };
  app.get("/admin/ads", adminService);
  app.get("/api/v1/admin/ads/*", adminService);

  // Lightweight role probe for the Top page; no profile or World data is returned.
  app.get("/api/v1/admin/activity-access", async (c) => {
    const account = await accountOf(c);
    const admin = !!account && await isAdmin(c.get("store"), account.id);
    c.header("Cache-Control", "no-store");
    return c.json({ admin });
  });

  // D276: the switch of the banner of the owner's game. The settings page asks for every account, so somebody else gets a plain "no", not an error
  app.get("/api/v1/admin/game-banner", async (c) => {
    const s = c.get("store");
    const account = await accountOf(c);
    c.header("Cache-Control", "no-store");
    if (!account || !(await isAdmin(s, account.id))) return c.json({ admin: false, on: false });
    return c.json({ admin: true, on: (await switchStatement(s, "game_banner").first()) !== null });
  });
  app.put("/api/v1/admin/game-banner", async (c) => {
    const s = c.get("store");
    const account = await accountOf(c);
    if (!account || !(await isAdmin(s, account.id))) throw new ApiError(404, "NOT_FOUND", "Unknown API route");
    const { on } = await bodyOf(c, GameBannerSwitchSchema);
    await turnSwitchStatement(s, "game_banner", on, deps.now().toISOString()).run();
    return c.json({ on });
  });

  // Private aggregate dashboard: only the existing administrator role can read it.
  app.get("/api/v1/admin/activity", async (c) => {
    const s = c.get("store");
    const account = await accountOf(c);
    if (!account || !(await isAdmin(s, account.id))) throw new ApiError(404, "NOT_FOUND", "Unknown API route");
    const now = deps.now();
    const since = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
    const requestedZone = c.req.query('tz') ?? 'UTC';
    if (!isValidTimeZone(requestedZone)) throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid time zone');
    const dateParts = new Intl.DateTimeFormat('en-CA', { timeZone: requestedZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const part = (name: string) => dateParts.find((p) => p.type === name)!.value;
    const today = `${part('year')}-${part('month')}-${part('day')}`;
    const day = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
    const filter = "o.merged_into IS NULL AND o.deleting_at IS NULL AND o.id NOT GLOB 'typeguru-temp-*'";
    const [summary, daily] = await s.batch([
      s.prepare(`SELECT COUNT(*) total, SUM(o.kind = 'guest') guests, SUM(o.kind = 'user') users,
        SUM(CASE WHEN o.kind = 'guest' AND EXISTS (SELECT 1 FROM key_lessons l WHERE l.owner_id = o.id AND l.status = 'completed') THEN 1 ELSE 0 END) guestsCompleted,
        SUM(o.last_seen_at >= ?1) active1, SUM(o.last_seen_at >= ?2) active7, SUM(o.last_seen_at >= ?3) active30,
        SUM(o.last_seen_at >= ?4) activeNow, SUM(o.last_seen_at >= ?5) activeHour,
        MAX(CASE WHEN NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = o.id AND r.role = 'admin') THEN o.last_seen_at END) lastSeen FROM owners o WHERE ${filter}`, since(1), since(7), since(30), new Date(now.getTime() - 10 * 60_000).toISOString(), new Date(now.getTime() - 60 * 60_000).toISOString()),
      s.prepare(`SELECT d.day, COUNT(DISTINCT d.owner_id) people, SUM(d.lessons) lessons, SUM(d.active_ms) activeMs
        FROM owner_daily d JOIN owners o ON o.id = d.owner_id
        WHERE ${filter} AND d.day >= ?1 AND d.day <= ?2 AND d.lessons > 0 GROUP BY d.day ORDER BY d.day`, day, today),
    ]);
    c.header("Cache-Control", "no-store");
    return c.json({ summary: summary!.results[0], daily: daily!.results, generatedAt: now.toISOString(), today });
  });
}
