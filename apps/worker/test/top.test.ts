import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { emptyState } from "@typeguru/core";
import { PracticeBoardSchema, PRACTICE_ORDERS, TestBoardSchema, TopProfileSchema, TYPING_KEYS_XP_VERSION } from "@typeguru/contracts";
import { sha256Hex } from "../src/guest.js";
import { TOP_CACHE_SECONDS } from "../src/topRoutes.js";
import { practiceFiguresSql, Store, testFiguresSql, upsertLeaderboardStatements } from "../src/store.js";
import { publicSeed } from "../src/seed.js";
import type { TopCache } from "../src/types.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { applyRest, count, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";
import { seedLessons } from "./seed.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const BIG = { rebuild: { pageSize: 200, pagesPerRequest: 100 } };
const userIdOf = async (email: string): Promise<string> => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
// the account's Level row with its English Speed / Accuracy figures
const lbRow = (id: string) => env.DB.prepare("SELECT l.*, g.speed_wpm, g.speed_acc, g.speed_open, g.speed_at, g.acc_acc, g.acc_wpm, g.acc_open, g.acc_at FROM leaderboard l LEFT JOIN leaderboard_lang g ON g.user_id = l.user_id AND g.lang = 'en' WHERE l.user_id = ?1").bind(id).first<Record<string, any>>();
const memoryCache = (): TopCache & { store: Map<string, string>; puts: number } => {
  const c = { store: new Map<string, string>(), puts: 0, get: async (k: string) => c.store.get(k) ?? null, put: async (k: string, v: string) => { c.puts++; c.store.set(k, v); } };
  return c;
};

/** a typed lesson with the wrong keys placed per word (a space belongs to the word after it) */
function withErrors(clock: Clock, plan: any, wordErrors: number[]) {
  const t = typed(clock, plan, 200);
  const errors = wordErrors.reduce((a, b) => a + b, 0);
  return { ...t, charsTyped: t.charsTyped + errors, errors, wordErrors };
}

describe("XP rule v2 through the API", () => {
  it("pays per word from the word errors, records the rule version and never reads a client total", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const words = plan.tokens.length;
    const wordErrors = plan.tokens.map((_: unknown, i: number) => (i === 0 ? 1 : i === 1 ? 3 : 0));
    const body = { ...withErrors(clock, plan, wordErrors), xp: 99999 };
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body });
    // a request with an unknown field (the old client total) is refused outright
    expect(done.status).toBe(400);
    const { xp: _x, ...clean } = body;
    const ok = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: clean });
    expect(ok.status).toBe(200);
    const expected = 1 - 1 + 3 * (words - 2);
    expect(ok.body.xpAwarded).toBe(Math.max(0, expected));
    expect(ok.body.xpWords).toEqual({ clean: words - 2, one: 1, many: 1 });
    const row = await env.DB.prepare("SELECT amount, rule_version FROM xp_events").first<{ amount: number; rule_version: string }>();
    expect(row).toEqual({ amount: Math.max(0, expected), rule_version: TYPING_KEYS_XP_VERSION });
    // a replay is the same answer and pays nothing more
    const again = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: clean });
    expect(again.status).toBe(200);
    expect(again.body.xpAwarded).toBe(ok.body.xpAwarded);
    expect(await count("xp_events")).toBe(1);
  });

  it("refuses a request without word errors, and wrong keys crammed where the missed letters are not", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const good = typed(clock, plan, 200);
    const { wordErrors: _w, ...without } = good;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: without })).status).toBe(400);
    // a letter that is not in the first word is reported as missed, but all wrong keys are put on the first word
    const first = plan.tokens[0].text;
    const other = good.keys.find((k: { letter: string }) => !first.includes(k.letter))!;
    const cheat = { ...good, charsTyped: good.charsTyped + 2, errors: 2, keys: good.keys.map((k: { letter: string; misses: number }) => (k === other ? { ...k, misses: 1 } : k)), wordErrors: plan.tokens.map((_: unknown, i: number) => (i === 0 ? 2 : 0)) };
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: cheat })).status).toBe(400);
    expect(await count("xp_events")).toBe(0);
  });

  it("refuses word errors that do not match the issued text", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const good = withErrors(clock, plan, plan.tokens.map(() => 0));
    for (const wordErrors of [good.wordErrors.slice(1), [1, ...good.wordErrors.slice(1)], good.wordErrors.map(() => -1)]) {
      const r = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: { ...good, wordErrors } });
      expect(r.status).toBe(400);
    }
    expect(await count("xp_events")).toBe(0);
    const ok = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: good });
    expect(ok.status).toBe(200);
    expect(ok.body.xpAwarded).toBe(3 * plan.tokens.length);
  });

  it("stores a lesson that pays 0 XP (the ledger row exists) and keeps old v1 rows as they were", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await seedLessons(3, "c".repeat(64), { start: clock.ms - 10_000_000 });
    const cookie = "c".repeat(64);
    const before = await env.DB.prepare("SELECT id, amount, rule_version FROM xp_events ORDER BY id").all();
    jar.set("tg_guest", cookie);
    const p2 = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    // every word with two or more wrong keys: the lesson total would be negative and is floored at 0
    const all = p2.tokens.map(() => 2);
    const r = await raw(app, "POST", `/api/v1/keys/${p2.lessonId}/complete`, { jar, body: withErrors(clock, p2, all) });
    expect(r.status).toBe(200);
    expect(r.body.xpAwarded).toBe(0);
    const rows = (await env.DB.prepare("SELECT id, amount, rule_version FROM xp_events ORDER BY id").all()).results as Array<{ id: string; amount: number; rule_version: string }>;
    expect(rows).toHaveLength(4);
    for (const b of before.results as Array<{ id: string; amount: number; rule_version: string }>) expect(rows.find((x) => x.id === b.id)).toEqual(b);
    expect(rows.filter((x) => x.rule_version === TYPING_KEYS_XP_VERSION)).toEqual([expect.objectContaining({ amount: 0 })]);
  });
});

