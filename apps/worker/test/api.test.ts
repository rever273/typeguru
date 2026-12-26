import { env } from "cloudflare:workers";
import { SettingsViewSchema, TypingKeysResultSchema, TypingKeysStartResponseSchema, StatsSchema, type TypingKeysStartResponse } from "@typeguru/contracts";
import { describe, expect, it, vi } from "vitest";
import { xpWordErrors } from "@typeguru/core";
import { guestOwnerId } from "../src/guest.js";
import { call, count, makeApp, typed, type Clock, type Reply } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });

describe("guest identity", () => {
  it("a plain page view creates nothing: no cookie, no owner row, empty data", async () => {
    const clock = start();
    const app = makeApp(clock);
    for (const path of ["/api/v1/me", "/api/v1/settings", "/api/v1/keys/overview", "/api/v1/stats?days=7"]) {
      const r = await call(app, "GET", path);
      expect(r.status).toBe(200);
      expect(r.headers.get("Set-Cookie")).toBeNull();
    }
    expect(await count("owners")).toBe(0);
    expect((await call(app, "GET", "/api/v1/me")).body).toEqual({ guest: true, xp: { total: 0, level: 1, withinLevel: 0, threshold: 110 }, ownerTag: null, mergedTags: [] });
    expect((await call(app, "GET", "/api/v1/settings")).body).toEqual({ values: {} });
    expect((await call(app, "GET", "/api/v1/keys/overview")).body).toEqual({ nextLesson: 1, openKeys: 6, focused: expect.any(String) });
  });

  it("the first write (a lesson start) creates the guest: a 256-bit cookie, only its SHA-256 in the database", async () => {
    const app = makeApp(start());
    const r = await call(app, "POST", "/api/v1/keys/start", { body: {} });
    expect(r.status).toBe(201);
    expect(r.body.goalCpm).toBe(375);
    expect((await call(app, "GET", "/api/v1/settings", { cookie: r.cookie })).body.values.typingKeysGoalWpm).toBeUndefined();
    TypingKeysStartResponseSchema.parse(r.body);
    const set = r.headers.get("Set-Cookie")!;
    expect(r.cookie).toMatch(/^[0-9a-f]{64}$/);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Path=\//);
    expect(set).toMatch(/Max-Age=34560000/);
    expect(set).not.toMatch(/Secure/i); // plain http (local development)
    const owners = await env.DB.prepare("SELECT id, kind FROM owners").all<{ id: string; kind: string }>();
    expect(owners.results).toEqual([{ id: await guestOwnerId(r.cookie!), kind: "guest" }]);
    expect(JSON.stringify(owners.results)).not.toContain(r.cookie!);
  });

  it("the cookie is Secure on https, and a returning guest keeps the identity", async () => {
    const app = makeApp(start());
    const first = await call(app, "POST", "/api/v1/keys/start", { body: {}, https: true });
    expect(first.headers.get("Set-Cookie")).toMatch(/Secure/i);
    const second = await call(app, "POST", "/api/v1/keys/start", { cookie: first.cookie, body: {} });
    expect(second.cookie).toBe(first.cookie);
    expect(await count("owners")).toBe(1);
  });

  it("uses the new default for existing owners without a saved goal and respects an explicit goal", async () => {
    const app = makeApp(start());
    const first = await call(app, "POST", "/api/v1/keys/start", { body: {} });
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie: first.cookie, body: {} });
    expect(next.body.goalCpm).toBe(375);
    await call(app, "PUT", "/api/v1/settings", { cookie: first.cookie, body: { typingKeysGoalWpm: 55 } });
    expect((await call(app, "POST", "/api/v1/keys/start", { cookie: first.cookie, body: {} })).body.goalCpm).toBe(275);
    await call(app, "PUT", "/api/v1/settings", { cookie: first.cookie, body: { typingKeysGoalWpm: 90 } });
    expect((await call(app, "POST", "/api/v1/keys/start", { cookie: first.cookie, body: {} })).body.goalCpm).toBe(450);
  });

  it("a malformed cookie is not an identity", async () => {
    const app = makeApp(start());
    expect((await call(app, "GET", "/api/v1/me", { cookie: "not-a-valid-id" })).body.xp.total).toBe(0);
    const w = await call(app, "POST", "/api/v1/keys/start", { cookie: "not-a-valid-id", body: {} });
    expect(w.cookie).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("owner isolation (no IDOR)", () => {
  it("guest B cannot complete, abort or replay guest A's lesson, and sees none of A's statistics", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const b = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    expect(a.cookie).not.toBe(b.cookie);
    const done = typed(clock, a.body, 250);
    // B tries A's lesson id
    expect((await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: b.cookie, body: done })).status).toBe(404);
    expect((await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/abort`, { cookie: b.cookie, body: {} })).status).toBe(404);
    // nobody (no cookie) either
    expect((await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { body: done })).status).toBe(404);
    // A completes; B still sees nothing of it
    const ok = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: done });
    expect(ok.status).toBe(200);
    // and even after A completed, B cannot fetch the stored report of A's lesson
    expect((await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: b.cookie, body: done })).status).toBe(404);
    expect((await call(app, "GET", "/api/v1/me", { cookie: a.cookie })).body.xp.total).toBeGreaterThan(0);
    expect((await call(app, "GET", "/api/v1/me", { cookie: b.cookie })).body.xp.total).toBe(0);
    const statsB = (await call(app, "GET", "/api/v1/stats", { cookie: b.cookie })).body;
    expect(statsB.summary.completed).toBe(0);
    expect(statsB.series.keyProgress).toEqual([]);
    expect((await call(app, "GET", "/api/v1/stats", { cookie: a.cookie })).body.summary.completed).toBe(1);
    expect((await call(app, "GET", "/api/v1/keys/overview", { cookie: b.cookie })).body.nextLesson).toBe(1);
    // the lesson stays A's
    expect(await count("key_lessons", "status = 'completed'")).toBe(1);
  });

  it("an owner id in the URL or body is never used: the owner comes from the cookie only", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const ownerA = await guestOwnerId(a.cookie!);
    const b = await call(app, "POST", "/api/v1/keys/start", { body: { ownerId: ownerA } });
    expect(b.status).toBe(201);
    expect((await call(app, "GET", `/api/v1/stats?owner=${ownerA}`, { cookie: b.cookie })).body.summary.attempts).toBe(0);
    expect(await count("owners")).toBe(2);
  });
});

describe("lessons, XP and idempotence", () => {
  it("the next plan carries the learner's standing for the bar over the lesson, from the stored history", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    expect(a.body.outlook).toMatchObject({ currentCpm: null, errorRate: null, accuracyReached: true });
    const done = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: typed(clock, a.body, 250) });
    const b = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: a.cookie, body: {} });
    expect(TypingKeysStartResponseSchema.parse(b.body).outlook?.currentCpm).toBe(done.body.cpm);
    expect(b.body.outlook?.errorRate).toBe(0);
  });

  it("starts with six open keys and text from them only; real words and pseudo-words are marked, there is no translation", async () => {
    const app = makeApp(start());
    const r = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const open = r.body.keys.filter((k) => k.included).map((k) => k.letter);
    expect(open).toHaveLength(6);
    expect(r.body.lessonNumber).toBe(1);
    expect(r.body.targetCpm).toBe(200);
    expect(r.body.goalCpm).toBe(375);
    for (const t of r.body.tokens) {
      expect([...t.text].every((c) => open.includes(c))).toBe(true);
      expect(Object.keys(t).sort()).toEqual(["kind", "text"]);
    }
    expect(r.body.tokens.some((t) => t.kind === "pseudo")).toBe(true);
  });

  it("complete twice: one lesson, one XP row, the same report; the XP is the server's", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const body = typed(clock, s.body, 250);
    const first = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body });
    expect(first.status).toBe(200);
    TypingKeysResultSchema.parse(first.body);
    const again = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await count("key_lessons", "status = 'completed'")).toBe(1);
    expect(await count("xp_events")).toBe(1);
    expect(first.body.xpAwarded).toBe(3 * s.body.tokens.length);
    expect((await call(app, "GET", "/api/v1/me", { cookie: s.cookie })).body.xp.total).toBe(first.body.xpAwarded);
    // the owner's overview now expects lesson 2
    expect((await call(app, "GET", "/api/v1/keys/overview", { cookie: s.cookie })).body.nextLesson).toBe(2);
  });

  it("the settings page gets the keys as the next lesson has them, of the caller only", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body: typed(clock, s.body, 250) });
    const view = SettingsViewSchema.parse((await call(app, "GET", "/api/v1/settings/practice", { cookie: s.cookie })).body);
    const next = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: s.cookie, body: {} })).body;
    expect(view.progress).toEqual({ [next.lang!]: { keys: next.keys, targetCpm: next.targetCpm, goalCpm: next.goalCpm } });
    expect(next.keys.some((k) => k.cpm !== null)).toBe(true);
    expect((await call(app, "GET", "/api/v1/settings/practice")).body.progress).toEqual({});
  });

  it("client-sent XP, level, speed or accuracy are refused, never trusted", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const body = typed(clock, s.body, 250);
    for (const extra of [{ xp: 99999 }, { xpAwarded: 500 }, { level: 40 }, { wpm: 400 }, { accuracy: 1 }]) {
      const r = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body: { ...body, ...extra } });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await count("xp_events")).toBe(0);
    const ok = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body });
    expect(ok.body.xpAwarded).toBe(3 * s.body.tokens.length);
  });

  it("out-of-bounds payloads are 400 and change nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const good = typed(clock, s.body, 250);
    const url = `/api/v1/keys/${s.body.lessonId}/complete`;
    const send = (body: unknown) => call(app, "POST", url, { cookie: s.cookie, body });
    expect((await send({ ...good, charsTyped: 5 })).status).toBe(400); // the text is not finished
    expect((await send({ ...good, charsTyped: 10_000_000 })).status).toBe(400);
    expect((await send({ ...good, activeMs: 500 })).status).toBe(400); // too short
    const absent = "abcdefghijklmnopqrstuvwxyz".split("").find((l) => !good.keys.some((k) => k.letter === l))!;
    expect((await send({ ...good, keys: [...good.keys, { letter: absent, hits: 0, misses: 0, meanMs: 40 }] })).status).toBe(400); // a key the text does not have
    expect((await send({ ...good, keys: good.keys.slice(1) })).status).toBe(400); // a letter missing
    expect((await send({ ...good, keys: [...good.keys, good.keys[0]!] })).status).toBe(400); // reported twice
    expect((await send({ ...good, keys: good.keys.map((k, i) => (i === 0 ? { ...k, misses: 3 } : k)) })).status).toBe(400); // more misses than wrong keys
    expect((await send({ ...good, keyStats: [{ pair: "qz", count: 1, totalMs: 100, errors: 0 }] })).status).toBe(400);
    expect((await send({ ...good, bestCharStreak: 100000 })).status).toBe(400);
    expect((await send({ ...good, keys: good.keys.map((k) => ({ ...k, hits: -1 })) })).status).toBe(400);
    expect((await send({ ...good, timezone: "Not/AZone" })).status).toBe(422);
    expect((await call(app, "POST", url, { cookie: s.cookie, raw: "{not json" })).status).toBe(400);
    expect((await call(app, "POST", url, { cookie: s.cookie, raw: JSON.stringify({ ...good, pad: "x".repeat(70_000) }) })).status).toBe(413);
    expect(await count("key_lessons", "status = 'completed'")).toBe(0);
    expect(await count("xp_events")).toBe(0);
    // the lesson is still active and can be completed after all
    expect((await send(good)).status).toBe(200);
  });

  it("an impossible speed is refused: the time is capped by the wall clock", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const body = typed(clock, s.body, 250);
    clock.ms = Date.parse("2026-03-02T12:00:00Z") + 1500; // only 1.5 s after the lesson was issued
    const r = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("LESSON_INVALID");
    expect(await count("xp_events")).toBe(0);
  });

  it("logs a failed write as retryable when the lesson is still active and saves one result on retry", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    const body = typed(clock, s.body, 250);
    const path = `/api/v1/keys/${s.body.lessonId}/complete`;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await env.DB.prepare("CREATE TRIGGER test_fail_save BEFORE UPDATE OF status ON key_lessons WHEN NEW.status = 'completed' BEGIN SELECT RAISE(ABORT, 'test failed save'); END").run();
      const fail = await call(app, "POST", path, { cookie: s.cookie, body });
      expect(fail.status).toBe(500);
      expect(fail.body.error.code).toBe("INTERNAL");
      expect(warn).toHaveBeenCalledTimes(1);
      const record = JSON.parse(String(warn.mock.calls[0]?.[0]));
      expect(record).toEqual({ event: "lesson_save_failed", requestId: fail.headers.get("X-Request-Id"), stage: "write", status: 500, code: "INTERNAL", cause: "SQLITE_CONSTRAINT" });
      expect(record.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(await count("key_lessons", "status = 'active'")).toBe(1);
      expect(await count("xp_events")).toBe(0);
    } finally {
      await env.DB.prepare("DROP TRIGGER IF EXISTS test_fail_save").run();
      warn.mockRestore();
    }
    expect((await call(app, "POST", path, { cookie: s.cookie, body })).status).toBe(200);
    expect(await count("xp_events")).toBe(1);
  });

  it("a new start interrupts the unfinished lesson (one active lesson per owner); an interrupted lesson cannot be completed", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    clock.ms += 5000;
    const b = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: a.cookie, body: {} });
    expect(await count("key_lessons", "status = 'active'")).toBe(1);
    expect(await count("key_lessons", "status = 'interrupted'")).toBe(1);
    const r = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body: typed(clock, a.body, 250) });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("LESSON_NOT_ACTIVE");
    // abort keeps the counters and no key facts; it counts as an attempt but not as a completed lesson
    const abort = await call(app, "POST", `/api/v1/keys/${b.body.lessonId}/abort`, { cookie: a.cookie, body: { activeMs: 3000, charsTyped: 10, errors: 1 } });
    expect(abort.body).toEqual({ status: "interrupted" });
    expect((await call(app, "POST", `/api/v1/keys/${b.body.lessonId}/abort`, { cookie: a.cookie, body: {} })).status).toBe(409);
    const stats = (await call(app, "GET", "/api/v1/stats", { cookie: a.cookie })).body;
    expect(stats.summary).toMatchObject({ attempts: 2, completed: 0, interrupted: 2 });
    expect((await call(app, "GET", "/api/v1/keys/overview", { cookie: a.cookie })).body.nextLesson).toBe(1);
  });

  it("finished lessons and the XP ledger are immutable in the database", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} });
    await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body: typed(clock, s.body, 250) });
    await expect(env.DB.prepare("UPDATE key_lessons SET errors = 5").run()).rejects.toThrow(/never changes/);
    await expect(env.DB.prepare("DELETE FROM key_lessons").run()).rejects.toThrow(/never deleted/);
    await expect(env.DB.prepare("UPDATE xp_events SET amount = 999").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("DELETE FROM xp_events").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) SELECT 'x', owner_id, id, 5, 'v', 't' FROM key_lessons").run()).rejects.toThrow();
  });

  it("opens the next key once every open key reached the target, over several lessons", async () => {
    const clock = start();
    const app = makeApp(clock);
    let cookie: string | null = null;
    let newKeys: string[] = [];
    for (let i = 0; i < 8 && newKeys.length === 0; i++) {
      const s: Reply<TypingKeysStartResponse> = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      cookie = s.cookie ?? cookie;
      const r = await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body: typed(clock, s.body, 60000 / s.body.targetCpm / 1.5) });
      expect(r.status).toBe(200);
      newKeys = r.body.newKeys;
      clock.ms += 60_000;
    }
    expect(newKeys).toHaveLength(1);
  });
});

describe("settings", () => {
  it("are saved per guest within bounds and change the lessons", async () => {
    const app = makeApp(start());
    const put = (body: unknown, cookie: string | null = null) => call(app, "PUT", "/api/v1/settings", { cookie, body });
    for (const bad of [{ typingKeysTargetWpm: 9 }, { typingKeysTargetWpm: 151 }, { typingKeysTargetWpm: 40.5 }, { typingKeysGoalWpm: 19 }, { typingKeysGoalWpm: 151 }, { typingKeysMinAccuracy: 79 }, { typingKeysMinAccuracy: 101 }, { typingSoundsEnabled: "yes" }, { unknown: 1 }]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect(await count("owners")).toBe(0); // a refused write creates no guest
    const ok = await put({ typingKeysTargetWpm: 30, typingKeysGoalWpm: 60, typingKeysMinAccuracy: 90, typingSoundsEnabled: false });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toMatch(/^[0-9a-f]{64}$/);
    const got = await call(app, "GET", "/api/v1/settings", { cookie: ok.cookie });
    expect(got.body).toEqual({ values: { typingKeysTargetWpm: 30, typingKeysGoalWpm: 60, typingKeysMinAccuracy: 90, typingSoundsEnabled: false } });
    // another guest has the defaults
    expect((await call(app, "GET", "/api/v1/settings")).body).toEqual({ values: {} });
    const lesson = await call(app, "POST", "/api/v1/keys/start", { cookie: ok.cookie, body: {} });
    expect(lesson.body.targetCpm).toBe(150);
    expect(lesson.body.goalCpm).toBe(300);
  });
});

describe("statistics", () => {
  it("an empty guest gets empty structures (and a zero daily series for a window)", async () => {
    const app = makeApp(start());
    const all = await call(app, "GET", "/api/v1/stats");
    expect(StatsSchema.parse(all.body)).toBeTruthy();
    expect(all.body.summary).toMatchObject({ totalActiveMs: 0, attempts: 0, completed: 0, interrupted: 0, avgWpm: null, maxWpm: null, avgAccuracy: null, totalChars: 0, bestCharStreak: null });
    expect(all.body.series).toEqual({ daily: [], duration: [], charStreak: [], keyProgress: [] });
    expect(all.body.keyInsights).toEqual({ slowPairs: [], errorPairs: [], typicalMs: null });
    expect(all.body.keyboard.grid).toEqual([]);
    expect(all.body.keyboard.keys).toHaveLength(26);
    expect(all.body.keyboard.keys.every((k: { cpm: number | null }) => k.cpm === null)).toBe(true);
    expect(all.body.keyboard.forecast).toBeNull();
    expect(all.body.summary.keyBuilder.openKeys).toBe(6);
    const week = await call(app, "GET", "/api/v1/stats?days=7&timezone=Australia/Brisbane");
    expect(week.body.series.daily).toHaveLength(7);
    expect(week.body.series.daily.every((d: { attempts: number }) => d.attempts === 0)).toBe(true);
    expect(week.body.window).toEqual({ days: 7, timezone: "Australia/Brisbane" });
  });

  it("fills with the owner's lessons: keys, curve, heatmap, pairs, daily activity", async () => {
    const clock = start();
    const app = makeApp(clock);
    let cookie: string | null = null;
    for (let i = 0; i < 12; i++) {
      const s: Reply<TypingKeysStartResponse> = await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      cookie = s.cookie ?? cookie;
      const text = s.body.tokens.map((t) => t.text).join(" ");
      const word = s.body.tokens.find((t) => t.text.length >= 2)!.text;
      const body = typed(clock, s.body, 180 - i * 4, { keyStats: [{ pair: word.slice(0, 2), count: 1, totalMs: 120, errors: 0 }], bestCharStreak: text.length });
      expect((await call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie, body })).status).toBe(200);
      clock.ms += 120_000;
    }
    const r = await call(app, "GET", "/api/v1/stats?days=30&timezone=UTC", { cookie });
    const stats = StatsSchema.parse(r.body);
    expect(stats.summary.completed).toBe(12);
    expect(stats.series.keyProgress).toHaveLength(12);
    expect(stats.series.duration).toHaveLength(12);
    expect(stats.keyboard.grid).toHaveLength(12);
    expect(stats.keyboard.forecast).not.toBeNull();
    expect(stats.keyboard.keys.find((k) => k.letter === "e")!.curve.length).toBe(12);
    expect(stats.series.daily).toHaveLength(30);
    expect(stats.series.daily.at(-1)!.cumulativeChars).toBe(stats.summary.totalChars);
    expect(stats.summary.bestCharStreak).toBeGreaterThan(100);
  });

  it("refuses an invalid window or time zone", async () => {
    const app = makeApp(start());
    expect((await call(app, "GET", "/api/v1/stats?days=5")).status).toBe(400);
    expect((await call(app, "GET", "/api/v1/stats?timezone=Not/AZone")).status).toBe(422);
  });
});

describe("routing and safety", () => {
  it("an unknown /api path is a JSON 404, never HTML", async () => {
    const app = makeApp(start());
    for (const [method, path] of [["GET", "/api/x"], ["GET", "/api/v1/nope"], ["POST", "/api/v1/keys/start/extra"], ["DELETE", "/api/v1/settings"]] as const) {
      const r = await call(app, method, path);
      expect(r.status).toBe(404);
      expect(r.headers.get("Content-Type")).toMatch(/application\/json/);
      expect(r.body.error.code).toBe("NOT_FOUND");
    }
  });

  it("a cross-site write is refused; a same-site one is fine; API answers are never cached", async () => {
    const app = makeApp(start());
    const bad = await call(app, "POST", "/api/v1/keys/start", { body: {}, origin: "https://evil.example" });
    expect(bad.status).toBe(403);
    expect(bad.cookie).toBeNull();
    expect(await count("owners")).toBe(0);
    const ok = await call(app, "POST", "/api/v1/keys/start", { body: {}, origin: "http://example.test" });
    expect(ok.status).toBe(201);
    expect(ok.headers.get("Cache-Control")).toBe("no-store");
  });

  it("reports the D1 rows read and written when asked (for the capacity work)", async () => {
    const app = makeApp(start());
    const r = await call(app, "POST", "/api/v1/keys/start", { body: {}, vars: { LOG_DB_META: "1" } });
    expect(r.headers.get("X-Db-Rows")).toMatch(/^read=\d+;written=\d+;queries=\d+$/);
  });
});

describe("capital letters and punctuation", () => {
  it("a lesson made with them is completed by an honest result", async () => {
    const clock = start();
    const app = makeApp(clock);
    const saved = await call(app, "PUT", "/api/v1/settings", { body: { typingKeysCapitals: 100, typingKeysPunctuation: 100 } });
    expect(saved.status).toBe(200);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysCapitals: 101 } })).status).toBe(400);
    const lesson = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    expect(lesson.tokens.every((t) => /^[^\p{L}\p{N}]?[A-Z]/u.test(t.text))).toBe(true);
    expect(lesson.tokens.some((t) => /[,.!?;:'"-]/.test(t.text))).toBe(true);
    const done = await call(app, "POST", `/api/v1/keys/${lesson.lessonId}/complete`, { cookie: saved.cookie, body: typed(clock, lesson, 300) });
    expect(done.status).toBe(200);
    expect(done.body.xpAwarded).toBe(lesson.tokens.length * 3);
  });
});

describe("pseudo-word share", () => {
  it("validates, saves and resets the share and still accepts a completed lesson", async () => {
    const clock = start();
    const app = makeApp(clock);
    const saved = await call(app, "PUT", "/api/v1/settings", { body: { typingKeysPseudoPercent: 0 } });
    expect(saved.status).toBe(200);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysPseudoPercent: 101 } })).status).toBe(400);
    const settings = await call(app, "GET", "/api/v1/settings", { cookie: saved.cookie });
    expect(settings.body.values.typingKeysPseudoPercent).toBe(0);
    const lesson = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    expect(lesson.tokens.length).toBeGreaterThan(0);
    expect((await call(app, "POST", `/api/v1/keys/${lesson.lessonId}/complete`, { cookie: saved.cookie, body: typed(clock, lesson, 300) })).status).toBe(200);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysPseudoPercent: null } })).status).toBe(200);
  });
});

describe("add numbers", () => {
  it("a lesson with numbers is completed by an honest result and a number adds no XP of its own", async () => {
    const clock = start();
    const app = makeApp(clock);
    const saved = await call(app, "PUT", "/api/v1/settings", { body: { typingKeysNumbers: 100 } });
    expect(saved.status).toBe(200);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysNumbers: 101 } })).status).toBe(400);
    const lesson = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    // at 100% the text is numbers only
    expect(lesson.tokens.every((t) => /^\d{1,3}$/.test(t.text))).toBe(true);
    const done = await call(app, "POST", `/api/v1/keys/${lesson.lessonId}/complete`, { cookie: saved.cookie, body: typed(clock, lesson, 300) });
    expect(done.status).toBe(200);
    // numbers in a row pay as words of at least six characters, never one word per number
    const chars = lesson.tokens.map((t) => t.text).join(" ").length + 1;
    expect(done.body.xpAwarded).toBe(xpWordErrors(lesson.tokens, lesson.tokens.map(() => 0)).length * 3);
    expect(done.body.xpAwarded).toBeLessThanOrEqual(Math.ceil(chars / 6) * 3);
    expect(done.body.xpAwarded).toBeLessThan(lesson.tokens.length * 3);
  });
});

describe("add words to lessons", () => {
  it("at 100% a lesson is about twice as long and an honest result of it is accepted", async () => {
    const clock = start();
    const app = makeApp(clock);
    const plain = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { body: {} })).body;
    const saved = await call(app, "PUT", "/api/v1/settings", { body: { typingKeysWords: 100, typingDailyGoalMinutes: 0 } });
    expect(saved.status).toBe(200);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingDailyGoalMinutes: 61 } })).status).toBe(400);
    const long = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    const length = (l: TypingKeysStartResponse) => l.tokens.map((t) => t.text).join(" ").length;
    expect(length(long)).toBeGreaterThanOrEqual(299);
    expect(length(plain)).toBeLessThan(170);
    expect((await call(app, "POST", `/api/v1/keys/${long.lessonId}/complete`, { cookie: saved.cookie, body: typed(clock, long, 300) })).status).toBe(200);
    // up to four times as long
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysWords: 301 } })).status).toBe(400);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingKeysWords: 300 } })).status).toBe(200);
    const longest = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    expect(length(longest)).toBeGreaterThanOrEqual(599);
    expect((await call(app, "POST", `/api/v1/keys/${longest.lessonId}/complete`, { cookie: saved.cookie, body: typed(clock, longest, 300) })).status).toBe(200);
  });
});
