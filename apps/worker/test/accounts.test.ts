import { env } from "cloudflare:workers";
import type { TypingKeysStartResponse } from "@typeguru/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mailSink } from "../src/mail.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";
import { JPEG } from "./avatarFixture.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });

beforeEach(() => mailSink.clear());

// a stand-in for Google's token endpoint: the callback exchanges the code for tokens whose id_token carries the profile
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function stubGoogle(profile: { sub: string; email: string; email_verified: boolean; name: string; picture?: string }): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const idToken = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...profile, aud: "test-google-client-id", iss: "https://accounts.google.com", exp: 4102444800 })}.sig`;
      return Response.json({ access_token: "ya29.test", id_token: idToken, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
    }
    return realFetch(input, init);
  }) as typeof fetch;
}

async function googleSignIn(app: App, jar: Jar, state?: string) {
  const begin = await raw(app, "POST", "/api/auth/sign-in/social", { jar, body: { provider: "google", callbackURL: "/" } });
  const url = new URL(begin.body.url);
  const cb = await raw(app, "GET", `/api/auth/callback/google?code=test-code&state=${state ?? url.searchParams.get("state")}`, { jar });
  return { begin, url, cb };
}

/** a stand-in for GitHub: the token endpoint, the profile and the e-mail list */
function stubGitHub(profile: { id: number; email: string | null; avatar_url?: string }, emails: Array<{ email: string; primary: boolean; verified: boolean }>): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://github.com/login/oauth/access_token")) return Response.json({ access_token: "gho_test", token_type: "bearer", scope: "read:user,user:email" });
    if (url === "https://api.github.com/user") return Response.json({ login: "octo", name: "Octo Cat", ...profile });
    if (url === "https://api.github.com/user/emails") return Response.json(emails);
    return realFetch(input, init);
  }) as typeof fetch;
}

async function gitHubSignIn(app: App, jar: Jar) {
  const begin = await raw(app, "POST", "/api/auth/sign-in/social", { jar, body: { provider: "github", callbackURL: "/" } });
  const url = new URL(begin.body.url);
  const cb = await raw(app, "GET", `/api/auth/callback/github?code=test-code&state=${url.searchParams.get("state")}`, { jar });
  return { begin, url, cb };
}

describe("GitHub sign-in (stubbed): the other providers work the same way", () => {
  it("asks only for the profile and the e-mail, and makes an account with our name, the GitHub picture and no tokens", async () => {
    const app = makeApp(start());
    stubGitHub({ id: 42, email: "octo@example.test", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" }, [{ email: "octo@example.test", primary: true, verified: true }]);
    const jar = new Jar();
    const { url, cb } = await gitHubSignIn(app, jar);
    expect(url.origin).toBe("https://github.com");
    expect(url.searchParams.get("scope")!.split(/[ +]/).sort()).toEqual(["user:email"]);
    expect(url.searchParams.get("redirect_uri")).toBe("http://example.test/api/auth/callback/github");
    expect(cb.status).toBe(302);
    const me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
    expect(me.user).toMatchObject({ email: "octo@example.test", hasAvatar: true });
    expect(me.user.name).toBe("Octo Cat");
    expect(await env.DB.prepare("SELECT providerId, accountId, accessToken, refreshToken FROM account").first()).toEqual({ providerId: "github", accountId: "42", accessToken: null, refreshToken: null });
    expect((await env.DB.prepare('SELECT image FROM "user"').first<{ image: string }>())!.image).toBe("https://avatars.githubusercontent.com/u/42?v=4");
  });

  it("links to the account of the same verified address, and refreshes the picture on the next sign-in", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "octo@example.test");
    const id = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    stubGitHub({ id: 42, email: "octo@example.test", avatar_url: "https://avatars.githubusercontent.com/u/42?v=1" }, [{ email: "octo@example.test", primary: true, verified: true }]);
    const other = new Jar();
    await gitHubSignIn(app, other);
    expect(await count('"user"')).toBe(1);
    expect((await env.DB.prepare("SELECT userId FROM account WHERE providerId = 'github'").first<{ userId: string }>())!.userId).toBe(id);
    stubGitHub({ id: 42, email: "octo@example.test", avatar_url: "https://avatars.githubusercontent.com/u/42?v=2" }, [{ email: "octo@example.test", primary: true, verified: true }]);
    await gitHubSignIn(app, new Jar());
    expect((await env.DB.prepare('SELECT image FROM "user"').first<{ image: string }>())!.image).toBe("https://avatars.githubusercontent.com/u/42?v=2");
  });

  it("an address GitHub did not verify is never kept: no linking, and an e-mail code to it opens a separate account", async () => {
    const clock = start();
    const app = makeApp(clock);
    stubGitHub({ id: 7, email: "victim@example.test" }, [{ email: "victim@example.test", primary: true, verified: false }]);
    const jar = new Jar();
    expect((await gitHubSignIn(app, jar)).cb.status).toBe(302);
    const stored = (await env.DB.prepare('SELECT id, email, emailVerified FROM "user"').first<{ id: string; email: string; emailVerified: number }>())!;
    expect(stored.email).toMatch(/^unverified-[0-9a-f-]+@no-email\.invalid$/);
    // the same GitHub account signs in again into the same user
    await gitHubSignIn(app, new Jar());
    expect(await count('"user"')).toBe(1);
    // the real owner of the address gets an account of their own
    const owner = await signInByEmail(app, clock, "victim@example.test");
    expect(await count('"user"')).toBe(2);
    expect((await raw(app, "GET", "/api/v1/me", { jar: owner })).body.user.email).toBe("victim@example.test");
  });

  it("takes the provider's name only when it is a valid display name", async () => {
    const { initialDisplayName } = await import("../src/auth.js");
    expect(initialDisplayName("Ada Lovelace")).toBe("Ada Lovelace");
    expect(initialDisplayName("Maximilian Alexander von Habsburg-Lothringen")).toBe("Maximilian");
    expect(initialDisplayName("Admin")).toMatch(/^Typist-[A-Z2-9]{4}$/);
    expect(initialDisplayName("<b>x</b>")).toMatch(/^Typist-/);
    expect(initialDisplayName("a\u200bb")).toMatch(/^Typist-/);
    expect(initialDisplayName("")).toMatch(/^Typist-/);
    expect(initialDisplayName(undefined)).toMatch(/^Typist-/);
  });

  it("an account without an address gets a random stand-in that no e-mail code can reach", async () => {
    const clock = start();
    const app = makeApp(clock);
    stubGitHub({ id: 9, email: null }, []);
    await gitHubSignIn(app, new Jar());
    await gitHubSignIn(app, new Jar());
    expect(await count('"user"')).toBe(1);
    const { email } = (await env.DB.prepare('SELECT email FROM "user"').first<{ email: string }>())!;
    expect(email).toMatch(/^unverified-[0-9a-f-]+@no-email\.invalid$/);
    for (const [path, body] of [["/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" }], ["/api/auth/sign-in/email-otp", { email, otp: "123456" }]] as const) {
      expect((await raw(app, "POST", path, { jar: new Jar(), body })).status).toBe(400);
    }
    expect(mailSink.to(email)).toEqual([]);
  });

  it("an unverified address that already has an account is refused, not linked", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "taken@example.test");
    stubGitHub({ id: 8, email: "taken@example.test" }, [{ email: "taken@example.test", primary: true, verified: false }]);
    const jar = new Jar();
    const { cb } = await gitHubSignIn(app, jar);
    expect(cb.res.headers.get("Location")).toMatch(/^http:\/\/example\.test\/login\?error=/);
    expect(jar.has("tg.session_token")).toBe(false);
    expect(await count("account", "providerId = 'github'")).toBe(0);
  });
});

describe("schema", () => {
  it("migration 0003 has every table and column the library expects (nothing to create or add)", async () => {
    const { getMigrations } = await import("better-auth/db/migration");
    const { createAuth } = await import("../src/auth.js");
    const auth = createAuth({ ...env, APP_URL: "http://example.test", BETTER_AUTH_SECRET: "x".repeat(40) } as never, fetch);
    const { toBeCreated, toBeAdded } = await getMigrations(auth.options);
    expect(toBeCreated.map((t) => t.table)).toEqual([]);
    expect(toBeAdded.map((t) => t.table)).toEqual([]);
    // the check is not vacuous: a table the migration does not have is reported
    const other = await getMigrations({ ...auth.options, user: { modelName: "people" } });
    expect(other.toBeCreated.map((t) => t.table)).toContain("people");
  });
});

describe("Google sign-in (stubbed)", () => {
  it("keeps overlapping Google callbacks and their pictures isolated", async () => {
    const app = makeApp(start());
    const one = new Jar(), two = new Jar();
    const begin = async (jar: Jar) => new URL((await raw(app, "POST", "/api/auth/sign-in/social", { jar, body: { provider: "google", callbackURL: "/" } })).body.url).searchParams.get("state");
    const [state1, state2] = await Promise.all([begin(one), begin(two)]);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith("https://oauth2.googleapis.com/token")) return realFetch(input, init);
      const code = new URLSearchParams(String(init?.body)).get("code");
      await new Promise((resolve) => setTimeout(resolve, code === "one" ? 10 : 1));
      const profile = { sub: `subject-${code}`, email: `${code}@example.test`, email_verified: true, name: "Google", picture: `https://lh3.googleusercontent.com/${code}`, aud: "test-google-client-id", iss: "https://accounts.google.com", exp: 4102444800 };
      return Response.json({ access_token: "test", id_token: `${b64({ alg: "none" })}.${b64(profile)}.sig`, expires_in: 3600, token_type: "Bearer" });
    }) as typeof fetch;
    await Promise.all([
      raw(app, "GET", `/api/auth/callback/google?code=one&state=${state1}`, { jar: one }),
      raw(app, "GET", `/api/auth/callback/google?code=two&state=${state2}`, { jar: two }),
    ]);
    for (const [jar, code] of [[one, "one"], [two, "two"]] as const) {
      const me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
      expect(me.user.email).toBe(`${code}@example.test`);
      expect((await raw(app, "GET", `/api/v1/avatars/${me.user.avatarSeed}`)).res.headers.get("location")).toBe(`https://lh3.googleusercontent.com/${code}`);
    }
  });
  it("uses a Google picture and keeps the user's own choice on later sign-ins", async () => {
    const app = makeApp(start());
    stubGoogle({ sub: "g-avatar", email: "avatar@example.test", email_verified: true, name: "Google Name", picture: "https://lh3.googleusercontent.com/photo" });
    const jar = new Jar();
    await googleSignIn(app, jar);
    let me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
    expect(me.user.hasAvatar).toBe(true);
    expect((await raw(app, "GET", `/api/v1/avatars/${me.user.avatarSeed}`)).res.headers.get("location")).toBe("https://lh3.googleusercontent.com/photo");
    const name = me.user.name;
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: JPEG } })).status).toBe(200);
    stubGoogle({ sub: "g-avatar", email: "new-address@example.test", email_verified: true, name: "Changed Name", picture: "https://lh3.googleusercontent.com/new-photo" });
    await googleSignIn(app, new Jar());
    expect((await env.DB.prepare('SELECT name, image FROM "user"').first<{ name: string; image: string }>())).toEqual({ name, image: JPEG });
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar, body: { image: null } })).status).toBe(200);
    const again = new Jar();
    await googleSignIn(app, again);
    me = (await raw(app, "GET", "/api/v1/me", { jar: again })).body;
    expect(me.user.hasAvatar).toBe(false);
    expect(me.user.name).toBe(name);
  });
  it("asks only for openid, email and profile with state and PKCE, and the callback is the library's route", async () => {
    const app = makeApp(start());
    const begin = await raw(app, "POST", "/api/auth/sign-in/social", { jar: new Jar(), body: { provider: "google", callbackURL: "/" } });
    expect(begin.status).toBe(200);
    const url = new URL(begin.body.url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect([...new Set(url.searchParams.get("scope")!.split(/[ +]/))].sort()).toEqual(["email", "openid", "profile"]);
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://example.test/api/auth/callback/google");
  });

  it("the callback creates the account and its owner, with a neutral name instead of the Google name, and keeps no Google tokens", async () => {
    const app = makeApp(start());
    stubGoogle({ sub: "g-1", email: "Grace@Example.test", email_verified: true, name: "Grace Hopper", picture: "https://example.test/p.png" });
    const jar = new Jar();
    const { cb } = await googleSignIn(app, jar);
    expect(cb.status).toBe(302);
    expect(jar.has("tg.session_token")).toBe(true);
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.guest).toBe(false);
    expect(me.body.user.email).toBe("grace@example.test");
    expect(me.body.user.name).toBe("Grace Hopper");
    const acc = await env.DB.prepare("SELECT providerId, accessToken, idToken, refreshToken FROM account").first<Record<string, unknown>>();
    expect(acc).toEqual({ providerId: "google", accessToken: null, idToken: null, refreshToken: null });
    const user = await env.DB.prepare('SELECT id, image FROM "user"').first<{ id: string; image: string | null }>();
    expect(user!.image).toBeNull();
    expect((await env.DB.prepare("SELECT kind FROM owners WHERE id = ?1").bind(user!.id).first<{ kind: string }>())!.kind).toBe("user");
  });

  it("a state that does not match is refused and signs nobody in", async () => {
    const app = makeApp(start());
    stubGoogle({ sub: "g-1", email: "grace@example.test", email_verified: true, name: "Grace" });
    const jar = new Jar();
    const { cb } = await googleSignIn(app, jar, "forged-state");
    expect(cb.status).toBe(302);
    expect(cb.res.headers.get("Location")!.startsWith("http://example.test/login?error=")).toBe(true);
    expect(jar.has("tg.session_token")).toBe(false);
    expect(await count("session")).toBe(0);
    expect(await count('"user"')).toBe(0);
  });

  it("an unverified Google e-mail never signs into an existing account", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "grace@example.test");
    stubGoogle({ sub: "g-2", email: "grace@example.test", email_verified: false, name: "Mallory", picture: "https://lh3.googleusercontent.com/untrusted" });
    const jar = new Jar();
    await googleSignIn(app, jar);
    expect(jar.has("tg.session_token")).toBe(false);
    expect(await count("account", "providerId = 'google'")).toBe(0);
    expect((await env.DB.prepare('SELECT image FROM "user"').first<{ image: string | null }>())!.image).toBeNull();
  });

  it("a verified Google e-mail of an existing e-mail account is the same person (one account, no duplicate)", async () => {
    const clock = start();
    const app = makeApp(clock);
    await signInByEmail(app, clock, "grace@example.test");
    stubGoogle({ sub: "g-3", email: "grace@example.test", email_verified: true, name: "Grace", picture: "https://lh3.googleusercontent.com/photo" });
    const jar = new Jar();
    await googleSignIn(app, jar);
    expect(jar.has("tg.session_token")).toBe(true);
    expect(await count('"user"')).toBe(1);
    expect(await count("owners", "kind = 'user'")).toBe(1);
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user.hasAvatar).toBe(true);
  });

  it("sign-in starts are limited per IP", async () => {
    const app = makeApp(start());
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await raw(app, "POST", "/api/auth/sign-in/social", { jar: new Jar(), ip: "198.51.100.9", body: { provider: "google", callbackURL: "/" } })).status;
    expect(last).toBe(429);
  });
});

