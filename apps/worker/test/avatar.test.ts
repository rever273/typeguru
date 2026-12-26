import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { providerAvatar } from "../src/avatar.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, typed, type Clock } from "./helpers.js";
import { MeteredD1 } from "./d1meter.js";

import { JPEG } from "./avatarFixture.js";
import { CHROME_JPEG } from "./avatarChromeFixture.js";
import { stripAvatarMetadata } from "../../web/src/components/avatarImage.js";

describe("account avatar", () => {
  it("accepts only the sign-in providers' own HTTPS image hosts", () => {
    for (const good of ["https://lh3.googleusercontent.com/a", "https://avatars.githubusercontent.com/u/1?v=4", "https://cdn.discordapp.com/avatars/1/a.png",
      "https://platform-lookaside.fbsbx.com/platform/profilepic/?asid=1", "https://pbs.twimg.com/profile_images/1/a_normal.jpg"]) expect(providerAvatar(good)).toBe(good);
    for (const bad of ["https://googleusercontent.com.evil.test/a", "http://lh3.googleusercontent.com/a", "https://evil.test/a", "data:image/svg+xml,x",
      "https://evil.avatars.githubusercontent.com/a", "https://avatars.githubusercontent.com:8443/a", "https://user@pbs.twimg.com/a"]) expect(providerAvatar(bad)).toBeNull();
  });

  it("accepts a browser canvas JPEG after removing Chrome's ICC profile", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "chrome-avatar@example.test");
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: CHROME_JPEG } })).status).toBe(400);
    const cleaned = stripAvatarMetadata(CHROME_JPEG);
    expect(cleaned.length).toBeLessThan(CHROME_JPEG.length);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: cleaned } })).status).toBe(200);
    const me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
    expect(me.user.hasAvatar).toBe(true);
    expect((await raw(app, "GET", `/api/v1/avatars/${me.user.avatarSeed}`)).status).toBe(200);
  });

  it("saves, replaces and removes only the signed-in user's photo, and updates the cached Top", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "avatar@example.test", new Jar());
    const other = await signInByEmail(app, clock, "other@example.test", new Jar());
    const me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
    const seed = me.user.avatarSeed as string;
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200) })).status).toBe(200);
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4 WHERE lessons < 4").run();
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].hasAvatar).toBe(false);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { body: { image: JPEG } })).status).toBe(401);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: "data:image/svg+xml;base64,PHN2Zz4=" } })).status).toBe(400);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: "data:image/jpeg;base64,/9j/2Q==" } })).status).toBe(400);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: JPEG } })).status).toBe(200);
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user.hasAvatar).toBe(true);
    expect((await raw(app, "POST", "/api/v1/avatars/lookup", { body: { seeds: [seed] } })).body.seeds).toEqual([seed]);
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4 WHERE lessons < 4").run();
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].hasAvatar).toBe(true);
    const photo = await raw(app, "GET", `/api/v1/avatars/${seed}`);
    expect(photo.status).toBe(200);
    expect(photo.res.headers.get("content-type")).toBe("image/jpeg");
    expect(photo.res.headers.get("cache-control")).toBe("public, max-age=600");
    // a progressive frame and a second scan are refused (decode cost)
    const bytes = Buffer.from(JPEG.slice(23), "base64");
    const progressive = Buffer.from(bytes);
    progressive[progressive.indexOf(Buffer.from([0xff, 0xc0])) + 1] = 0xc2;
    const twoScans = Buffer.concat([bytes.subarray(0, -2), Buffer.from([0xff, 0xda, 0, 2]), bytes.subarray(-2)]);
    for (const bad of [progressive, twoScans]) expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: "data:image/jpeg;base64," + bad.toString("base64") } })).status).toBe(400);
    expect((await raw(app, "GET", "/api/v1/me", { jar: other })).body.user.hasAvatar).toBe(false);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: null } })).status).toBe(200);
    const gone = await raw(app, "GET", `/api/v1/avatars/${seed}`);
    expect(gone.status).toBe(404);
    expect(gone.res.headers.get("cache-control")).toBe("no-store");
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4 WHERE lessons < 4").run();
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows[0].hasAvatar).toBe(false);
    expect((await env.DB.prepare("SELECT avatar_mode FROM user_profile WHERE avatar_seed = ?1").bind(seed).first<{ avatar_mode: string }>())?.avatar_mode).toBe("default");
  });

  it("hides a photo as soon as deletion starts and refuses further updates", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "deleting@example.test");
    const seed = (await raw(app, "GET", "/api/v1/me", { jar })).body.user.avatarSeed;
    await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: JPEG } });
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-03-02' WHERE kind = 'user'").run();
    expect((await raw(app, "GET", `/api/v1/avatars/${seed}`)).status).toBe(404);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: JPEG } })).status).toBe(409);
  });

  it("measures local D1 reads and writes for saving and resolving an avatar", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "meter@example.test");
    const meter = new MeteredD1(env.DB);
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    const seed = (await raw(app, "GET", "/api/v1/me", { jar, vars })).body.user.avatarSeed;
    meter.reset();
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, vars, body: { image: JPEG } })).status).toBe(200);
    const save = meter.reset();
    expect((await raw(app, "POST", "/api/v1/avatars/lookup", { vars, body: { seeds: [seed] } })).status).toBe(200);
    const lookup = meter.reset();
    expect((await raw(app, "GET", `/api/v1/avatars/${seed}`, { vars })).status).toBe(200);
    const image = meter.reset();
    console.log("AVATAR-D1", { save, lookup, image });
    expect(save.written).toBeGreaterThan(0);
    expect(lookup.read).toBeLessThanOrEqual(5);
    expect(image.read).toBeLessThanOrEqual(5);
  });
});
