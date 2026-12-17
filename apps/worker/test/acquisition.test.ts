import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcquisitionReport } from "@typeguru/contracts";
import { sweepAcquisition } from "../src/acquisition.js";
import { guestOwnerId } from "../src/guest.js";
import { deliverConversion, QUORA_ENDPOINT, QUORA_MAX_ATTEMPTS, runQuoraRetries } from "../src/quora.js";
import { Store } from "../src/store.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

/**
 * Acquisition and the Quora Conversion API (D139): the touch, the milestones, the one conversion, its retries, consent, sign-in and the admin report.
 * Nothing here talks to Quora: the outside world is a stub, and the token and account id are made-up test values.
 */
const TOKEN = "test-quora-token-not-real";
const ON = { QUORA_CONVERSION_API_TOKEN: TOKEN, QUORA_ACCOUNT_ID: "123456789" };
const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const QCLID = "abcDEF123-qclid_xyz";

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: any;
}
/** a stub of api.quora.com: answers by `status` (a function may throw to simulate the network) and records every request */
function quora(answer: () => number = () => 200): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (input, init) => {
      sent.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: JSON.parse(String(init?.body)) });
      return new Response("{}", { status: answer() });
    },
  };
}

const touch = (app: App, jar: Jar, first: object, last?: object, vars?: Record<string, string>) => raw(app, "POST", "/api/v1/attribution", { jar, body: { first, ...(last ? { last } : {}) }, vars });
const events = async (owner: string): Promise<string[]> => (await env.DB.prepare("SELECT event FROM acq_events WHERE owner_id = ?1 ORDER BY at, event").bind(owner).all<{ event: string }>()).results.map((r) => r.event);
const ownerOf = (jar: Jar): Promise<string> => guestOwnerId(jar.get("tg_guest")!);
const attribution = (owner: string) => env.DB.prepare("SELECT * FROM acq_attribution WHERE owner_id = ?1").bind(owner).first<Record<string, any>>();
const conversion = (owner: string) => env.DB.prepare("SELECT * FROM quora_conversions WHERE owner_id = ?1").bind(owner).first<Record<string, any>>();

/** one finished lesson of the jar's owner */
async function lesson(app: App, clock: Clock, jar: Jar, vars?: Record<string, string>): Promise<number> {
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {}, vars })).body;
  const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200), vars });
  clock.ms += 60_000;
  return done.status;
}

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe("touch: qclid and UTM", () => {
  it("stores the first arrival once and the last marked one every time, validated and capped", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const first = { qclid: QCLID, utmSource: "Quora", utmMedium: "CPC", utmCampaign: "typing-test-1", utmContent: "ad-a", utmTerm: "touch typing", referrer: "https://www.quora.com/How-can-I-type-faster?share=1#x" };
    expect((await touch(app, jar, first, first)).status).toBe(200);
    const owner = await ownerOf(jar);
    expect(await attribution(owner)).toMatchObject({ first_source: "quora", first_medium: "cpc", first_campaign: "typing-test-1", first_content: "ad-a", first_term: "touch typing", first_qclid: QCLID, first_referrer: "https://www.quora.com/How-can-I-type-faster", last_qclid: QCLID, last_source: "quora" });
    expect(await events(owner)).toEqual(["landing_visit"]);
    // a later visit through another link: the first source stays, the last one follows
    clock.ms += 86_400_000;
    await touch(app, jar, { utmSource: "newsletter" }, { utmSource: "newsletter", utmCampaign: "dec" });
    const row = (await attribution(owner))!;
    expect(row).toMatchObject({ first_source: "quora", first_campaign: "typing-test-1", first_qclid: QCLID, last_source: "newsletter", last_campaign: "dec" });
    expect(row.last_qclid).toBeNull();
    expect(row.last_at > row.first_at).toBe(true);
    // a plain return visit (no marker) changes nothing
    await touch(app, jar, { utmSource: "x" }, {});
    expect((await attribution(owner))!.last_source).toBe("newsletter");
    expect(await count("acq_attribution")).toBe(1);
    expect(await count("acq_events")).toBe(1);
  });

  it("drops a malformed click id, ignores the site itself as referrer, names direct and referral sources, and cleans control characters", async () => {
    const app = makeApp(start());
    const a = new Jar();
    await touch(app, a, { qclid: "bad id with spaces!", referrer: "http://example.test/page" });
    expect(await attribution(await ownerOf(a))).toMatchObject({ first_source: "(direct)", first_qclid: null, first_referrer: null });
    const b = new Jar();
    await touch(app, b, { referrer: "https://news.ycombinator.com/item?id=1", utmCampaign: "a\u0000b‮\nc" });
    expect(await attribution(await ownerOf(b))).toMatchObject({ first_source: "news.ycombinator.com", first_referrer: "https://news.ycombinator.com/item", first_campaign: "abc" });
    const c = new Jar();
    await touch(app, c, { referrer: "javascript:alert(1)" });
    expect((await attribution(await ownerOf(c)))!.first_referrer).toBeNull();
  });

  it("takes no owner from the body, no unknown field, and is limited like any other new guest", async () => {
    const app = makeApp(start());
    expect((await raw(app, "POST", "/api/v1/attribution", { body: { first: { utmSource: "x" }, ownerId: "somebody" } })).status).toBe(400);
    expect((await raw(app, "POST", "/api/v1/attribution", { body: { first: { utmSource: "x", owner: "somebody" } } })).status).toBe(400);
    expect((await raw(app, "POST", "/api/v1/attribution", { body: { first: { utmSource: "y".repeat(101) } } })).status).toBe(400);
    expect(await count("acq_attribution")).toBe(0);
    let refused = 0;
    for (let i = 0; i < 70; i++) if ((await raw(app, "POST", "/api/v1/attribution", { ip: "203.0.113.9", body: { first: { utmSource: "x" } } })).status === 429) refused++;
    expect(refused).toBe(10);
  });
});

