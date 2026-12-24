import { Hono, type Context } from "hono";
import { z } from "zod";
import { layoutRecord, PracticeSettingsUpdateSchema, RecommendationActionSchema, settingsForLayout, WORLD_LESSON_FIREWORK_COOLDOWN_MS } from "@typeguru/contracts";
import { currentKeysOf, issuedTrainingTargets, recommendTraining, trainingConfiguration, TRAINING_POLICY, type OwnerState } from "@typeguru/core";
import { providerAvatar } from "./avatar.js";
import { ArrivalSchema, checkDisplayName, DeleteAccountRequestSchema, ProfileUpdateSchema, StatsDaysSchema, TypingAbortRequestSchema, TypingKeysCompleteRequestSchema, TypingTestCompleteRequestSchema, TEST_MINUTES, TEST_TOP_MIN_ACCURACY, TypingSettingsSchema, TYPING_KEYS_STATE_RULES_VERSION, TYPING_KEYS_XP_VERSION, type TypingKeysResult, type TypingKeyToken, type TypingLanguage, TypingLanguageSchema, type TestBook, type TestTyped, type TestWord, type TypingTestResult, type TypingTestStartResponse } from "@typeguru/contracts";
import { abortCounters, completeLessonFrom, completeTest, planTestWords, testLength, testTokens, lessonText, dailyDelta, emptyState, filterReportKeySpeeds, isPlainText, isValidTimeZone, keysOverviewFrom, LessonRuleError, levelFromTotal, localDateIn, planLessonFrom, STATE_FORMAT_VERSION, statsFrom, STATS_LESSONS, windowStart } from "@typeguru/core";
import type { ZodType } from "zod";
import { assetBooks, randomPassages } from "./books.js";
import { ApiError } from "./errors.js";
import { getAuth } from "./auth.js";
import { authRoutes } from "./authRoutes.js";
import { topRoutes } from "./topRoutes.js";
import { chatRoutes, CHAT_WS_PATH } from "./chatRoutes.js";
import { chatSurveyRoutes } from "./chatSurvey.js";
import { lessonFirework, WORLD_FIREWORK_INSERT_SQL } from "./lessonFirework.js";
import { worldAwardStatements, worldRoutes } from "./world.js";
import { communityQueueStatements, communityRoutes, runCommunity } from "./community.js";
import { deleteAccount } from "./accountDelete.js";
import { hit, LIMITS } from "./limits.js";
import { isAdmin } from "./admin.js";
import { arrivalStatements, deliverAfter, eventsOn, goneStatements, lessonCompletedStatement, practiceStartedStatement } from "./events.js";
import { advanceMerges, defaultMerge, ownerTag } from "./merge.js";
import { guestOwner, issueGuest } from "./guest.js";
import { accountOf, liveGuest, mergedGuard, readBatch, readOwner, writeOwner as resolveWriteOwner, type Owner } from "./owner.js";
import { isDevEnv } from "./env.js";
import { mailSink, outsideFetch } from "./mail.js";
import type { AppEnv, Deps } from "./types.js";
import { keyData } from "./keyData.js";
import { legacyOpenedLetters, packReport, unpackReport } from "./packReport.js";
import { defaultRebuild, loadState, resolveState } from "./ownerState.js";
import { answerRecommendation, claimRecommendation, mergeSettings, settingsRevision, trainingFreshAfter, updatePracticeSettings } from "./trainingSettings.js";
import {
  dayActiveStatement,
  abortLessonStatement,
  activeOf,
  addDailyStatement,
  completeLessonStatement,
  dailyOf,
  dailyWindowStatement,
  ensureOwnerStatement,
  insertLessonStatement,
  insertXpStatement,
  interruptActiveStatement,
  latestCompletedStatement,
  latestFinishedStatement,
  practisedStatement,
  lessonStatement,
  newStateStatement,
  rebuildingReportStatement,
  parseSettings,
  reminderStatement,
  recordOf,
  saveSettingsStatement,
  profileStatement,
  saveStateStatement,
  settingsStatement,
  stateStatement,
  ownerStatesStatement,
  stateOfRow,
  Store,
  upsertLeaderboardStatements,
  testBoardFromTestStatement,
  upsertGuestLevelStatement,
  xpStatement,
  ledgerXpStatement,
} from "./store.js";

export type { Deps } from "./types.js";

/** 64 random bits as 16 hex characters (a UUID is 36): the id sits in two tables and four indexes, so every character is paid several times per lesson (D99) */
const compactId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

const defaultDeps: Deps = { now: () => new Date(), newId: () => compactId(), random: Math.random, rebuild: defaultRebuild, fetch: outsideFetch, pause: (ms) => new Promise((ok) => setTimeout(ok, ms)), books: assetBooks };
/** the largest request body the API reads */
const MAX_BODY_BYTES = 64 * 1024;

type AppContext = Context<AppEnv>;

const notFound = (): ApiError => new ApiError(404, "LESSON_NOT_FOUND", "Unknown Key Builder lesson");

async function bodyOf<T>(c: AppContext, schema: ZodType<T>, optional = false): Promise<T> {
  // a declared size is refused before anything is read; the check after reading covers chunked bodies
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  let json: unknown = {};
  if (text.trim() !== "" || !optional) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "The request body is not valid JSON");
    }
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

function zone(name: string | undefined): string {
  const tz = name ?? "UTC";
  if (!isValidTimeZone(tz)) throw new ApiError(422, "TIMEZONE_INVALID", `Unknown time zone ${tz}`);
  return tz;
}

