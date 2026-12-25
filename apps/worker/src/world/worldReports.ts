import type { Hono } from "hono";
import { WorldPerfReportSchema, type WorldPerfReport, type WorldPerfReportRow } from "@typeguru/contracts";
import { hit, LIMITS } from "../limits.js";
import { readOwner } from "../owner.js";
import type { Row } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { administrator, smallBody } from "./worldRequest.js";
import { ruleError } from "./worldRules.js";

/** D157: lag reports, sent only when a person presses "Lag report", and their list for an administrator. */

/** D157: a lag report carries up to 24 request timings, and the cap on all reports of the last day */
const REPORT_BODY_BYTES = 8192;
const REPORTS_PER_DAY = 300;

export function reportRoute(app: Hono<AppEnv>, deps: Deps): void {
  // one validated report: numbers measured by the browser, the owner of the session (nothing is created for a visitor without a cookie),
  // and Cloudflare's country and data centre; at most 3 per IP in 10 minutes and 300 a day in all, kept 30 days (cleanup.ts)
  app.post("/api/v1/world/report", async (c) => {
    const body = await smallBody(c, WorldPerfReportSchema, REPORT_BODY_BYTES);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    const ip = c.req.header("CF-Connecting-IP");
    const [allowed, owner] = await Promise.all([ip ? hit(s, LIMITS.worldReportPerIp, ip, nowMs, c.env.BETTER_AUTH_SECRET) : Promise.resolve(true), readOwner(c)]);
    if (!allowed) throw ruleError("WORLD_RATE_LIMITED");
    const cf = (c.req.raw as Request & { cf?: { country?: unknown; colo?: unknown } }).cf;
    const code = (v: unknown, re: RegExp): string | null => (typeof v === "string" && re.test(v) ? v : null);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const [res] = await s.batch([
      s.prepare(
        `INSERT INTO world_perf_reports(id, owner_id, created_at, country, colo, report) SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE (SELECT COUNT(*) FROM world_perf_reports WHERE created_at >= ?7) < ?8`,
        id,
        owner,
        new Date(nowMs).toISOString(),
        code(cf?.country, /^[A-Z]{2}$/),
        code(cf?.colo, /^[A-Z]{3,4}$/),
        JSON.stringify(body),
        new Date(nowMs - 86_400_000).toISOString(),
        REPORTS_PER_DAY,
      ),
    ]);
    if (!res!.meta.changes) throw ruleError("WORLD_RATE_LIMITED");
    return c.json({ id });
  });
}

export function adminReportsRoute(app: Hono<AppEnv>): void {
  // the newest reports for an administrator (everybody else gets the unknown-route answer)
  app.get("/api/v1/world/admin/reports", async (c) => {
    await administrator(c);
    const rows = await c
      .get("store")
      .prepare(
        `SELECT r.id, r.created_at, r.country, r.colo, r.report, o.kind, u.name FROM world_perf_reports r LEFT JOIN owners o ON o.id = r.owner_id
         LEFT JOIN "user" u ON u.id = r.owner_id ORDER BY r.created_at DESC LIMIT 100`,
      )
      .all<Row>();
    const reports: WorldPerfReportRow[] = rows.results.map((r) => {
      let report: WorldPerfReport | null = null;
      try {
        report = WorldPerfReportSchema.parse(JSON.parse(String(r.report)));
      } catch {
        /* a report of an older shape: shown without its numbers */
      }
      return { id: String(r.id), at: String(r.created_at), name: r.name == null ? "" : String(r.name), kind: r.kind === "user" ? "user" : r.kind === "guest" ? "guest" : "none", country: r.country == null ? null : String(r.country), colo: r.colo == null ? null : String(r.colo), report };
    });
    return c.json({ reports });
  });
}