describe("milestones", () => {
  it("records start, first completion, 5 minutes of typing, and the return days 1 and 7 (only exactly those days), each once", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await touch(app, jar, { utmSource: "quora", utmCampaign: "c1" });
    const owner = await ownerOf(jar);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect(await events(owner)).toEqual(["landing_visit", "practice_started"]);
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200), vars: undefined })).status).toBe(200);
    expect(await events(owner)).toEqual(["landing_visit", "practice_started", "first_practice_completed"]);
    expect((await env.DB.prepare("SELECT day FROM acq_events WHERE owner_id = ?1 AND event = 'first_practice_completed'").bind(owner).first<{ day: string }>())!.day).toBe("2026-03-02");
    // 5 minutes of active typing in total: not yet after one short lesson; the state says 299 s, then a lesson passes the line
    expect(await events(owner)).not.toContain("practice_5min");
    await env.DB.prepare("UPDATE owner_state SET active_ms_total = 299000 WHERE owner_id = ?1").bind(owner).run();
    await lesson(app, clock, jar);
    expect(await events(owner)).toContain("practice_5min");
    // the same day is no return day; the next local day is day 1, the third is nothing, the seventh is day 7
    expect(await events(owner)).not.toContain("return_day_1");
    clock.ms = Date.parse("2026-03-03T10:00:00Z");
    await lesson(app, clock, jar);
    expect(await events(owner)).toContain("return_day_1");
    expect(await events(owner)).not.toContain("return_day_7");
    clock.ms = Date.parse("2026-03-05T10:00:00Z");
    await lesson(app, clock, jar);
    expect(await events(owner)).not.toContain("return_day_7");
    clock.ms = Date.parse("2026-03-09T10:00:00Z");
    await lesson(app, clock, jar);
    expect(await events(owner)).toContain("return_day_7");
    // every milestone exists once however many lessons follow
    await lesson(app, clock, jar);
    expect(await count("acq_events", `owner_id = '${owner}'`)).toBe(6);
  });

  it("records nothing for a person without a source row, and costs no write in the acquisition tables", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    expect(await lesson(app, clock, jar)).toBe(200);
    expect(await lesson(app, clock, jar, ON)).toBe(200);
    expect(await count("acq_events")).toBe(0);
    expect(await count("acq_attribution")).toBe(0);
    expect(await count("quora_conversions")).toBe(0);
  });
});

