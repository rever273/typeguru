import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mailSink } from "../src/mail.js";
import { Jar, TURNSTILE_FAIL, TURNSTILE_PASS, codeOf, makeWorld, raw, signInByEmail, type RawOptions } from "./authHelpers.js";
import { count, makeApp, type App, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const send = (app: App, email: string, o: RawOptions = {}) => raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { body: { email, type: "sign-in" }, ...o });
const verify = (app: App, email: string, otp: string, jar?: Jar) => raw(app, "POST", "/api/auth/sign-in/email-otp", { jar, body: { email, otp } });

beforeEach(() => mailSink.clear());

describe("e-mail code sign-in", () => {
  it("a code sent to the sink signs a new person in: an account owner, a neutral name, an HttpOnly session cookie", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await signInByEmail(app, clock, "Ada@Example.test", jar);
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.guest).toBe(false);
    expect(me.body.user.email).toBe("ada@example.test");
    expect(me.body.user.name).toMatch(/^Typist-[A-Z2-9]{4}$/);
    const user = await env.DB.prepare('SELECT id, emailVerified FROM "user"').first<{ id: string; emailVerified: number }>();
    expect(user!.emailVerified).toBe(1);
    const owner = await env.DB.prepare("SELECT kind FROM owners WHERE id = ?1").bind(user!.id).first<{ kind: string }>();
    expect(owner!.kind).toBe("user");
    // the cookie as the browser gets it
    const fresh = new Jar();
    clock.ms += 61_000;
    await send(app, "ada@example.test");
    const signed = await raw(app, "POST", "/api/auth/sign-in/email-otp", { jar: fresh, body: { email: "ada@example.test", otp: codeOf("ada@example.test") } });
    const set = signed.res.headers.getSetCookie().find((c) => c.startsWith("tg.session_token="))!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).not.toMatch(/Secure/i);
  });

  it("the session cookie is Secure on an https origin", async () => {
    const clock = start();
    const app = makeApp(clock);
    const vars = { APP_URL: "https://example.test" };
    clock.ms += 61_000;
    await send(app, "ada@example.test", { vars, https: true });
    const r = await raw(app, "POST", "/api/auth/sign-in/email-otp", { vars, https: true, body: { email: "ada@example.test", otp: codeOf("ada@example.test") } });
    expect(r.res.headers.getSetCookie().find((c) => c.startsWith("__Secure-tg.session_token="))).toMatch(/Secure/i);
  });

  it("the code is stored hashed and is never in a response", async () => {
    const clock = start();
    const app = makeApp(clock);
    const r = await send(app, "ada@example.test");
    expect(r.body).toEqual({ success: true });
    const code = codeOf("ada@example.test");
    const rows = await env.DB.prepare("SELECT value FROM verification").all<{ value: string }>();
    expect(rows.results).toHaveLength(1);
    expect(JSON.stringify(rows.results)).not.toContain(code);
    expect(JSON.stringify(r.body)).not.toContain(code);
  });

  it("a wrong code, a reused code and an expired code are refused", async () => {
    const clock = start();
    const app = makeApp(clock);
    await send(app, "ada@example.test");
    const code = codeOf("ada@example.test");
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await verify(app, "ada@example.test", wrong)).status).toBe(400);
    expect((await verify(app, "ada@example.test", code, new Jar())).status).toBe(200);
    // one-time: the same code again
    expect((await verify(app, "ada@example.test", code)).status).toBe(400);
    // expired: the stored expiry moved into the past
    clock.ms += 61_000;
    await send(app, "bob@example.test");
    await env.DB.prepare("UPDATE verification SET expiresAt = ?1").bind(new Date(Date.now() - 1000).toISOString()).run();
    const late = await verify(app, "bob@example.test", codeOf("bob@example.test"));
    expect(late.status).toBe(400);
    expect(late.body.code).toBe("OTP_EXPIRED");
    expect(await count("session")).toBe(1);
  });

  it("five wrong tries are allowed per code, the sixth is refused even with the right code", async () => {
    const clock = start();
    const app = makeApp(clock);
    await send(app, "ada@example.test");
    const code = codeOf("ada@example.test");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await verify(app, "ada@example.test", wrong)).body.code).toBe("INVALID_OTP");
    const sixth = await verify(app, "ada@example.test", code);
    expect(sixth.status).toBe(403);
    expect(sixth.body.code).toBe("TOO_MANY_ATTEMPTS");
    expect(await count("session")).toBe(0);
  });

  it("a second code within 60 seconds is refused; later it works; a known and an unknown address get the same answer", async () => {
    const clock = start();
    const app = makeApp(clock);
    expect((await send(app, "ada@example.test")).status).toBe(200);
    const soon = await send(app, "ada@example.test");
    expect(soon.status).toBe(429);
    expect(soon.body.error.code).toBe("RATE_LIMITED");
    clock.ms += 61_000;
    expect((await send(app, "ada@example.test")).status).toBe(200);
    await signInByEmail(app, clock, "known@example.test");
    clock.ms += 61_000;
    const known = await send(app, "known@example.test");
    const unknown = await send(app, "nobody@example.test");
    expect(known.status).toBe(unknown.status);
    expect(known.body).toEqual(unknown.body);
  });

  it("at most five codes an hour for an address", async () => {
    const clock = start();
    const app = makeApp(clock);
    for (let i = 0; i < 5; i++) {
      clock.ms += 61_000;
      expect((await send(app, "ada@example.test")).status).toBe(200);
    }
    clock.ms += 61_000;
    expect((await send(app, "ada@example.test")).status).toBe(429);
    clock.ms += 3_600_000;
    expect((await send(app, "ada@example.test")).status).toBe(200);
  });

  it("twenty codes an hour per IP; only hashes of the keys are stored", async () => {
    const clock = start();
    const app = makeApp(clock);
    for (let i = 0; i < 20; i++) expect((await send(app, `u${i}@example.test`, { ip: "203.0.113.7" })).status).toBe(200);
    expect((await send(app, "u99@example.test", { ip: "203.0.113.7" })).status).toBe(429);
    expect((await send(app, "u99@example.test", { ip: "203.0.113.8" })).status).toBe(200);
    const keys = await env.DB.prepare("SELECT key FROM rate_limits").all<{ key: string }>();
    expect(keys.results.length).toBeGreaterThan(0);
    expect(keys.results.every((k) => /^[0-9a-f]{64}$/.test(k.key))).toBe(true);
  });

  it("only the sign-in type is served, and the library's other routes are closed", async () => {
    const app = makeApp(start());
    expect((await send(app, "ada@example.test", { body: { email: "ada@example.test", type: "forget-password" } })).status).toBe(400);
    for (const path of ["/api/auth/email-otp/check-verification-otp", "/api/auth/update-user", "/api/auth/delete-user", "/api/auth/change-email", "/api/auth/list-sessions"]) {
      const r = await raw(app, "POST", path, { body: { email: "ada@example.test", otp: "123456", type: "sign-in", name: "Admin" } });
      expect(r.status, path).toBe(404);
    }
  });

  it("more than twenty guesses an hour at one address are refused before the library sees them", async () => {
    const clock = start();
    const app = makeApp(clock);
    await send(app, "ada@example.test");
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await verify(app, "ada@example.test", "000000")).status;
    expect(last).toBe(429);
  });
});

