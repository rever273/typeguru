import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import { mailSink } from "../src/mail.js";
import type { TopCache } from "../src/types.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { MeteredD1 } from "./d1meter.js";
import { count, makeApp, resetDb, typed, type Clock } from "./helpers.js";
import { DAY0, seedLessons } from "./seed.js";

/**
 * Query plans of EVERY statement the Worker runs on its routes (TG_008): the statements are recorded from a broad run (guest and account practice,
 * statistics, Top, sign-in by code and Google, sign-out, merge, rebuild, account deletion, the clean-up and the chat history read) and each one is
 * explained. No hot statement may scan a table that grows with the number of users or lessons or build a temp b-tree; the few that do are named
 * below with the reason. A synthetic database of 100,000 lessons then proves that the rows an owner's routes read do not depend on the table size.
 */
const noCache: TopCache = { get: async () => null, put: async () => {} };
const BIG = { rebuild: { pageSize: 200, pagesPerRequest: 100 } };
afterEach(() => mailSink.clear());

/** tables that grow with the number of lessons, owners or users: a SCAN of one of them on a route is a bug */
const GROWING = ["key_lessons", "xp_events", "owner_daily", "owner_state", "owner_settings", "leaderboard", "leaderboard_lang", "leaderboard_practice", "leaderboard_tests", "user_profile", "user_roles", "session", "account", '"user"', "user", "verification", "rate_limits", "merges", "typing_tests", "leaderboard_test"];
/** statements that are allowed to scan or sort, with the reason (none of them is a request of a person's practice) */
const ALLOWED: Array<[RegExp, string]> = [
  [/^WITH kinds AS \(/, "the Test board by the average of both kinds, which no index can hold: the small table of best tests, for a list kept for a minute (D246)"],
  [/^SELECT COUNT\(\*\) AS n FROM \(SELECT user_id, lang, MIN\(seed\)/, "the place by that average of a person outside the first hundred (D246)"],
  [/^SELECT id FROM owners WHERE kind = 'guest' AND merged_into IS NULL AND \(last_seen_at/, "the daily clean-up looks for idle guests: one bounded scan of owners per run (stops at 500 matches)"],
];
/** a temp b-tree is allowed only where the sort covers a handful of rows chosen by an index */
const SORT_ALLOWED: RegExp[] = [
  // the unfinished merges of ONE account (a handful, LIMIT 5)
  /^SELECT m.guest_id AS guest_id, m.status AS status, o.deleting_at AS deleting_at FROM merges m/,
  // the sign-in library reads the few code rows of ONE address (at most 5 an hour, limits.ts) newest first
  /^select "primary"\.\* from \(select \* from "verification" where "verification"\."identifier" = \?/,
  // a guest merge recomputes the Test board row from the completed tests of ONE account, once per merge (D135)
  /^INSERT INTO leaderboard_tests\(user_id, lang, kind, has_extra, seed, wpm, acc, at, tests\)\s+SELECT \?1, lang, kind, has_extra, \?2, wpm, acc, ended_at, tests FROM \(/,
  // Top: the ids of four index walks of TOP_ROWS each are put together once (D246)
  /^WITH (ids|kinds) AS \(SELECT user_id/,
  // Top: a person with tests of both groups counts once among those ahead (an index range)
  /^SELECT COUNT\(DISTINCT user_id/,
  /^SELECT COUNT\(\*\) AS n FROM \(SELECT user_id, lang, MIN\(seed\)/,
];

const placeholders = (sql: string): number => {
  const numbered = [...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1]));
  return numbered.length ? Math.max(...numbered) : (sql.match(/\?/g) ?? []).length;
};

async function plan(sql: string): Promise<string[]> {
  const r = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...Array.from({ length: placeholders(sql) }, () => null)).all<{ detail: string }>();
  return r.results.map((x) => x.detail);
}

/** records the statements of a broad run into `meter.sqls` */
async function record(meter: MeteredD1): Promise<void> {
  // not in the future of the real clock: the library stamps its code rows with real time, and the sweep of limits.ts compares them with this one
  const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
  const app = makeApp(clock, { ...BIG, topCache: noCache });
  const vars = { DB: meter.binding } as unknown as Record<string, string>;
  const ip = "198.51.100.7";
  // a guest: practice, settings, statistics
  const guest = new Jar();
  guest.set("tg_guest", await seedLessons(30, "a".repeat(64)));
  await raw(app, "GET", "/api/v1/me", { jar: guest, vars });
  for (let i = 0; i < 2; i++) {
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: guest, vars, ip, body: {} })).body;
    if (i === 0) await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar: guest, vars, body: typed(clock, plan, 200) });
    else await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/abort`, { jar: guest, vars, body: {} });
  }
  await raw(app, "PUT", "/api/v1/settings", { jar: guest, vars, body: { typingKeysTargetWpm: 50 } });
  await raw(app, "GET", "/api/v1/settings", { jar: guest, vars });
  await raw(app, "GET", "/api/v1/keys/overview", { jar: guest, vars });
  await raw(app, "GET", "/api/v1/stats?days=30&timezone=UTC", { jar: guest, vars });
  await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar: guest, vars });
  // an account: sign-in with the guest's cookie (merge), practice, Top, profile, sign-out
  clock.ms += 61_000;
  const a = new Jar();
  a.set("tg_guest", guest.get("tg_guest")!);
  await raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { jar: a, vars, ip, body: { email: "ada@example.test", type: "sign-in" } });
  const code = /\b(\d{6})\b/.exec(mailSink.to("ada@example.test").at(-1)!.text)![1]!;
  await raw(app, "POST", "/api/auth/sign-in/email-otp", { jar: a, vars, ip, body: { email: "ada@example.test", otp: code } });
  for (let i = 0; i < 3; i++) await raw(app, "GET", "/api/v1/me", { jar: a, vars });
  const plan2 = (await raw(app, "POST", "/api/v1/keys/start", { jar: a, vars, body: {} })).body;
  await raw(app, "POST", `/api/v1/keys/${plan2.lessonId}/complete`, { jar: a, vars, body: typed(clock, plan2, 200) });
  await raw(app, "GET", "/api/v1/top/practice", { jar: a, vars });
  await raw(app, "GET", "/api/v1/top/practice?lang=en&hideGuests=1", { jar: a, vars });
  await raw(app, "GET", "/api/v1/top/standing?lang=en", { jar: a, vars });
  await raw(app, "GET", "/api/v1/top/builders", { jar: a, vars });
  // the Test mode (D134/D135): a test, its result, the Test board
  const test = (await raw(app, "POST", "/api/v1/tests/start", { jar: a, vars, body: {} })).body;
  await raw(app, "POST", `/api/v1/tests/${test.testId}/complete`, { jar: a, vars, body: typed(clock, { lessonId: test.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens: test.tokens }, 200) });
  await raw(app, "GET", "/api/v1/top/test", { jar: a, vars });
  await raw(app, "GET", "/api/v1/top/test?lang=en", { jar: a, vars });
  await raw(app, "PUT", "/api/v1/profile", { jar: a, vars, body: { name: "Ada Typist" } });
  await raw(app, "GET", "/api/v1/chat/history", { jar: a, vars });
  // the state of the account is declared outdated: a rebuild
  const uid = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
  await env.DB.prepare("UPDATE owner_state SET state_version = 0 WHERE owner_id = ?1").bind(uid).run();
  await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar: a, vars });
  await raw(app, "POST", "/api/auth/sign-out", { jar: a, vars, body: {} });
  // a second account deleted, a third signs in
  const b = await signInByEmail(app, clock, "bob@example.test", new Jar(), { vars, ip });
  const plan3 = (await raw(app, "POST", "/api/v1/keys/start", { jar: b, vars, body: {} })).body;
  await raw(app, "POST", `/api/v1/keys/${plan3.lessonId}/complete`, { jar: b, vars, body: typed(clock, plan3, 200) });
  await raw(app, "POST", "/api/v1/account/delete", { jar: b, vars, body: { confirm: "DELETE" } });
  // the clean-up
  await seedLessons(3, "c".repeat(64), { start: DAY0, prefix: "old" });
  clock.ms += 0;
  await runCleanup({ ...env, DB: meter.binding } as unknown as Env, new Date(clock.ms));
}

describe("query plans", () => {
  it("no statement of any route scans a growing table or sorts through a temp b-tree (except the named ones)", async () => {
    await resetDb();
    const meter = new MeteredD1(env.DB);
    await record(meter);
    const seen: string[] = [];
    let explained = 0;
    for (const [sql] of meter.sqls) {
      if (/^(PRAGMA|BEGIN|COMMIT|ROLLBACK|CREATE|DROP|ALTER)/i.test(sql)) continue;
      const lines = await plan(sql);
      explained++;
      const allowed = ALLOWED.find(([re]) => re.test(sql));
      const sortOk = SORT_ALLOWED.some((re) => re.test(sql));
      const bad = lines.filter((d) => (!allowed && new RegExp(`^SCAN (${GROWING.join("|")})\\b`).test(d.replace(/^SCAN TABLE /, "SCAN "))) || (/TEMP B-TREE/.test(d) && !sortOk));
      seen.push(`${bad.length ? "BAD " : "ok  "}${sql.slice(0, 110)}${allowed ? "  [allowed: bounded scan]" : ""}\n      ${lines.join(" | ")}`);
      expect(bad, `${sql}\n${lines.join("\n")}`).toEqual([]);
    }
    // the run really covered the routes (this is not a vacuous test)
    expect(explained).toBeGreaterThan(60);
    console.log(`QUERY-PLANS ${explained} statements\n` + seen.join("\n"));
  }, 120_000);

  it("a database of 100,000 lessons: the rows an owner's routes read do not depend on the size of the tables", async () => {
    type Rows = Record<string, { read: number; written: number }>;
    const clockOf = (): Clock => ({ ms: DAY0 + 2100 * 300_000 + 3_600_000 });
    async function flow(prefix: string): Promise<Rows> {
      const meter = new MeteredD1(env.DB);
      const clock = clockOf();
      let n = 0;
      const app = makeApp(clock, { ...BIG, topCache: noCache, newId: () => `${prefix}-id-${++n}` });
      const vars = { DB: meter.binding } as unknown as Record<string, string>;
      const out: Rows = {};
      const jar = new Jar();
      // one owner with 2000 lessons and one that is an account with 300
      jar.set("tg_guest", await seedLessons(2000, prefix.repeat(64), { prefix }));
      const acct = await signInByEmail(app, clock, `${prefix}@example.test`, new Jar());
      const uid = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(`${prefix}@example.test`).first<{ id: string }>())!.id;
      await seedLessons(300, "z".repeat(64), { prefix: `${prefix}a`, owner: uid, kind: "user" });
      await raw(app, "GET", "/api/v1/me", { jar });
      await raw(app, "GET", "/api/v1/me", { jar: acct });
      const t = async (label: string, who: Jar, method: string, path: string, body?: unknown) => {
        meter.reset();
        const r = await raw(app, method, path, { jar: who, vars, body });
        expect(r.status, label).toBeLessThan(400);
        const m = meter.reset();
        out[label] = { read: m.read, written: m.written };
        return r;
      };
      await t("guest me", jar, "GET", "/api/v1/me");
      await t("guest overview", jar, "GET", "/api/v1/keys/overview");
      await t("guest stats 30 days", jar, "GET", "/api/v1/stats?days=30&timezone=UTC");
      await t("guest stats all", jar, "GET", "/api/v1/stats?timezone=UTC");
      // a lesson firework (D202) is shared by everyone with a ~15 s cooldown: clear it so both flows start alike
      await env.DB.prepare("DELETE FROM world_celebrations WHERE kind IN ('small', 'medium', 'colorful')").run();
      const s = await t("guest start", jar, "POST", "/api/v1/keys/start", {});
      await t("guest complete", jar, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, typed(clock, s.body, 200));
      await t("account me", acct, "GET", "/api/v1/me");
      await t("account stats all", acct, "GET", "/api/v1/stats?timezone=UTC");
      const s2 = await t("account start", acct, "POST", "/api/v1/keys/start", {});
      await t("account complete", acct, "POST", `/api/v1/keys/${s2.body.lessonId}/complete`, typed(clock, s2.body, 200));
      await t("top (cold)", acct, "GET", "/api/v1/top/practice");
      // deleting the account: rows read per removed lesson must not grow with the ledger either
      for (let i = 0; i < 20; i++) {
        meter.reset();
        const r = await raw(app, "POST", "/api/v1/account/delete", { jar: acct, vars, body: { confirm: "DELETE" } });
        const m = meter.reset();
        out["account delete (call " + (i + 1) + ")"] = { read: m.read, written: m.written };
        if (r.body.done) break;
      }
      // the clean-up of 20 idle guests with 10 lessons each: the owner rows leave through the foreign-key lookups of migration 0008, so the rows read
      // per guest do not grow with the 100,000 lessons (only the one bounded scan of owners differs, by the number of owners)
      for (let k = 0; k < 20; k++) await seedLessons(10, (prefix.charCodeAt(0) * 20 + k).toString(16).padStart(2, "0").repeat(32).slice(0, 64), { prefix: `${prefix}c${k}`, start: DAY0 });
      meter.reset();
      // (the one-time raise of the removal ceiling, D226, is not part of the clean-up being measured)
      await env.DB.prepare("UPDATE world_meta SET foreign_destroy_limit = 120 WHERE id = 1").run();
      const report = await runCleanup({ ...env, DB: meter.binding } as unknown as Env, new Date(Date.parse("2026-02-05T12:00:00Z")));
      const m = meter.reset();
      expect(report.owners).toBe(20);
      expect(report.lessons).toBe(200);
      out["cleanup of 20 guests (200 lessons)"] = { read: m.read, written: m.written };
      return out;
    }

    const empty = await flow("e");

    // 100,000 lessons of 1,000 other guests, with their XP rows, as raw rows in a few statements
    const at = "strftime('%Y-%m-%dT%H:%M:%S.000Z', 1767600000 + i * 30, 'unixepoch')";
    await env.DB.prepare("WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 999) INSERT INTO owners(id, kind, created_at, last_seen_at) SELECT 'bulk-owner-' || i, 'guest', '2026-01-05T00:00:00.000Z', '2026-02-04T00:00:00.000Z' FROM n").run();
    for (let from = 0; from < 100_000; from += 25_000) {
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT CAST(?1 AS INTEGER) UNION ALL SELECT i + 1 FROM n WHERE i < CAST(?2 AS INTEGER))
         INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, active_ms, chars_typed, errors, best_char_streak, facts_version, facts_json, pairs_json, local_day)
         SELECT 'bulk-' || i, 'bulk-owner-' || (i % 1000), 'completed', 'keys-guided-v4', 200, '{"open":["e","t"],"focused":"e"}', '[]', ${at}, ${at}, 36000, 150, 0, 30, 1, '[["e",5,0,200],["t",4,0,210]]', '[["et",2,500,0]]', substr(${at}, 1, 10) FROM n`,
      ).bind(from, from + 24_999).run();
    }
    await env.DB.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) SELECT 'x-' || id, owner_id, id, 10, 'typing-keys-xp-v2', ended_at FROM key_lessons WHERE id LIKE 'bulk-%'").run();
    expect(await count("key_lessons")).toBeGreaterThanOrEqual(100_000);
    expect(await count("xp_events")).toBeGreaterThanOrEqual(100_000);

    const big = await flow("f");
    console.log("ROWS-INDEPENDENT-OF-SIZE\n" + Object.keys(empty).map((k) => `${k}: empty r${empty[k]!.read}/w${empty[k]!.written}  100k r${big[k]?.read}/w${big[k]?.written}`).join("\n"));
    expect(Object.keys(big)).toEqual(Object.keys(empty));
    for (const k of Object.keys(empty)) {
      // the same owner shape, the same rows: what the routes read does not depend on the other 100,000 lessons
      // (a difference of a few rows is where the random ids of the account, its sessions and tokens fall in the indexes: local D1 counts the
      // neighbouring entry a seek stops at; a scan would differ by thousands)
      if (k.startsWith("cleanup")) {
        expect(big[k]!.read - empty[k]!.read, `${k} reads`).toBeLessThanOrEqual(1100);
        expect(big[k]!.written, `${k} writes`).toBe(empty[k]!.written);
      } else if (k === "top (cold)") {
        // grows with the people on the board (the two accounts and guests of the first flow), never with the lessons
        expect(big[k]!.read - empty[k]!.read, `${k} reads`).toBeLessThanOrEqual(40);
      } else {
        expect(Math.abs(big[k]!.read - empty[k]!.read), `${k} reads`).toBeLessThanOrEqual(8);
        expect(big[k]!.written, `${k} writes`).toBe(empty[k]!.written);
      }
    }
  }, 300_000);
});