describe("Quora conversion: one per person, only with a click id", () => {
  it("sends the first completed lesson once, with only the allowed fields", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID, utmSource: "quora" }, { qclid: QCLID, utmSource: "quora" });
    const owner = await ownerOf(jar);
    expect(await lesson(app, clock, jar, ON)).toBe(200);
    expect(world.sent).toHaveLength(1);
    const [call] = world.sent;
    expect(call!.url).toBe(QUORA_ENDPOINT);
    expect(call!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    const done = new Date(clock.ms - 60_000).toISOString();
    expect(call!.body).toEqual({ account_id: 123456789, conversion: { event_name: "GenerateLead", event_id: expect.stringMatching(/^[0-9a-f-]{36}$/), timestamp: Date.parse(done) * 1000, click_id: QCLID }, user: {}, device: {} });
    expect(JSON.stringify(call!.body)).not.toMatch(/ip|email|agent|text|key/i);
    expect(await conversion(owner)).toMatchObject({ status: "sent", attempts: 1, last_http: 200, event_id: call!.body.conversion.event_id, click_id: QCLID });
    // later lessons, a second start, a replayed complete: nothing more is sent
    await lesson(app, clock, jar, ON);
    await lesson(app, clock, jar, ON);
    expect(world.sent).toHaveLength(1);
    expect(await count("quora_conversions")).toBe(1);
  });

  it("sends the most recent click id, and nothing without one", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: "first-click-1" }, { qclid: "latest-click-2" });
    await lesson(app, clock, jar, ON);
    expect(world.sent[0]!.body.conversion.click_id).toBe("latest-click-2");
    const organic = new Jar();
    await touch(app, organic, { utmSource: "newsletter" }, { utmSource: "newsletter" });
    await lesson(app, clock, organic, ON);
    expect(world.sent).toHaveLength(1);
    expect(await conversion(await ownerOf(organic))).toBeNull();
  });

  it("is off without the token, without the account id, and with the switch at 0 (no row is even queued)", async () => {
    for (const vars of [{} as Record<string, string>, { QUORA_CONVERSION_API_TOKEN: TOKEN }, { QUORA_ACCOUNT_ID: "123456789" }, { ...ON, QUORA_CONVERSIONS: "0" }, { ...ON, QUORA_ACCOUNT_ID: "abc" }]) {
      await resetDb();
      const clock = start();
      const world = quora();
      const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
      const jar = new Jar();
      await touch(app, jar, { qclid: QCLID });
      expect(await lesson(app, clock, jar, vars)).toBe(200);
      expect(world.sent).toHaveLength(0);
      expect(await count("quora_conversions")).toBe(0);
      // the milestone is still counted
      expect(await events(await ownerOf(jar))).toContain("first_practice_completed");
    }
  });
});

describe("first means first ever", () => {
  it("someone who practised before being measured never counts as a first completion and never produces a conversion", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await lesson(app, clock, jar, ON);
    await lesson(app, clock, jar, ON);
    // a Quora click arrives only now
    await touch(app, jar, { qclid: QCLID, utmSource: "quora" }, { qclid: QCLID, utmSource: "quora" });
    const owner = await ownerOf(jar);
    await lesson(app, clock, jar, ON);
    expect(await events(owner)).toEqual(["landing_visit", "practice_started"]);
    expect(world.sent).toHaveLength(0);
    expect(await count("quora_conversions")).toBe(0);
  });

  it("turning statistics off and on again does not make a later lesson the first one", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID });
    await lesson(app, clock, jar, ON);
    await raw(app, "DELETE", "/api/v1/attribution", { jar });
    await env.DB.prepare("DELETE FROM quora_conversions").run();
    await touch(app, jar, { qclid: QCLID });
    await lesson(app, clock, jar, ON);
    expect(world.sent).toHaveLength(1);
    expect(await events(await ownerOf(jar))).not.toContain("first_practice_completed");
  });
});

