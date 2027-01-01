import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { guestOwnerId } from "../src/guest.js";
import { advanceMerges, beginMerge, ownerTag, type MergeTuning } from "../src/merge.js";
import { Store } from "../src/store.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { CountingD1 } from "./d1count.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";
import { seedLessons } from "./seed.js";
import { keyData } from "../src/keyData.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const SMALL: MergeTuning = { pageSize: 2, pages: 3 };

/** a browser that has practised n lessons as a guest (the jar holds its tg_guest cookie); n completed lessons plus, optionally, an active one */
async function guest(app: App, clock: Clock, n: number, jar = new Jar(), active = false): Promise<Jar> {
  for (let i = 0; i < n + (active ? 1 : 0); i++) {
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    if (active && i === n) break;
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200 - i) });
    expect(done.status).toBe(200);
    clock.ms += 60_000;
  }
  return jar;
}

const guestIdOf = (jar: Jar): Promise<string> => guestOwnerId(jar.get("tg_guest")!);
const userIdOf = async (email: string): Promise<string> => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
const owned = async (owner: string): Promise<number> => count("key_lessons", `owner_id = '${owner}'`);
const ledger = async (owner: string): Promise<number> => (await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events WHERE owner_id = ?1").bind(owner).first<{ n: number }>())!.n;
const stateOf = (owner: string) => env.DB.prepare("SELECT xp_total, lessons_done, interrupted, seq, rebuild_cursor, last_lesson_id FROM owner_state WHERE owner_id = ?1").bind(owner).first<Record<string, any>>();
const mergeRow = (g: string) => env.DB.prepare("SELECT * FROM merges WHERE guest_id = ?1").bind(g).first<Record<string, any>>();

describe("merge on sign-in", () => {
  it("retains a legacy report opening and explicit guest settings even if the account only has offer state", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "legacy@example.test");
    const account = await userIdOf("legacy@example.test");
    const jar = new Jar();
    const cookie = "a9".repeat(32);
    jar.set("tg_guest", cookie);
    const owner = await guestOwnerId(cookie);
    const now = new Date(clock.ms).toISOString();
    await seedLessons(1, cookie, { prefix: "legacy", start: clock.ms });
    await raw(app, "GET", "/api/v1/stats", { jar });
    const letter = keyData().letterOrder[6]!;
    await env.DB.batch([
      env.DB.prepare("UPDATE owner_state SET rebuild_cursor = '', last_report_lesson = last_lesson_id, last_report_json = ?1 WHERE owner_id = ?2").bind(JSON.stringify({ keys: [{ letter, included: true }] }), owner),
      env.DB.prepare("UPDATE owner_state SET rebuild_cursor = NULL WHERE owner_id = ?1").bind(owner),
      env.DB.prepare("INSERT INTO owner_settings(owner_id, json, updated_at, recommendation_json) VALUES (?1, '{}', ?2, '{\"at\":3}')").bind(account, now),
    ]);
    await raw(app, "PUT", "/api/v1/settings", { jar, body: { trainingRecommendations: false, trainingTargets: { en: { typingKeysTargetWpm: 150 } } } });
    await signInByEmail(app, clock, "legacy@example.test", jar);
    const settings = await raw(app, "GET", "/api/v1/settings/practice", { jar });
    expect(settings.body.values.trainingRecommendations).toBe(false);
    const next = await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} });
    expect(next.body.targetCpm).toBe(750);
    expect(next.body.keys.find((key: { letter: string }) => key.letter === letter).included).toBe(true);
  });

  it("a guest with history signs in to a new account: the facts move, nothing is copied, the guest cookie ends", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 3);
    const g = await guestIdOf(jar);
    const before = { lessons: await count("key_lessons"), xp: await count("xp_events"), ledger: await ledger(g) };
    expect(before.lessons).toBe(3);
    const guestTag = (await raw(app, "GET", "/api/v1/me", { jar })).body.ownerTag;
    expect(guestTag).toMatch(/^[0-9a-f]{24}$/);
    expect(guestTag).not.toContain(g.slice(0, 8));

    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    expect(jar.has("tg_guest")).toBe(false);
    // moved, never copied
    expect(await count("key_lessons")).toBe(3);
    expect(await count("xp_events")).toBe(3);
    expect(await owned(u)).toBe(3);
    expect(await owned(g)).toBe(0);
    expect(await count("xp_events", `owner_id = '${u}'`)).toBe(3);
    // the account's state was rebuilt from its facts, and the XP equals the ledger
    const st = (await stateOf(u))!;
    expect(st.rebuild_cursor).toBeNull();
    expect(st.lessons_done).toBe(3);
    expect(st.xp_total).toBe(before.ledger);
    expect(st.xp_total).toBe(await ledger(u));
    // the guest's derived rows are gone, its owner row is the tombstone
    expect(await stateOf(g)).toBeNull();
    expect(await count("owner_daily", `owner_id = '${g}'`)).toBe(0);
    const tomb = (await env.DB.prepare("SELECT kind, merged_into, merged_at FROM owners WHERE id = ?1").bind(g).first<Record<string, any>>())!;
    expect(tomb.merged_into).toBe(u);
    expect(tomb.merged_at).toBeTruthy();
    expect((await mergeRow(g))!.status).toBe("done");
    // the account sees it all, and /me names the absorbed guest's tag
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.guest).toBe(false);
    expect(me.body.xp.total).toBe(before.ledger);
    expect(me.body.mergedTags).toEqual([guestTag]);
    expect(me.body.ownerTag).not.toBe(guestTag);
    const stats = await raw(app, "GET", "/api/v1/stats", { jar });
    expect(stats.body.rebuilding).toBe(false);
  });

  it("an existing account with its own history: both histories are interleaved by time and the state is one rebuild of all of it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const acc = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    const g1 = await guest(app, clock, 2);
    await guest(app, clock, 2, acc);
    await guest(app, clock, 2, g1);
    const g = await guestIdOf(g1);
    expect(await owned(u)).toBe(2);
    expect(await owned(g)).toBe(4);
    const other = await signInByEmail(app, clock, "ada@example.test", g1);
    expect(other.has("tg_guest")).toBe(false);
    expect(await owned(u)).toBe(6);
    expect(await owned(g)).toBe(0);
    const st = (await stateOf(u))!;
    expect(st.lessons_done).toBe(6);
    expect(st.xp_total).toBe(await ledger(u));
    // the last lesson folded is the latest one by end time (smoothing saw the lessons in time order)
    const latest = await env.DB.prepare("SELECT id FROM key_lessons WHERE owner_id = ?1 ORDER BY ended_at DESC, id DESC LIMIT 1").bind(u).first<{ id: string }>();
    expect(st.last_lesson_id).toBe(latest!.id);
  });

  it("two requests continuing the same merge, and a repeated trigger, move every row exactly once", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 7);
    const g = await guestIdOf(jar);
    const acc = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    const s = () => new Store(env.DB);
    const now = new Date(clock.ms).toISOString();
    const bound = await Promise.all([beginMerge(s(), g, u, now), beginMerge(s(), g, u, now), beginMerge(s(), g, u, now)]);
    expect(bound).toEqual([true, true, true]);
    expect(await count("merges")).toBe(1);
    const opts = { pageSize: 2, pages: 2 };
    const rebuild = { pageSize: 3, pagesPerRequest: 1 };
    await Promise.all([advanceMerges(s(), u, now, opts, rebuild), advanceMerges(s(), u, now, opts, rebuild), advanceMerges(s(), u, now, opts, rebuild)]);
    for (let i = 0; i < 12 && (await mergeRow(g))!.status !== "done"; i++) await advanceMerges(s(), u, now, opts, rebuild);
    expect((await mergeRow(g))!.status).toBe("done");
    expect(await count("key_lessons")).toBe(7);
    expect(await count("xp_events")).toBe(7);
    expect(await owned(u)).toBe(7);
    const st = (await stateOf(u))!;
    expect(st.lessons_done).toBe(7);
    expect(st.xp_total).toBe(await ledger(u));
    expect(acc.has("tg.session_token")).toBe(true);
  });

  it("a failure between pages leaves every row with exactly one owner, practice keeps working, and the next request resumes", async () => {
    const clock = start();
    let fail = true;
    const app = makeApp(clock, { merge: { ...SMALL, afterPage: (n) => { if (fail && n === 2) { fail = false; throw new Error("boom"); } } }, rebuild: { pageSize: 3, pagesPerRequest: 1 } });
    const jar = await guest(app, clock, 7);
    const g = await guestIdOf(jar);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    // the sign-in itself succeeded; two pages (4 lessons) were committed before the failure
    expect(jar.has("tg.session_token")).toBe(true);
    expect(jar.has("tg_guest")).toBe(false);
    expect((await mergeRow(g))!.status).toBe("moving");
    expect((await mergeRow(g))!.cursor).toBe("4");
    expect(await owned(u)).toBe(4);
    expect(await owned(g)).toBe(3);
    expect(await count("key_lessons")).toBe(7);
    expect(await count("xp_events")).toBe(7);
    // while the merge is unfinished the statistics say so, and a lesson can still be practised and saved
    // (the practice requests themselves also advance the merge, so only the first read is guaranteed to see it unfinished)
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect(plan.lessonId).toBeTruthy();
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
    for (let i = 0; i < 12 && (await mergeRow(g))!.status !== "done"; i++) await raw(app, "GET", "/api/v1/me", { jar });
    expect((await mergeRow(g))!.status).toBe("done");
    expect(await owned(g)).toBe(0);
    expect(await owned(u)).toBe(8);
    const st = (await stateOf(u))!;
    expect(st.rebuild_cursor).toBeNull();
    expect(st.lessons_done).toBe(8);
    expect(st.xp_total).toBe(await ledger(u));
  });

  it("a stale request that reaches the transition after the merge is done changes nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 3);
    const g = await guestIdOf(jar);
    await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    const s = new Store(env.DB);
    const now = new Date(clock.ms).toISOString();
    expect(await beginMerge(s, g, u, now)).toBe(true);
    const rebuild = { pageSize: 10, pagesPerRequest: 5 };
    let nested = false;
    // while request A is between its last page and the transition, request B runs the whole merge to the end
    const a = { pageSize: 2, pages: 3, afterPage: async (n: number) => {
      if (n !== 2 || nested) return;
      nested = true;
      for (let i = 0; i < 6; i++) await advanceMerges(new Store(env.DB), u, now, { pageSize: 2, pages: 3 }, rebuild);
    } };
    expect((await advanceMerges(s, u, now, a, rebuild)).busy).toBe(false);
    expect(nested).toBe(true);
    expect((await mergeRow(g))!.status).toBe("done");
    const st = (await stateOf(u))!;
    expect(st.rebuild_cursor).toBeNull();
    expect(st.lessons_done).toBe(3);
    expect(st.xp_total).toBe(await ledger(u));
  });

  it("the stats say rebuilding while the merge is unfinished", async () => {
    const clock = start();
    const app = makeApp(clock, { merge: { pageSize: 1, pages: 1 }, rebuild: { pageSize: 1, pagesPerRequest: 1 } });
    const jar = await guest(app, clock, 4);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const stats = await raw(app, "GET", "/api/v1/stats", { jar });
    expect(stats.body.rebuilding).toBe(true);
  });

  it("a guest with an active lesson: the lesson is interrupted through the normal path and moves with the rest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 2, new Jar(), true);
    const g = await guestIdOf(jar);
    expect(await count("key_lessons", `owner_id = '${g}' AND status = 'active'`)).toBe(1);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    expect(await count("key_lessons", "status = 'active'")).toBe(0);
    expect(await count("key_lessons", `owner_id = '${u}' AND status = 'interrupted'`)).toBe(1);
    const st = (await stateOf(u))!;
    expect(st.lessons_done).toBe(2);
    expect(st.interrupted).toBe(1);
  });

  it("a merge into an account with a started lesson ends done, with the guest's history and points moved", async () => {
    const clock = start();
    const app = makeApp(clock);
    // TypeWorld points are paid from the world's activation on, which is after the clock of these tests
    await env.DB.prepare("UPDATE world_meta SET activation_at = '' WHERE id = 1").run();
    const account = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    await guest(app, clock, 1, account, true);
    const other = await guest(app, clock, 2);
    const g = await guestIdOf(other);
    const balance = async (owner: string): Promise<number> => (await env.DB.prepare("SELECT COALESCE(SUM(balance), 0) AS n FROM world_wallet WHERE owner_id = ?1").bind(owner).first<{ n: number }>())!.n;
    const points = (await balance(u)) + (await balance(g));
    expect(await balance(g)).toBeGreaterThan(0);
    await signInByEmail(app, clock, "ada@example.test", other);
    expect((await mergeRow(g))!.status).toBe("done");
    expect(await balance(u)).toBe(points);
    const st = (await stateOf(u))!;
    expect(st).toMatchObject({ rebuild_cursor: null, lessons_done: 3, xp_total: await ledger(u) });
    expect(await count("key_lessons", `owner_id = '${u}' AND status = 'active'`)).toBe(1);
  });

  it("a complete overtaken by a whole merge between its read and its write is tried again and saved", async () => {
    const clock = start();
    const app = makeApp(clock);
    const account = await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    await guest(app, clock, 1, account);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: account, body: {} })).body;
    const g = await guestIdOf(await guest(app, clock, 2));
    const merge = async () => {
      const s = new Store(env.DB);
      const now = new Date(clock.ms).toISOString();
      expect(await beginMerge(s, g, u, now)).toBe(true);
      for (let i = 0; i < 5; i++) await advanceMerges(s, u, now, { pageSize: 200, pages: 10 }, { pageSize: 200, pagesPerRequest: 5 });
      expect((await mergeRow(g))!.status).toBe("done");
    };
    // the first batch of the request reads, the second one writes
    class Overtaken extends CountingD1 {
      batches = 0;
      override async batch<T>(statements: Parameters<CountingD1["batch"]>[0]): Promise<D1Result<T>[]> {
        if (++this.batches === 2) await merge();
        return super.batch<T>(statements);
      }
    }
    const d1 = new Overtaken(env.DB);
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar: account, body: typed(clock, plan, 150), vars: { DB: d1.binding } as unknown as Record<string, string> });
    expect(done.status).toBe(200);
    expect(done.body.lessonId).toBe(plan.lessonId);
    expect((await stateOf(u))!).toMatchObject({ rebuild_cursor: null, lessons_done: 4, xp_total: await ledger(u), last_lesson_id: plan.lessonId });
  });

  it("a guest without data creates no merge row and keeps its cookie", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    jar.set("tg_guest", "c".repeat(64));
    await signInByEmail(app, clock, "ada@example.test", jar);
    expect(await count("merges")).toBe(0);
    expect(jar.has("tg_guest")).toBe(true);
    // a guest whose owner row exists but holds nothing (a start that was never made) is no data either
    const empty = new Jar();
    empty.set("tg_guest", "d".repeat(64));
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', 'x', 'x')").bind(await guestOwnerId("d".repeat(64))).run();
    await signInByEmail(app, clock, "bob@example.test", empty);
    expect(await count("merges")).toBe(0);
  });

  it("a guest already merged into account A is never merged again: B signs in with the old cookie and gets nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 3);
    const copy = new Jar();
    copy.set("tg_guest", jar.get("tg_guest")!);
    const g = await guestIdOf(jar);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const a = await userIdOf("ada@example.test");
    await signInByEmail(app, clock, "bob@example.test", copy);
    const b = await userIdOf("bob@example.test");
    expect(copy.has("tg_guest")).toBe(false);
    expect(await count("merges")).toBe(1);
    expect((await mergeRow(g))!.user_id).toBe(a);
    expect(await owned(a)).toBe(3);
    expect(await owned(b)).toBe(0);
    expect((await raw(app, "GET", "/api/v1/me", { jar: copy })).body.xp.total).toBe(0);
  });

  it("the old guest cookie after a merge is nobody: it reads nothing, and a write by it starts a fresh guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 3);
    const old = new Jar();
    old.set("tg_guest", jar.get("tg_guest")!);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    const me = await raw(app, "GET", "/api/v1/me", { jar: old });
    expect(me.body.guest).toBe(true);
    expect(me.body.xp.total).toBe(0);
    expect(me.body.ownerTag).toBeNull();
    expect((await raw(app, "GET", "/api/v1/stats", { jar: old })).body.lessonsDone ?? 0).toBe(0);
    const started = await raw(app, "POST", "/api/v1/keys/start", { jar: old, body: {} });
    expect(started.status).toBe(201);
    expect(old.get("tg_guest")).not.toBe(jar.get("tg_guest"));
    expect(await owned(await guestIdOf(old))).toBe(1);
    expect(await owned(u)).toBe(3);
  });

  it("deleting the account during an unfinished merge cancels it: unmoved rows stay with the guest, the guest can be merged later", async () => {
    const clock = start();
    const app = makeApp(clock, { merge: { pageSize: 2, pages: 1 }, deletion: { chunk: 50, rounds: 20 } });
    const jar = await guest(app, clock, 5);
    const g = await guestIdOf(jar);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    expect((await mergeRow(g))!.status).toBe("moving");
    expect(await owned(u)).toBe(2);
    const del = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } });
    expect(del.body.done).toBe(true);
    expect(await count("merges")).toBe(0);
    expect(await owned(u)).toBe(0);
    expect(await owned(g)).toBe(3);
    expect((await env.DB.prepare("SELECT merged_into FROM owners WHERE id = ?1").bind(g).first<{ merged_into: string | null }>())!.merged_into).toBeNull();
  });
});