function rules<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof LessonRuleError) throw new ApiError(400, e.code, e.message);
    throw e;
  }
}

async function recoverReportedOpen(state: OwnerState, row: Record<string, unknown> | undefined): Promise<void> {
  if (state.training.count || !state.lastLessonId || row?.last_lesson_id !== state.lastLessonId) return;
  for (const key of await legacyOpenedLetters(row)) if (!state.openEver.includes(key)) state.openEver.push(key);
}

/** D157: requests slower than this are written to Workers Logs */
const SLOW_REQUEST_MS = 500;
/** the path of a slow request without its ids: after the /api/v1 prefix, every segment with a digit becomes ":n" */
export const slowPath = (path: string): string => path.replace(/^(\/api\/v\d+)?(.*)$/, (_, prefix: string | undefined, rest: string) => (prefix ?? "") + rest.replace(/\/[^/]*\d[^/]*/g, "/:n"));

/** the text of a page that does not say what was typed: a minute of plain words */
const UNTYPED_CHOICE: TestTyped = { kind: "words", minutes: 1, capitals: false, punctuation: false, numbers: false };

export function createApp(overrides: Partial<Deps> = {}): Hono<AppEnv> {
  const deps: Deps = { ...defaultDeps, ...overrides };
  const app = new Hono<AppEnv>();

  // a write: the signed-in account, else the guest of the cookie. A request that would create a NEW guest row is limited per IP (D24):
  // the limiter counts only requests without a valid guest cookie, so a returning guest or an account is never affected.
  const writeOwner = async (c: AppContext): Promise<Owner> => {
    if (!(await accountOf(c)) && !(await liveGuest(c))) {
      const ip = c.req.header("CF-Connecting-IP");
      if (ip && !(await hit(c.get("store"), LIMITS.newGuestPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many new visitors from this network. Try again later.");
    }
    return resolveWriteOwner(c);
  };

  // a write whose first batch is a read of the route: the owner checks ride in that batch (an account that is being deleted takes no writes, a guest
  // merged away is replaced), so a known owner costs no extra round trip (TG_006b, D94). Only the READ is in the batch; nothing is written before the guards pass.
  const writeBatch = async (c: AppContext, build: (owner: string) => D1PreparedStatement[]): Promise<{ owner: Owner; results: Array<D1Result<Record<string, unknown>>> }> => {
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
  };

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
    if (!path.startsWith("/api/v1/avatars/") && path !== "/api/v1/auth/config" && path !== "/api/v1/arrival" && path !== "/api/v1/account/delete" && path !== "/api/v1/top" && path !== "/api/v1/top/profile" && path !== "/api/v1/top/builders" && !(path.startsWith("/api/v1/world/") && path !== "/api/v1/world/state") && !(path.startsWith("/api/v1/keys/") && (path.endsWith("/complete") || path.endsWith("/abort")))) {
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

  // ---------- identity ----------

  app.get("/api/v1/me", async (c) => {
    const s = c.get("store");
    const account = await accountOf(c);
    // one round trip: the XP total and, for an account, the guests it has absorbed and its profile
    const { owner, results } = await readBatch(c, (o) => (account ? [xpStatement(s, o), s.prepare("SELECT guest_id FROM merges WHERE user_id = ?1 LIMIT 20", o), profileStatement(s, o)] : [xpStatement(s, o)]));
    let total = 0;
    if (owner) {
      const rows = results[0]!.results;
      // the XP of all languages together. No state at all: only English can have lessons (a language gets its row with its first lesson)
      // at most one rebuild step per request, whatever the number of languages (the CPU limit)
      let rebuilt = false;
      for (const lang of rows.length ? rows.map((r) => r.lang as TypingLanguage) : (["en"] as const)) {
        const row = rows.find((r) => r.lang === lang);
        if (row && Number(row.state_version) === STATE_FORMAT_VERSION && row.rules_version === TYPING_KEYS_STATE_RULES_VERSION && row.rebuild_cursor == null) total += Number(row.xp_total);
        else {
          // an old state or a rebuild under way: fold the next lessons first (an owner without any lesson stays at 0). Until the rebuild
          // ends the state holds only the lessons folded so far, so the XP is the ledger's, not a total that drops and climbs back
          const step = rebuilt ? null : await loadState(s, owner, lang, { rings: false, pairs: false }, deps.now().toISOString(), deps.rebuild);
          rebuilt = true;
          if (step && !step.rebuilding) total += step.state.xpTotal;
          else total += Number((await s.batch([ledgerXpStatement(s, owner, lang)]))[0]!.results[0]?.xp ?? 0);
        }
      }
    }
    const xp = { total, ...levelFromTotal(total) };
    const tag = owner ? await ownerTag(c.env, owner) : null;
    // the guests this account has absorbed: their unsaved results now belong to it
    const mergedTags = account ? (await Promise.all(results[1]!.results.map((r) => ownerTag(c.env, String(r.guest_id))))).filter((x): x is string => x !== null) : [];
    if (!account) return c.json({ guest: true, xp, ownerTag: tag, mergedTags });
    // the public seed of the avatar and the country setting of this account (its own, so the page can show its flag and the switch)
    const profile = results[2]!.results[0];
    const showCountry = profile?.show_country !== 0;
    const country = typeof profile?.country === "string" ? profile.country : null;
    return c.json({ guest: false, xp, user: { name: account.name, email: account.email, avatarSeed: await s.publicSeed(account.id), hasAvatar: Boolean(account.image), country, showCountry }, ownerTag: tag, mergedTags });
  });

  // ---------- arrivals (D204): how a person reached the site, only for those who allow statistics, and only with an events service ----------

  // the page sends the first arrival (and the latest one through a link) once per browser; the owner is the session's, never a body field. A new guest is limited per IP like any other.
  app.post("/api/v1/arrival", async (c) => {
    const body = await bodyOf(c, ArrivalSchema);
    if (!eventsOn(c.env)) return c.json({ ok: true });
    const s = c.get("store");
    const owner = await writeOwner(c);
    const now = deps.now().toISOString();
    await s.batch([ensureOwnerStatement(s, owner.id, now, owner.kind), ...arrivalStatements(s, owner.id, body, new URL(c.req.url).host, now)]);
    await deliverAfter(c);
    return c.json({ ok: true });
  });

  // statistics turned off in the browser: the person is not tracked any more, and the events service is told to forget them
  app.delete("/api/v1/arrival", async (c) => {
    if (!eventsOn(c.env)) return c.json({ ok: true });
    const s = c.get("store");
    const owner = await readOwner(c);
    if (owner) {
      await s.batch(goneStatements(s, owner, "forget", deps.now().toISOString()));
      await deliverAfter(c);
    }
    return c.json({ ok: true });
  });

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

  // ---------- settings ----------

  app.get("/api/v1/settings", async (c) => {
    const s = c.get("store");
    const { owner, results } = await readBatch(c, (o) => [settingsStatement(s, o)]);
    return c.json({ values: owner ? parseSettings(results[0]!.results) : {} });
  });

  app.put("/api/v1/settings", async (c) => {
    const s = c.get("store");
    const values = await bodyOf(c, TypingSettingsSchema);
    const owner = await writeOwner(c);
    const now = deps.now().toISOString();
    await s.batch([ensureOwnerStatement(s, owner.id, now, owner.kind), saveSettingsStatement(s, owner.id, values, now)]);
    return c.json({ values });
  });

  app.get("/api/v1/settings/practice", async (c) => {
    const s = c.get("store");
    const parts = { rings: false, pairs: false, report: true };
    const { results } = await readBatch(c, (o) => [settingsStatement(s, o), ownerStatesStatement(s, o, parts)]);
    const values = parseSettings(results[0]?.results ?? []);
    const alphabetComplete = layoutRecord<boolean>(() => false);
    await Promise.all((results[1]?.results ?? []).map(async (row) => {
      const lang = TypingLanguageSchema.safeParse(row.lang);
      if (!lang.success) return;
      const resolved = stateOfRow(row, parts);
      await recoverReportedOpen(resolved.state, row);
      alphabetComplete[lang.data] = resolved.current && resolved.rebuildCursor === null
        && currentKeysOf(keyData(lang.data), settingsForLayout(values, lang.data), resolved.state).keys.every((key) => key.included);
    }));
    return c.json({ values, revision: settingsRevision(results[0]?.results[0]), alphabetComplete });
  });

  app.put("/api/v1/settings/practice", async (c) => {
    const s = c.get("store");
    const patch = await bodyOf(c, PracticeSettingsUpdateSchema);
    const { owner: { id, kind }, results: [found] } = await writeBatch(c, (o) => [settingsStatement(s, o)]);
    const write = async (rows: typeof found): Promise<Response | null> => {
      const row = rows!.results[0];
      if (!patch.last && settingsRevision(row) !== patch.revision) return null;
      const now = deps.now().toISOString();
      const current = parseSettings(rows!.results);
      const values = mergeSettings(current, patch.values);
      const [, written] = await s.batch([ensureOwnerStatement(s, id, now, kind), updatePracticeSettings(s, id, current, values, row, now)]);
      return written!.meta.changes ? c.json({ values, revision: String(row ? Number(row.revision) + 1 : 0) }) : null;
    };
    // the change before the last one of a closing page may be written at this very moment: once more on top of it
    const done = (await write(found)) ?? (patch.last ? await write((await s.batch([settingsStatement(s, id)]))[0]) : null);
    if (!done) throw new ApiError(409, "SETTINGS_CHANGED", "Settings changed in another tab");
    return done;
  });

  app.post("/api/v1/settings/recommendation", async (c) => {
    const request = await bodyOf(c, RecommendationActionSchema);
    if (request.action === "apply" && c.env.TRAINING_RECOMMENDATIONS === "0") throw new ApiError(409, "SETTINGS_CHANGED", "This recommendation no longer applies");
    const s = c.get("store");
    const { owner, results: [found] } = await readBatch(c, (o) => [settingsStatement(s, o)]);
    const statement = owner && answerRecommendation(s, owner, found!.results[0], parseSettings(found!.results), request, deps.now().toISOString());
    if (!statement || !(await s.batch([statement]))[0]!.meta.changes) throw new ApiError(409, "SETTINGS_CHANGED", "This recommendation no longer applies");
    return c.json({ applied: true });
  });

  // ---------- Key Builder ----------

  app.get("/api/v1/keys/overview", async (c) => {
    const s = c.get("store");
    const parts = { rings: false, pairs: false, legacyReport: true };
    const { owner, results } = await readBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, { pick: "settings" }, parts)]);
    if (!owner) return c.json(keysOverviewFrom(keyData(), {}, emptyState()));
    const [settings, stateRows] = results;
    const values = parseSettings(settings!.results);
    const lang = (stateRows!.results[0]?.lang as TypingLanguage | undefined) ?? values.typingLanguage ?? "en";
    const { state } = await resolveState(s, owner, lang, stateRows!.results[0], parts, deps.now().toISOString(), deps.rebuild);
    await recoverReportedOpen(state, stateRows!.results[0]);
    return c.json(keysOverviewFrom(keyData(lang), settingsForLayout(values, lang), state));
  });

  app.post("/api/v1/keys/start", async (c) => {
    const s = c.get("store");
    // the rings (speed samples, recent errors, lesson speeds) feed only the plan's outlook; the same one row is read either way
    const parts = { rings: true, pairs: false, report: true };
    const now = deps.now().toISOString();
    const { owner: { id: owner, kind }, results: [settings, stateRows, latest] } = await writeBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, { pick: "settings" }, parts), latestCompletedStatement(s, o, { pick: "settings" })]);
    const values = parseSettings(settings!.results);
    const lang = (stateRows!.results[0]?.lang as TypingLanguage | undefined) ?? values.typingLanguage ?? "en";
    if (c.env.DISABLED_TYPING_LAYOUTS?.split(",").map((id) => id.trim()).includes(lang)) {
      throw new ApiError(503, "SERVICE_UNAVAILABLE", "This typing layout is temporarily unavailable");
    }
    const { state } = await resolveState(s, owner, lang, stateRows!.results[0], parts, now, deps.rebuild, latest!.results[0] ? String(latest!.results[0].id) : null);
    await recoverReportedOpen(state, stateRows!.results[0]);
    const effective = settingsForLayout(values, lang);
    const plan = planLessonFrom(keyData(lang), effective, state, deps.random);
    const id = deps.newId();
    // a new owner gets its (empty) state with the owner row; an existing one is left alone
    await s.batch([ensureOwnerStatement(s, owner, now, kind), newStateStatement(s, owner, lang, emptyState(), now), interruptActiveStatement(s, owner, now), insertLessonStatement(s, owner, { id, lang, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: now, practiceConfig: trainingConfiguration(effective) }), ...(eventsOn(c.env) ? [practiceStartedStatement(s, owner, id, now)] : [])]);
    await deliverAfter(c);
    return c.json({ lessonId: id, ...plan.start, lang, ownerTag: (await ownerTag(c.env, owner)) ?? undefined }, 201);
  });

  app.post("/api/v1/keys/:id/abort", async (c) => {
    const s = c.get("store");
    const body = await bodyOf(c, TypingAbortRequestSchema, true);
    const { owner, results: [found] } = await readBatch(c, (o) => [lessonStatement(s, o, c.req.param("id"))]);
    if (!owner) throw notFound();
    const row = found!.results[0];
    if (!row) throw notFound();
    if (row.status !== "active") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
    const now = deps.now();
    const counters = rules(() => abortCounters(activeOf(row), body, now.getTime()));
    // the interruption is counted in the owner's state and day by a trigger, in the same transaction
    const [res] = await s.batch([abortLessonStatement(s, owner, c.req.param("id"), now.toISOString(), counters)]);
    if (res!.meta.changes === 0) throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
    return c.json({ status: "interrupted" });
  });

  app.post("/api/v1/keys/:id/complete", async (c) => {
    const s = c.get("store");
    const id = c.req.param("id");
    c.set("lessonSaveStage", "body");
    const req = await bodyOf(c, TypingKeysCompleteRequestSchema);
    c.set("lessonSaveStage", "timezone");
    const timeZone = zone(req.timezone);
    const parts = { rings: true, pairs: true, report: true };
    // a lesson that is already completed returns its report again: the report of the owner's latest lesson is stored with the state
    const replay = async (state: Record<string, unknown> | undefined): Promise<TypingKeysResult> => {
      c.set("lessonSaveStage", "replay");
      // the lesson is the caller's own and completed, but it is not the latest one: its report is no longer stored, which is not an error for a retry
      if (state?.last_report_lesson !== id || !state.last_report_json) throw new ApiError(409, "LESSON_ALREADY_COMPLETED", "This lesson was already saved");
      return filterReportKeySpeeds(await unpackReport<TypingKeysResult>(String(state.last_report_json)));
    };
    // a second attempt only when the first was refused because the rebuild of the state finished meanwhile (the lesson is still active)
    for (let attempt = 0; ; attempt++) {
      c.set("lessonSaveStage", "lookup");
      // one round trip: the lesson (of this owner only), the settings, the owner's state and the latest completed lesson (consistency check)
      // today's active time over all layouts, for the daily goal and the minute marks after the lesson
      const today = localDateIn(timeZone, deps.now());
      const { owner, results: [found, settingsRows, stateRows, latest, todayRows] } = await readBatch(c, (o) => [lessonStatement(s, o, id), settingsStatement(s, o), stateStatement(s, o, { pick: "lesson", id }, parts), latestCompletedStatement(s, o, { pick: "lesson", id }), dayActiveStatement(s, o, today)]);
      if (!owner) throw notFound();
      const row = found!.results[0];
      if (!row) throw notFound();
      if (row.status === "completed") return c.json(await replay(stateRows!.results[0]));
      if (row.status !== "active") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
      const nowDate = deps.now();
      const now = nowDate.toISOString();
      // the lesson's own language, whatever the settings say by now
      const lang = row.lang as TypingLanguage;
      c.set("lessonSaveStage", "rebuild");
      const resolved = await resolveState(s, owner, lang, stateRows!.results[0], parts, now, deps.rebuild, latest!.results[0] ? String(latest!.results[0].id) : null);
      const active = activeOf(row);
      c.set("lessonSaveStage", "validation");
      const values = parseSettings(settingsRows!.results);
      const settings = settingsForLayout(values, lang);
      await recoverReportedOpen(resolved.state, stateRows!.results[0]);
      const issued = { ...settings, ...issuedTrainingTargets(active.practiceConfig) };
      const previousPractice = resolved.rebuilding ? null : {
        charsCorrectTotal: resolved.state.charsCorrectTotal,
        activeMsTotal: resolved.state.activeMsTotal,
      };
      const done = rules(() => completeLessonFrom(keyData(lang), issued, resolved.state, active, req, nowDate.getTime(), timeZone));
      c.set("lessonSaveStage", "report");
      // TypeWorld points (D126): the issued text's length, in the same atomic batch as the XP row, so a replay never pays twice
      const statements = [completeLessonStatement(s, owner, done.record, done.localDay), insertXpStatement(s, owner, deps.newId(), id, done.xp, done.record.endedAt, TYPING_KEYS_XP_VERSION), ...worldAwardStatements(s, owner, lessonText(active.tokens).length, now), ...communityQueueStatements(s, owner, lessonText(active.tokens).length, now)];
      // totals of a state still being rebuilt are partial: no records or milestones from them
      if (resolved.rebuilding) delete done.result.highlights;
      else if (done.result.highlights && done.localDay === today) done.result.highlights.todayActiveMs = Number(todayRows!.results[0]?.ms ?? 0) + done.record.activeMs;
      const report = await packReport(JSON.stringify(done.result));
      // while the state is being rebuilt it is not written (the rebuild folds this lesson later, it ended after the cursor and the rebuild
      // cannot finish while the lesson is active); only its report is kept, and a trigger refuses the batch if the rebuild finished first
      if (resolved.rebuilding) statements.push(rebuildingReportStatement(s, owner, lang, id, report));
      else {
        statements.push(addDailyStatement(s, owner, lang, dailyDelta(done.record, done.localDay), null), saveStateStatement(s, owner, lang, resolved.state, report, now));
        // an ACCOUNT's row of the Top boards follows its state in the same batch (the statement itself refuses a guest)
        const seed = (await accountOf(c)) ? await s.publicSeed(owner) : null;
        if (seed) statements.push(...upsertLeaderboardStatements(s, owner, seed, lang, resolved.state, now, resolved.state.seq));
        else statements.push(upsertGuestLevelStatement(s, owner, lang, resolved.state, now));
      }
      // the sign-in reminder (SPEC 6.2): a GUEST reaching its 5th or 10th completed lesson, once; the shown bit is set in the same batch and
      // only the batch that changed it carries "remind" (an account never matches, a rebuild under way counts nothing, a replay returns the stored report)
      // the event of a tracked owner (D204), after the lesson and the state in this batch
      if (eventsOn(c.env)) statements.push(lessonCompletedStatement(s, owner, id, done.localDay, now));
      const bit = resolved.rebuilding ? null : resolved.state.lessonsDone === 5 ? 1 : resolved.state.lessonsDone === 10 ? 2 : null;
      const reminderIndex = statements.length;
      if (bit) statements.push(reminderStatement(s, owner, bit));
      const evidence = resolved.state.training;
      const configuration = trainingConfiguration(settings);
      const since = trainingFreshAfter(settingsRows!.results[0], lang);
      const samples = evidence.recent.filter((sample) => (sample.startedAt ?? "") >= since);
      const sameConfiguration = samples.slice(samples.findLastIndex((sample) => sample.configuration !== configuration) + 1).length;
      const candidate = !resolved.rebuilding && !c.get("mergeBusy") && c.env.TRAINING_RECOMMENDATIONS !== "0"
        && values.trainingRecommendations !== false && (values.typingLanguage ?? "en") === lang && sameConfiguration >= TRAINING_POLICY.initial
        && (sameConfiguration <= 5 || evidence.count % TRAINING_POLICY.periodic === 0)
        ? recommendTraining(samples, settings, configuration, {
          lang, alphabet: keyData(lang).lettersByFrequency, complete: done.result.nextKey.letter === null,
          unlockBestCpm: Object.fromEntries(done.result.nextKey.keys.map((key) => [key.letter, key.cpm])),
        }, id) : null;
      const firework = lessonFirework(done.record, previousPractice);
      if (firework) {
        // D202: the public presence feed shows only a 5 s step, not the moment a lesson ended; the cooldown is then about 15 s (10-20 s)
        const seen = Math.floor(nowDate.getTime() / 5000) * 5000;
        statements.push(s.prepare(WORLD_FIREWORK_INSERT_SQL, firework, seen, seen - WORLD_LESSON_FIREWORK_COOLDOWN_MS));
      }
      if (done.result.newKeys.length) {
        statements.push(s.prepare(
          `INSERT INTO world_celebrations(kind, seen_ms) VALUES ('letter', ?1)
           ON CONFLICT(kind) DO UPDATE SET seen_ms = excluded.seen_ms
           WHERE excluded.seen_ms > world_celebrations.seen_ms`, Math.floor(nowDate.getTime() / 10000) * 10000,
        ));
      }
      const claimed = candidate ? claimRecommendation(s, owner, settingsRows!.results[0], candidate, now) : null;
      if (claimed) statements.push(claimed.statement);
      let results: Awaited<ReturnType<Store["batch"]>>;
      try {
        c.set("lessonSaveStage", "write");
        results = await s.batch(statements);
      } catch (e) {
        // Read back to tell a concurrent finish from a failed write while the lesson is still active.
        c.set("lessonSaveStage", "write-readback");
        const [again, st] = await s.batch([lessonStatement(s, owner, id), stateStatement(s, owner, { pick: "lesson", id }, { rings: false, pairs: false, report: true })]);
        const status = again!.results[0]?.status;
        if (status === "active" && attempt === 0 && resolved.rebuilding) continue;
        c.set("lessonSaveStage", "write");
        if (status === "active") throw e;
        if (status !== "completed") throw new ApiError(409, "LESSON_NOT_ACTIVE", "The lesson is already finished");
        return c.json(await replay(st!.results[0]));
      }
      // the events go out after the response (waitUntil); a failure stays in the outbox
      await deliverAfter(c);
      // D168: on a developer's machine no Cron Trigger runs, so the shared monument takes the lesson right away (never in production or tests)
      if (c.env.APP_ENV === "development") {
        try {
          c.executionCtx.waitUntil(runCommunity(new Store(c.env.DB, c.env), new Date()).catch(() => undefined));
        } catch {
          // no execution context
        }
      }
      const remind = bit && results[reminderIndex]!.meta.changes === 1 ? (bit === 1 ? 5 : 10) : undefined;
      return c.json({ ...done.result, ...(remind ? { remind } : {}), ...(claimed && results.at(-1)!.meta.changes ? { recommendation: claimed.offer } : {}) });
    }
  });

  // ---------- Test mode (D134): one to three minutes of real words or of a book (D236, D245), stored apart; never XP, state, statistics, Top or world points ----------

  app.post("/api/v1/tests/start", async (c) => {
    const s = c.get("store");
    const now = deps.now().toISOString();
    const lang = "COALESCE((SELECT json_extract(json, '$.typingLanguage') FROM owner_settings WHERE owner_id = ?1), 'en')";
    // the fastest test accurate enough, of the texts with something added to small letters (1) and of plain ones (0): the index walks from the fastest
    const best = (o: string, extra: 0 | 1) =>
      s.prepare(`SELECT wpm FROM typing_tests WHERE owner_id = ?1 AND lang = ${lang} AND has_extra = ?2 AND status = 'completed' AND plausible = 1 AND accuracy * 100 >= ?3 ORDER BY wpm DESC LIMIT 1`, o, extra, TEST_TOP_MIN_ACCURACY);
    const { owner: { id: owner, kind }, results: [settings, speed, bestPlain, bestExtra] } = await writeBatch(c, (o) => [
      settingsStatement(s, o),
      s.prepare(`SELECT chars_correct_total, active_ms_total FROM owner_state WHERE owner_id = ?1 AND lang = ${lang}`, o),
      best(o, 0),
      best(o, 1),
    ]);
    const values = parseSettings(settings!.results);
    const language: TypingLanguage = values.typingLanguage ?? "en";
    if (c.env.DISABLED_TYPING_LAYOUTS?.split(",").map((id) => id.trim()).includes(language)) {
      throw new ApiError(503, "SERVICE_UNAVAILABLE", "This typing layout is temporarily unavailable");
    }
    const sp = speed!.results[0];
    // the owner's average practice speed sizes the texts, about a minute each step; nothing else of the progress is read
    const avgCpm = sp && Number(sp.active_ms_total) > 0 ? (60000 * Number(sp.chars_correct_total)) / Number(sp.active_ms_total) : null;
    // all texts go out with one start: the person switches the kind, the length, the capitals, marks and numbers without a request
    const words = planTestWords(keyData(language), avgCpm, deps.random);
    const books = await randomPassages(deps.books, c.env, language, TEST_MINUTES.map((minutes) => testLength(avgCpm, minutes)), deps.random);
    const id = deps.newId();
    const written = await s.batch([
      ensureOwnerStatement(s, owner, now, kind),
      // an unfinished test has no value: the new one replaces it
      s.prepare("DELETE FROM typing_tests WHERE owner_id = ?1 AND status = 'active'", owner),
      s.prepare("INSERT INTO typing_tests(id, owner_id, lang, status, started_at, text_json, passage_json) SELECT ?1, ?2, ?3, 'active', ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?2 AND deleting_at IS NULL AND merged_into IS NULL)", id, owner, language, now, JSON.stringify(words), books ? JSON.stringify(books) : null),
    ]);
    // the owner is being deleted or merged at this very moment: no test row was written
    if (!written[2]!.meta.changes) throw new ApiError(409, "OWNER_UNAVAILABLE", "Try again in a moment");
    const wpm = (rows: typeof bestExtra) => (rows!.results[0] ? Number(rows!.results[0].wpm) : null);
    return c.json({ testId: id, lang: language, words, ...(books ? { books } : {}), best: { plain: wpm(bestPlain), extra: wpm(bestExtra) }, tokens: testTokens(words, [], UNTYPED_CHOICE, language)! } satisfies TypingTestStartResponse, 201);
  });

  app.post("/api/v1/tests/:id/complete", async (c) => {
    const s = c.get("store");
    const id = c.req.param("id");
    const { typed = UNTYPED_CHOICE, ...req } = await bodyOf(c, TypingTestCompleteRequestSchema);
    const read = (o: string) => s.prepare("SELECT lang, status, started_at, text_json, passage_json, active_ms, chars_typed, errors, best_char_streak, cpm, wpm, accuracy, plausible FROM typing_tests WHERE id = ?1 AND owner_id = ?2", id, o);
    const stored = (row: Record<string, unknown>): TypingTestResult => ({ testId: id, wpm: Number(row.wpm), cpm: Number(row.cpm), accuracy: Number(row.accuracy), errors: Number(row.errors), activeMs: Number(row.active_ms), charsTyped: Number(row.chars_typed), bestCharStreak: row.best_char_streak == null ? null : Number(row.best_char_streak), plausible: row.plausible === 1 });
    // the owner comes from the session only; another owner's test is simply not found
    const { owner, results: [found] } = await readBatch(c, (o) => [read(o)]);
    const row = found?.results[0];
    if (!owner || !row) throw new ApiError(404, "TEST_NOT_FOUND", "Unknown test");
    // a repeated request (a retry after a lost answer) gets the same result
    if (row.status === "completed") return c.json(stored(row));
    const nowDate = deps.now();
    const lang = TypingLanguageSchema.parse(row.lang);
    // the issued text that was typed, in the form the person chose; a test started by the Worker before D245 has its only text ready
    const words = JSON.parse(String(row.text_json)) as TestWord[][] | TypingKeyToken[];
    const ready = (list: typeof words): list is TypingKeyToken[] => !Array.isArray(list[0]);
    const tokens = ready(words) ? words : testTokens(words, JSON.parse(String(row.passage_json ?? "[]")) as TestBook[], typed, lang);
    if (!tokens) throw new ApiError(400, "LESSON_INVALID", "This test has no such text");
    const done = rules(() => completeTest(tokens, String(row.started_at), req, nowDate.getTime(), lang));
    // an ACCOUNT's best test goes to the Test board in the same batch (a guest is not on it)
    const seed = (await accountOf(c)) ? await s.publicSeed(owner) : null;
    const [res] = await s.batch([
      s.prepare(
        "UPDATE typing_tests SET status = 'completed', ended_at = ?3, active_ms = ?4, chars_typed = ?5, errors = ?6, best_char_streak = ?7, cpm = ?8, wpm = ?9, accuracy = ?10, keys_json = ?11, plausible = ?12, text_json = ?13, kind = ?14, has_extra = ?15, passage_json = NULL WHERE id = ?1 AND owner_id = ?2 AND status = 'active'",
        id, owner, nowDate.toISOString(), done.activeMs, done.charsTyped, done.errors, done.bestCharStreak, done.cpm, done.wpm, done.accuracy, JSON.stringify(done.letters), done.plausible ? 1 : 0,
        JSON.stringify(tokens), typed.kind, isPlainText(tokens) ? 0 : 1,
      ),
      ...(seed ? [testBoardFromTestStatement(s, owner, seed, id, nowDate.toISOString())] : []),
    ]);
    if (!res!.meta.changes) {
      // finished meanwhile by a concurrent request, or replaced by a newer test
      const again = (await s.batch([read(owner)]))[0]!.results[0];
      if (again?.status === "completed") return c.json(stored(again));
      throw new ApiError(404, "TEST_NOT_FOUND", "Unknown test");
    }
    const result: TypingTestResult = { testId: id, wpm: done.wpm, cpm: done.cpm, accuracy: done.accuracy, errors: done.errors, activeMs: done.activeMs, charsTyped: done.charsTyped, bestCharStreak: done.bestCharStreak, plausible: done.plausible };
    return c.json(result);
  });

  // ---------- accounts ----------

  authRoutes(app, deps);
  topRoutes(app, deps);
  chatRoutes(app, deps);
  chatSurveyRoutes(app);
  worldRoutes(app, deps);
  communityRoutes(app);

  // the display name of the signed-in account (the library's own update route is disabled): validated and cleaned by the shared rules
  app.put("/api/v1/profile", async (c) => {
    const body = await bodyOf(c, ProfileUpdateSchema);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to set a display name");
    const checked = checkDisplayName(body.name);
    if (!checked.ok) throw new ApiError(422, "NAME_INVALID", checked.message);
    const s = c.get("store");
    await s.batch([s.prepare("UPDATE \"user\" SET name = ?2, updatedAt = ?3 WHERE id = ?1", account.id, checked.name, deps.now().toISOString())]);
    return c.json({ name: checked.name });
  });

  // A chat page resolves up to 50 distinct authors in one indexed query, without fetching images for generated avatars.
  app.post("/api/v1/avatars/lookup", async (c) => {
    const { seeds } = await bodyOf(c, z.object({ seeds: z.array(z.string().regex(/^[0-9a-f]{24}$/)).max(50) }).strict());
    if (!seeds.length) return c.json({ seeds: [] });
    const result = await c.get("store").prepare(`SELECT p.avatar_seed FROM user_profile p JOIN "user" u ON u.id = p.user_id JOIN owners o ON o.id = u.id WHERE p.avatar_seed IN (SELECT value FROM json_each(?1)) AND u.image IS NOT NULL AND o.deleting_at IS NULL`, JSON.stringify(seeds)).all<{ avatar_seed: string }>();
    return c.json({ seeds: result.results.map((r) => r.avatar_seed) });
  });

  // The public seeds of the administrators, for the badge next to their names in Top and Chat. Seeds are the same opaque ids the boards already show.
  app.get("/api/v1/admins", async (c) => {
    const s = c.get("store");
    const ids = await s.prepare(`SELECT r.user_id FROM user_roles r JOIN owners o ON o.id = r.user_id WHERE r.role = 'admin' AND o.deleting_at IS NULL LIMIT 50`).all<{ user_id: string }>();
    const seeds = (await Promise.all(ids.results.map((r) => s.publicSeed(r.user_id)))).filter((x): x is string => x !== null);
    return c.json({ seeds }, 200, { "Cache-Control": "public, max-age=300" });
  });

  // Images are public profile content, addressed only by the same opaque seed as the leaderboard.
  app.get("/api/v1/avatars/:seed", async (c) => {
    const seed = c.req.param("seed");
    if (!/^[0-9a-f]{24}$/.test(seed)) return c.notFound();
    const row = await c.get("store").prepare('SELECT u.image FROM user_profile p JOIN "user" u ON u.id = p.user_id JOIN owners o ON o.id = u.id WHERE p.avatar_seed = ?1 AND o.deleting_at IS NULL', seed).first<{ image: string | null }>();
    const image = row?.image;
    const google = providerAvatar(image);
    // kept by the browser so a page of avatars is not asked for again (Workers Free counts every request); a removal shows to others within this time
    const cache = "public, max-age=600";
    if (google) { c.header("Cache-Control", cache); return c.redirect(google, 302); }
    if (!image?.startsWith("data:image/jpeg;base64,")) return c.notFound();
    const bytes = Uint8Array.from(atob(image.slice(23)), (ch) => ch.charCodeAt(0));
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": cache } });
  });

  app.put("/api/v1/profile/avatar", async (c) => {
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to change your avatar");
    if (!(await hit(c.get("store"), LIMITS.avatarPerAccount, account.id, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many avatar changes. Try again later.");
    const { image } = await bodyOf(c, z.object({ image: z.string().max(24000).nullable() }).strict());
    if (image !== null) {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid image");
      if (!(await import("./avatarJpeg.js")).validAvatarJpeg(image.slice(23))) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid image");
    }
    const s = c.get("store");
    const seed = await s.publicSeed(account.id);
    const now = deps.now().toISOString();
    const guard = "EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL)";
    const results = await s.batch([
      s.prepare(`INSERT INTO user_profile(user_id, updated_at, avatar_seed, avatar_mode) SELECT ?1, ?2, ?3, ?4 WHERE ${guard} ON CONFLICT(user_id) DO UPDATE SET avatar_seed = excluded.avatar_seed, avatar_mode = excluded.avatar_mode, updated_at = excluded.updated_at`, account.id, now, seed, image ? "custom" : "default"),
      s.prepare(`UPDATE "user" SET image = ?2, updatedAt = ?3 WHERE id = ?1 AND ${guard}`, account.id, image, now),
    ]);
    if (!results[1]?.meta.changes) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    return c.json({ hasAvatar: image !== null });
  });

  // delete the account and all its data: the confirmation word is checked here, the owner is the session's (never from the body)
  app.post("/api/v1/account/delete", async (c) => {
    await bodyOf(c, DeleteAccountRequestSchema);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to delete your account");
    const done = await deleteAccount(c, account, deps.now().toISOString(), deps.deletion);
    return c.json({ done });
  });

  // the development mail sink: a 404 unless APP_ENV is "development" or "test" (never in production)
  app.get("/api/dev/mail", (c) => {
    if (!isDevEnv(c.env)) return c.notFound();
    return c.json({ mails: mailSink.to(c.req.query("to") ?? "") });
  });

  // ---------- statistics ----------

  app.get("/api/v1/stats", async (c) => {
    const s = c.get("store");
    const q = statsQuery(c);
    const now = deps.now();
    const input = { days: q.days, timezone: q.timezone, now };
    const parts = { rings: true, pairs: true, legacyReport: true };
    const from = windowStart(q.days, q.timezone, now);
    const asked = TypingLanguageSchema.safeParse(c.req.query("lang"));
    const wanted = asked.success ? asked.data : null;
    const ref = { pick: "practised", wanted } as const;
    const { owner, results: [settings, stateRows, latest, dailyRows, used] } = await readBatch(c, (o) => [settingsStatement(s, o), stateStatement(s, o, ref, parts), latestFinishedStatement(s, o, ref), dailyWindowStatement(s, o, ref, from), practisedStatement(s, o)]);
    if (!owner) return c.json({ ...statsFrom(keyData(wanted ?? "en"), {}, { state: emptyState(), recent: [], daily: null, rebuilding: false }, input), language: wanted ?? "en", languages: [] });
    const languages = used!.results.map((r) => r.lang as TypingLanguage);
    // the same choice as the queries made: what was asked, else what is practised (English first), else English
    const language: TypingLanguage = wanted ?? languages[0] ?? "en";
    const resolved = await resolveState(s, owner, language, stateRows!.results[0], parts, now.toISOString(), deps.rebuild);
    const { state } = resolved;
    await recoverReportedOpen(state, stateRows!.results[0]);
    let daily: Array<Record<string, unknown>> | null = state.lessonsDone + state.interrupted > STATS_LESSONS ? dailyRows!.results : null;
    // the state was rebuilt a step further just now: the daily rows read before are not in step with it
    if (resolved.changed && daily) daily = (await s.batch([dailyWindowStatement(s, owner, language, from)]))[0]!.results;
    const recent = latest!.results.map(recordOf).reverse();
    return c.json({ ...statsFrom(keyData(language), settingsForLayout(parseSettings(settings!.results), language), { state, recent, daily: daily ? daily.map(dailyOf) : null, rebuilding: resolved.rebuilding || c.get("mergeBusy") === true }, input), language, languages });
  });

  return app;
}

function statsQuery(c: AppContext): { days: number | null; timezone: string } {
  const raw = c.req.query("days");
  const parsed = raw === undefined ? ({ success: true, data: "all" } as const) : StatsDaysSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Query is invalid");
  return { days: parsed.data === "all" ? null : Number(parsed.data), timezone: zone(c.req.query("timezone")) };
}