describe("retention of click ids", () => {
  it("removes click ids and referrers from first touches older than 90 days, and keeps the source and campaign", async () => {
    const clock = start();
    const app = makeApp(clock);
    const old = new Jar();
    await touch(app, old, { qclid: QCLID, utmSource: "quora", utmCampaign: "c", referrer: "https://www.quora.com/q" }, { qclid: QCLID, utmSource: "quora", referrer: "https://www.quora.com/q" });
    clock.ms += 91 * 86_400_000;
    const fresh = new Jar();
    await touch(app, fresh, { qclid: "fresh-click-1", utmSource: "quora" });
    expect(await sweepAcquisition(new Store(env.DB, env), new Date(clock.ms))).toBe(1);
    expect(await attribution(await ownerOf(old))).toMatchObject({ first_source: "quora", first_campaign: "c", first_qclid: null, last_qclid: null, first_referrer: null, last_referrer: null });
    expect((await attribution(await ownerOf(fresh)))!.first_qclid).toBe("fresh-click-1");
    expect(await sweepAcquisition(new Store(env.DB, env), new Date(clock.ms))).toBe(0);
  });
});

describe("Quora conversion: errors never stop the lesson, retries are bounded", () => {
  it("a failing service leaves the conversion pending with a backoff, and the daily run sends it with the same event id", async () => {
    const clock = start();
    let status = 503;
    const world = quora(() => status);
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [0, 0] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID });
    const owner = await ownerOf(jar);
    expect(await lesson(app, clock, jar, ON)).toBe(200);
    // three tries in the request (the first and two more), all failed
    expect(world.sent).toHaveLength(3);
    expect(await conversion(owner)).toMatchObject({ status: "pending", attempts: 3, last_http: 503 });
    // not due yet: a run right away does nothing
    expect((await runQuoraRetries({ ...env, ...ON } as typeof env, world.fetch, new Date(clock.ms))).tried).toBe(0);
    status = 200;
    clock.ms += 24 * 3_600_000;
    expect((await runQuoraRetries({ ...env, ...ON } as typeof env, world.fetch, new Date(clock.ms))).tried).toBe(1);
    expect(await conversion(owner)).toMatchObject({ status: "sent", attempts: 4 });
    expect(new Set(world.sent.map((s) => s.body.conversion.event_id)).size).toBe(1);
    // sent: never again
    clock.ms += 24 * 3_600_000;
    expect((await runQuoraRetries({ ...env, ...ON } as typeof env, world.fetch, new Date(clock.ms))).tried).toBe(0);
    expect(world.sent).toHaveLength(4);
  });

  it("a network failure and a thrown error are retried; a bad request is dropped at once; a refused token is retried; the tries are capped", async () => {
    const clock = start();
    const store = new Store(env.DB, env);
    const queue = async (owner: string) => env.DB.prepare("INSERT INTO quora_conversions(owner_id, event_id, click_id, occurred_at, next_attempt_at, created_at) VALUES (?1, ?2, 'click-1234', ?3, ?3, ?3)").bind(owner, `ev-${owner}`, new Date(clock.ms).toISOString()).run();
    const run = (answer: () => number | Error, owner: string, delays: number[] = []) => deliverConversion({ ...env, ...ON } as typeof env, store, async () => {
      const a = answer();
      if (a instanceof Error) throw a;
      return new Response("{}", { status: a });
    }, owner, () => new Date(clock.ms), delays);
    await queue("net");
    expect(await run(() => new Error("offline"), "net")).toBe("pending");
    await queue("bad");
    expect(await run(() => 400, "bad")).toBe("failed");
    expect(await conversion("bad")).toMatchObject({ status: "failed", attempts: 1, last_http: 400 });
    await queue("auth");
    expect(await run(() => 401, "auth")).toBe("pending");
    await queue("busy");
    expect(await run(() => 429, "busy")).toBe("pending");
    // the cap: attempts stop at QUORA_MAX_ATTEMPTS
    await queue("cap");
    let last: string | null = "pending";
    for (let i = 0; i < QUORA_MAX_ATTEMPTS + 2 && last === "pending"; i++) {
      clock.ms += 13 * 3_600_000;
      last = await run(() => 500, "cap");
    }
    expect(last).toBe("failed");
    expect((await conversion("cap"))!.attempts).toBe(QUORA_MAX_ATTEMPTS);
    // a failed row is not claimed again
    clock.ms += 13 * 3_600_000;
    expect(await run(() => 200, "cap")).toBeNull();
  });

  it("two senders at once send one request (the claim is atomic), and a lease keeps a second run away", async () => {
    const clock = start();
    const world = quora();
    const store = new Store(env.DB, env);
    await env.DB.prepare("INSERT INTO quora_conversions(owner_id, event_id, click_id, occurred_at, next_attempt_at, created_at) VALUES ('o', 'ev', 'click-1234', ?1, ?1, ?1)").bind(new Date(clock.ms).toISOString()).run();
    const results = await Promise.all([1, 2, 3].map(() => deliverConversion({ ...env, ...ON } as typeof env, store, world.fetch, "o", () => new Date(clock.ms))));
    expect(world.sent).toHaveLength(1);
    expect(results.filter((r) => r === "sent")).toHaveLength(1);
    expect(await conversion("o")).toMatchObject({ status: "sent", attempts: 1 });
  });

  it("gives up on a conversion older than a week, and forgets finished ones after 90 days", async () => {
    const clock = start();
    const world = quora(() => 500);
    const old = new Date(clock.ms - 8 * 86_400_000).toISOString();
    await env.DB.prepare("INSERT INTO quora_conversions(owner_id, event_id, click_id, occurred_at, next_attempt_at, created_at) VALUES ('stale', 'ev', 'click-1234', ?1, ?2, ?1)").bind(old, new Date(clock.ms - 1000).toISOString()).run();
    await runQuoraRetries({ ...env, ...ON } as typeof env, world.fetch, new Date(clock.ms));
    expect((await conversion("stale"))!.status).toBe("failed");
    clock.ms += 91 * 86_400_000;
    await runQuoraRetries({ ...env, ...ON } as typeof env, world.fetch, new Date(clock.ms));
    expect(await conversion("stale")).toBeNull();
  });

  it("never logs the token, the click id or the event id", async () => {
    const clock = start();
    const logs: string[] = [];
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    const world = quora(() => 500);
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID });
    await lesson(app, clock, jar, ON);
    const conv = (await conversion(await ownerOf(jar)))!;
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) for (const secret of [TOKEN, QCLID, conv.event_id]) expect(line).not.toContain(secret);
  });

  it("the token is not in any response of the API", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID });
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {}, vars: ON })).body;
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200), vars: ON });
    expect(JSON.stringify(done.body) + [...done.res.headers.values()].join("\n")).not.toContain(TOKEN);
    const auth = await raw(app, "GET", "/api/v1/auth/config", { vars: ON });
    expect(JSON.stringify(auth.body)).not.toContain(TOKEN);
  });
});

