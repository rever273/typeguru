import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { CountingD1 } from "./d1count.js";
import { makeApp, resetDb, typed, type Clock } from "./helpers.js";
import type { TopCache } from "../src/types.js";

/**
 * D1 round trips per route (TG_006b, D94): `first`/`all`/`run` is one trip and so is a whole `batch`. The counter wraps the binding the request
 * gets, so the queries of the auth library (the session lookup) are included. The numbers are constant in the length of the history; they are
 * the upper bounds asserted below (an account pays 1 more trip for the session lookup of the auth library (session and user joined, 2026-12-07; it was 2) and 1 for the merge check, except on /top and the lesson writes) and the table of docs/internal/tg006b-report.md.
 */
const clock = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const noCache: TopCache = { get: async () => null, put: async () => {} };

type Trips = Record<string, number>;

async function measure(kind: "guest" | "account"): Promise<Trips> {
  await resetDb();
  const c = clock();
  const app = makeApp(c, { topCache: noCache });
  const counter = new CountingD1(env.DB);
  const vars = { DB: counter.binding } as unknown as Record<string, string>;
  const jar = kind === "account" ? await signInByEmail(app, c, "ada@example.test") : new Jar();
  const out: Trips = {};
  const t = async (label: string, method: string, path: string, body?: unknown) => {
    counter.reset();
    const r = await raw(app, method, path, { jar, body, vars });
    out[label] = counter.reset();
    expect(r.status, label).toBeLessThan(300);
    return r;
  };
  // a first lesson, so every route below runs on an owner that has state
  const first = await t("start (new owner)", "POST", "/api/v1/keys/start", {});
  await t("complete", "POST", `/api/v1/keys/${first.body.lessonId}/complete`, typed(c, first.body, 200));
  await t("me", "GET", "/api/v1/me");
  await t("settings GET", "GET", "/api/v1/settings");
  await t("settings PUT", "PUT", "/api/v1/settings", {});
  await t("keys/overview", "GET", "/api/v1/keys/overview");
  const second = await t("start", "POST", "/api/v1/keys/start", {});
  await t("abort", "POST", `/api/v1/keys/${second.body.lessonId}/abort`, {});
  await t("stats", "GET", "/api/v1/stats?timezone=UTC");
  await t("top", "GET", "/api/v1/top/practice");
  return out;
}

// upper bounds: [guest, account]
const BOUNDS: Record<string, [number, number]> = {
  "start (new owner)": [3, 8],
  complete: [2, 3],
  me: [1, 3],
  "settings GET": [1, 3],
  "settings PUT": [2, 4],
  "keys/overview": [1, 3],
  start: [2, 4],
  abort: [2, 3],
  stats: [1, 3],
  // cold: the epoch and the own row, the figures of everybody, the people of the board (D266)
  top: [3, 4],
};

describe("D1 round trips per route", () => {
  it("stay within the measured bounds", async () => {
    const guest = await measure("guest");
    const account = await measure("account");
    console.log("D1 round trips (guest / account)\n" + Object.keys(BOUNDS).map((k) => `${k}: ${guest[k]} / ${account[k]}`).join("\n"));
    for (const [route, [g, a]] of Object.entries(BOUNDS)) {
      expect(guest[route], `${route} (guest)`).toBeLessThanOrEqual(g);
      expect(account[route], `${route} (account)`).toBeLessThanOrEqual(a);
    }
  }, 60_000);
});

/**
 * TypeWorld (2026-12-07, typeworld-performance-plan.md): the D1 primary is far from most players, so every trip counts. A signed-in reader pays
 * ONE trip for the session (session and user in one joined query); the chunk read runs side by side with it; a change skips the guest-merge
 * check. Trips counted here are sequential or side by side alike (the counter counts calls): the bounds are calls, not waits.
 */
describe("D1 round trips of TypeWorld", () => {
  it("stay within the measured bounds for an account", async () => {
    await resetDb();
    const c: Clock = { ms: Date.parse("2026-12-05T12:00:00Z") };
    await env.DB.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
    const app = makeApp(c, { topCache: noCache });
    const counter = new CountingD1(env.DB);
    const vars = { DB: counter.binding } as unknown as Record<string, string>;
    const jar = await signInByEmail(app, c, "ada@example.test");
    const user = await env.DB.prepare("SELECT id FROM \"user\" WHERE email = 'ada@example.test'").first<{ id: string }>();
    await env.DB.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, 1000, 1000, 'x')").bind(user!.id).run();
    const out: Trips = {};
    const t = async (label: string, method: string, path: string, body?: unknown) => {
      counter.reset();
      const r = await raw(app, method, path, { jar, body, vars });
      out[label] = counter.reset();
      expect(r.status, label).toBeLessThan(300);
      return r;
    };
    await t("world/state", "GET", "/api/v1/world/state");
    await t("world/chunks", "GET", "/api/v1/world/chunks?keys=0:0,-1:0,0:-1,-1:-1");
    await t("world/changes", "GET", "/api/v1/world/changes?since=0");
    c.ms += 1000;
    await t("world/build", "POST", "/api/v1/world/build", { requestId: "trip-000001", x: 0, y: 1, z: 0, type: "red_brick", rot: 0, price: 15 });
    console.log("D1 round trips of TypeWorld (account)\n" + Object.entries(out).map(([k, v]) => `${k}: ${v}`).join("\n"));
    // D211: a build also reads the community ideas (one small table), side by side with the other reads: one call more, no wait more
    const bounds: Trips = { "world/state": 3, "world/chunks": 2, "world/changes": 2, "world/build": 6 };
    for (const [route, n] of Object.entries(bounds)) expect(out[route], route).toBeLessThanOrEqual(n);
  }, 60_000);
});