describe("the projection of an account", () => {
  it("lists a person from the fourth lesson on, with the totals and a place in every order", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const jar = await signInByEmail(app, clock, "early@example.test");
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const result = typed(clock, plan, 200);
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: result })).status).toBe(200);
    const paths = ["/api/v1/top/practice", "/api/v1/top/practice?lang=en"];
    for (const lessons of [1, 3]) {
      await env.DB.prepare("UPDATE leaderboard_practice SET lessons = ?1").bind(lessons).run();
      for (const path of paths) expect((await raw(makeApp(clock, { topCache: memoryCache() }), "GET", path, { jar })).body).toMatchObject({ rows: [], me: null });
    }
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4").run();
    for (const path of paths) {
      const board = (await raw(app, "GET", path, { jar })).body;
      const row = board.rows[0];
      expect(row.wpm).toBeCloseTo(60, 1);
      expect(row).toMatchObject({ accuracy: 100, lessons: 4, activeMs: result.activeMs, langs: ["en"], ranks: { xp: 1, time: 1, speed: 1, accuracy: 1, lessons: 1 } });
      expect(board.me).toBeNull();
    }
    expect((await raw(app, "GET", "/api/v1/top/practice?lang=ru", { jar })).body).toMatchObject({ rows: [], me: null });
  });

  it("does not recreate Level when the owner is deleting or the rebuild sequence is stale", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "guard@example.test");
    const user = await userIdOf("guard@example.test");
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) });
    const store = new Store(env.DB);
    const write = (seq: number) => upsertLeaderboardStatements(store, user, "seed", "en", emptyState(), new Date(clock.ms).toISOString(), seq)[1]!;
    await env.DB.prepare("DELETE FROM leaderboard WHERE user_id = ?1").bind(user).run();
    await store.batch([write(999999)]);
    expect(await count("leaderboard")).toBe(0);
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-03-02' WHERE id = ?1").bind(user).run();
    await store.batch([write(1)]);
    expect(await count("leaderboard")).toBe(0);
  });

  it("replays pre-upgrade history into both boards using eight open keys", async () => {
    const clock = start();
    const cache = memoryCache();
    const app = makeApp(clock, { ...BIG, topCache: cache });
    const email = "eight-keys@example.test";
    const jar = await signInByEmail(app, clock, email);
    const owner = await userIdOf(email);
    await seedLessons(10, "d".repeat(64), { owner, kind: "user", openStart: 8, every: 100, start: clock.ms - 20_000_000, activeMs: 20_000 });
    await raw(app, "GET", "/api/v1/me", { jar });
    await env.DB.batch([
      env.DB.prepare("UPDATE owner_state SET rules_version = 'keys-guided-v4' WHERE owner_id = ?1").bind(owner),
      env.DB.prepare("UPDATE leaderboard_lang SET speed_wpm = NULL, acc_acc = NULL WHERE user_id = ?1").bind(owner),
    ]);
    await env.DB.prepare("DELETE FROM leaderboard_practice").run();
    expect((await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar })).status).toBe(200);
    expect(await lbRow(owner)).toMatchObject({ speed_open: 8, acc_open: 8 });
    cache.store.clear();
    // the finished rebuild writes the Practice rows too, one of the layout and one of all: ten lessons give every place
    const response = await raw(app, "GET", "/api/v1/top/practice");
    expect(response.body.rows).toEqual([expect.objectContaining({ lessons: 10, guest: false, ranks: { xp: 1, time: 1, speed: 1, accuracy: 1, lessons: 1 } })]);
    expect(await count("leaderboard_practice")).toBe(2);
    expect(await count("key_lessons")).toBe(10);
    expect(await count("xp_events")).toBe(10);
  });

  it("a guest gets a Level row; an account gets one that equals a rebuild from its facts", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    // a guest completes a lesson: a public pseudonym on Level only
    const gjar = new Jar();
    const gplan = (await raw(app, "POST", "/api/v1/keys/start", { jar: gjar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${gplan.lessonId}/complete`, { jar: gjar, body: typed(clock, gplan, 200) })).status).toBe(200);
    expect(await count("leaderboard")).toBe(1);
    // Practice lists people from TOP_MIN_LESSONS on
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4").run();
    const guestTop = await raw(app, "GET", "/api/v1/top/practice", { jar: gjar });
    expect(guestTop.body.rows[0]).toMatchObject({ guest: true, demo: false, name: expect.stringMatching(/^Guest-[A-F0-9]{10}$/), wpm: expect.any(Number), accuracy: 100 });
    expect(guestTop.body.mySeed).toBe(guestTop.body.rows[0].seed);
    const guestId = (await sha256Hex(gjar.get("tg_guest")!)).slice(0, 32);
    expect(JSON.stringify(guestTop.body)).not.toContain(guestId);
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-03-02' WHERE id = ?1").bind(guestId).run();
    expect(await count("leaderboard")).toBe(0);
    // the Practice rows go with it (foreign key)
    expect(await count("leaderboard_practice")).toBe(0);

    const jar = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    await seedLessons(14, "d".repeat(64), { owner: u, kind: "user", openStart: 14, every: 100, start: clock.ms - 20_000_000 });
    // the first read rebuilds the state from the raw lessons, which writes the account's row
    await raw(app, "GET", "/api/v1/me", { jar });
    const afterRebuild = await lbRow(u);
    expect(afterRebuild).toBeTruthy();
    expect(afterRebuild!.speed_wpm).toBeGreaterThan(0);
    expect(afterRebuild!.speed_open).toBeGreaterThanOrEqual(13);
    expect(afterRebuild!.acc_acc).toBeGreaterThan(0);
    expect(afterRebuild!.seed).toBe(await publicSeed(env as never, u));
    expect(afterRebuild!.seed).not.toContain(u);
    expect(afterRebuild!.hidden).toBe(0);

    // a normal lesson updates it in the same batch
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    clock.ms += 600_000;
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) });
    expect(done.status).toBe(200);
    const incremental = await lbRow(u);
    expect(incremental!.xp_total).toBe(afterRebuild!.xp_total + done.body.xpAwarded);
    // the best windows never get worse
    expect(incremental!.speed_wpm).toBeGreaterThanOrEqual(afterRebuild!.speed_wpm);
    expect(incremental!.acc_acc).toBeGreaterThanOrEqual(afterRebuild!.acc_acc);

    // throw the derived state away: the rebuild from the raw facts writes the very same row
    await env.DB.batch([env.DB.prepare("DELETE FROM owner_daily WHERE owner_id = ?1").bind(u), env.DB.prepare("DELETE FROM owner_state WHERE owner_id = ?1").bind(u), env.DB.prepare("DELETE FROM leaderboard WHERE user_id = ?1").bind(u), env.DB.prepare("DELETE FROM leaderboard_lang WHERE user_id = ?1").bind(u)]);
    await raw(app, "GET", "/api/v1/me", { jar });
    const rebuilt = await lbRow(u);
    const { updated_at: _a, ...a } = incremental!;
    const { updated_at: _b, ...b } = rebuilt!;
    expect(b).toEqual(a);
  });

  it("hides the Practice rows of every layout with the lesson that is flagged", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "flag@example.test");
    const id = await userIdOf("flag@example.test");
    const lesson = async () => {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) })).status).toBe(200);
      clock.ms += 60_000;
    };
    const hidden = async () => (await env.DB.prepare("SELECT lang, hidden FROM leaderboard_practice WHERE user_id = ?1 ORDER BY lang").bind(id).all<{ lang: string; hidden: number }>()).results.map((r) => `${r.lang}:${r.hidden}`);
    await lesson();
    await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingLanguage: "ru" } });
    await lesson();
    expect(await hidden()).toEqual([":0", "en:0", "ru:0"]);
    await env.DB.prepare("UPDATE owner_state SET state_json = json_set(state_json, '$.l.flagged', json('true')) WHERE owner_id = ?1 AND lang = 'ru'").bind(id).run();
    await lesson();
    expect(await hidden()).toEqual([":1", "en:1", "ru:1"]);
  });

  it("changes the speed and accuracy columns only on an improvement", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    // a window of fast lessons, then a slow lesson: the best stays
    await seedLessons(12, "d".repeat(64), { owner: u, kind: "user", openStart: 14, every: 100, start: clock.ms - 20_000_000, activeMs: 30_000 });
    await raw(app, "GET", "/api/v1/me", { jar });
    const first = await lbRow(u);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    clock.ms += 600_000;
    await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 900) });
    const second = await lbRow(u);
    expect(second!.speed_wpm).toBe(first!.speed_wpm);
    expect(second!.speed_at).toBe(first!.speed_at);
    expect(second!.acc_at).toBe(first!.acc_at);
    expect(second!.xp_total).toBeGreaterThan(first!.xp_total);
  });

  it("a guest that signs in and is merged gets the row from the rebuilt state", async () => {
    const clock = start();
    const app = makeApp(clock, { ...BIG, merge: { pageSize: 50, pages: 4 } });
    const jar = new Jar();
    for (let i = 0; i < 3; i++) {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) });
      clock.ms += 60_000;
    }
    await signInByEmail(app, clock, "ada@example.test", jar);
    await raw(app, "GET", "/api/v1/me", { jar });
    const u = await userIdOf("ada@example.test");
    const ledger = (await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events WHERE owner_id = ?1").bind(u).first<{ n: number }>())!.n;
    expect(ledger).toBeGreaterThan(0);
    expect((await lbRow(u))!.xp_total).toBe(ledger);
    expect(await count("leaderboard")).toBe(1);
    expect((await env.DB.prepare("SELECT user_id, lang, xp, lessons FROM leaderboard_practice ORDER BY lang").all()).results).toEqual(["", "en"].map((lang) => ({ user_id: u, lang, xp: ledger, lessons: 3 })));
  });

  it("a merged guest gets the row of every layout, whichever is rebuilt last", async () => {
    const clock = start();
    const app = makeApp(clock, { ...BIG, merge: { pageSize: 50, pages: 1 } });
    const jar = new Jar();
    for (const lang of ["en", "ru"]) {
      const settings = (await raw(app, "GET", "/api/v1/settings/practice", { jar })).body;
      await raw(app, "PUT", "/api/v1/settings/practice", { jar, body: { revision: settings.revision ?? null, values: { typingLanguage: lang } } });
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      expect(plan.lang ?? "en").toBe(lang);
      await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) });
      clock.ms += 60_000;
    }
    await signInByEmail(app, clock, "ada@example.test", jar);
    for (let i = 0; i < 8; i++) await raw(app, "GET", "/api/v1/me", { jar });
    const u = await userIdOf("ada@example.test");
    expect((await env.DB.prepare("SELECT lang, lessons FROM leaderboard_practice WHERE user_id = ?1 ORDER BY lang").bind(u).all()).results).toEqual([{ lang: "", lessons: 2 }, { lang: "en", lessons: 1 }, { lang: "ru", lessons: 1 }]);
  });

  it("a flagged lesson hides the person at once, also while another layout is being rebuilt", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    const lesson = async () => {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) })).status).toBe(200);
      clock.ms += 60_000;
    };
    await lesson();
    const hidden = async () => (await env.DB.prepare("SELECT hidden FROM leaderboard_practice WHERE user_id = ?1 UNION ALL SELECT hidden FROM leaderboard WHERE user_id = ?1").bind(u).all<{ hidden: number }>()).results.map((r) => r.hidden);
    expect(await hidden()).toEqual([0, 0, 0]);
    // a second layout in the middle of its rebuild, and an implausible run in this one
    const columns = (await env.DB.prepare("SELECT group_concat(name) AS names FROM pragma_table_info('owner_state')").first<{ names: string }>())!.names;
    await env.DB.prepare(`INSERT INTO owner_state(${columns}) SELECT ${columns.split(",").map((name) => (name === "lang" ? "'ru'" : name === "rebuild_cursor" ? "'x'" : name)).join(",")} FROM owner_state WHERE owner_id = ?1 AND lang = 'en'`).bind(u).run();
    await env.DB.prepare("UPDATE owner_state SET state_json = json_set(state_json, '$.l.flagged', json('true')) WHERE owner_id = ?1 AND lang = 'en'").bind(u).run();
    await lesson();
    expect(await hidden()).toEqual([1, 1, 1]);
  });

  it("is removed with the account, and the profile with it", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    const jar = await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "DE" } });
    const u = await userIdOf("ada@example.test");
    await seedLessons(2, "d".repeat(64), { owner: u, kind: "user", openStart: 14, start: clock.ms - 20_000_000 });
    await raw(app, "GET", "/api/v1/me", { jar });
    expect(await count("leaderboard")).toBe(1);
    expect(await count("user_profile")).toBe(1);
    const del = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } });
    expect(del.body.done).toBe(true);
    expect(await count("leaderboard")).toBe(0);
    expect(await count("leaderboard_practice")).toBe(0);
    expect(await count("user_profile")).toBe(0);
  });
});

/** the Practice rows of a person as ready figures: over all layouts and in English */
const practice = (id: string, seed: string, v: { xp: number; at?: string; lessons?: number; ms?: number; wpm?: number; acc?: number; hidden?: number }) =>
  ["", "en"].map((lang) => env.DB.prepare("INSERT OR REPLACE INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
    .bind(id, lang, seed, v.xp, v.at ?? "2026-02-01T00:00:00.000Z", v.lessons ?? 10, v.ms ?? 60_000, v.wpm ?? 30, v.acc ?? 95, v.hidden ?? 0));
/** the seeds of an order, the first place first */
const listed = (body: any, order: string): string[] => body.rows.filter((r: any) => r.ranks[order]).sort((a: any, b: any) => a.ranks[order] - b.ranks[order]).map((r: any) => r.seed);

/** an account with a ready row, written straight into the tables */
async function account(n: number, row: Partial<Record<string, unknown>> = {}, o: { id?: string; name?: string; country?: string | null; show?: number } = {}): Promise<string> {
  const id = o.id ?? `user-${String(n).padStart(4, "0")}`;
  const seed = (await publicSeed(env as never, id))!;
  const base = { xp_total: 1000, xp_reached_at: "2026-02-01T00:00:00.000Z", speed_wpm: null, speed_acc: null, speed_open: null, speed_at: null, acc_acc: null, acc_wpm: null, acc_open: null, acc_at: null, hidden: 0, lessons: 10, ms: 60_000, wpm: 30, acc: 95, ...row };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) VALUES (?1, ?2, ?3, 1, ?4, ?4)').bind(id, o.name ?? `Typist ${n}`, `${id}@secret.example`, "2026-01-01T00:00:00.000Z"),
    env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', ?2, ?2)").bind(id, "2026-01-01T00:00:00.000Z"),
    env.DB.prepare(
      "INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at, speed_wpm, speed_acc, speed_open) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
    ).bind(id, seed, base.xp_total, base.xp_reached_at, base.hidden, "2026-02-01T00:00:00.000Z", base.speed_wpm, base.speed_acc, base.speed_open),
    env.DB.prepare(
      "INSERT INTO leaderboard_lang(user_id, lang, seed, speed_wpm, speed_acc, speed_open, speed_at, acc_acc, acc_wpm, acc_open, acc_at, hidden, updated_at) VALUES (?1,'en',?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
    ).bind(id, seed, base.speed_wpm, base.speed_acc, base.speed_open, base.speed_at, base.acc_acc, base.acc_wpm, base.acc_open, base.acc_at, base.hidden, "2026-02-01T00:00:00.000Z"),
    env.DB.prepare("INSERT INTO user_profile(user_id, country, show_country, updated_at) VALUES (?1, ?2, ?3, ?4)").bind(id, o.country ?? null, o.show ?? 1, "2026-01-01T00:00:00.000Z"),
    ...practice(id, seed, { xp: Number(base.xp_total), at: String(base.xp_reached_at), lessons: Number(base.lessons), ms: Number(base.ms), wpm: Number(base.wpm), acc: Number(base.acc), hidden: Number(base.hidden) }),
  ]);
  return id;
}

describe("GET /api/v1/top/practice", () => {
  it("marks seed profiles on each board and on cache hits, independently of display names", async () => {
    const cache = memoryCache();
    const app = makeApp(start(), { topCache: cache });
    const id = await account(1, {}, { id: "typeguru-temp-fixture-01", name: "Example Typist" });
    await account(2, {}, { name: "Demo" });
    for (const query of ["", "?hideGuests=1", "?lang=en", "?lang=en&hideGuests=1"]) {
      const path = `/api/v1/top/practice${query}`;
      const cold = await raw(app, "GET", path);
      expect(cold.status).toBe(200);
      expect(cold.body.rows).toHaveLength(2);
      expect(cold.body.rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "Example Typist", guest: false, demo: true }),
        expect.objectContaining({ name: "Demo", guest: false, demo: false }),
      ]));
      expect(JSON.stringify(cold.body)).not.toContain(id);
      expect((await raw(app, "GET", path)).body).toEqual(cold.body);
    }
    // the board and the figures it was made from
    expect(cache.puts).toBe(8);
  });

  it("filters guests before the top 100 and keeps both cached variants separate", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    const accountId = await account(1, { xp_total: 10 });
    const rows: D1PreparedStatement[] = [];
    for (let i = 0; i < 101; i++) {
      const id = `visitor-${i}`;
      const seed = `g${i.toString(16).padStart(24, "0")}`;
      rows.push(env.DB.prepare("INSERT INTO owners(id,kind,created_at,last_seen_at) VALUES (?1,'guest','t','t')").bind(id));
      rows.push(env.DB.prepare("INSERT INTO leaderboard(user_id,seed,xp_total,xp_reached_at,updated_at) VALUES (?1,?2,100,'t','t')").bind(id, seed), ...practice(id, seed, { xp: 100 }));
    }
    await env.DB.batch(rows);
    const all = await raw(app, "GET", "/api/v1/top/practice");
    expect(listed(all.body, "xp")).toHaveLength(100);
    expect(listed(all.body, "xp").every((seed) => seed.startsWith("g"))).toBe(true);
    for (let i = 0; i < 2; i++) {
      const registered = await raw(app, "GET", "/api/v1/top/practice?hideGuests=1");
      expect(registered.body.rows).toHaveLength(1);
      expect(registered.body.rows[0]).toMatchObject({ seed: await publicSeed(env as never, accountId), ranks: { xp: 1, time: 1, speed: 1, accuracy: 1, lessons: 1 }, guest: false });
    }
    expect(listed((await raw(app, "GET", "/api/v1/top/practice")).body, "xp")).toHaveLength(100);
    expect((await raw(app, "GET", "/api/v1/top/practice?hideGuests=yes")).status).toBe(400);
  });

  it("orders the Level board by XP, then the earlier time the total was reached, then the seed; hidden rows are not shown", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const a = await account(1, { xp_total: 5000 });
    const b = await account(2, { xp_total: 3000, xp_reached_at: "2026-02-03T00:00:00.000Z" });
    const c = await account(3, { xp_total: 3000, xp_reached_at: "2026-02-02T00:00:00.000Z" });
    await account(4, { xp_total: 9999, hidden: 1 });
    await account(5, { xp_total: 0 });
    const d = await account(6, { xp_total: 3000, xp_reached_at: "2026-02-02T00:00:00.000Z" });
    const r = await raw(app, "GET", "/api/v1/top/practice");
    expect(r.status).toBe(200);
    PracticeBoardSchema.parse(r.body);
    const seeds = listed(r.body, "xp");
    const sa = (await publicSeed(env as never, a))!, sb = (await publicSeed(env as never, b))!, sc = (await publicSeed(env as never, c))!, sd = (await publicSeed(env as never, d))!;
    const tied = [sc, sd].sort();
    expect(seeds).toEqual([sa, ...tied, sb]);
    expect(r.body.rows.map((x: any) => x.ranks.xp).sort()).toEqual([1, 2, 3, 4]);
    expect(r.body.mySeed).toBeNull();
    expect(r.body.me).toBeNull();
    expect((await raw(app, "GET", "/api/v1/top/practice?lang=nope")).status).toBe(400);
  });

  it("numbers each order by itself, everybody in each, also with few lessons", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    const seedOf = async (id: string) => (await publicSeed(env as never, id))!;
    const a = await seedOf(await account(1, { xp_total: 400, ms: 1000, wpm: 60, acc: 90 }));
    const b = await seedOf(await account(2, { xp_total: 300, ms: 4000, wpm: 60, acc: 97 }));
    const c = await seedOf(await account(3, { xp_total: 200, ms: 3000, wpm: 45, acc: 99 }));
    const d = await seedOf(await account(4, { xp_total: 100, ms: 2000, wpm: 150, acc: 100, lessons: 4 }));
    await account(5, { xp_total: 900, wpm: 200, lessons: 3 });
    const body = (await raw(app, "GET", "/api/v1/top/practice")).body;
    expect(listed(body, "xp")).toEqual([a, b, c, d]);
    expect(listed(body, "time")).toEqual([b, c, d, a]);
    expect(listed(body, "speed")).toEqual([d, b, a, c]);
    expect(listed(body, "accuracy")).toEqual([d, c, b, a]);
    for (const order of PRACTICE_ORDERS) expect(body.rows.map((r: any) => r.ranks[order]).sort(), order).toEqual([1, 2, 3, 4]);
  });

  it("shows the leaders of every order, not only the first hundred by XP", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    for (let i = 0; i < 101; i++) await account(i, { xp_total: 5000 + i });
    const fast = await publicSeed(env as never, await account(500, { xp_total: 10, wpm: 120 }));
    const body = (await raw(app, "GET", "/api/v1/top/practice")).body;
    expect(listed(body, "speed")[0]).toBe(fast);
    expect(listed(body, "xp")).toHaveLength(100);
    expect(listed(body, "xp")).not.toContain(fast);
  });

  it("tells a typist how many on a layout are slower and the shares of people behind, and nobody without a history", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    for (let i = 1; i <= 19; i++) await account(i, { wpm: i, acc: 80 + i, ms: i * 1000 });
    // too few lessons: not among the people compared with
    await account(90, { wpm: 1, lessons: 9 });
    const at = "/api/v1/top/standing?lang=en";
    expect((await raw(app, "GET", at)).body).toBeNull();
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const id = await userIdOf("ada@example.test");
    const seed = (await publicSeed(env as never, id))!;
    await env.DB.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 't', 't')").bind(id).run();
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 5, 't', 0, 't')").bind(id, seed).run();
    await env.DB.batch(practice(id, seed, { xp: 5, lessons: 9, wpm: 10.5, acc: 85.5, ms: 15_500 }));
    expect((await raw(app, "GET", at, { jar })).body).toBeNull();
    await env.DB.batch(practice(id, seed, { xp: 5, wpm: 10.5, acc: 85.5, ms: 15_500 }));
    // 19 others are too few for a share
    expect((await raw(app, "GET", at, { jar })).body).toEqual({ faster: 10, percent: null });
    await account(20, { wpm: 20, acc: 100, ms: 20_000 });
    const fresh = makeApp(clock, { topCache: memoryCache() });
    expect((await raw(fresh, "GET", at, { jar })).body).toEqual({ faster: 10, percent: { speed: 50, accuracy: 25, time: 75 } });
    // faster than all now, while the kept figures still hold the own older ones: the own row is no other person
    await env.DB.batch(practice(id, seed, { xp: 5, wpm: 90, acc: 85.5, ms: 15_500 }));
    expect((await raw(fresh, "GET", at, { jar })).body).toMatchObject({ faster: 20, percent: { speed: 100 } });
    expect((await raw(app, "GET", "/api/v1/top/standing?lang=zz", { jar })).status).toBe(400);
  });

  it("leaks no e-mail and no id, honours the country opt-out and shows no flag for an unknown country", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const ids = [await account(1, { xp_total: 400 }, { country: "DE" }), await account(2, { xp_total: 300 }, { country: "FR", show: 0 }), await account(3, { xp_total: 200 }, { country: null })];
    const r = await raw(app, "GET", "/api/v1/top/practice");
    const text = JSON.stringify(r.body);
    expect(text).not.toContain("@secret.example");
    for (const id of ids) expect(text).not.toContain(id);
    expect([...r.body.rows].sort((a: any, b: any) => a.ranks.xp - b.ranks.xp).map((x: any) => x.country)).toEqual(["DE", null, null]);
    expect(Object.keys(r.body.rows[0]).sort()).toEqual(["accuracy", "activeMs", "country", "demo", "guest", "hasAvatar", "langs", "lessons", "level", "name", "ranks", "seed", "totalXp", "wpm", "xp"]);
  });

  it("reflects a country opt-out immediately for other visitors on both variants of the board", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const otherRegion = makeApp(clock, { topCache: memoryCache() });
    const jar = await signInByEmail(app, clock, "privacy@example.test", new Jar(), { cf: { country: "AU" } });
    const id = await userIdOf("privacy@example.test");
    const seed = (await publicSeed(env as never, id))!;
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 500, '2026-02-01', 0, 't')").bind(id, seed).run();
await env.DB.batch(practice(id, seed, { xp: 500 }));
    for (const query of ["", "?lang=en"]) {
      const response = await raw(app, "GET", `/api/v1/top/practice${query}`);
      expect(response.body.rows[0].country).toBe("AU");
      expect(response.res.headers.get("Cache-Control")).toBe("no-store");
      expect((await raw(otherRegion, "GET", `/api/v1/top/practice${query}`)).body.rows[0].country).toBe("AU");
    }
    expect((await raw(app, "PUT", "/api/v1/profile/privacy", { jar, body: { showCountry: false } })).status).toBe(200);
    for (const query of ["", "?lang=en"]) {
      expect((await raw(app, "GET", `/api/v1/top/practice${query}`)).body.rows[0].country).toBeNull();
      expect((await raw(app, "GET", `/api/v1/top/practice${query}`, { jar })).body.rows[0].country).toBeNull();
      expect((await raw(otherRegion, "GET", `/api/v1/top/practice${query}`)).body.rows[0].country).toBeNull();
    }
    expect((await raw(app, "PUT", "/api/v1/profile/privacy", { jar, body: { showCountry: true } })).status).toBe(200);
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].country).toBe("AU");
  });

  it("shows a renamed account immediately to other visitors", async () => {
    const clock = start();
    const cacheA = memoryCache();
    const cacheB = memoryCache();
    const app = makeApp(clock, { topCache: cacheA });
    const otherRegion = makeApp(clock, { topCache: cacheB });
    const jar = await signInByEmail(app, clock, "rename@example.test");
    const id = await userIdOf("rename@example.test");
    const seed = (await publicSeed(env as never, id))!;
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 500, '2026-02-01T00:00:00.000Z', 0, 't')").bind(id, seed).run();
    await env.DB.batch(practice(id, seed, { xp: 500 }));
    const before = await raw(app, "GET", "/api/v1/top/practice");
    expect(before.body.rows[0].name).not.toBe("New Name");
    await raw(otherRegion, "GET", "/api/v1/top/practice");
    await raw(app, "GET", "/api/v1/top/practice");
    // the board and its figures
    expect(cacheA.puts).toBe(2);
    expect(cacheB.puts).toBe(2);
    expect((await raw(app, "PUT", "/api/v1/profile", { jar, body: { name: "New Name" } })).status).toBe(200);
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].name).toBe("New Name");
    expect((await raw(otherRegion, "GET", "/api/v1/top/practice")).body.rows[0].name).toBe("New Name");
    expect(cacheA.puts).toBe(4);
    expect(cacheB.puts).toBe(4);
  });

  it("expires cached rankings after 60 seconds while privacy changes use the epoch", async () => {
    const clock = start();
    const entries = new Map<string, { value: string; until: number }>();
    const cache: TopCache = {
      async get(key) { const entry = entries.get(key); return entry && entry.until > clock.ms ? entry.value : null; },
      async put(key, value, seconds) { entries.set(key, { value, until: clock.ms + seconds * 1000 }); },
    };
    const app = makeApp(clock, { topCache: cache });
    const id = await account(1, { xp_total: 400 });
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].xp).toBe(400);
    await env.DB.prepare("UPDATE leaderboard_practice SET xp = 700 WHERE user_id = ?1").bind(id).run();
    clock.ms += (TOP_CACHE_SECONDS - 1) * 1000;
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].xp).toBe(400);
    clock.ms += 1000;
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].xp).toBe(700);
  });

  it("invalidates across caches for country changes and account deletion, but not unchanged profiles", async () => {
    const clock = start();
    const cacheA = memoryCache();
    const cacheB = memoryCache();
    const appA = makeApp(clock, { topCache: cacheA });
    const appB = makeApp(clock, { topCache: cacheB });
    const id = await account(1, { xp_total: 400 }, { country: "AU" });
    await raw(appA, "GET", "/api/v1/top/practice");
    await raw(appB, "GET", "/api/v1/top/practice");
    await env.DB.prepare("UPDATE user_profile SET country = 'AU' WHERE user_id = ?1").bind(id).run();
    await raw(appA, "GET", "/api/v1/top/practice");
    expect(cacheA.puts).toBe(2);
    await env.DB.prepare("UPDATE user_profile SET country = 'FR' WHERE user_id = ?1").bind(id).run();
    expect((await raw(appA, "GET", "/api/v1/top/practice")).body.rows[0].country).toBe("FR");
    expect((await raw(appB, "GET", "/api/v1/top/practice")).body.rows[0].country).toBe("FR");
    await env.DB.prepare('DELETE FROM "user" WHERE id = ?1').bind(id).run();
    expect((await raw(appA, "GET", "/api/v1/top/practice")).body.rows).toHaveLength(0);
    expect((await raw(appB, "GET", "/api/v1/top/practice")).body.rows).toHaveLength(0);
  });

  it("does not invalidate cached boards for a profile without a leaderboard row", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    await account(1, { xp_total: 400 });
    await raw(app, "GET", "/api/v1/top/practice");
    const epoch = async () => (await env.DB.prepare("SELECT epoch FROM top_cache_epoch WHERE id = 1").first<{ epoch: number }>())!.epoch;
    const before = await epoch();
    await env.DB.prepare('INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) VALUES (?1, ?2, ?3, 1, ?4, ?4)').bind("new-user", "New User", "new-user@example.test", "2026-01-01").run();
    await env.DB.prepare("INSERT INTO user_profile(user_id, country, show_country, updated_at) VALUES ('new-user', 'AU', 1, 't')").run();
    await env.DB.prepare("UPDATE user_profile SET show_country = 0 WHERE user_id = 'new-user'").run();
    await env.DB.prepare('UPDATE "user" SET name = ?2 WHERE id = ?1').bind("new-user", "Changed Name").run();
    expect(await epoch()).toBe(before);
  });

  it("invalidates the cached board when a leaderboard row is deleted before its profile", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    const id = await account(1, { xp_total: 400 }, { country: "AU" });
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows).toHaveLength(1);
    await env.DB.prepare("DELETE FROM leaderboard WHERE user_id = ?1").bind(id).run();
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows).toHaveLength(0);
  });

  it("rolls back the cache epoch when a profile transaction fails", async () => {
    const id = await account(1, { xp_total: 400 }, { country: "AU" });
    const epoch = async () => (await env.DB.prepare("SELECT epoch FROM top_cache_epoch WHERE id = 1").first<{ epoch: number }>())!.epoch;
    const before = await epoch();
    await expect(env.DB.batch([
      env.DB.prepare("UPDATE user_profile SET show_country = 0 WHERE user_id = ?1").bind(id),
      env.DB.prepare("INSERT INTO top_cache_epoch(id, epoch) VALUES (2, 0)"),
    ])).rejects.toThrow();
    expect(await epoch()).toBe(before);
    expect((await env.DB.prepare("SELECT show_country FROM user_profile WHERE user_id = ?1").bind(id).first<{ show_country: number }>())!.show_country).toBe(1);
  });

  it("gives a signed-in caller outside the top its own row with its real places, and highlights it by seed when inside", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache(), ...BIG });
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const me = await userIdOf("ada@example.test");
    const rows: D1PreparedStatement[] = [];
    for (let i = 0; i < 105; i++) {
      const id = `bulk-${String(i).padStart(4, "0")}`;
      const seed = (await publicSeed(env as never, id))!;
      rows.push(env.DB.prepare('INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) VALUES (?1, ?2, ?3, 1, ?4, ?4)').bind(id, `Bulk ${i}`, `${id}@secret.example`, "2026-01-01T00:00:00.000Z"));
      rows.push(env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', ?2, ?2)").bind(id, "2026-01-01T00:00:00.000Z"));
      rows.push(env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, ?3, '2026-02-01T00:00:00.000Z', 0, 't')").bind(id, seed, 100000 - i), ...practice(id, seed, { xp: 100000 - i, wpm: 200 - i, acc: 99, ms: 1_000_000 - i }));
    }
    await env.DB.batch(rows);
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 't', 't') ON CONFLICT(id) DO NOTHING").bind(me).run();
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 5, '2026-02-01T00:00:00.000Z', 0, 't')").bind(me, (await publicSeed(env as never, me))!).run();
    const mine = (await publicSeed(env as never, me))!;
    // third by speed, last by the rest
    await env.DB.batch(practice(me, mine, { xp: 5, wpm: 198.5, acc: 50, ms: 1 }));
    // cold, then from the cache
    for (let i = 0; i < 2; i++) {
      const r = await raw(app, "GET", "/api/v1/top/practice", { jar });
      PracticeBoardSchema.parse(r.body);
      expect(listed(r.body, "xp")).toHaveLength(100);
      expect(listed(r.body, "speed")[2]).toBe(mine);
      expect(r.body.me).toMatchObject({ xp: 5, seed: mine, ranks: { xp: 106, time: 106, accuracy: 106, lessons: 106 } });
      expect(r.body.me.ranks.speed).toBeUndefined();
      expect(r.body.mySeed).toBe(mine);
    }
    // inside the top in every order: no extra row, the seed finds it
    await env.DB.batch(practice(me, mine, { xp: 999999, wpm: 200, acc: 100, ms: 2_000_000 }));
    const r2 = await raw(makeApp(clock, { topCache: memoryCache() }), "GET", "/api/v1/top/practice", { jar });
    expect(r2.body.me).toBeNull();
    expect(listed(r2.body, "xp")[0]).toBe(r2.body.mySeed);
    // hidden rows have no own row either
    await env.DB.batch(practice(me, mine, { xp: 1, hidden: 1 }));
    const r3 = await raw(makeApp(clock, { topCache: memoryCache() }), "GET", "/api/v1/top/practice", { jar });
    expect(r3.body.me).toBeNull();
  });

  it("keeps a result faster than a person out of the Practice board, its own row and the standing", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    for (let i = 1; i <= 20; i++) await account(i, { wpm: i, acc: 90, ms: i * 1000 });
    const top = await publicSeed(env as never, await account(30, { wpm: 200 }));
    const bot = await publicSeed(env as never, await account(31, { wpm: 480, xp_total: 999_999 }));
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const id = await userIdOf("ada@example.test");
    const mine = (await publicSeed(env as never, id))!;
    await env.DB.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 't', 't')").bind(id).run();
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 5, 't', 0, 't')").bind(id, mine).run();
    await env.DB.batch(practice(id, mine, { xp: 5, wpm: 100, acc: 85 }));
    const board = (await raw(app, "GET", "/api/v1/top/practice", { jar })).body;
    const seeds = board.rows.map((r: any) => r.seed);
    expect(seeds).toContain(top);
    expect(seeds).not.toContain(bot);
    // the own row and 21 others: the bot is not among those compared with
    expect((await raw(app, "GET", "/api/v1/top/standing?lang=en", { jar })).body).toMatchObject({ faster: 20, percent: { speed: 95 } });
    await env.DB.batch(practice(id, mine, { xp: 5, wpm: 480, acc: 100 }));
    const after = (await raw(makeApp(clock, { topCache: memoryCache() }), "GET", "/api/v1/top/practice", { jar })).body;
    expect(after.me).toBeNull();
    expect(after.rows.map((r: any) => r.seed)).not.toContain(mine);
  });

  it("numbers the first hundred by lessons, also people far down by XP", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    for (let i = 0; i < 101; i++) await account(i, { xp_total: 5000 + i, lessons: 20, ms: 90_000, wpm: 50, acc: 99 });
    const most = await account(500, { xp_total: 10, lessons: 300 });
    const few = await account(501, { xp_total: 20, lessons: 3 });
    const { body } = await raw(app, "GET", "/api/v1/top/practice");
    PracticeBoardSchema.parse(body);
    const seed = await publicSeed(env as never, most);
    expect(listed(body, "lessons")).toHaveLength(100);
    expect(listed(body, "lessons")[0]).toBe(seed);
    expect(body.rows.find((r: any) => r.seed === seed).ranks).toEqual({ lessons: 1 });
    // the same number of lessons: more XP first
    expect(listed(body, "lessons")[1]).toBe(await publicSeed(env as never, "user-0100"));
    expect(body.rows.map((r: any) => r.seed)).not.toContain(await publicSeed(env as never, few));
  });

  it("reads the shared epoch and caches the board for a caller outside the top", async () => {
    const clock = start();
    const cache = memoryCache();
    const app = makeApp(clock, { topCache: cache, ...BIG });
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const me = await userIdOf("ada@example.test");
    for (let i = 0; i < 110; i++) await account(i, { xp_total: 1000 + i });
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 't', 't') ON CONFLICT(id) DO NOTHING").bind(me).run();
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 5, '2026-02-01T00:00:00.000Z', 0, 't')").bind(me, (await publicSeed(env as never, me))!).run();
    await env.DB.batch(practice(me, (await publicSeed(env as never, me))!, { xp: 5 }));
    const vars = { LOG_DB_META: "1" };
    const cold = await raw(app, "GET", "/api/v1/top/practice", { jar, vars });
    expect(cold.body.me.xp).toBe(5);
    const coldRows = /read=(\d+);written=(\d+);queries=(\d+)/.exec(cold.res.headers.get("X-Db-Rows") ?? "")!;
    // the caller, the board from everybody's figures, and the people in it
    expect(Number(coldRows[3])).toBe(3);
    expect(Number(coldRows[1])).toBeLessThanOrEqual(2000);
    const warm = await raw(app, "GET", "/api/v1/top/practice", { jar, vars });
    const warmRows = /read=(\d+);written=(\d+);queries=(\d+)/.exec(warm.res.headers.get("X-Db-Rows") ?? "")!;
    // the figures are kept: the place costs nothing more, however many are ahead
    expect(Number(warmRows[3])).toBe(1);
    expect(Number(warmRows[1])).toBeLessThanOrEqual(10);
    expect(warm.body.me).toEqual(cold.body.me);
  });
});

describe("GET /api/v1/top/profile", () => {
  it("gives the short card of a person on the board, by its public seed only, and nothing for anybody else", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    const gjar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: gjar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar: gjar, body: typed(clock, plan, 200) })).status).toBe(200);
    // Practice lists people from TOP_MIN_LESSONS on
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4").run();
    const seed = (await raw(app, "GET", "/api/v1/top/practice", { jar: gjar })).body.mySeed;
    expect(seed).toMatch(/^g[0-9a-f]{24}$/);
    // anyone may open it, a visitor without any cookie as well
    const card = await raw(app, "GET", `/api/v1/top/profile?seed=${seed}`);
    expect(card.status).toBe(200);
    const parsed = TopProfileSchema.parse(card.body);
    expect(parsed).toMatchObject({ language: "en", completed: 1, activeDays: 1, openKeys: expect.any(Number) });
    expect(parsed.totalKeys).toBeGreaterThan(parsed.openKeys - 1);
    const guestId = (await sha256Hex(gjar.get("tg_guest")!)).slice(0, 32);
    expect(JSON.stringify(card.body)).not.toContain(guestId);
    // an unknown or malformed seed
    expect((await raw(app, "GET", `/api/v1/top/profile?seed=${"0".repeat(24)}`)).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/top/profile?seed=1%27%20OR%201")).status).toBe(400);
    expect((await raw(app, "GET", "/api/v1/top/profile")).status).toBe(400);
    // hidden from the board = no card; being deleted = no card
    await env.DB.prepare("UPDATE leaderboard SET hidden = 1 WHERE seed = ?1").bind(seed).run();
    expect((await raw(app, "GET", `/api/v1/top/profile?seed=${seed}`)).status).toBe(404);
    await env.DB.prepare("UPDATE leaderboard SET hidden = 0 WHERE seed = ?1").bind(seed).run();
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-03-02' WHERE id = ?1").bind(guestId).run();
    expect((await raw(app, "GET", `/api/v1/top/profile?seed=${seed}`)).status).toBe(404);
  });
});

describe("GET /api/v1/top/profile during a rebuild", () => {
  it("shows all completed lessons even with a running lesson, stale state, or a rebuild behind its cursor", async () => {
    const clock = start();
    const app = makeApp(clock, BIG);
    // 34 lessons eight hours apart: they fall on a dozen calendar days (seeded lessons store no local day, so their UTC date counts)
    const spacingMs = 8 * 3_600_000;
    const seedStart = clock.ms - 35 * spacingMs;
    const cookie = await seedLessons(34, "e".repeat(64), { start: seedStart, spacingMs });
    const jar = new Jar();
    jar.set("tg_guest", cookie);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) })).status).toBe(200);
    const seed = (await raw(app, "GET", "/api/v1/top/practice", { jar })).body.mySeed;
    const owner = (await sha256Hex(cookie)).slice(0, 32);
    const endpoint = `/api/v1/top/profile?seed=${seed}`;
    // active days: the distinct calendar days of the completed lessons (the seeded ones, and today's lesson played through the API)
    const days = new Set(Array.from({ length: 34 }, (_, i) => new Date(seedStart + i * spacingMs).toISOString().slice(0, 10)));
    days.add(new Date(clock.ms).toISOString().slice(0, 10));
    expect(days.size).toBeGreaterThan(10);
    const before = TopProfileSchema.parse((await raw(app, "GET", endpoint)).body);
    expect(before).toMatchObject({ completed: 35, attempts: 35, activeDays: days.size });
    // less than 30 lessons in the last week: the latest 30 are drawn
    expect(before.keyProgress).toHaveLength(30);
    // the current speed and the open keys are the ones the person sees in Statistics
    const own = (await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar })).body.summary.keyBuilder;
    expect(before).toMatchObject({ currentCpm: own.currentCpm, openKeys: own.openKeys });
    expect(before.currentCpm).not.toBe(125);

    expect((await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).status).toBe(201);
    await env.DB.prepare("UPDATE owner_state SET interrupted = 8 WHERE owner_id = ?1").bind(owner).run();
    expect((await raw(app, "GET", endpoint)).body).toEqual(before);

    const verifyFallback = async () => {
      const card = await raw(app, "GET", endpoint);
      expect(card.status).toBe(200);
      const { currentCpm: _pace, openKeys: _keys, ...totals } = TopProfileSchema.parse(card.body);
      const { currentCpm: _beforePace, openKeys: _beforeKeys, ...expected } = before;
      expect(totals).toEqual(expected);
    };
    await env.DB.prepare("UPDATE owner_state SET rebuild_cursor = '2000-01-01T00:00:00.000Z|0', last_lesson_id = NULL, lessons_done = 0 WHERE owner_id = ?1").bind(owner).run();
    await verifyFallback();
    await env.DB.prepare("UPDATE owner_state SET state_version = 0 WHERE owner_id = ?1").bind(owner).run();
    await verifyFallback();
    await env.DB.prepare("DELETE FROM owner_state WHERE owner_id = ?1").bind(owner).run();
    await verifyFallback();
  });
});

describe("Top and country settings", () => {
  it("records the country of every sign-in from Cloudflare and ignores XX and T1", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "DE" } });
    const u = await userIdOf("ada@example.test");
    const country = async () => (await env.DB.prepare("SELECT country FROM user_profile WHERE user_id = ?1").bind(u).first<{ country: string | null }>())?.country;
    expect(await country()).toBe("DE");
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user).toMatchObject({ country: "DE", showCountry: true });
    const jar2 = await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "T1" } });
    expect(await country()).toBeNull();
    await signInByEmail(app, clock, "ada@example.test", jar2, { cf: { country: "fr" } });
    expect(await country()).toBeNull();
    await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "AU" } });
    expect(await country()).toBe("AU");
  });

  it("lets an account hide its flag; a guest cannot change it", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    expect((await raw(app, "PUT", "/api/v1/profile/privacy", { body: { showCountry: false } })).status).toBe(401);
    const jar = await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "DE" } });
    const u = await userIdOf("ada@example.test");
    const off = await raw(app, "PUT", "/api/v1/profile/privacy", { jar, body: { showCountry: false } });
    expect(off.body).toEqual({ showCountry: false });
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user.showCountry).toBe(false);
    expect((await raw(app, "PUT", "/api/v1/profile/privacy", { jar, body: { showCountry: "no" } })).status).toBe(400);
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 't', 't') ON CONFLICT(id) DO NOTHING").bind(u).run();
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 50, 't', 0, 't')").bind(u, (await publicSeed(env as never, u))!).run();
    await env.DB.batch(practice(u, (await publicSeed(env as never, u))!, { xp: 50 }));
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].country).toBeNull();
    // the same hide survives the next sign-in (only the country is replaced)
    await signInByEmail(app, clock, "ada@example.test", new Jar(), { cf: { country: "FR" } });
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user).toMatchObject({ country: "FR", showCountry: false });
  });

  it("publishes a seed that is neither the id nor derived from it without the secret", async () => {
    const id = "abc";
    const seed = (await publicSeed(env as never, id))!;
    expect(seed).toMatch(/^[0-9a-f]{24}$/);
    expect(seed).not.toBe((await sha256Hex(id)).slice(0, 24));
    expect(await publicSeed({ BETTER_AUTH_SECRET: "another-secret-another-secret-0123456789" } as never, id)).not.toBe(seed);
    expect(await publicSeed({ APP_ENV: "production" } as never, id)).toBeNull();
  });
});

describe("query plans of the boards", () => {
  const plan = async (sql: string, ...params: unknown[]): Promise<string[]> => (await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...params).all<{ detail: string }>()).results.map((x) => x.detail);

  it("read the figures once along an index, by layout when one is asked for", async () => {
    for (const hideGuests of [false, true]) expect(await plan(practiceFiguresSql(hideGuests), "", 100)).toEqual([expect.stringContaining("INDEX leaderboard_practice_xp (lang=?")]);
    const tests = (lines: string[]) => lines.filter((l) => /^(SCAN|SEARCH) leaderboard_tests/.test(l));
    expect(tests(await plan(testFiguresSql()))).toHaveLength(1);
    expect(tests(await plan(testFiguresSql({ byLayout: true }), "en"))).toEqual([expect.stringContaining("leaderboard_tests_layout (lang=?")]);
    expect(tests(await plan(testFiguresSql({ own: true }), "x"))).toEqual([expect.stringContaining("(user_id=?")]);
  });
});

describe("the activity of the site", () => {
  it("is offered and given to administrators alone: not to guests, accounts or moderators, nor after a sign-out", async () => {
    const clock = start();
    const app = makeApp(clock);
    const access = async (jar?: Jar) => [(await raw(app, "GET", "/api/v1/admin/activity-access", { jar })).body.admin, (await raw(app, "GET", "/api/v1/admin/activity", { jar })).status];
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const id = await userIdOf("ada@example.test");
    expect(await access()).toEqual([false, 404]);
    expect(await access(new Jar())).toEqual([false, 404]);
    expect(await access(jar)).toEqual([false, 404]);
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'moderator')").bind(id).run();
    expect(await access(jar)).toEqual([false, 404]);
    await env.DB.prepare("UPDATE user_roles SET role = 'admin' WHERE user_id = ?1").bind(id).run();
    expect(await access(jar)).toEqual([true, 200]);
    await raw(app, "POST", "/api/auth/sign-out", { jar, body: {} });
    expect(await access(jar)).toEqual([false, 404]);
  });
});

describe("migration 0070", () => {
  it("puts people with a state still being rebuilt on the Practice board, from their lessons", async () => {
    await resetDb("0070");
    const clock = start();
    const cookie = await seedLessons(12, "f".repeat(64), { start: clock.ms - 10_000_000 });
    const id = (await sha256Hex(cookie)).slice(0, 32);
    const seed = "g" + "f".repeat(24);
    const xp = (await env.DB.prepare("SELECT SUM(amount) AS n FROM xp_events").first<{ n: number }>())!.n;
    await env.DB.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, ?3, 't', 0, 't')").bind(id, seed, xp).run();
    expect(await count("leaderboard_practice")).toBe(0);
    await applyRest();
    const rows = (await env.DB.prepare("SELECT lang, xp, lessons, wpm FROM leaderboard_practice ORDER BY lang").all<{ lang: string; xp: number; lessons: number; wpm: number }>()).results;
    expect(rows).toEqual(["", "en"].map((lang) => ({ lang, xp, lessons: 12, wpm: rows[0]!.wpm })));
    const jar = new Jar();
    jar.set("tg_guest", cookie);
    const body = (await raw(makeApp(clock, { topCache: memoryCache() }), "GET", "/api/v1/top/practice", { jar })).body;
    expect(body.mySeed).toBe(seed);
    expect(body.rows[0].ranks).toEqual({ xp: 1, time: 1, speed: 1, accuracy: 1, lessons: 1 });
    // the rebuild gives the same figures
    await raw(makeApp(clock, BIG), "GET", "/api/v1/stats?timezone=UTC", { jar });
    const after = (await env.DB.prepare("SELECT lang, xp, lessons, wpm FROM leaderboard_practice ORDER BY lang").all()).results;
    expect(after).toEqual(rows);
  });
});

describe("GET /api/v1/top/test", () => {
  /** the places by speed alone */
  const speeds = (ranks: Record<string, number | undefined>) => Object.fromEntries(Object.entries(ranks).filter(([order]) => /^(average|words|books)-/.test(order)));
  const cell = (id: string, seed: string, lang: string, kind: string, extra: number, wpm: number, acc = 95, tests = 1) =>
    env.DB.prepare("INSERT INTO leaderboard_tests(user_id, lang, kind, has_extra, seed, wpm, acc, at, tests) VALUES (?1,?2,?3,?4,?5,?6,?7,'t',?8)").bind(id, lang, kind, extra, seed, wpm, acc, tests);

  it("puts words and books of a person and layout in one row, with places for each kind and group of texts", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    const ids = [await account(1), await account(2), await account(3, { hidden: 1 })];
    const seeds = await Promise.all(ids.map(async (id) => (await publicSeed(env as never, id))!));
    await env.DB.batch([
      cell(ids[0]!, seeds[0]!, "en", "words", 0, 50), cell(ids[0]!, seeds[0]!, "en", "words", 1, 40), cell(ids[0]!, seeds[0]!, "en", "books", 1, 30),
      cell(ids[0]!, seeds[0]!, "ru", "words", 0, 20),
      cell(ids[1]!, seeds[1]!, "en", "words", 1, 45),
      cell(ids[2]!, seeds[2]!, "en", "words", 0, 99),
    ]);
    const body = TestBoardSchema.parse((await raw(app, "GET", "/api/v1/top/test")).body);
    const row = (seed: string, lang: string) => body.rows.find((r) => r.seed === seed && r.langs[0] === lang)!;
    expect(body.rows).toHaveLength(3);
    expect(row(seeds[0]!, "en")).toMatchObject({ level: expect.any(Number), tests: { words: { plain: { wpm: 50, accuracy: 95, tests: 1 }, extra: { wpm: 40 } }, books: { plain: null, extra: { wpm: 30 } } } });
    expect(speeds(row(seeds[0]!, "en").ranks)).toEqual({ "words-all": 1, "words-plain": 1, "words-extra": 2, "books-all": 1, "books-plain": 1, "books-extra": 1, "average-all": 2, "average-plain": 1, "average-extra": 2 });
    expect(speeds(row(seeds[1]!, "en").ranks)).toEqual({ "words-all": 2, "words-extra": 1, "books-all": 2, "books-extra": 2, "average-all": 1, "average-extra": 1 });
    expect(speeds(row(seeds[0]!, "ru").ranks)).toEqual({ "words-all": 3, "words-plain": 2, "books-all": 3, "books-plain": 2, "average-all": 3, "average-plain": 2 });
    const ru = (await raw(app, "GET", "/api/v1/top/test?lang=ru")).body;
    expect(ru.rows).toHaveLength(1);
    expect(speeds(ru.rows[0].ranks)).toEqual({ "words-all": 1, "words-plain": 1, "books-all": 1, "books-plain": 1, "average-all": 1, "average-plain": 1 });
    // a Worker that does not know the table deletes the owner alone: the rows go with it
    await env.DB.prepare("DELETE FROM owners WHERE id = ?1").bind(ids[1]).run();
    expect(await count("leaderboard_tests")).toBe(5);
  });

  it("gives places by the accuracy of the best test of a kind and by the number of tests", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const me = await userIdOf("ada@example.test");
    const mine = (await publicSeed(env as never, me))!;
    const ids = [await account(1), await account(2)];
    const seeds = await Promise.all(ids.map(async (id) => (await publicSeed(env as never, id))!));
    await env.DB.batch([
      // the more accurate test of the first one is the slower one: the row shows 90, and so goes the place
      cell(ids[0]!, seeds[0]!, "en", "words", 0, 60, 90, 2), cell(ids[0]!, seeds[0]!, "en", "words", 1, 40, 100, 3), cell(ids[0]!, seeds[0]!, "en", "books", 1, 30, 97, 1),
      cell(ids[1]!, seeds[1]!, "en", "words", 0, 50, 98, 4),
      cell(me, mine, "en", "words", 0, 10, 86, 1),
    ]);
    const get = async (a: App) => TestBoardSchema.parse((await raw(a, "GET", "/api/v1/top/test", { jar })).body);
    const ranks = (body: Awaited<ReturnType<typeof get>>, seed: string) => body.rows.find((r) => r.seed === seed)!.ranks;
    const body = await get(app);
    expect(ranks(body, seeds[0]!)).toMatchObject({ "wordsAccuracy-all": 2, "wordsAccuracy-plain": 2, "wordsAccuracy-extra": 1, "booksAccuracy-all": 1, "tests-all": 1, "tests-plain": 2 });
    expect(ranks(body, seeds[1]!)).toMatchObject({ "wordsAccuracy-all": 1, "wordsAccuracy-plain": 1, "tests-all": 2, "tests-plain": 1 });
    // without a test on books: numbered after whoever has one, by the average
    expect([seeds[0]!, seeds[1]!, mine].map((seed) => [ranks(body, seed)["books-all"], ranks(body, seed)["booksAccuracy-all"]])).toEqual([[1, 1], [2, 2], [3, 3]]);
    // behind a hundred more: the own places are counted the same way
    const cells: D1PreparedStatement[] = [];
    for (let i = 3; i < 103; i++) { const id = await account(i); cells.push(cell(id, (await publicSeed(env as never, id))!, "en", "words", 0, 20, 88, 2)); }
    await env.DB.batch(cells);
    expect((await get(makeApp(clock, { topCache: memoryCache() }))).me[0]!.ranks).toMatchObject({ "wordsAccuracy-all": 103, "tests-all": 103 });
  });

  it("keeps the results longer than the board: who people are and who is hidden is read again with every board", async () => {
    const cache = memoryCache();
    const app = makeApp(start(), { topCache: cache });
    const ids = [await account(1), await account(2)];
    const seeds = await Promise.all(ids.map(async (id) => (await publicSeed(env as never, id))!));
    await env.DB.batch(ids.map((id, i) => cell(id, seeds[i]!, "en", "words", 0, 50 - i)));
    const board = async () => TestBoardSchema.parse((await raw(app, "GET", "/api/v1/top/test")).body).rows;
    expect((await board()).map((r) => r.seed)).toEqual(seeds);
    await env.DB.prepare("UPDATE leaderboard SET hidden = 1 WHERE user_id = ?1").bind(ids[0]).run();
    // the minute of the board is over, the results are still kept
    for (const key of [...cache.store.keys()].filter((k) => k.endsWith("/test/all"))) cache.store.delete(key);
    const rows = await board();
    expect([...cache.store.keys()].filter((k) => k.endsWith("/results"))).toHaveLength(1);
    expect(rows.map((r) => [r.seed, r.ranks["words-plain"]])).toEqual([[seeds[1], 1]]);
  });

  it("weighs the best words and the best books by the number of tests, in the list and in the own place", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const me = await userIdOf("ada@example.test");
    const mine = (await publicSeed(env as never, me))!;
    const other = await account(1);
    const seed = (await publicSeed(env as never, other))!;
    // other: (100 x 1 + 50 x 9) / 10 = 55; me: (80 x 1 + 50 x 1) / 2 = 65
    await env.DB.batch([cell(other, seed, "en", "words", 0, 100, 95, 1), cell(other, seed, "en", "books", 1, 50, 95, 9), cell(me, mine, "en", "words", 0, 80), cell(me, mine, "en", "books", 1, 50)]);
    const place = async (a: App) => TestBoardSchema.parse((await raw(a, "GET", "/api/v1/top/test", { jar })).body).rows.find((r) => r.seed === mine)!.ranks;
    expect(await place(app)).toMatchObject({ "average-all": 1, "words-all": 2 });
    // a hundred others at 60 push the other one out of the list; it is 102nd by the same count
    const cells: D1PreparedStatement[] = [];
    for (let i = 2; i < 102; i++) { const id = await account(i); cells.push(cell(id, (await publicSeed(env as never, id))!, "en", "words", 0, 90)); }
    await env.DB.batch(cells);
    await env.DB.prepare("UPDATE leaderboard_tests SET tests = 9 WHERE user_id = ?1 AND kind = 'books'").bind(me).run();
    const body = TestBoardSchema.parse((await raw(makeApp(clock, { topCache: memoryCache() }), "GET", "/api/v1/top/test", { jar })).body);
    // (80 + 450) / 10 = 53 is behind the hundred and the other's 55
    expect(body.me[0]!.ranks["average-all"]).toBe(102);
  });

  it("finds the leader by the average who is among the first of neither kind", async () => {
    const app = makeApp(start(), { topCache: memoryCache() });
    const cells: D1PreparedStatement[] = [];
    for (let i = 0; i < 202; i++) {
      const id = await account(i);
      const seed = (await publicSeed(env as never, id))!;
      cells.push(cell(id, seed, "en", "words", 0, i % 2 ? 100 : 10), cell(id, seed, "en", "books", 1, i % 2 ? 10 : 100));
    }
    const both = await account(900);
    const seed = (await publicSeed(env as never, both))!;
    await env.DB.batch([...cells, cell(both, seed, "en", "words", 0, 90), cell(both, seed, "en", "books", 1, 80)]);
    const row = TestBoardSchema.parse((await raw(app, "GET", "/api/v1/top/test")).body).rows.find((r) => r.seed === seed);
    expect(speeds(row!.ranks)).toEqual({ "average-all": 1 });
  });

  it("gives an account outside the first hundred its own row with its real place", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: memoryCache() });
    const jar = await signInByEmail(app, clock, "ada@example.test");
    const me = await userIdOf("ada@example.test");
    for (let i = 0; i < 102; i++) {
      const id = await account(i);
      const seed = (await publicSeed(env as never, id))!;
      // ten of them have both groups: one place all the same
      await env.DB.batch([cell(id, seed, "en", "words", 0, 60 + i), ...(i < 10 ? [cell(id, seed, "en", "words", 1, 60 + i)] : [])]);
    }
    await env.DB.batch([cell(me, (await publicSeed(env as never, me))!, "en", "words", 0, 20), cell(me, (await publicSeed(env as never, me))!, "ru", "words", 1, 25)]);
    for (let i = 0; i < 2; i++) {
      const body = TestBoardSchema.parse((await raw(app, "GET", "/api/v1/top/test", { jar })).body);
      expect(body.rows.filter((r) => r.ranks["words-all"])).toHaveLength(100);
      // the best of the two layouts has the place over all texts
      expect(body.me.map((r) => [r.langs[0], speeds(r.ranks)])).toEqual(expect.arrayContaining([["en", { "words-plain": 103, "books-plain": 103, "average-plain": 103 }], ["ru", { "words-all": 103, "books-all": 103, "average-all": 103 }]]));
    }
  });
});
