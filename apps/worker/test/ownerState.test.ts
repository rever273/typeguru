import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { StatsSchema, type TypingKeysStartResponse } from "@typeguru/contracts";
import { guestOwnerId } from "../src/guest.js";
import { call, count, makeApp, resetDb, typed, type App, type Clock, type Reply } from "./helpers.js";
import { PROGRESS_SQL, progressOf } from "../src/worldProgress.js";
import { DAY0, seedLessons } from "./seed.js";

/** the derived state must always equal what the raw facts say: this is the check every scenario ends with */
async function expectConsistent(cookie: string): Promise<{ state: Record<string, any>; daily: Array<Record<string, any>> }> {
  const owner = await guestOwnerId(cookie);
  const q = async <T = Record<string, any>>(sql: string): Promise<T[]> => (await env.DB.prepare(sql).bind(owner).all<T>()).results;
  const [state] = await q("SELECT * FROM owner_state WHERE owner_id = ?1");
  expect(state, "the owner has a state row").toBeDefined();
  const completed = (await q<{ n: number }>("SELECT COUNT(*) AS n FROM key_lessons WHERE owner_id = ?1 AND status = 'completed'"))[0]!.n;
  const interrupted = (await q<{ n: number }>("SELECT COUNT(*) AS n FROM key_lessons WHERE owner_id = ?1 AND status = 'interrupted'"))[0]!.n;
  const xp = (await q<{ n: number }>("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_events WHERE owner_id = ?1"))[0]!.n;
  const events = (await q<{ n: number }>("SELECT COUNT(*) AS n FROM xp_events WHERE owner_id = ?1"))[0]!.n;
  expect(state!.rebuild_cursor, "the rebuild is finished").toBeNull();
  expect(state!.seq, "seq = completed lessons").toBe(completed);
  expect(state!.lessons_done).toBe(completed);
  expect(state!.interrupted).toBe(interrupted);
  expect(state!.xp_total, "the XP total is the ledger's").toBe(xp);
  expect(events, "one XP row per completed lesson").toBe(completed);
  const daily = await q("SELECT * FROM owner_daily WHERE owner_id = ?1 ORDER BY day");
  expect(daily.reduce((a, d) => a + d.lessons, 0)).toBe(completed);
  expect(daily.reduce((a, d) => a + d.interrupted, 0)).toBe(interrupted);
  const chars = (await q<{ n: number }>("SELECT COALESCE(SUM(chars_typed), 0) AS n FROM key_lessons WHERE owner_id = ?1 AND status = 'completed'"))[0]!.n;
  expect(state!.chars_total).toBe(chars);
  expect(daily.reduce((a, d) => a + d.chars, 0)).toBe(chars);
  return { state: state!, daily };
}

const clockAt = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });

/** plays `n` lessons through the API; every fifth is abandoned and every seventh replaced by a newer start */
async function play(app: App, clock: Clock, n: number, cookie: string | null = null): Promise<string> {
  for (let i = 0; i < n; i++) {
    const s: Reply<TypingKeysStartResponse> = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    cookie = s.cookie ?? cookie;
    if (i % 5 === 4) {
      clock.ms += 4000;
      expect((await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/abort`, { cookie, body: { activeMs: 3000, charsTyped: 12, errors: 1 } })).status).toBe(200);
    } else if (i % 7 === 6) {
      clock.ms += 3000; // the next start replaces this lesson
    } else {
      const text = s.body.tokens.map((t) => t.text).join(" ");
      const r = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body: typed(clock, s.body, 140 + (i % 9) * 6, { bestCharStreak: text.length - (i % 4), timezone: "UTC" }) });
      expect(r.status).toBe(200);
    }
    clock.ms += 60_000;
  }
  return cookie!;
}

const SAME = ["seq", "last_lesson_id", "last_ended_at", "xp_total", "lessons_done", "interrupted", "active_ms_total", "chars_total", "chars_correct_total", "errors_total", "best_wpm", "best_accuracy", "best_streak", "state_json", "rings_json", "pairs_json"];

describe("owner state follows the raw lessons", () => {
  it("lesson by lesson (with aborted and replaced lessons) it equals a rebuild from the raw lessons", async () => {
    const clock = clockAt();
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await play(app, clock, 40);
    const live = await expectConsistent(cookie);
    expect(live.state.lessons_done).toBeGreaterThan(20);
    expect(live.state.interrupted).toBeGreaterThan(5);
    const owner = await guestOwnerId(cookie);
    // forget the derived state the way a new state format does, then let the next request rebuild it
    await env.DB.prepare("UPDATE owner_state SET state_version = 0 WHERE owner_id = ?1").bind(owner).run();
    expect((await call(app, "GET", "/api/v1/me", { cookie })).body.xp.total).toBe(live.state.xp_total);
    const rebuilt = await expectConsistent(cookie);
    for (const col of SAME) expect(rebuilt.state[col], col).toEqual(live.state[col]);
    expect(rebuilt.daily.map((d) => ({ ...d, wpm_sum: Math.round(d.wpm_sum * 1e6), acc_sum: Math.round(d.acc_sum * 1e6) }))).toEqual(live.daily.map((d) => ({ ...d, wpm_sum: Math.round(d.wpm_sum * 1e6), acc_sum: Math.round(d.acc_sum * 1e6) })));
    // and the statistics are the same either way
    const stats = StatsSchema.parse((await call(app, "GET", "/api/v1/stats?days=30&timezone=UTC", { cookie })).body);
    expect(stats.rebuilding).toBe(false);
    expect(stats.summary.completed).toBe(live.state.lessons_done);
  });

  it("an owner whose state was never built (data from before the state tables) is folded on first use", async () => {
    const clock: Clock = { ms: DAY0 + 30 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await seedLessons(30);
    expect(await count("owner_state")).toBe(0);
    const overview = await call(app, "GET", "/api/v1/keys/overview", { cookie });
    expect(overview.body.nextLesson).toBe(31);
    const { state } = await expectConsistent(cookie);
    expect(state.lessons_done).toBe(30);
    expect((await call(app, "GET", "/api/v1/me", { cookie })).body.xp.total).toBe(state.xp_total);
  });

  it("a rebuild is resumable over several requests; practice and statistics work meanwhile and nothing is counted twice", async () => {
    const clock: Clock = { ms: DAY0 + 40 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 7, pagesPerRequest: 1 } });
    const cookie = await seedLessons(40);
    const first = await call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie });
    expect(first.body.rebuilding).toBe(true);
    expect(first.body.summary.completed).toBe(7);
    // practice keeps working on what has been folded so far; the lesson is stored but not folded by the request itself
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(s.status).toBe(201);
    const done = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body: typed(clock, s.body, 200) });
    expect(done.status).toBe(200);
    // the same page asked for by two requests at once is folded once
    let rebuilding = true;
    for (let i = 0; i < 30 && rebuilding; i++) {
      const [a, b] = await Promise.all([call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie }), call(app, "GET", "/api/v1/keys/overview", { cookie })]);
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      rebuilding = a.body.rebuilding;
    }
    expect(rebuilding).toBe(false);
    const { state } = await expectConsistent(cookie);
    expect(state.lessons_done).toBe(41);
    // the lesson completed during the rebuild is in the state now, and a repeated complete of it is refused or replayed, never paid again
    expect(await count("xp_events")).toBe(41);
    const stats = StatsSchema.parse((await call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie })).body);
    expect(stats.rebuilding).toBe(false);
    expect(stats.summary.completed).toBe(41);
  });

  it("the world's achievements stay earned while the history is rebuilt, and no new letter opens from the part folded so far", async () => {
    const clock: Clock = { ms: DAY0 + 40 * 300_000 + 3_600_000 };
    const cookie = await seedLessons(40);
    const owner = await guestOwnerId(cookie);
    const progress = async () => progressOf((await env.DB.prepare(PROGRESS_SQL).bind(owner).all<Record<string, unknown>>()).results);
    const opened = async () => JSON.parse((await env.DB.prepare("SELECT state_json FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ state_json: string }>())!.state_json).o as string[];
    await call(makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } }), "GET", "/api/v1/stats?timezone=UTC", { cookie });
    const [before, letters] = [await progress(), await opened()];
    expect(before.lessons).toBe(40);
    const slow = makeApp(clock, { rebuild: { pageSize: 5, pagesPerRequest: 1 } });
    // twice: a rebuild cut short by the next change of the rules starts from the same figures
    for (const version of ["old-1", "old-2"]) {
      await env.DB.prepare("UPDATE owner_state SET rules_version = ?2 WHERE owner_id = ?1").bind(owner, version).run();
      expect((await call(slow, "GET", "/api/v1/stats?timezone=UTC", { cookie })).body.rebuilding).toBe(true);
      expect(await progress()).toEqual(before);
      const s = await call<TypingKeysStartResponse>(slow, "POST", "/api/v1/keys/start", { cookie, body: {} });
      expect(s.body.keys.filter((k) => k.included).map((k) => k.letter).sort()).toEqual([...letters].sort());
      await call(slow, "POST", `/api/v1/keys/${s.body.lessonId}/abort`, { cookie, body: { activeMs: 0, charsTyped: 0, errors: 0 } });
    }
    for (let i = 0; i < 30; i++) await call(slow, "GET", "/api/v1/stats?timezone=UTC", { cookie });
    const row = await env.DB.prepare("SELECT rebuild_cursor, state_json FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rebuild_cursor: string | null; state_json: string }>();
    expect(row!.rebuild_cursor).toBeNull();
    expect(JSON.parse(row!.state_json).f).toBeUndefined();
    expect(await progress()).toEqual(before);
  });

  it("no letter that has been open is missing while a long history is rebuilt after a change of the rules", async () => {
    const clock: Clock = { ms: DAY0 + 60 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 10, pagesPerRequest: 1 } });
    const cookie = await seedLessons(60, undefined, { every: 4 });
    const owner = await guestOwnerId(cookie);
    const openKeys = async () => (await call(app, "GET", "/api/v1/keys/overview", { cookie })).body.openKeys as number;
    const cursor = async () => (await env.DB.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rebuild_cursor: string | null }>())!.rebuild_cursor;
    for (let i = 0; i < 10; i++) await openKeys();
    expect(await cursor()).toBeNull();
    // the letters lessons have had open (the page may show one more, that the last lesson has just earned)
    const before = (await env.DB.prepare("SELECT json_array_length(state_json, '$.o') AS n FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ n: number }>())!.n;
    const shown = await openKeys();
    expect(before).toBeGreaterThanOrEqual(20);
    await env.DB.prepare("UPDATE owner_state SET state_version = 3, rules_version = 'keys-guided-v9/top-v2' WHERE owner_id = ?1").bind(owner).run();
    let pages = 0;
    do expect(await openKeys()).toBeGreaterThanOrEqual(before);
    while (++pages < 20 && (await cursor()) !== null);
    expect(pages).toBeGreaterThan(4);
    expect(await openKeys()).toBe(shown);
  });

  it("a different rules version also rebuilds, and an interrupted rebuild can simply be repeated", async () => {
    const clock: Clock = { ms: DAY0 + 20 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 5, pagesPerRequest: 2 } });
    const cookie = await seedLessons(20);
    for (let i = 0; i < 10; i++) await call(app, "GET", "/api/v1/me", { cookie });
    const before = await expectConsistent(cookie);
    const owner = await guestOwnerId(cookie);
    await env.DB.prepare("UPDATE owner_state SET rules_version = 'older' WHERE owner_id = ?1").bind(owner).run();
    expect((await call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie })).body.rebuilding).toBe(true);
    // the request that was cut short left a cursor in the row: this is what the next request continues from
    expect(((await env.DB.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rebuild_cursor: string }>())!.rebuild_cursor)).toMatch(/\|seed-/);
    for (let i = 0; i < 10; i++) await call(app, "GET", "/api/v1/me", { cookie });
    const after = await expectConsistent(cookie);
    for (const col of SAME) expect(after.state[col], col).toEqual(before.state[col]);
    expect(after.state.rules_version).toBe(before.state.rules_version);
  });
});

/** asks for the overview until the rebuild of the owner's state has finished */
async function settle(app: App, cookie: string): Promise<void> {
  const owner = await guestOwnerId(cookie);
  for (let i = 0; i < 60; i++) {
    await call(app, "GET", "/api/v1/keys/overview", { cookie });
    const row = await env.DB.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rebuild_cursor: string | null }>();
    if (row && row.rebuild_cursor === null) return;
  }
  throw new Error("the rebuild did not finish");
}

describe("a state that cannot be used is rebuilt, not an error", () => {
  it("an unknown format, a state that does not parse and a state that stopped at another lesson are all rebuilt", async () => {
    const clock: Clock = { ms: DAY0 + 25 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await seedLessons(25);
    const owner = await guestOwnerId(cookie);
    await call(app, "GET", "/api/v1/me", { cookie });
    const good = await expectConsistent(cookie);
    for (const damage of [
      "UPDATE owner_state SET state_version = 99, state_json = '[1]'",
      "UPDATE owner_state SET state_json = '[1]'",
      "UPDATE owner_state SET rings_json = '{\"s\": 5}'",
      "UPDATE owner_state SET last_lesson_id = 'not-a-lesson'",
    ]) {
      await env.DB.prepare(damage).run();
      const r = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      expect(r.status, damage).toBe(201);
      expect((await call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie })).status, damage).toBe(200);
      await call(app, "POST", `/api/v1/keys/${r.body.lessonId}/abort`, { cookie, body: {} });
      await settle(app, cookie);
      const now = await expectConsistent(cookie);
      expect(now.state.xp_total, damage).toBe(good.state.xp_total);
      expect(now.state.lessons_done, damage).toBe(25);
    }
    expect(owner).toBeTruthy();
  });
});

describe("lessons completed while the state is being rebuilt", () => {
  it("are never lost: a complete interleaved with the last rebuild pages is folded, and its repeat gets the report", async () => {
    for (let round = 0; round < 6; round++) {
      await resetDb();
      const clock: Clock = { ms: DAY0 + 30 * 300_000 + 3_600_000 };
      const app = makeApp(clock, { rebuild: { pageSize: 7, pagesPerRequest: 1 } });
      const cookie = await seedLessons(30);
      const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      // fold all but the last page of the seeded lessons: the rebuild is still open when the complete and the other requests arrive
      for (let i = 0; i < 3; i++) await call(app, "GET", "/api/v1/keys/overview", { cookie });
      const owner = await guestOwnerId(cookie);
      expect((await env.DB.prepare("SELECT rebuild_cursor FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rebuild_cursor: string | null }>())!.rebuild_cursor).not.toBeNull();
      const body = typed(clock, s.body, 200);
      const complete = () => call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body });
      const page = () => call(app, "GET", "/api/v1/keys/overview", { cookie });
      const jobs = round % 3 === 0 ? [complete(), page(), page()] : round % 3 === 1 ? [page(), complete(), page()] : [complete(), complete(), page()];
      const replies = await Promise.all(jobs);
      const done = replies.filter((r) => r.body && r.body.lessonId === s.body.lessonId);
      expect(done.length).toBeGreaterThanOrEqual(1);
      for (const r of done) expect(r.body).toEqual(done[0]!.body);
      await settle(app, cookie);
      const { state } = await expectConsistent(cookie);
      expect(state.lessons_done).toBe(31);
      expect(state.last_lesson_id).toBe(s.body.lessonId);
      // a retry of the latest lesson gets its report, also after the rebuild
      const again = await complete();
      expect(again.status).toBe(200);
      expect(again.body).toEqual(done[0]!.body);
    }
  });

  it("a retry during the rebuild gets the report too", async () => {
    const clock: Clock = { ms: DAY0 + 30 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 7, pagesPerRequest: 1 } });
    const cookie = await seedLessons(30);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    const body = typed(clock, s.body, 200);
    const first = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body });
    expect(first.status).toBe(200);
    const again = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    await settle(app, cookie);
    expect((await expectConsistent(cookie)).state.lessons_done).toBe(31);
    expect(await count("xp_events", `lesson_id = '${s.body.lessonId}'`)).toBe(1);
  });

  it("a batch prepared during a rebuild is refused by the database when the rebuild has finished meanwhile", async () => {
    const clock: Clock = { ms: DAY0 + 5 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await seedLessons(5);
    await call(app, "GET", "/api/v1/me", { cookie });
    const owner = await guestOwnerId(cookie);
    await expect(env.DB.prepare("UPDATE owner_state SET last_report_lesson = 'x', last_report_json = '{}' WHERE owner_id = ?1").bind(owner).run()).rejects.toThrow(/rebuild finished/);
  });
});

describe("the state guard", () => {
  it("a stale writer of the state is refused by the database; counters can still move relative to what is stored", async () => {
    const clock = clockAt();
    const app = makeApp(clock);
    const cookie = await play(app, clock, 2);
    const owner = await guestOwnerId(cookie);
    const seq = (await env.DB.prepare("SELECT seq FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ seq: number }>())!.seq;
    await expect(env.DB.prepare("UPDATE owner_state SET seq = ?2 WHERE owner_id = ?1").bind(owner, seq + 2).run()).rejects.toThrow(/changed meanwhile/);
    await expect(env.DB.prepare("UPDATE owner_state SET seq = ?2 WHERE owner_id = ?1").bind(owner, seq).run()).rejects.toThrow(/changed meanwhile/);
    await env.DB.prepare("UPDATE owner_state SET seq = ?2 WHERE owner_id = ?1").bind(owner, seq + 1).run();
    await env.DB.prepare("UPDATE owner_state SET seq = ?2 WHERE owner_id = ?1").bind(owner, seq).run().catch(() => undefined);
    await env.DB.prepare("UPDATE owner_state SET interrupted = interrupted + 1 WHERE owner_id = ?1").bind(owner).run();
  });
});

describe("concurrent writers", () => {
  it("two completes of one lesson at once: one XP row, state.seq = completed lessons, both callers get the report", async () => {
    for (let round = 0; round < 4; round++) {
      await resetDb();
      const clock = clockAt();
      const app = makeApp(clock);
      const cookie = await play(app, clock, 3);
      const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      const body = typed(clock, s.body, 200);
      const url = `/api/v1/keys/${s.body.lessonId}/complete`;
      const calls = Array.from({ length: 2 + round }, () => call(app, "POST", url, { cookie, body }));
      const replies = await Promise.all(calls);
      expect(replies.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
      for (const r of replies) expect([200, 409]).toContain(r.status);
      const ok = replies.filter((r) => r.status === 200);
      for (const r of ok) expect(r.body).toEqual(ok[0]!.body);
      expect(await count("xp_events", `lesson_id = '${s.body.lessonId}'`)).toBe(1);
      await expectConsistent(cookie);
    }
  });

  it("a complete racing an abort: exactly one wins, and the state counts exactly that", async () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 6; round++) {
      await resetDb();
      const clock = clockAt();
      const app = makeApp(clock);
      const cookie = await play(app, clock, 2);
      const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      const body = typed(clock, s.body, 200);
      const abort = () => call(app, "POST", `/api/v1/keys/${s.body.lessonId}/abort`, { cookie, body: { activeMs: 2000 } });
      const complete = () => call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body });
      // the order the two requests are sent in alternates
      let a: Promise<Reply>, c: Promise<Reply>;
      if (round % 2) [a, c] = [abort(), complete()];
      else [c, a] = [complete(), abort()];
      const [ra, rc] = await Promise.all([a, c]);
      expect([ra.status, rc.status].filter((x) => x === 200)).toHaveLength(1);
      outcomes.add(rc.status === 200 ? "complete" : "abort");
      await expectConsistent(cookie);
    }
    expect(outcomes.size).toBeGreaterThan(0);
  });

  it("a complete racing a newer start: the lesson is completed or interrupted, never both, and no update is lost", async () => {
    for (let round = 0; round < 6; round++) {
      await resetDb();
      const clock = clockAt();
      const app = makeApp(clock);
      const cookie = await play(app, clock, 2);
      const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      const body = typed(clock, s.body, 200);
      const complete = () => call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body });
      const next = () => call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      let c: Promise<Reply>, n: Promise<Reply>;
      if (round % 2) [c, n] = [complete(), next()];
      else [n, c] = [next(), complete()];
      const [rc, rn] = await Promise.all([c, n]);
      expect(rn.status).toBe(201);
      expect([200, 409]).toContain(rc.status);
      expect(await count("key_lessons", "status = 'active'")).toBe(1);
      await expectConsistent(cookie);
    }
  });

  it("the stored report answers the latest lesson's repeat; an older lesson is not paid or replayed", async () => {
    const clock = clockAt();
    const app = makeApp(clock);
    const a = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const bodyA = typed(clock, a.body, 200);
    const first = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: bodyA });
    const oldReport = structuredClone(first.body);
    oldReport.nextKey.keys.find((k: { lesson?: unknown }) => k.lesson).lesson.cpm = 20000;
    await env.DB.prepare("UPDATE owner_state SET rules_version = 'keys-guided-v4', last_report_json = ?1 WHERE last_report_lesson = ?2").bind(JSON.stringify(oldReport), a.body.lessonId).run();
    const [b, stats] = await Promise.all([
      call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: a.cookie, body: {} }),
      call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie: a.cookie }),
    ]);
    expect(b.status).toBe(201);
    expect(stats.status).toBe(200);
    clock.ms += 60_000;
    const again = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: bodyA });
    oldReport.nextKey.keys.find((k: { lesson?: unknown }) => k.lesson).lesson.cpm = null;
    expect(again.body).toEqual(oldReport);
    await call(app, "POST", `/api/v1/keys/${b.body.lessonId}/complete`, { cookie: a.cookie, body: typed(clock, b.body, 200) });
    const old = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: bodyA });
    expect(old.status).toBe(409);
    expect(await count("xp_events")).toBe(2);
    await expectConsistent(a.cookie!);
  });
});

describe("statistics of a long history", () => {
  it("count per active day when the window holds more lessons than are read, and still validate", async () => {
    const clock: Clock = { ms: DAY0 + 420 * 300_000 + 3_600_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 100 } });
    const cookie = await seedLessons(420);
    const all = StatsSchema.parse((await call(app, "GET", "/api/v1/stats?timezone=UTC", { cookie })).body);
    expect(all.granularity).toBe("day");
    expect(all.summary.completed).toBe(420);
    expect(all.series.daily.reduce((a, d) => a + d.attempts, 0)).toBe(420);
    expect(all.series.daily.at(-1)!.cumulativeChars).toBe(all.summary.totalChars);
    expect(all.series.keyProgress.length).toBe(all.series.daily.filter((d) => d.attempts > 0).length);
    expect(all.keyboard.grid).toHaveLength(300);
    const month = StatsSchema.parse((await call(app, "GET", "/api/v1/stats?days=30&timezone=UTC", { cookie })).body);
    expect(month.granularity).toBe("day");
    expect(month.series.daily.at(-1)!.cumulativeChars).toBe(month.summary.totalChars);
    // a window that holds few lessons stays lesson by lesson even for a long history
    clock.ms += 40 * 86_400_000;
    const week = StatsSchema.parse((await call(app, "GET", "/api/v1/stats?days=7&timezone=UTC", { cookie })).body);
    expect(week.granularity).toBe("lesson");
    expect(week.series.daily.at(-1)!.cumulativeChars).toBe(week.summary.totalChars);
  });
});
