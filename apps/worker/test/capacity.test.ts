import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { guestOwnerId } from "../src/guest.js";
import { runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import { mailSink } from "../src/mail.js";
import type { TopCache } from "../src/types.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { MeteredD1 } from "./d1meter.js";
import { count, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";
import { DAY0, seedLessons } from "./seed.js";

/**
 * D1 rows read / written and round trips per OPERATION, for a guest and for an account (TG_008). Everything that touches the
 * binding is counted: the routes and the sign-in library. Writes include index entries (D1 counts them); reads are the rows the local runtime reports
 * (it does not count index entries of a read, production adds up to about one per row read through an index).
 * The numbers are logged as one `CAPACITY-ROWS` JSON line (docs/internal/tg008-report.md) and bounded below, so a change that makes an operation
 * dearer fails here.
 */
// in the past of the real clock: the library stamps its code rows with real time and the sweep of limits.ts compares them with this clock
const clock = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const BIG = { rebuild: { pageSize: 200, pagesPerRequest: 100 } };
/** every request of the measurements comes from an address, so the per-IP limits (rows in rate_limits) are part of the numbers */
const IP = "198.51.100.7";
const noCache: TopCache = { get: async () => null, put: async () => {} };
const memoryCache = (): TopCache => {
  const store = new Map<string, string>();
  return { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
};
type Row = { read: number; written: number; trips: number; requests?: number };
const table: Record<string, Row> = {};
const note = (label: string, r: Row): void => void (table[label] = r);

beforeEach(() => mailSink.clear());
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function stubGoogle(profile: { sub: string; email: string; email_verified: boolean; name: string }): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const idToken = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...profile, aud: "test-google-client-id", iss: "https://accounts.google.com", exp: 4102444800 })}.sig`;
      return Response.json({ access_token: "ya29.test", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
    }
    return realFetch(input, init);
  }) as typeof fetch;
}

const userId = async (email: string): Promise<string> => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;

/** the cost of one route call, and its answer */
async function measured<T extends { status: number }>(meter: MeteredD1, run: () => Promise<T>): Promise<[Row, T]> {
  meter.reset();
  const r = await run();
  expect(r.status).toBeLessThan(400);
  return [{ ...meter.reset(), requests: 1 }, r];
}
const cost = async (meter: MeteredD1, run: () => Promise<{ status: number }>): Promise<Row> => (await measured(meter, run))[0];
const sum = (...rows: Row[]): Row => ({ read: rows.reduce((a, r) => a + r.read, 0), written: rows.reduce((a, r) => a + r.written, 0), trips: rows.reduce((a, r) => a + r.trips, 0), requests: rows.reduce((a, r) => a + (r.requests ?? 1), 0) });

/** an owner (guest or account) that has n finished lessons and whose state is complete, then the numbers of a practice lesson */
async function practised(kind: "guest" | "account", n: number, meter: MeteredD1): Promise<{ app: App; jar: Jar; clk: Clock; owner: string; vars: Record<string, string> }> {
  await resetDb();
  const clk = clock();
  const app = makeApp(clk, { ...BIG, topCache: noCache });
  const vars = { DB: meter.binding } as unknown as Record<string, string>;
  const jar = new Jar();
  let owner: string;
  if (kind === "account") {
    await signInByEmail(app, clk, "ada@example.test", jar);
    owner = await userId("ada@example.test");
    await seedLessons(n, "a".repeat(64), { owner, kind: "user" });
  } else {
    const cookie = await seedLessons(n, "a".repeat(64));
    jar.set("tg_guest", cookie);
    owner = await guestOwnerId(cookie);
  }
  // the one-time fold of the raw rows into the owner's state (not part of the numbers)
  expect((await raw(app, "GET", "/api/v1/me", { jar })).status).toBe(200);
  return { app, jar, clk, owner, vars };
}

describe("rows per operation", () => {
  it("practice lesson, statistics, Top", async () => {
    for (const kind of ["guest", "account"] as const) {
      const meter = new MeteredD1(env.DB);
      const { app, jar, clk, vars } = await practised(kind, 100, meter);
      const call = (method: string, path: string, body?: unknown) => raw(app, method, path, { jar, body, vars });
      const [startCost, started] = await measured(meter, async () => call("POST", "/api/v1/keys/start", {}));
      const plan = started.body;
      const done = typed(clk, plan, 200);
      const completeCost = await cost(meter, async () => call("POST", `/api/v1/keys/${plan.lessonId}/complete`, done));
      note(`${kind}: start`, startCost);
      note(`${kind}: complete`, completeCost);
      note(`${kind}: practice lesson (start + complete)`, sum(startCost, completeCost));
      note(`${kind}: me`, await cost(meter, async () => call("GET", "/api/v1/me")));
      note(`${kind}: keys/overview`, await cost(meter, async () => call("GET", "/api/v1/keys/overview")));
      note(`${kind}: settings PUT`, await cost(meter, async () => call("PUT", "/api/v1/settings", { typingKeysTargetWpm: 50 })));
    }
  }, 120_000);

  it("statistics of 100 and 2000 lessons (7 days, 30 days, all time)", async () => {
    for (const n of [100, 2000]) {
      const meter = new MeteredD1(env.DB);
      await resetDb();
      const clk: Clock = { ms: DAY0 + n * 300_000 + 3_600_000 };
      const app = makeApp(clk, BIG);
      const vars = { DB: meter.binding } as unknown as Record<string, string>;
      const jar = new Jar();
      jar.set("tg_guest", await seedLessons(n));
      await raw(app, "GET", "/api/v1/me", { jar });
      for (const [label, q] of [["7 days", "days=7"], ["30 days", "days=30"], ["all time", ""]] as const) {
        note(`guest: stats ${label}, ${n} lessons`, await cost(meter, async () => raw(app, "GET", `/api/v1/stats?${q}${q ? "&" : ""}timezone=UTC`, { jar, vars })));
      }
    }
  }, 120_000);

  it("Top: versioned cache and a signed-in caller outside the board", async () => {
    await resetDb();
    const meter = new MeteredD1(env.DB);
    const clk = clock();
    const nowIso = new Date(clk.ms).toISOString();
    // 150 accounts on the boards, written as raw rows
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
       INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) SELECT 'u' || i, 'Typist-' || i, 'u' || i || '@seed.test', 1, ?1, ?1 FROM n`,
    ).bind(nowIso).run();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
       INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at)
       SELECT 'u' || i, printf('seed%04d', i), i * 10, ?1, 0, ?1 FROM n`,
    ).bind(nowIso).run();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
       INSERT INTO leaderboard_lang(user_id, lang, seed, speed_wpm, speed_acc, speed_open, speed_at, acc_acc, acc_wpm, acc_open, acc_at, hidden, updated_at)
       SELECT 'u' || i, 'en', printf('seed%04d', i), 20 + i * 0.3, 96.5, 12, ?1, 99.0 - i * 0.01, 25, 12, ?1, 0, ?1 FROM n`,
    ).bind(nowIso).run();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
       INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden)
       SELECT 'u' || i, l.value, printf('seed%04d', i), i * 10, ?1, 20, 60000 * (1 + i * 37 % 150), 20 + (i * 53 % 150) * 0.3, 90 + (i * 71 % 150) * 0.05, 0 FROM n, json_each('["","en"]') l`,
    ).bind(nowIso).run();
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    const cold = makeApp(clk, { topCache: noCache });
    note("guest: Top (cold, one board)", await cost(meter, async () => raw(cold, "GET", "/api/v1/top/practice", { vars })));
    const cache = memoryCache();
    const warm = makeApp(clk, { topCache: cache });
    await raw(warm, "GET", "/api/v1/top/practice", { vars });
    note("guest: Top (cached, one board)", await cost(meter, async () => raw(warm, "GET", "/api/v1/top/practice", { vars })));
    // a signed-in caller with a row of its own outside the first 100
    const jar = await signInByEmail(warm, clk, "ada@example.test");
    const id = await userId("ada@example.test");
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, 'seedzzzz', 1, ?2, 0, ?2)").bind(id, nowIso).run();
    await env.DB.prepare("INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden) VALUES (?1, '', 'seedzzzz', 1, ?2, 12, 1000, 5, 50, 0)").bind(id, nowIso).run();
    await raw(warm, "GET", "/api/v1/top/practice", { vars });
    // the first of them reads the figures of everybody once, the next ones find them kept
    note("account: Top (own row, places counted)", await cost(meter, async () => raw(warm, "GET", "/api/v1/top/practice", { jar, vars })));
    note("account: Top (cached public part, own row)", await cost(meter, async () => raw(warm, "GET", "/api/v1/top/practice", { jar, vars })));
    note("account: Top (cold, own row)", await cost(meter, async () => raw(makeApp(clk, { topCache: noCache }), "GET", "/api/v1/top/practice", { jar, vars })));
    for (const [label, max] of [["guest: Top (cold, one board)", 1700], ["guest: Top (cached, one board)", 2], ["account: Top (own row, places counted)", 170], ["account: Top (cached public part, own row)", 10]] as const) {
      expect(table[label]!.read, label).toBeLessThanOrEqual(max);
      expect(table[label]!.written, label).toBe(0);
      console.log(`${label}: ${table[label]!.read} rows read, ${table[label]!.written} written`);
    }
  }, 60_000);

  it("sign-in: e-mail code and Google, a new person and a returning one", async () => {
    await resetDb();
    const meter = new MeteredD1(env.DB);
    const clk = clock();
    const app = makeApp(clk, { topCache: noCache });
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    const otp = async (label: string, email: string): Promise<void> => {
      clk.ms += 61_000;
      const jar = new Jar();
      const send = await cost(meter, async () => raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { jar, vars, ip: IP, body: { email, type: "sign-in" } }));
      const code = /\b(\d{6})\b/.exec(mailSink.to(email).at(-1)!.text)![1]!;
      const verify = await cost(meter, async () => raw(app, "POST", "/api/auth/sign-in/email-otp", { jar, vars, ip: IP, body: { email, otp: code } }));
      note(`account: sign-in by e-mail code, ${label} (send code)`, send);
      note(`account: sign-in by e-mail code, ${label} (verify code)`, verify);
      note(`account: sign-in by e-mail code, ${label} (total)`, sum(send, verify));
    };
    note("guest: first start of a new guest (owner row, state, per-IP limit)", await cost(meter, async () => raw(app, "POST", "/api/v1/keys/start", { jar: new Jar(), vars, ip: IP, body: {} })));
    await otp("new person", "ada@example.test");
    await otp("returning", "ada@example.test");
    stubGoogle({ sub: "g-1", email: "bob@example.test", email_verified: true, name: "Bob" });
    const google = async (label: string): Promise<void> => {
      const jar = new Jar();
      let state = "";
      const begin = await cost(meter, async () => {
        const r = await raw(app, "POST", "/api/auth/sign-in/social", { jar, vars, ip: IP, body: { provider: "google", callbackURL: "/" } });
        state = new URL(r.body.url).searchParams.get("state")!;
        return r;
      });
      const cb = await cost(meter, async () => {
        const r = await raw(app, "GET", `/api/auth/callback/google?code=c&state=${state}`, { jar, vars, ip: IP });
        return { status: r.status === 302 ? 200 : r.status };
      });
      note(`account: sign-in with Google, ${label} (start)`, begin);
      note(`account: sign-in with Google, ${label} (callback)`, cb);
      note(`account: sign-in with Google, ${label} (total)`, sum(begin, cb));
    };
    await google("new person");
    await google("returning");
    // the first request of a signed-in browser and a repeat (session lookup of the auth library, merge check)
    const jar = await signInByEmail(app, clk, "cy@example.test");
    note("account: first request with a session (me)", await cost(meter, async () => raw(app, "GET", "/api/v1/me", { jar, vars })));
  }, 60_000);
});

describe("rows of the bulk operations", () => {
  it("guest merge (200 and 2000 lessons), rebuild after a rules bump, account deletion", async () => {
    for (const n of [200, 2000]) {
      // merge: a guest with n lessons signs in; the cost beyond the plain sign-in is the merge (pages of 200 over several requests)
      await resetDb();
      const meter = new MeteredD1(env.DB);
      const clk = clock();
      const app = makeApp(clk, { topCache: noCache, rebuild: { pageSize: 200, pagesPerRequest: 1 } });
      const vars = { DB: meter.binding } as unknown as Record<string, string>;
      const jar = new Jar();
      const cookie = await seedLessons(n, "b".repeat(64), { prefix: "m" });
      jar.set("tg_guest", cookie);
      clk.ms += 61_000;
      await raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { jar, vars, body: { email: "ada@example.test", type: "sign-in" } });
      const code = /\b(\d{6})\b/.exec(mailSink.to("ada@example.test").at(-1)!.text)![1]!;
      meter.reset();
      let total = await cost(meter, async () => raw(app, "POST", "/api/auth/sign-in/email-otp", { jar, vars, body: { email: "ada@example.test", otp: code } }));
      let requests = 1;
      while ((await env.DB.prepare("SELECT status FROM merges").first<{ status: string }>())?.status !== "done" && requests < 60) {
        total = sum(total, await cost(meter, async () => raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar, vars })));
        requests++;
      }
      note(`account: guest merge on sign-in, ${n} lessons (all requests)`, { ...total, requests });
      expect(await count("key_lessons", `owner_id = '${await userId("ada@example.test")}'`)).toBe(n);

      // rebuild after a rules bump: the state of this account is declared outdated, the next requests fold the raw lessons again, one page each
      const uid = await userId("ada@example.test");
      await env.DB.prepare("UPDATE owner_state SET state_version = 0 WHERE owner_id = ?1").bind(uid).run();
      let rebuild: Row = { read: 0, written: 0, trips: 0, requests: 0 };
      let guard = 0;
      for (;;) {
        const st = (await env.DB.prepare("SELECT state_version, rebuild_cursor FROM owner_state WHERE owner_id = ?1").bind(uid).first<{ state_version: number; rebuild_cursor: string | null }>())!;
        if (st.state_version !== 0 && st.rebuild_cursor === null) break;
        rebuild = sum(rebuild, await cost(meter, async () => raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar, vars })));
        if (++guard > 60) throw new Error("rebuild did not finish");
      }
      note(`account: rebuild of the state after a rules bump, ${n} lessons (all requests)`, rebuild);

      // account deletion with the default tuning: calls until done
      let del: Row = { read: 0, written: 0, trips: 0, requests: 0 };
      for (let i = 0; i < 80; i++) {
        meter.reset();
        const r = await raw(app, "POST", "/api/v1/account/delete", { jar, vars, body: { confirm: "DELETE" } });
        expect(r.status).toBe(200);
        del = sum(del, { ...meter.reset(), requests: 1 });
        if (r.body.done) break;
      }
      note(`account: deletion, ${n} lessons (all requests)`, del);
      expect(await count("key_lessons", `owner_id = '${uid}'`)).toBe(0);
    }
  }, 300_000);

  it("guest clean-up: rows per removed guest of 10 lessons", async () => {
    await resetDb();
    const clk = clock();
    for (let g = 0; g < 50; g++) await seedLessons(10, String(g).padStart(2, "0").repeat(32), { prefix: `g${g}`, start: DAY0 });
    const meter = new MeteredD1(env.DB);
    const e = { ...env, DB: meter.binding } as unknown as Env;
    const report = await runCleanup(e, new Date(clk.ms));
    const m = meter.reset();
    note("cleanup: 50 idle guests with 10 lessons each (one run)", { ...m, requests: 1 });
    expect(report.owners).toBe(50);
    expect(report.lessons).toBe(500);
    note("cleanup: per removed lesson (rows written, x1000)", { read: Math.round((m.read / 500) * 1000), written: Math.round((m.written / 500) * 1000), trips: 0 });
  }, 60_000);
});

/** upper bounds: [rows read, rows written]; the measured value plus a margin, so a change that makes an operation dearer fails here */
const BOUNDS: Record<string, [number, number]> = {
  "guest: practice lesson (start + complete)": [54, 31], // D246: two rows of the Practice board with their index entries, about 9 reads and 10 writes; D202: the shared lesson firework, about 11 reads and 1 write; D181: the site figures day and total rows; D173: the shared celebration clock row when a letter opens; TypeWorld points (D126): the wallet upsert and the world figures row
  "account: practice lesson (start + complete)": [69, 43], // D246: two rows of the Practice board; D202: the shared lesson firework, about 11 reads and 1 write; D181: the site figures day and total rows; D173: the shared celebration clock row; two extra index writes support layout-filtered Speed and Accuracy (0027); one for the admin activity report by day (0030)
  "guest: me": [3, 0],
  "guest: keys/overview": [3, 0],
  "account: me": [7, 0],
  "guest: stats all time, 2000 lessons": [330, 0],
  "account: first request with a session (me)": [14, 4],
  // of them about 300 for the order by lessons, two rows a person without an index (D264)
  "guest: Top (cold, one board)": [1700, 0],
  "guest: Top (cached, one board)": [2, 0],
  "account: Top (own row, places counted)": [170, 0],
  "account: Top (cached public part, own row)": [10, 0],
  "guest: first start of a new guest (owner row, state, per-IP limit)": [12, 12],
  "account: sign-in by e-mail code, new person (total)": [36, 30],
  "account: sign-in with Google, new person (total)": [40, 28], // keeping the Google picture adds a session read, a link check and two writes (D112)
  "account: guest merge on sign-in, 2000 lessons (all requests)": [50_000, 6_500],
  "account: rebuild of the state after a rules bump, 2000 lessons (all requests)": [10_000, 75],
  "account: deletion, 2000 lessons (all requests)": [30_000, 4_300],
  "cleanup: 50 idle guests with 10 lessons each (one run)": [11_000, 1_200],
};

describe("report", () => {
  it("prints the table and keeps every operation inside its bound", () => {
    console.log("CAPACITY-ROWS " + JSON.stringify(table));
    for (const [label, [read, written]] of Object.entries(BOUNDS)) {
      expect(table[label], label).toBeDefined();
      expect(table[label]!.read, label + " (rows read)").toBeLessThanOrEqual(read);
      expect(table[label]!.written, label + " (rows written)").toBeLessThanOrEqual(written);
    }
  });
});
