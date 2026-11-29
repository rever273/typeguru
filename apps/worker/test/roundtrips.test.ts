import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { CountingD1 } from "./d1count.js";
import { makeApp, resetDb, typed, type Clock } from "./helpers.js";
import type { TopCache } from "../src/types.js";

/**
 * D1 round trips per route (TG_006b, D94): `first`/`all`/`run` is one trip and so is a whole `batch`. The counter wraps the binding the request
 * gets, so the queries of the auth library (the session lookup) are included. The numbers are constant in the length of the history; they are
 * the upper bounds asserted below (an account pays 2 more trips for the session lookup of the auth library and 1 for the merge check, except on /top and the lesson writes) and the table of docs/internal/tg006b-report.md.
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
  await t("top", "GET", "/api/v1/top?board=level");
  return out;
}

// upper bounds: [guest, account]
const BOUNDS: Record<string, [number, number]> = {
  "start (new owner)": [3, 9],
  complete: [2, 4],
  me: [1, 4],
  "settings GET": [1, 4],
  "settings PUT": [2, 5],
  "keys/overview": [1, 4],
  start: [2, 5],
  abort: [2, 4],
  stats: [1, 4],
  top: [2, 4],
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