describe("consent: turning statistics off forgets the source", () => {
  it("deletes the rows and the unsent conversion; nothing is recorded afterwards; a sent one is kept so it is never sent twice", async () => {
    const clock = start();
    let status = 503;
    const world = quora(() => status);
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID, utmSource: "quora" });
    const owner = await ownerOf(jar);
    await lesson(app, clock, jar, ON);
    expect((await conversion(owner))!.status).toBe("pending");
    expect((await raw(app, "DELETE", "/api/v1/attribution", { jar })).status).toBe(200);
    expect(await attribution(owner)).toBeNull();
    expect(await events(owner)).toEqual([]);
    expect(await conversion(owner)).toBeNull();
    const before = world.sent.length;
    await lesson(app, clock, jar, ON);
    expect(await count("acq_events")).toBe(0);
    expect(world.sent.length).toBe(before);
    // a conversion already sent stays as the record that it went out
    const ok = new Jar();
    status = 200;
    await touch(app, ok, { qclid: QCLID });
    await lesson(app, clock, ok, ON);
    await raw(app, "DELETE", "/api/v1/attribution", { jar: ok });
    expect((await conversion(await ownerOf(ok)))!.status).toBe("sent");
    // a browser with no cookie forgets nothing and creates nothing
    expect((await raw(app, "DELETE", "/api/v1/attribution", {})).status).toBe(200);
    expect(await count("owners", "id NOT IN (SELECT owner_id FROM key_lessons)")).toBe(0);
  });
});

