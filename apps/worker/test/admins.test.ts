import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, type Clock } from "./helpers.js";

describe("the badge of an administrator", () => {
  it("lists the public seeds of administrators only, to anybody", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const adminJar = await signInByEmail(app, clock, "boss@example.test", new Jar());
    const modJar = await signInByEmail(app, clock, "mod@example.test", new Jar());
    const idOf = async (email: string) => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin'), (?2, 'moderator')").bind(await idOf("boss@example.test"), await idOf("mod@example.test")).run();
    const adminSeed = (await raw(app, "GET", "/api/v1/me", { jar: adminJar })).body.user.avatarSeed as string;
    const modSeed = (await raw(app, "GET", "/api/v1/me", { jar: modJar })).body.user.avatarSeed as string;
    const res = await raw(app, "GET", "/api/v1/admins");
    expect(res.status).toBe(200);
    expect(res.body.seeds).toContain(adminSeed);
    expect(res.body.seeds).not.toContain(modSeed);
  });
});
