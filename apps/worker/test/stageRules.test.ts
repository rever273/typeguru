import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TYPING_KEYS_RULES_VERSION, TYPING_KEYS_STATE_RULES_VERSION } from "@typeguru/contracts";
import { guestOwnerId } from "../src/guest.js";
import { call, makeApp, typed } from "./helpers.js";
import { DAY0, seedLessons } from "./seed.js";

describe("stage-based opening rule upgrade", () => {
  it("keeps a pre-0024 opened letter visible in overview, stats and the next lesson", async () => {
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    const start = await call(app, "POST", "/api/v1/keys/start", { body: {} });
    const body = typed(clock, start.body, 500);
    const complete = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie: start.cookie, body });
    expect(complete.status).toBe(200);
    const owner = await guestOwnerId(start.cookie!);
    const nextKey = complete.body.keys.find((key: { included: boolean }) => !key.included);
    expect(nextKey).toBeDefined();
    nextKey.included = true;
    await env.DB.prepare("UPDATE owner_state SET state_json = json_remove(state_json, '$.q'), last_report_json = ?2 WHERE owner_id = ?1")
      .bind(owner, JSON.stringify(complete.body)).run();
    const reported = complete.body.keys.filter((key: { included: boolean }) => key.included).length;
    const overview = await call(app, "GET", "/api/v1/keys/overview", { cookie: start.cookie });
    const stats = await call(app, "GET", "/api/v1/stats", { cookie: start.cookie });
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie: start.cookie, body: {} });
    expect(overview.body.openKeys).toBe(reported);
    expect(stats.body.summary.keyBuilder.openKeys).toBe(reported);
    expect(next.body.keys.find((key: { letter: string }) => key.letter === nextKey.letter).included).toBe(true);
  });

  it("uses compatible v4 state without rebuilding a long history or clearing the last report", async () => {
    const cookie = "e".repeat(64);
    const owner = await guestOwnerId(cookie);
    await seedLessons(205, cookie, { openStart: 9, every: 8 });
    const clock = { ms: DAY0 + 220 * 300_000 };
    const app = makeApp(clock, { rebuild: { pageSize: 200, pagesPerRequest: 2 } });
    const first = await call(app, "GET", "/api/v1/me", { cookie });
    expect(first.status).toBe(200);
    const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(start.status).toBe(201);
    const body = { ...typed(clock, start.body, 250), wordErrors: start.body.tokens.map(() => 0) };
    const complete = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body });
    expect(complete.status).toBe(200);
    expect((await env.DB.prepare("SELECT rules_version FROM key_lessons WHERE id = ?1").bind(start.body.lessonId).first<{ rules_version: string }>())?.rules_version).toBe(TYPING_KEYS_RULES_VERSION);
    const updated = await call(app, "GET", "/api/v1/me", { cookie });
    const rawBefore = await env.DB.prepare("SELECT id, rules_version, keys_json, facts_json FROM key_lessons WHERE owner_id = ?1 ORDER BY id").bind(owner).all();
    const ledgerBefore = await env.DB.prepare("SELECT lesson_id, amount FROM xp_events WHERE owner_id = ?1 ORDER BY lesson_id").bind(owner).all();
    const stateBefore = await env.DB.prepare("SELECT * FROM owner_state WHERE owner_id = ?1").bind(owner).first();
    expect(stateBefore?.last_report_lesson).toBe(start.body.lessonId);
    const after = await call(app, "GET", "/api/v1/me", { cookie });
    expect(after.status).toBe(200);
    expect(after.body.xp.total).toBe(updated.body.xp.total);
    const state = await env.DB.prepare("SELECT rules_version FROM owner_state WHERE owner_id = ?1").bind(owner).first<{ rules_version: string }>();
    expect(state?.rules_version).toBe(TYPING_KEYS_STATE_RULES_VERSION);
    expect(await env.DB.prepare("SELECT * FROM owner_state WHERE owner_id = ?1").bind(owner).first()).toEqual(stateBefore);
    const replay = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body });
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(complete.body);
    const overview = await call(app, "GET", "/api/v1/keys/overview", { cookie });
    expect(overview.body.openKeys).toBe(26);
    expect((await env.DB.prepare("SELECT id, rules_version, keys_json, facts_json FROM key_lessons WHERE owner_id = ?1 ORDER BY id").bind(owner).all()).results).toEqual(rawBefore.results);
    expect((await env.DB.prepare("SELECT lesson_id, amount FROM xp_events WHERE owner_id = ?1 ORDER BY lesson_id").bind(owner).all()).results).toEqual(ledgerBefore.results);
  });
});