describe("sign-in and registration", () => {
  it("moves a guest's source and milestones to the new account, which is a registration; the guest's rows are gone", async () => {
    const clock = start();
    const world = quora();
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID, utmSource: "quora", utmCampaign: "c1" }, { qclid: QCLID, utmSource: "quora", utmCampaign: "c1" });
    const guest = await ownerOf(jar);
    await lesson(app, clock, jar, ON);
    expect((await conversion(guest))!.status).toBe("sent");
    await signInByEmail(app, clock, "new@example.test", jar);
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("new@example.test").first<{ id: string }>())!.id;
    expect(await attribution(guest)).toBeNull();
    expect(await events(guest)).toEqual([]);
    expect(await attribution(user)).toMatchObject({ first_source: "quora", first_campaign: "c1", first_qclid: QCLID });
    expect(await events(user)).toEqual(expect.arrayContaining(["landing_visit", "practice_started", "first_practice_completed", "registration_completed"]));
    // the conversion went with the person and is not queued a second time by the account's next lesson
    expect(await conversion(guest)).toBeNull();
    expect((await conversion(user))!.status).toBe("sent");
    await lesson(app, clock, jar, ON);
    expect(world.sent).toHaveLength(1);
    expect(await count("acq_attribution")).toBe(1);
  });

  it("a guest who only touched the site (no lesson, so no merge) still brings the source to the account", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await touch(app, jar, { utmSource: "reddit", utmCampaign: "r1" });
    await signInByEmail(app, clock, "reg@example.test", jar);
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("reg@example.test").first<{ id: string }>())!.id;
    expect(await attribution(user)).toMatchObject({ first_source: "reddit" });
    expect((await events(user)).sort()).toEqual(["landing_visit", "registration_completed"]);
  });

  it("an existing account keeps its own first source and is not registered again by a later sign-in", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = new Jar();
    await touch(app, a, { utmSource: "quora", utmCampaign: "old" });
    await signInByEmail(app, clock, "again@example.test", a);
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("again@example.test").first<{ id: string }>())!.id;
    const registered = (await env.DB.prepare("SELECT at FROM acq_events WHERE owner_id = ?1 AND event = 'registration_completed'").bind(user).first<{ at: string }>())!.at;
    // the account is old by now; a new browser (a new guest with another source) signs in to it
    await env.DB.prepare('UPDATE "user" SET createdAt = ?2 WHERE id = ?1').bind(user, "2020-01-01T00:00:00.000Z").run();
    clock.ms += 3_600_000;
    const b = new Jar();
    await touch(app, b, { utmSource: "newsletter", utmCampaign: "new" });
    await signInByEmail(app, clock, "again@example.test", b);
    expect(await attribution(user)).toMatchObject({ first_source: "quora", first_campaign: "old" });
    expect((await env.DB.prepare("SELECT at FROM acq_events WHERE owner_id = ?1 AND event = 'registration_completed'").bind(user).first<{ at: string }>())!.at).toBe(registered);
    expect(await count("acq_attribution")).toBe(1);
  });

  it("a person who turned statistics off registers without any trace", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await signInByEmail(app, clock, "private@example.test", jar);
    expect(await count("acq_attribution")).toBe(0);
    expect(await count("acq_events")).toBe(0);
  });

  it("deleting the account deletes its source rows and conversion", async () => {
    const clock = start();
    const app = makeApp(clock, { fetch: quora().fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { qclid: QCLID });
    await lesson(app, clock, jar, ON);
    await signInByEmail(app, clock, "bye@example.test", jar);
    expect(await count("acq_attribution")).toBe(1);
    for (let i = 0; i < 5; i++) if ((await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } })).body?.done) break;
    expect(await count("acq_attribution")).toBe(0);
    expect(await count("acq_events")).toBe(0);
    expect(await count("quora_conversions")).toBe(0);
  });
});