describe("completing an already completed lesson", () => {
  it("an older completed lesson of the caller answers LESSON_ALREADY_COMPLETED; another owner's lesson stays 404", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const first = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const body = typed(clock, first, 200);
    expect((await raw(app, "POST", `/api/v1/keys/${first.lessonId}/complete`, { jar, body })).status).toBe(200);
    await guest(app, clock, 1, jar);
    const again = await raw(app, "POST", `/api/v1/keys/${first.lessonId}/complete`, { jar, body });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("LESSON_ALREADY_COMPLETED");
    const stranger = await raw(app, "POST", `/api/v1/keys/${first.lessonId}/complete`, { jar: new Jar(), body });
    expect(stranger.status).toBe(404);
  });
});

describe("owner tags without a secret", () => {
  it("development and test get a random per-isolate key; production gets no tag", async () => {
    expect(await ownerTag({ APP_ENV: "test" } as never, "x")).toMatch(/^[0-9a-f]{24}$/);
    expect(await ownerTag({ APP_ENV: "production" } as never, "x")).toBeNull();
    expect(await ownerTag({} as never, "x")).toBeNull();
    expect(await ownerTag({ BETTER_AUTH_SECRET: "k".repeat(40) } as never, "x")).not.toBe(await ownerTag({ BETTER_AUTH_SECRET: "j".repeat(40) } as never, "x"));
  });
});

