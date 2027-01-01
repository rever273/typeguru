import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { CountingD1 } from "./d1count.js";
import { makeApp, typed, type Clock } from "./helpers.js";

const PATH = "/api/v1/admin/game-banner";
const banner = async (app: ReturnType<typeof makeApp>, jar?: Jar) => (await raw(app, "GET", "/api/v1/community", { jar })).body.gameBanner;

describe("the switch of the game's banner (D276)", () => {
  it("is off until an administrator turns it on, then shown after three finished lessons, and off again", async () => {
    const clock: Clock = { ms: Date.parse("2026-12-28T12:00:00Z") };
    const app = makeApp(clock);
    const boss = await signInByEmail(app, clock, "boss@example.test", new Jar());
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) SELECT id, 'admin' FROM \"user\" WHERE email = 'boss@example.test'").run();
    const lesson = async (jar: Jar) => {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
      clock.ms += 60_000;
    };
    const guest = new Jar();
    const user = await signInByEmail(app, clock, "ada@example.test", new Jar());
    for (let i = 0; i < 3; i++) await lesson(user);
    for (let i = 0; i < 2; i++) await lesson(guest);

    for (const jar of [undefined, guest, user]) expect(await banner(app, jar)).toBeUndefined();
    expect((await raw(app, "GET", PATH, { jar: boss })).body).toEqual({ admin: true, on: false });

    expect((await raw(app, "PUT", PATH, { jar: boss, body: { on: true } })).body).toEqual({ on: true });
    expect((await raw(app, "GET", PATH, { jar: boss })).body).toEqual({ admin: true, on: true });
    expect(await banner(app, user)).toBe(true);
    // no cookie, and two lessons with a third one only begun
    await raw(app, "POST", "/api/v1/keys/start", { jar: guest, body: {} });
    for (const jar of [undefined, guest]) expect(await banner(app, jar)).toBeUndefined();
    await lesson(guest);
    expect(await banner(app, guest)).toBe(true);

    expect((await raw(app, "PUT", PATH, { jar: boss, body: { on: false } })).body).toEqual({ on: false });
    for (const jar of [undefined, guest, user]) expect(await banner(app, jar)).toBeUndefined();
  });

  it("cannot be turned by anybody else, nor with a wrong body", async () => {
    const clock: Clock = { ms: Date.parse("2026-12-28T12:00:00Z") };
    const app = makeApp(clock);
    const user = await signInByEmail(app, clock, "ada@example.test", new Jar());
    const mod = await signInByEmail(app, clock, "mod@example.test", new Jar());
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) SELECT id, 'moderator' FROM \"user\" WHERE email = 'mod@example.test'").run();
    for (const jar of [new Jar(), user, mod]) {
      expect((await raw(app, "PUT", PATH, { jar, body: { on: true } })).status).toBe(404);
      expect((await raw(app, "GET", PATH, { jar })).body).toEqual({ admin: false, on: false });
    }
    await env.DB.prepare("UPDATE user_roles SET role = 'admin'").run();
    for (const body of [{}, { on: 1 }, { on: true, name: "x" }]) expect((await raw(app, "PUT", PATH, { jar: mod, body })).status).toBe(400);
    expect((await raw(app, "GET", PATH, { jar: mod })).body.on).toBe(false);
  });

  it("costs the figures of the community build no trip to the database and reads by keys", async () => {
    const app = makeApp({ ms: Date.parse("2026-12-28T12:00:00Z") });
    const counter = new CountingD1(env.DB);
    const guest = new Jar();
    await raw(app, "POST", "/api/v1/keys/start", { jar: guest, body: {} });
    await raw(app, "GET", "/api/v1/community", { jar: guest, vars: { DB: counter.binding } as unknown as Record<string, string> });
    expect(counter.reset()).toBe(1);
    const plan = await env.DB.prepare("EXPLAIN QUERY PLAN SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'completed' LIMIT 3").bind("x").all<{ detail: string }>();
    expect(plan.results.map((r) => r.detail).join()).toMatch(/^SEARCH key_lessons USING INDEX/);
  });
});
