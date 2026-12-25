import type { Hono } from "hono";
import { getAuth } from "../auth.js";
import { CHAT_WS_PATH } from "../chatRoutes.js";
import { ApiError } from "../errors.js";
import { advanceMerges, defaultMerge } from "../merge.js";
import { accountOf } from "../owner.js";
import { Store } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** What surrounds every route: the store and the session of the request, the origin check, timings, the unfinished guest merge, errors as JSON. */

/** D157: requests slower than this are written to Workers Logs */
const SLOW_REQUEST_MS = 500;
/** the path of a slow request without its ids: after the /api/v1 prefix, every segment with a digit becomes ":n" */
export const slowPath = (path: string): string => path.replace(/^(\/api\/v\d+)?(.*)$/, (_, prefix: string | undefined, rest: string) => (prefix ?? "") + rest.replace(/\/[^/]*\d[^/]*/g, "/:n"));

export function middleware(app: Hono<AppEnv>, deps: Deps): void {
  // the one page outside /api the Worker answers (D204): the session is read the same way
  app.use("/admin/ads", async (c, next) => {
    c.set("store", new Store(c.env.DB, c.env));
    c.set("deps", deps);
    c.set("auth", () => getAuth(c.env, deps.fetch));
    await next();
  });

  app.use("/api/*", async (c, next) => {
    c.set("store", new Store(c.env.DB, c.env));
    c.set("deps", deps);
    c.set("auth", () => getAuth(c.env, deps.fetch));
    // a write must come from this site: a cross-site page cannot make the browser send one that passes (the cookie is SameSite=Lax too)
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      if (origin && origin !== new URL(c.req.url).origin) throw new ApiError(403, "FORBIDDEN_ORIGIN", "Cross-site requests are not allowed");
    }
    // the WebSocket upgrade answer must reach the browser untouched (a copy of it would lose the socket)
    if (new URL(c.req.url).pathname === CHAT_WS_PATH) return next();
    const started = Date.now();
    await next();
    // everything is private to its request, except a found avatar, which sets its own public lifetime
    if (!c.res.headers.get("Cache-Control")?.startsWith("public,")) c.header("Cache-Control", "no-store");
    const s = c.get("store");
    // Server-Timing (shown in the browser's developer tools, nothing is stored): the whole request and the time spent waiting for
    // database batches with their number (batches of the auth library are not counted). Measures the cost of distance to the database.
    const took = Date.now() - started;
    c.header("Server-Timing", `app;dur=${took}, db;dur=${s.dbMs};desc="${s.queries} batches"`);
    // D157: a slow request leaves one line in Workers Logs (free, kept 3 days): the route with numbers in its path hidden, the times and the
    // Cloudflare data centre; no owner, IP or query string (every path segment with a digit is hidden: coordinates, lesson ids, avatar seeds)
    if (took >= SLOW_REQUEST_MS) {
      const colo = (c.req.raw as Request & { cf?: { colo?: unknown } }).cf?.colo;
      console.log(JSON.stringify({ slow: `${c.req.method} ${slowPath(new URL(c.req.url).pathname)}`, status: c.res.status, ms: took, dbMs: s.dbMs, batches: s.queries, colo: typeof colo === "string" ? colo : null }));
    }
    if (c.env.LOG_DB_META === "1") {
      c.header("X-Db-Rows", `read=${s.rowsRead};written=${s.rowsWritten};queries=${s.queries}`);
      console.log(JSON.stringify({ route: `${c.req.method} ${new URL(c.req.url).pathname}`, status: c.res.status, rowsRead: s.rowsRead, rowsWritten: s.rowsWritten, queries: s.queries, ms: Date.now() - started }));
    }
  });

  // an account with an unfinished guest merge continues it here, a few pages per request (D59); a failure never stops the request itself
  app.use("/api/v1/*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    // not on the lesson's own writes (they are correct meanwhile), not on the deletion (which cancels the merge), not for anonymous config, not on the public Top read and avatars (one page asks for many).
    // TypeWorld: only /world/state (opening the page, the map every minute) moves a merge on; the poll, chunk reads and every change skip
    // the check, one database round trip less per block (a merge never changes the map; the guest's points join the wallet when it ends)
    if (!path.startsWith("/api/v1/avatars/") && path !== "/api/v1/auth/config" && path !== "/api/v1/arrival" && path !== "/api/v1/account/delete" && path !== "/api/v1/top/practice" && path !== "/api/v1/top/test" && path !== "/api/v1/top/profile" && path !== "/api/v1/top/builders" && !(path.startsWith("/api/v1/world/") && path !== "/api/v1/world/state") && !(path.startsWith("/api/v1/keys/") && (path.endsWith("/complete") || path.endsWith("/abort")))) {
      const account = await accountOf(c);
      if (account) {
        try {
          const r = await advanceMerges(c.get("store"), account.id, deps.now().toISOString(), deps.merge ?? defaultMerge, deps.rebuild);
          c.set("mergeBusy", r.busy);
        } catch {
          console.error(JSON.stringify({ merge: "failed" }));
        }
      }
    }
    await next();
  });

  app.onError((err, c) => {
    const apiError = err instanceof ApiError ? err : null;
    if (c.req.method === "POST" && /^\/api\/v1\/keys\/[^/]+\/complete$/.test(c.req.path)) {
      // A request reference correlates a reported failure without logging lesson text, IDs or a request body.
      const requestId = crypto.randomUUID();
      const database = !apiError && /\bD1_(?:ERROR|EXEC_ERROR)\b/.test(err.message);
      const cause = database ? (/\bSQLITE_[A-Z0-9_]+\b/.exec(err.message)?.[0] ?? (/quota|limit exceeded/i.test(err.message) ? "D1_QUOTA" : "D1_ERROR")) : undefined;
      console.warn(JSON.stringify({ event: "lesson_save_failed", requestId, stage: c.get("lessonSaveStage") ?? "request", status: apiError?.status ?? 500, code: apiError?.code ?? "INTERNAL", cause }));
      c.header("X-Request-Id", requestId);
    } else if (!apiError) {
      console.error(JSON.stringify({ error: err.message }));
    }
    if (apiError) return c.json({ error: { code: apiError.code, message: apiError.message, details: apiError.details ?? null } }, apiError.status);
    return c.json({ error: { code: "INTERNAL", message: "Internal server error", details: null } }, 500);
  });

  // an unknown API path is a JSON 404, never the page of the app
  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Unknown API route", details: null } }, 404));
}