describe("the Google redirect", () => {
  const realFetch = globalThis.fetch;
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const stub = (email: string) => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        const idToken = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: `g-${email}`, email, email_verified: true, name: "G", aud: "test-google-client-id", iss: "https://accounts.google.com", exp: 4102444800 })}.sig`;
        return Response.json({ access_token: "ya29.test", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  };
  const begin = async (app: App, jar: Jar) => {
    const r = await raw(app, "POST", "/api/auth/sign-in/social", { jar, body: { provider: "google", callbackURL: "/" } });
    return { r, state: new URL(r.body.url).searchParams.get("state")! };
  };

  it("the link survives the redirect in a signed cookie even when the guest cookie did not", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 3);
    const g = await guestIdOf(jar);
    const { r, state } = await begin(app, jar);
    expect(r.res.headers.getSetCookie().some((c) => c.startsWith("tg_merge=") && /HttpOnly/i.test(c) && /Max-Age=600/.test(c))).toBe(true);
    // the browser comes back without the guest cookie
    jar.delete("tg_guest");
    const back = jar;
    stub("grace@example.test");
    try {
      const cb = await raw(app, "GET", `/api/auth/callback/google?code=c&state=${state}`, { jar: back });
      expect(cb.status).toBe(302);
    } finally {
      globalThis.fetch = realFetch;
    }
    const u = await userIdOf("grace@example.test");
    expect(await owned(u)).toBe(3);
    expect((await mergeRow(g))!.status).toBe("done");
    expect(back.has("tg_merge")).toBe(false);
    expect(back.has("tg_guest")).toBe(false);
  });

  it("a forged, expired or foreign merge cookie merges nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const victim = await guest(app, clock, 2);
    const g = await guestIdOf(victim);
    const mac = "0".repeat(64);
    const exp = Math.floor(clock.ms / 1000) + 600;
    const attempts = [`${g}.${exp}.${mac}`, `${g}.${exp - 5000}.${mac}`, `${g}.1.x`, "garbage"];
    for (const [i, value] of attempts.entries()) {
      const attacker = new Jar();
      attacker.set("tg_merge", value);
      const { state } = await begin(app, attacker);
      stub(`mallory${i}@example.test`);
      try {
        await raw(app, "GET", `/api/auth/callback/google?code=c&state=${state}`, { jar: attacker });
      } finally {
        globalThis.fetch = realFetch;
      }
      expect(await owned(await userIdOf(`mallory${i}@example.test`))).toBe(0);
    }
    expect(await count("merges")).toBe(0);
    expect(await owned(g)).toBe(2);
    // a guest id in the body or the URL of a sign-in is never read
    const other = await signInByEmail(app, clock, "eve@example.test");
    const r = await raw(app, "POST", `/api/auth/sign-in/email-otp?guest=${g}`, { jar: other, body: { email: "eve@example.test", otp: "000000", guest: g, guestId: g } });
    expect(r.status).not.toBe(200);
    expect(await count("merges")).toBe(0);
  });
});

describe("the ownership guard (migration 0005)", () => {
  async function pair() {
    const clock = start();
    const app = makeApp(clock);
    const jar = await guest(app, clock, 2);
    const g = await guestIdOf(jar);
    await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    return { app, clock, g, u };
  }
  const move = (to: string, from: string) => env.DB.prepare("UPDATE key_lessons SET owner_id = ?1 WHERE owner_id = ?2").bind(to, from).run();
  const moveXp = (to: string, from: string) => env.DB.prepare("UPDATE xp_events SET owner_id = ?1 WHERE owner_id = ?2").bind(to, from).run();
  const lock = async (g: string, u: string, status: string) => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO merges(guest_id, user_id, status, created_at) VALUES (?1, ?2, ?3, 'x')").bind(g, u, status),
      env.DB.prepare("UPDATE owners SET merged_into = ?2 WHERE id = ?1").bind(g, u),
    ]);
  };

  it("without a merge row the owner of a finished lesson and of an XP row cannot change", async () => {
    const { g, u } = await pair();
    await expect(move(u, g)).rejects.toThrow();
    await expect(moveXp(u, g)).rejects.toThrow();
    expect(await owned(g)).toBe(2);
  });

  it("only from the merged guest to its account, only while moving, nothing else changing", async () => {
    const { g, u } = await pair();
    await lock(g, u, "moving");
    // another target is refused, the wrong direction is refused
    await expect(move("someone-else", g)).rejects.toThrow();
    await expect(moveXp("someone-else", g)).rejects.toThrow();
    // no other column may change in the same update
    await expect(env.DB.prepare("UPDATE key_lessons SET owner_id = ?1, active_ms = active_ms + 1 WHERE owner_id = ?2").bind(u, g).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE xp_events SET owner_id = ?1, amount = amount + 1 WHERE owner_id = ?2").bind(u, g).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE key_lessons SET active_ms = active_ms + 1 WHERE owner_id = ?1").bind(g).run()).rejects.toThrow();
    // the permitted move works
    await moveXp(u, g);
    await move(u, g);
    expect(await owned(u)).toBe(2);
    expect(await count("xp_events", `owner_id = '${u}'`)).toBe(2);
    // and never back
    await expect(move(g, u)).rejects.toThrow();
    await expect(moveXp(g, u)).rejects.toThrow();
  });

  it("not in the other states of the merge, and not into an account that is being deleted", async () => {
    const { g, u } = await pair();
    await lock(g, u, "rebuilding");
    await expect(move(u, g)).rejects.toThrow();
    await env.DB.prepare("UPDATE merges SET status = 'moving'").run();
    await env.DB.prepare("UPDATE owners SET deleting_at = 'now' WHERE id = ?1").bind(u).run();
    await expect(move(u, g)).rejects.toThrow();
    await env.DB.prepare("UPDATE owners SET deleting_at = NULL WHERE id = ?1").bind(u).run();
    await move(u, g);
    expect(await owned(u)).toBe(2);
  });

  it("a merged guest takes no new lesson", async () => {
    const { g, u } = await pair();
    await lock(g, u, "moving");
    await expect(
      env.DB.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at) VALUES ('late', ?1, 'active', 'v', 200, '{}', '[]', 'x')").bind(g).run(),
    ).rejects.toThrow();
  });
});

describe("cost of a merge page", () => {
  it("a page of 200 lessons reads and writes a bounded number of rows; a 2000-lesson merge, measured", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "ada@example.test");
    const u = await userIdOf("ada@example.test");
    const cookie = await seedLessons(2000, "b".repeat(64), { prefix: "m" });
    const g = await guestOwnerId(cookie);
    const s = new Store(env.DB);
    const now = new Date(clock.ms).toISOString();
    expect(await beginMerge(s, g, u, now)).toBe(true);
    const lock = { reads: s.rowsRead, writes: s.rowsWritten };
    const page = { pageSize: 200, pages: 1 };
    const rebuild = { pageSize: 200, pagesPerRequest: 1 };
    const log: string[] = [`lock: read ${lock.reads}, written ${lock.writes}`];
    let moves = 0;
    let first = 0;
    while ((await mergeRow(g))!.status === "moving") {
      const before = { r: s.rowsRead, w: s.rowsWritten, q: s.queries };
      await advanceMerges(s, u, now, page, rebuild);
      moves++;
      if (moves === 1) {
        first = s.rowsWritten - before.w;
        // one page: the 200 lessons and their 200 XP rows with their index entries (about 3 written per lesson) and the trigger look-ups (about 20 read per lesson); measured 601 written and 4004 read
        expect(s.rowsWritten - before.w).toBeLessThanOrEqual(200 * 4);
        expect(s.rowsRead - before.r).toBeLessThanOrEqual(200 * 25);
        log.push(`move page 1: read ${s.rowsRead - before.r}, written ${s.rowsWritten - before.w}, statements ${s.queries - before.q}`);
      }
    }
    const afterMove = { r: s.rowsRead, w: s.rowsWritten };
    log.push(`moving, ${moves} requests: read ${afterMove.r - lock.reads}, written ${afterMove.w - lock.writes}`);
    let rebuilds = 0;
    let rebuildReadFirst = 0;
    while ((await mergeRow(g))!.status !== "done") {
      const before = { r: s.rowsRead, w: s.rowsWritten };
      await advanceMerges(s, u, now, page, rebuild);
      if (++rebuilds === 1) {
        rebuildReadFirst = s.rowsRead - before.r;
        log.push(`rebuild page (first request, incl. the reset): read ${s.rowsRead - before.r}, written ${s.rowsWritten - before.w}`);
      }
      expect(rebuilds).toBeLessThan(40);
    }
    log.push(`rebuild, ${rebuilds} requests: read ${s.rowsRead - afterMove.r}, written ${s.rowsWritten - afterMove.w}`);
    log.push(`whole merge: read ${s.rowsRead}, written ${s.rowsWritten}, ${s.queries} statements`);
    console.log(`MERGE-MEASURE ${log.join(" | ")}`);
    expect(first).toBeGreaterThan(0);
    expect(rebuildReadFirst).toBeGreaterThan(0);
    expect(await owned(u)).toBe(2000);
    expect(await owned(g)).toBe(0);
    const st = (await stateOf(u))!;
    expect(st.lessons_done).toBe(2000);
    expect(st.xp_total).toBe(await ledger(u));
    expect(await ownerTag(env as never, g)).toHaveLength(24);
  }, 120_000);
});
