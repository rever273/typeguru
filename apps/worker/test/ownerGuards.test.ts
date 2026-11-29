import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";

/**
 * The owner guards of the routes that review.test.ts / merge.test.ts do not pin yet (TG_008): a copy of a guest cookie whose guest was merged into
 * an account is nobody (reads see nothing, a lesson of the account is not found), and a session cookie whose lookup fails is a 503 and never a
 * silent fall back to the guest. Same expectations as for /me, /stats, start and PUT /settings.
 */
const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });

/** a guest that has finished one lesson and set a setting */
async function practised(app: App, clock: Clock): Promise<{ jar: Jar; lessonId: string }> {
  const jar = new Jar();
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
  expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) })).status).toBe(200);
  expect((await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingKeysTargetWpm: 50 } })).status).toBe(200);
  return { jar, lessonId: plan.lessonId };
}

describe("owner guards of the remaining routes", () => {
  it("a copy of a merged guest's cookie reads nothing and finds no lesson (overview, settings, abort, complete)", async () => {
    const clock = start();
    const app = makeApp(clock);
    const { jar, lessonId } = await practised(app, clock);
    // a second lesson the account will own too (left active: the merge interrupts it and moves it)
    const second = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const old = new Jar();
    old.set("tg_guest", jar.get("tg_guest")!);
    await signInByEmail(app, clock, "ada@example.test", jar);
    expect(await count("key_lessons", "owner_id IN (SELECT id FROM \"user\")")).toBe(2);

    const fresh = (await raw(app, "GET", "/api/v1/keys/overview", { jar: new Jar() })).body;
    const overview = await raw(app, "GET", "/api/v1/keys/overview", { jar: old });
    expect(overview.status).toBe(200);
    expect(overview.body).toEqual(fresh);
    const settings = await raw(app, "GET", "/api/v1/settings", { jar: old });
    expect(settings.status).toBe(200);
    expect(settings.body).toEqual({ values: {} });

    const abort = await raw(app, "POST", `/api/v1/keys/${second.lessonId}/abort`, { jar: old, body: {} });
    expect(abort.status).toBe(404);
    expect(abort.body.error.code).toBe("LESSON_NOT_FOUND");
    const body = typed(clock, second, 200);
    const complete = await raw(app, "POST", `/api/v1/keys/${lessonId}/complete`, { jar: old, body });
    expect(complete.status).toBe(404);
    expect(complete.body.error.code).toBe("LESSON_NOT_FOUND");
    // nothing of the account changed, and the old cookie created no owner of its own
    expect(await count("key_lessons", "owner_id IN (SELECT id FROM \"user\")")).toBe(2);
    expect(await count("owners", "kind = 'guest' AND merged_into IS NULL")).toBe(0);
  });

  it("a session cookie whose lookup fails is a 503 for overview, settings, abort and complete, never a fall back to the guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "ada@example.test");
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: a, body: {} })).body;
    const done = typed(clock, plan, 200);
    a.set("tg_guest", "c".repeat(64));
    await env.DB.prepare("DROP TABLE session").run();
    const calls = [
      ["GET", "/api/v1/keys/overview", undefined],
      ["GET", "/api/v1/settings", undefined],
      ["POST", `/api/v1/keys/${plan.lessonId}/abort`, {}],
      ["POST", `/api/v1/keys/${plan.lessonId}/complete`, done],
    ] as const;
    for (const [method, path, body] of calls) {
      const r = await raw(app, method, path, { jar: a, body });
      expect(r.status, path).toBe(503);
      expect(r.body.error.code, path).toBe("AUTH_UNAVAILABLE");
    }
    // the lesson of the account is untouched and no guest was created
    expect(await count("key_lessons", "status = 'active'")).toBe(1);
    expect(await count("owners", "kind = 'guest'")).toBe(0);
  });
});
