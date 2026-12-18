import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { guestOwnerId } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";

/**
 * The events outbox (D204): what is written for an optional events service bound as EVENTS, and how it is delivered. The service is a stub
 * that records what it receives; without the binding nothing is written at all.
 */
interface Received {
  url: string;
  events: Array<{ id: number; kind: string; owner: string; at: string; body: any }>;
  status: number;
}
function service(answer: () => number = () => 200) {
  const got: Received[] = [];
  const asked: Array<{ url: string; headers: Record<string, string> }> = [];
  const EVENTS = {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "GET") {
        asked.push({ url: req.url, headers: Object.fromEntries(req.headers.entries()) });
        return new Response("<p>report</p>", { headers: { "Content-Type": "text/html" } });
      }
      const status = answer();
      got.push({ url: req.url, events: (await req.json()) as Received["events"], status });
      return new Response("{}", { status });
    },
  };
  const all = () => got.flatMap((r) => r.events);
  const accepted = () => got.filter((r) => r.status < 300).flatMap((r) => r.events);
  return { vars: { EVENTS } as unknown as Record<string, string>, got, asked, all, accepted };
}

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const arrive = (app: App, jar: Jar, vars?: Record<string, string>) =>
  raw(app, "POST", "/api/v1/arrival", { jar, body: { first: { query: "utm_source=reddit", referrer: "https://www.reddit.com/r/x" } }, vars });
const ownerOf = (jar: Jar): Promise<string> => guestOwnerId(jar.get("tg_guest")!);

async function lesson(app: App, clock: Clock, jar: Jar, vars?: Record<string, string>): Promise<string> {
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {}, vars })).body;
  expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200), vars })).status).toBe(200);
  clock.ms += 60_000;
  return plan.lessonId;
}

describe("without a service", () => {
  it("accepts an arrival and writes nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    expect((await arrive(app, jar)).status).toBe(200);
    await lesson(app, clock, jar);
    expect(await count("tracked_owners")).toBe(0);
    expect(await count("event_outbox")).toBe(0);
  });
});

describe("the old acquisition rows (until they are dropped)", () => {
  it("statistics-off clears them, with or without a service", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await lesson(app, clock, jar);
    const owner = await ownerOf(jar);
    await env.DB.prepare("INSERT INTO acq_attribution(owner_id, first_at, first_source, first_qclid) VALUES (?1, '2026-03-01T00:00:00.000Z', 'quora', 'abcd1234')").bind(owner).run();
    await env.DB.prepare("INSERT INTO acq_events(owner_id, event, day, at) VALUES (?1, 'landing_visit', '2026-03-01', '2026-03-01T00:00:00.000Z')").bind(owner).run();
    expect((await raw(app, "DELETE", "/api/v1/arrival", { jar })).status).toBe(200);
    expect(await count("acq_attribution")).toBe(0);
    expect(await count("acq_events")).toBe(0);
  });
});