describe("Turnstile, the mail sink and Resend", () => {
  it("the real Worker entry (auth built at start-up) answers a guest and an auth route", async () => {
    expect((await SELF.fetch("http://example.test/api/v1/me")).status).toBe(200);
    const cfg = await SELF.fetch("http://example.test/api/v1/auth/config");
    expect(await cfg.json()).toEqual({ google: true, providers: ["google", "github"], email: true, turnstileSiteKey: null });
    expect((await SELF.fetch("http://example.test/api/auth/get-session")).status).toBe(200);
  });

  it("with a secret configured a send needs a token that the server verifies", async () => {
    const world = makeWorld();
    const app = makeApp(start(), { fetch: world.fetch });
    const pass = { vars: { TURNSTILE_SECRET_KEY: TURNSTILE_PASS } };
    expect((await send(app, "ada@example.test", pass)).status).toBe(403);
    expect((await send(app, "ada@example.test", { ...pass, headers: { "X-Turnstile-Token": "tok" } })).status).toBe(200);
    const fail = await send(app, "bob@example.test", { vars: { TURNSTILE_SECRET_KEY: TURNSTILE_FAIL }, headers: { "X-Turnstile-Token": "tok" } });
    expect(fail.status).toBe(403);
    expect(fail.body.error.code).toBe("TURNSTILE_FAILED");
    expect(mailSink.to("bob@example.test")).toHaveLength(0);
  });

  it("in production the sink route is a 404, nothing goes to the sink and the mail goes to Resend", async () => {
    const world = makeWorld();
    const app = makeApp(start(), { fetch: world.fetch });
    const vars = { APP_ENV: "production", RESEND_API_KEY: "re_test_key", EMAIL_FROM: "TypeGuru <login@mail.example.test>", TURNSTILE_SECRET_KEY: TURNSTILE_PASS };
    expect((await raw(app, "GET", "/api/dev/mail?to=ada@example.test", { vars })).status).toBe(404);
    // an unset environment is production too: fail closed
    expect((await raw(app, "GET", "/api/dev/mail?to=ada@example.test", { vars: { APP_ENV: "" } })).status).toBe(404);
    expect((await raw(app, "GET", "/api/dev/mail?to=ada@example.test")).status).toBe(200);
    const sent = await send(app, "ada@example.test", { vars, headers: { "X-Turnstile-Token": "tok" } });
    expect(sent.status).toBe(200);
    expect(mailSink.to("ada@example.test")).toHaveLength(0);
    const call = world.calls.find((c) => c.url === "https://api.resend.com/emails")!;
    expect((call.init!.headers as Record<string, string>).Authorization).toBe("Bearer re_test_key");
    const sentMail = JSON.parse(String(call.init!.body));
    expect(sentMail.from).toBe("TypeGuru <login@mail.example.test>");
    const code = /\b\d{6}\b/.exec(sentMail.text)![0];
    const htmlDigits = [...String(sentMail.html).matchAll(/>(\d)<\/span>/g)].map((m) => m[1]).join("");
    expect(htmlDigits).toBe(code);
    expect(sentMail.html).not.toMatch(/<script|<img/i);
  });

  it("without a Turnstile secret production refuses a send (fail closed)", async () => {
    const app = makeApp(start(), { fetch: makeWorld().fetch });
    const r = await send(app, "ada@example.test", { vars: { APP_ENV: "production", RESEND_API_KEY: "re_test_key", EMAIL_FROM: "x@y.test" } });
    expect(r.status).toBe(403);
  });

  it("when Resend refuses (quota, 429) the answer says so plainly and practice is unaffected", async () => {
    const world = makeWorld();
    world.resend.status = 429;
    const app = makeApp(start(), { fetch: world.fetch });
    const vars = { APP_ENV: "production", RESEND_API_KEY: "re_test_key", EMAIL_FROM: "TypeGuru <login@mail.example.test>", TURNSTILE_SECRET_KEY: TURNSTILE_PASS };
    const r = await send(app, "ada@example.test", { vars, headers: { "X-Turnstile-Token": "tok" } });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("EMAIL_BUSY");
    expect(r.body.error.message).toBe("Email sign-in is busy, try Google or later");
    expect((await raw(app, "POST", "/api/v1/keys/start", { body: {} })).status).toBe(201);
  });

  it("sign-in is unavailable (503) without a configured secret, and guest practice still works", async () => {
    const app = makeApp(start());
    const vars = { BETTER_AUTH_SECRET: "" };
    expect((await send(app, "ada@example.test", { vars })).status).toBe(503);
    expect((await raw(app, "POST", "/api/v1/keys/start", { body: {}, vars })).status).toBe(201);
  });
});
