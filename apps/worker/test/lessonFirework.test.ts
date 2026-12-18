import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { lessonFirework } from "../src/lessonFirework.js";
import { call, makeApp, typed } from "./helpers.js";

it("classifies against prior practice without rounding the error rate", () => {
  const previous = { charsCorrectTotal: 400, activeMsTotal: 120_000 };
  const lesson = { charsTyped: 100, activeMs: 30_000, errors: 0 };
  expect(lessonFirework(lesson, null)).toBe("medium");
  expect(lessonFirework(lesson, previous)).toBe("colorful");
  expect(lessonFirework({ ...lesson, activeMs: 31_000 }, previous)).toBe("medium");
  expect(lessonFirework({ ...lesson, errors: 10 }, previous)).toBe("medium");
  expect(lessonFirework({ ...lesson, errors: 11, activeMs: 29_000 }, previous)).toBe("small");
  expect(lessonFirework({ ...lesson, errors: 11 }, previous)).toBeNull();
  expect(lessonFirework({ ...lesson, errors: 11, activeMs: 24_000 }, previous)).toBe("medium");
});

it("limits fireworks to one per about 15 seconds across profiles, on a 5 s step, and ignores replays", async () => {
  const clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
  const app = makeApp(clock);
  await env.DB.prepare("DELETE FROM world_blocks").run();
  await env.DB.prepare(`INSERT INTO world_blocks (id,x,y,z,cx,cz,type,created_at)
    VALUES (100,5,0,4,0,0,'grass','x'),(101,5,3,4,0,0,'grass','x'),(200,8,0,7,0,0,'buoy','x')`).run();
  const first = await call(app, "POST", "/api/v1/keys/start", { body: {} });
  const other = await call(app, "POST", "/api/v1/keys/start", { body: {} });
  const cookie = first.cookie;
  const one = typed(clock, first.body, 300);
  expect((await call(app, "POST", `/api/v1/keys/${first.body.lessonId}/complete`, { cookie, body: one })).status).toBe(200);
  const clocks = () => env.DB.prepare("SELECT kind, seen_ms, x, y, z FROM world_celebrations WHERE kind <> 'letter' ORDER BY kind").all();
  const initial = (await clocks()).results;
  expect(initial.map((row) => row.kind)).toEqual(["medium"]);
  expect(initial[0]).toMatchObject({ x: 5, y: 8, z: 4 });
  const beat = (viewer: string) => call(app, "POST", "/api/v1/world/presence?crowd=1", { body: { viewer } });
  const firework = { kind: "medium", at: initial[0]!.seen_ms, x: 5, y: 8, z: 4 };
  expect((await beat("a".repeat(24))).body.firework).toEqual(firework);
  expect((await beat("b".repeat(24))).body.firework).toEqual(firework);
  const otherResult = typed({ ms: clock.ms }, other.body, 200);
  expect(Number(initial[0]!.seen_ms) % 5000).toBe(0);
  // the times are on a 5 s step, so the cooldown holds for 10-20 s: under 10 s a firework never repeats
  clock.ms += 9_999;
  expect((await call(app, "POST", `/api/v1/keys/${other.body.lessonId}/complete`, { cookie: other.cookie, body: otherResult })).status).toBe(200);
  expect((await clocks()).results).toEqual(initial);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM world_blocks WHERE x = 5 AND z = 4"),
    env.DB.prepare("INSERT INTO world_blocks (id,x,y,z,cx,cz,type,created_at) VALUES (102,9,0,6,0,0,'grass','x')"),
  ]);
  const second = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
  const two = typed(clock, second.body, 200);
  const complete = () => call(app, "POST", `/api/v1/keys/${second.body.lessonId}/complete`, { cookie, body: two });
  expect((await complete()).status).toBe(200);
  const before = (await clocks()).results;
  expect(before.map((row) => row.kind)).toEqual(["colorful", "medium"]);
  expect(before[0]).toMatchObject({ x: 9, y: 5, z: 6 });
  clock.ms += 20_000;
  expect((await complete()).status).toBe(200);
  expect((await clocks()).results).toEqual(before);
});