describe("with a service", () => {
  it("sends the events of a tracked person in order and empties the outbox", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = service();
    const jar = new Jar();
    expect((await arrive(app, jar, s.vars)).status).toBe(200);
    const owner = await ownerOf(jar);
    const id = await lesson(app, clock, jar, s.vars);
    await lesson(app, clock, jar, s.vars);
    expect(await count("event_outbox")).toBe(0);
    const kinds = s.all().map((e) => e.kind);
    expect(kinds).toEqual(["arrival", "practice_started", "lesson_completed", "practice_started", "lesson_completed"]);
    const ids = s.all().map((e) => e.id);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    expect(s.all().every((e) => e.owner === owner)).toBe(true);
    expect(s.got[0]!.url).toBe("https://events.internal/events");
    expect(s.all()[0]!.body).toEqual({ first: { query: "utm_source=reddit", referrer: "https://www.reddit.com/r/x" }, host: "example.test" });
    const [first, second] = s.all().filter((e) => e.kind === "lesson_completed");
    expect(first!.body).toMatchObject({ lessonId: id, firstEver: true });
    expect(typeof first!.body.activeMs).toBe("number");
    expect(first!.body.localDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(second!.body.firstEver).toBe(false);
  });

  it("writes nothing for a person who sent no arrival", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = service();
    await lesson(app, clock, new Jar(), s.vars);
    expect(await count("event_outbox")).toBe(0);
    expect(s.got).toHaveLength(0);
  });

  it("keeps the events when the service fails and backs off; a later delivery sends them", async () => {
    const clock = start();
    const app = makeApp(clock);
    let status = 503;
    const s = service(() => status);
    const jar = new Jar();
    await arrive(app, jar, s.vars);
    expect(await count("event_outbox")).toBe(1);
    const row = (await env.DB.prepare("SELECT attempts, next_at FROM event_outbox").first<{ attempts: number; next_at: string }>())!;
    expect(row.attempts).toBe(1);
    expect(Date.parse(row.next_at)).toBe(clock.ms + 60_000);
    // not due yet: the next request does not send it
    await lesson(app, clock, jar, s.vars);
    status = 200;
    clock.ms += 10 * 60_000;
    await lesson(app, clock, jar, s.vars);
    expect(await count("event_outbox")).toBe(0);
    expect(s.all().filter((e) => e.kind === "arrival")).toHaveLength(2);
    // the owner's later events waited behind the failed arrival: the service saw them in order
    expect(s.accepted().map((e) => e.kind)).toEqual(["arrival", "practice_started", "lesson_completed", "practice_started", "lesson_completed"]);
  });

  it("a sign-in takes the guest's undelivered events along, and a later forget drops them and names the guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    let status = 503;
    const s = service(() => status);
    const jar = new Jar();
    await arrive(app, jar, s.vars);
    const guest = await ownerOf(jar);
    await signInByEmail(app, clock, "late@example.test", jar, { vars: s.vars });
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("late@example.test").first<{ id: string }>())!.id;
    expect(await count("event_outbox", `owner_id = '${guest}'`)).toBe(0);
    expect(await count("event_outbox", `owner_id = '${user}'`)).toBe(2);
    status = 200;
    clock.ms += 10 * 60_000;
    expect((await raw(app, "DELETE", "/api/v1/arrival", { jar, vars: s.vars })).status).toBe(200);
    expect(await count("event_outbox")).toBe(0);
    expect(s.accepted().map((e) => [e.kind, e.owner, e.body])).toEqual([["forget", user, { guests: [guest] }]]);
  });

  it("turning statistics off drops undelivered events, says so, and stops tracking", async () => {
    const clock = start();
    const app = makeApp(clock);
    let status = 503;
    const s = service(() => status);
    const jar = new Jar();
    await arrive(app, jar, s.vars);
    const owner = await ownerOf(jar);
    status = 200;
    clock.ms += 10 * 60_000;
    expect((await raw(app, "DELETE", "/api/v1/arrival", { jar, vars: s.vars })).status).toBe(200);
    expect(await count("tracked_owners")).toBe(0);
    expect(await count("event_outbox")).toBe(0);
    const delivered = s.got.at(-1)!.events;
    expect(delivered.map((e) => [e.kind, e.owner, e.body])).toEqual([["forget", owner, { guests: [] }]]);
    await lesson(app, clock, jar, s.vars);
    expect(s.all().filter((e) => e.kind === "lesson_completed")).toHaveLength(0);
  });

  it("a sign-in moves the tracking from the guest to the account and names both", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = service();
    const jar = new Jar();
    await arrive(app, jar, s.vars);
    const guest = await ownerOf(jar);
    await signInByEmail(app, clock, "new@example.test", jar, { vars: s.vars });
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("new@example.test").first<{ id: string }>())!.id;
    const signed = s.all().find((e) => e.kind === "signed_in")!;
    expect(signed).toMatchObject({ owner: user, body: { guest, registered: true } });
    expect(await count("tracked_owners", `owner_id = '${user}'`)).toBe(1);
    expect(await count("tracked_owners", `owner_id = '${guest}'`)).toBe(0);
    await lesson(app, clock, jar, s.vars);
    expect(s.all().filter((e) => e.kind === "lesson_completed").map((e) => e.owner)).toEqual([user]);
  });

  it("deleting the account queues an erase", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = service();
    const jar = new Jar();
    await arrive(app, jar, s.vars);
    await signInByEmail(app, clock, "bye@example.test", jar, { vars: s.vars });
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("bye@example.test").first<{ id: string }>())!.id;
    for (let i = 0; i < 5; i++) if ((await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" }, vars: s.vars })).body?.done) break;
    // the erase is in the outbox (delivered by the next delivery) or already sent
    const queued = await count("event_outbox", `kind = 'erase' AND owner_id = '${user}'`);
    expect(queued + s.all().filter((e) => e.kind === "erase" && e.owner === user).length).toBe(1);
    expect(await count("tracked_owners")).toBe(0);
  });
});

describe("admin pages of the service", () => {
  it("are the same 404 for guests, accounts and without a service; an admin gets the service's answer", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = service();
    expect((await raw(app, "GET", "/admin/ads", { vars: s.vars })).status).toBe(404);
    const jar = await signInByEmail(app, clock, "admin@example.test");
    expect((await raw(app, "GET", "/api/v1/admin/ads/report?from=2026-03-01&to=2026-03-02", { jar, vars: s.vars })).status).toBe(404);
    const id = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("admin@example.test").first<{ id: string }>())!.id;
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    expect((await raw(app, "GET", "/admin/ads", { jar })).status).toBe(404);
    const page = await raw(app, "GET", "/admin/ads?from=2026-03-01&to=2026-03-02", { jar, vars: s.vars, headers: { "Accept-Language": "ru" } });
    expect(page.status).toBe(200);
    expect(page.body).toBe("<p>report</p>");
    expect(page.res.headers.get("Cache-Control")).toBe("no-store");
    expect(s.asked[0]).toMatchObject({ url: "https://events.internal/admin/ads?from=2026-03-01&to=2026-03-02", headers: { "accept-language": "ru" } });
    expect(s.asked[0]!.headers.cookie).toBeUndefined();
  });
});