describe("admin report", () => {
  /** three campaigns of people at different stages, then an admin account */
  async function setup(clock: Clock, app: App): Promise<void> {
    const person = async (source: string, campaign: string, steps: number, at: string) => {
      const jar = new Jar();
      clock.ms = Date.parse(at);
      await touch(app, jar, { utmSource: source, utmCampaign: campaign });
      if (steps >= 1) await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} });
      if (steps >= 2) await lesson(app, clock, jar);
      return jar;
    };
    await person("quora", "a", 0, "2026-03-02T09:00:00Z");
    await person("quora", "a", 1, "2026-03-02T09:00:00Z");
    const done = await person("quora", "a", 2, "2026-03-02T09:00:00Z");
    clock.ms = Date.parse("2026-03-03T09:00:00Z");
    await lesson(app, clock, done);
    await person("quora", "b", 2, "2026-03-10T09:00:00Z");
    await person("reddit", "", 1, "2026-03-11T09:00:00Z");
  }
  const admin = async (app: App, clock: Clock, email = "admin@example.test"): Promise<Jar> => {
    const jar = await signInByEmail(app, clock, email);
    const id = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    return jar;
  };

  it("counts every stage per source and campaign inside the date range, and is the same 404 for everybody who is not an admin", async () => {
    const clock = start();
    const app = makeApp(clock);
    await setup(clock, app);
    const jar = await admin(app, clock);
    const get = (from: string, to: string, j: Jar | null = jar) => raw<AcquisitionReport>(app, "GET", `/api/v1/admin/acquisition?from=${from}&to=${to}`, { jar: j ?? undefined, vars: ON });
    const all = (await get("2026-03-01", "2026-03-31")).body;
    const row = (source: string, campaign: string) => all.rows.find((r) => r.source === source && r.campaign === campaign)!;
    expect(row("quora", "a")).toMatchObject({ visitors: 3, started: 2, firstCompleted: 1, fiveMinutes: 0, registered: 0, day1: 1, day7: 0 });
    expect(row("quora", "b")).toMatchObject({ visitors: 1, started: 1, firstCompleted: 1, day1: 0 });
    expect(row("reddit", "")).toMatchObject({ visitors: 1, started: 1, firstCompleted: 0 });
    // the admin's own sign-in is a visitor too? no: no touch, no row
    expect(all.rows.reduce((n, r) => n + r.visitors, 0)).toBe(5);
    expect(all.quora).toEqual({ enabled: true, pending: 0, sent: 0, failed: 0 });
    // the range is by the day of the first touch
    const early = (await get("2026-03-02", "2026-03-02")).body;
    expect(early.rows.map((r) => `${r.source}/${r.campaign}/${r.visitors}`)).toEqual(["quora/a/3"]);
    expect((await get("2026-04-01", "2026-04-30")).body.rows).toEqual([]);
    // bad ranges
    expect((await get("2026-03-05", "2026-03-01")).status).toBe(400);
    expect((await get("2024-01-01", "2026-03-01")).status).toBe(400);
    expect((await raw(app, "GET", "/api/v1/admin/acquisition?from=x&to=y", { jar })).status).toBe(400);
    // a guest, a signed-in non-admin and a moderator get the same answer as for an unknown route
    const plain = await signInByEmail(app, clock, "plain@example.test");
    const modId = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("plain@example.test").first<{ id: string }>())!.id;
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'moderator')").bind(modId).run();
    const unknown = await raw(app, "GET", "/api/v1/admin/nothing", { jar: plain });
    for (const j of [null, plain]) {
      const r = await get("2026-03-01", "2026-03-31", j);
      expect(r.status).toBe(404);
      expect(r.body).toEqual(unknown.body);
    }
  });

  it("counts a registered person and the Quora queue states", async () => {
    const clock = start();
    const world = quora(() => 503);
    const app = makeApp(clock, { fetch: world.fetch, quoraDelaysMs: [] });
    const jar = new Jar();
    await touch(app, jar, { utmSource: "quora", utmCampaign: "z", qclid: QCLID });
    await lesson(app, clock, jar, ON);
    await signInByEmail(app, clock, "member@example.test", jar);
    const adminJar = await admin(app, clock);
    const r = (await raw<AcquisitionReport>(app, "GET", "/api/v1/admin/acquisition?from=2026-03-01&to=2026-03-31", { jar: adminJar, vars: ON })).body;
    expect(r.rows.find((x) => x.campaign === "z")).toMatchObject({ visitors: 1, started: 1, firstCompleted: 1, registered: 1 });
    expect(r.quora).toEqual({ enabled: true, pending: 1, sent: 0, failed: 0 });
  });
});