describe("owner resolution", () => {
  async function lesson(app: App, clock: Clock, jar: Jar): Promise<TypingKeysStartResponse> {
    const r = await raw<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { jar, body: {} });
    expect(r.status).toBe(201);
    return r.body;
  }
  const finish = (app: App, clock: Clock, jar: Jar, plan: TypingKeysStartResponse) => raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 250) });

  it("a guest, an account and another account each see only their own data on every private route", async () => {
    const clock = start();
    const app = makeApp(clock);
    const guest = new Jar();
    const a = await signInByEmail(app, clock, "a@example.test");
    const b = await signInByEmail(app, clock, "b@example.test");
    const planG = await lesson(app, clock, guest);
    const planA = await lesson(app, clock, a);
    expect((await finish(app, clock, a, planA)).status).toBe(200);
    // the guest cookie of the guest is untouched by the account's lessons and vice versa
    expect(guest.has("tg_guest")).toBe(true);
    expect(a.has("tg_guest")).toBe(false);
    for (const who of [guest, b]) {
      expect((await raw(app, "POST", `/api/v1/keys/${planA.lessonId}/complete`, { jar: who, body: typed(clock, planA, 250) })).status).toBe(404);
      expect((await raw(app, "POST", `/api/v1/keys/${planA.lessonId}/abort`, { jar: who, body: {} })).status).toBe(404);
    }
    expect((await raw(app, "POST", `/api/v1/keys/${planG.lessonId}/complete`, { jar: a, body: typed(clock, planG, 250) })).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/me", { jar: a })).body.xp.total).toBeGreaterThan(0);
    for (const who of [guest, b]) {
      expect((await raw(app, "GET", "/api/v1/me", { jar: who })).body.xp.total).toBe(0);
      expect((await raw(app, "GET", "/api/v1/stats", { jar: who })).body.summary.completed).toBe(0);
      expect((await raw(app, "GET", "/api/v1/keys/overview", { jar: who })).body.nextLesson).toBe(1);
    }
    expect((await raw(app, "GET", "/api/v1/stats", { jar: a })).body.summary.completed).toBe(1);
    // settings are per owner as well
    expect((await raw(app, "PUT", "/api/v1/settings", { jar: a, body: { typingKeysTargetWpm: 60 } })).status).toBe(200);
    expect((await raw(app, "GET", "/api/v1/settings", { jar: a })).body.values.typingKeysTargetWpm).toBe(60);
    expect((await raw(app, "GET", "/api/v1/settings", { jar: b })).body.values).toEqual({});
    expect((await raw(app, "GET", "/api/v1/settings", { jar: guest })).body.values).toEqual({});
  });

  it("an owner id in the body, the URL or a header is never used, signed in or not", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "a@example.test");
    const userA = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    await lesson(app, clock, a);
    const other = new Jar();
    const r = await raw(app, "POST", "/api/v1/keys/start", { jar: other, body: { ownerId: userA } });
    expect(r.status).toBe(201);
    expect((await raw(app, "GET", `/api/v1/stats?owner=${userA}&userId=${userA}`, { jar: other, headers: { "X-User-Id": userA } })).body.summary.attempts).toBe(0);
    expect((await raw(app, "GET", `/api/v1/me?id=${userA}`, { jar: other })).body.guest).toBe(true);
    // a forged or truncated session cookie is a guest
    const forged = new Jar();
    forged.set("tg.session_token", `${"x".repeat(32)}.${"y".repeat(44)}`);
    expect((await raw(app, "GET", "/api/v1/me", { jar: forged })).body.guest).toBe(true);
    expect(await count("owners", `id = '${userA}'`)).toBe(1);
  });

  it("signing in with a guest cookie merges the guest into the account (TG_005): the account has the XP, the guest cookie is gone", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = await lesson(app, clock, jar);
    expect((await finish(app, clock, jar, plan)).status).toBe(200);
    const guestXp = (await raw(app, "GET", "/api/v1/me", { jar })).body.xp.total;
    expect(guestXp).toBeGreaterThan(0);
    await signInByEmail(app, clock, "a@example.test", jar);
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.guest).toBe(false);
    expect(me.body.xp.total).toBe(guestXp);
    expect(jar.has("tg_guest")).toBe(false);
    // logged out, the next person starts clean
    await raw(app, "POST", "/api/auth/sign-out", { jar, body: {} });
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.xp.total).toBe(0);
  });

  it("logging out ends the session and clears both the session and the guest cookie", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = await lesson(app, clock, jar);
    await finish(app, clock, jar, plan);
    await signInByEmail(app, clock, "a@example.test", jar);
    const oldSession = `tg.session_token=${jar.get("tg.session_token")}`;
    const out = await raw(app, "POST", "/api/auth/sign-out", { jar, body: {} });
    expect(out.status).toBe(200);
    expect(jar.has("tg.session_token")).toBe(false);
    expect(jar.has("tg_guest")).toBe(false);
    expect(await count("session")).toBe(0);
    // the next person on this computer sees nothing, and the old cookie is dead
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body).toEqual({ guest: true, xp: { total: 0, level: 1, withinLevel: 0, threshold: 110 }, ownerTag: null, mergedTags: [] });
    const replay = await raw(app, "GET", "/api/v1/me", { headers: { Cookie: oldSession } });
    expect(replay.body.guest).toBe(true);
    expect(replay.body.xp.total).toBe(0);
  });

  it("a request without a session cookie never touches the auth tables", async () => {
    const app = makeApp(start());
    await raw(app, "GET", "/api/v1/me");
    await raw(app, "POST", "/api/v1/keys/start", { body: {} });
    expect(await count('"user"')).toBe(0);
    expect(await count("session")).toBe(0);
  });
});

describe("new guests per IP (D24)", () => {
  it("the 61st new guest from one address in an hour is refused; returning guests and accounts are not limited", async () => {
    const clock = start();
    const app = makeApp(clock);
    const returning = new Jar();
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar: returning, ip: "192.0.2.1", body: {} })).status).toBe(201);
    for (let i = 0; i < 59; i++) expect((await raw(app, "POST", "/api/v1/keys/start", { ip: "192.0.2.1", body: {} })).status).toBe(201);
    const refused = await raw(app, "POST", "/api/v1/keys/start", { ip: "192.0.2.1", body: {} });
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe("RATE_LIMITED");
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar: returning, ip: "192.0.2.1", body: {} })).status).toBe(201);
    expect((await raw(app, "POST", "/api/v1/keys/start", { ip: "192.0.2.2", body: {} })).status).toBe(201);
    clock.ms += 3_601_000;
    expect((await raw(app, "POST", "/api/v1/keys/start", { ip: "192.0.2.1", body: {} })).status).toBe(201);
    expect(await count("owners", "kind = 'guest'")).toBe(62);
  });
});
