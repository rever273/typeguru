import type { TypingKeysStartResponse } from "@typeguru/contracts";
import { describe, expect, it } from "vitest";
import { call, count, makeApp, typed, type Clock, type Reply } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const begin = (app: ReturnType<typeof makeApp>, cookie: string | null = null): Promise<Reply<TypingKeysStartResponse>> => call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie, body: {} });

describe("racing and conflicting requests", () => {
  it("two parallel completions: one lesson, one XP row, both answers 200 with the same report", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await begin(app);
    const body = typed(clock, s.body, 250);
    const [a, b] = (await Promise.all([1, 2].map(() => call(app, "POST", `/api/v1/keys/${s.body.lessonId}/complete`, { cookie: s.cookie, body })))) as [Reply, Reply];
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await count("key_lessons", "status = 'completed'")).toBe(1);
    expect(await count("xp_events")).toBe(1);
  });

  it("completing after an abort, or after a newer start replaced the lesson, is a 409 with no database message", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await begin(app);
    const body = typed(clock, a.body, 250);
    expect((await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/abort`, { cookie: a.cookie, body: {} })).status).toBe(200);
    const afterAbort = await call(app, "POST", `/api/v1/keys/${a.body.lessonId}/complete`, { cookie: a.cookie, body });
    expect(afterAbort.status).toBe(409);
    const b = await begin(app, a.cookie);
    const c = await begin(app, a.cookie); // b is now interrupted
    const replaced = await call(app, "POST", `/api/v1/keys/${b.body.lessonId}/complete`, { cookie: a.cookie, body: typed(clock, b.body, 250) });
    expect(replaced.status).toBe(409);
    expect(replaced.body.error.code).toBe("LESSON_NOT_ACTIVE");
    expect(JSON.stringify(replaced.body)).not.toMatch(/sqlite|constraint|D1_/i);
    expect(c.status).toBe(201);
    expect(await count("xp_events")).toBe(0);
  });
});

describe("bounded counters and bodies", () => {
  it("counters beyond the text are 400 on complete and on abort; the abort time is clamped to the open time", async () => {
    const clock = start();
    const app = makeApp(clock);
    const s = await begin(app);
    const good = typed(clock, s.body, 250);
    const url = `/api/v1/keys/${s.body.lessonId}`;
    const text = s.body.tokens.map((t) => t.text).join(" ").length;
    const wrong = text * 10 + 1;
    expect((await call(app, "POST", `${url}/complete`, { cookie: s.cookie, body: { ...good, errors: wrong, charsTyped: text + wrong } })).status).toBe(400);
    expect((await call(app, "POST", `${url}/complete`, { cookie: s.cookie, body: { ...good, charsTyped: 100_001 } })).status).toBe(400);
    expect((await call(app, "POST", `${url}/abort`, { cookie: s.cookie, body: { errors: wrong } })).status).toBe(400);
    expect((await call(app, "POST", `${url}/abort`, { cookie: s.cookie, body: { activeMs: 99_999_999 } })).status).toBe(400);
    const ok = await call(app, "POST", `${url}/abort`, { cookie: s.cookie, body: { activeMs: 3_000_000, charsTyped: 5, errors: 1 } });
    expect(ok.status).toBe(200);
    const row = await (await import("cloudflare:workers")).env.DB.prepare("SELECT active_ms FROM key_lessons WHERE id = ?").bind(s.body.lessonId).first<{ active_ms: number }>();
    expect(row!.active_ms).toBeLessThanOrEqual(clock.ms - Date.parse("2026-03-02T12:00:00Z") + 2000); // never more than the time the lesson was open
  });

  it("a declared oversized Content-Length is 413 before the body is read", async () => {
    const app = makeApp(start());
    const s = await begin(app);
    const res = await app.fetch(new Request("http://example.test/api/v1/keys/x/complete", { method: "POST", headers: { Cookie: `tg_guest=${s.cookie}`, "Content-Type": "application/json", "Content-Length": "70000" }, body: "{}" }), (await import("cloudflare:workers")).env);
    expect(res.status).toBe(413);
  });
});