describe("private activity dashboard", () => {
  it("requires an administrator and excludes demo, merged and deleting profiles while deduplicating daily languages", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "activity-admin@example.test");
    const id = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("activity-admin@example.test").first<{ id: string }>())!.id;
    expect((await raw(app, "GET", "/api/v1/admin/activity-access", { jar })).body).toEqual({ admin: false });
    expect((await raw(app, "GET", "/api/v1/admin/activity", { jar })).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/admin/activity")).status).toBe(404);
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    expect((await raw(app, "GET", "/api/v1/admin/activity-access", { jar })).body).toEqual({ admin: true });
    const at = new Date(clock.ms).toISOString();
    for (const [owner, merged, deleting] of [["guest-1", null, null], ["typeguru-temp-test", null, null], ["guest-merged", id, null], ["guest-deleting", null, at]]) {
      await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at, merged_into, deleting_at) VALUES (?1, 'guest', ?2, ?2, ?3, ?4)").bind(owner, at, merged, deleting).run();
      await env.DB.prepare("INSERT INTO owner_daily(owner_id, lang, day, lessons, active_ms) VALUES (?1, 'en', '2026-03-02', 2, 3600000)").bind(owner).run();
      if (!merged && !deleting) await env.DB.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, facts_json) VALUES (?1, ?1, 'completed', 'test', 100, '{}', '[]', ?2, ?2, '[]')").bind(owner, at).run();
    }
    await env.DB.prepare("INSERT INTO owner_daily(owner_id, lang, day, lessons, active_ms) VALUES ('guest-1', 'ru', '2026-03-02', 1, 1800000)").run();
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES ('guest-no-completion', 'guest', ?1, ?1)").bind(at).run();
    await env.DB.prepare("INSERT INTO owner_daily(owner_id, lang, day, lessons, interrupted) VALUES ('guest-no-completion', 'en', '2026-03-02', 0, 1)").run();
    await env.DB.prepare("UPDATE owners SET last_seen_at = '2026-03-01T08:00:00.000Z' WHERE id = 'guest-1'").run();
    const result = await raw<any>(app, "GET", "/api/v1/admin/activity", { jar });
    expect(result.status).toBe(200);
    expect(result.body.summary).toMatchObject({ total: 3, guests: 2, guestsCompleted: 1, users: 1, active1: 2, active7: 3, active30: 3, activeNow: 2, activeHour: 2, lastSeen: at });
    expect(result.body.daily).toEqual([{ day: '2026-03-02', people: 1, lessons: 3, activeMs: 5400000 }]);
    await env.DB.prepare("DELETE FROM owner_daily WHERE owner_id = 'guest-1'").run();
    expect((await raw<any>(app, "GET", "/api/v1/admin/activity", { jar })).body.summary.guestsCompleted).toBe(1);
    clock.ms = Date.parse('2026-03-01T15:00:00Z');
    const brisbane = await raw<any>(app, "GET", "/api/v1/admin/activity?tz=Australia%2FBrisbane", { jar });
    expect(brisbane.body.today).toBe('2026-03-02');
    expect(brisbane.body.daily).toEqual([]);
    expect((await raw(app, "GET", "/api/v1/admin/activity?tz=invalid", { jar })).status).toBe(400);
  });

});

describe("cost", () => {
  it("a lesson of a measured person adds only a few statements, and an unmeasured one reads almost nothing extra", async () => {
    const clock = start();
    const app = makeApp(clock);
    const vars = { LOG_DB_META: "1" };
    const rows = (h: Headers) => {
      const m = /read=(\d+);written=(\d+);queries=(\d+)/.exec(h.get("X-Db-Rows") ?? "")!;
      return { read: Number(m[1]), written: Number(m[2]), queries: Number(m[3]) };
    };
    const run = async (jar: Jar) => {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {}, vars })).body;
      const s = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200), vars });
      return rows(s.res.headers);
    };
    const plain = new Jar();
    await run(plain);
    const second = await run(plain);
    const tracked = new Jar();
    await touch(app, tracked, { utmSource: "quora" });
    await run(tracked);
    const trackedSecond = await run(tracked);
    // the batch count is unchanged (statements ride in the existing batches) and a later lesson of a measured person writes nothing extra
    expect(trackedSecond.queries).toBe(second.queries);
    expect(trackedSecond.written).toBe(second.written);
    expect(trackedSecond.read - second.read).toBeLessThan(12);
    console.log(`complete, plain r${second.read}/w${second.written}/q${second.queries}  measured r${trackedSecond.read}/w${trackedSecond.written}/q${trackedSecond.queries}`);
  });
});
