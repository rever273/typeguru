import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TestBoardSchema, TypingTestResultSchema, TypingTestStartResponseSchema } from "@typeguru/contracts";
import { TEST_BASE_WPM } from "@typeguru/core";
import { runCleanup } from "../src/cleanup.js";
import { sha256Hex } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
const asPlan = (r: { testId: string; tokens: Array<{ text: string; kind: "word" | "pseudo" }> }) => ({ lessonId: r.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens: r.tokens });

describe("Test mode (D134)", () => {
  it("gives a minute of real words and keeps the result apart from the practice", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const started = await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} });
    expect(started.status).toBe(201);
    const plan = TypingTestStartResponseSchema.parse(started.body);
    const text = plan.tokens.map((t) => t.text).join(" ");
    // sized for the base speed: about one minute
    expect(text.length).toBeGreaterThanOrEqual(TEST_BASE_WPM * 5);
    expect(text.length).toBeLessThan(TEST_BASE_WPM * 5 + 30);
    expect(plan.tokens.every((t) => t.kind === "word")).toBe(true);

    const body = typed(clock, asPlan(plan) as never, 200);
    const done = await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body });
    expect(done.status).toBe(200);
    const result = TypingTestResultSchema.parse(done.body);
    expect(result).toMatchObject({ testId: plan.testId, cpm: 300, wpm: 60, accuracy: 1, errors: 0, plausible: true });
    // nothing of the practice: no lesson, no XP, no state, no daily row, no Top row, no world points
    for (const table of ["key_lessons", "xp_events", "owner_state", "owner_daily", "leaderboard", "world_wallet"]) expect(await count(table), table).toBe(0);
    expect(await count("typing_tests", "status = 'completed'")).toBe(1);
    // a retry after a lost answer gets the same result; a test of somebody else is not found
    expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body })).body).toEqual(done.body);
    expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar: new Jar(), body })).status).toBe(404);
  });

  it("refuses a result that does not fit the text and replaces an unfinished test", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const first = (await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} })).body;
    const bad = { ...typed(clock, asPlan(first) as never, 200), charsTyped: 5 };
    expect((await raw(app, "POST", `/api/v1/tests/${first.testId}/complete`, { jar, body: bad })).status).toBe(400);
    const second = (await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} })).body;
    expect(await count("typing_tests")).toBe(1);
    expect((await raw(app, "POST", `/api/v1/tests/${first.testId}/complete`, { jar, body: typed(clock, asPlan(first) as never, 200) })).status).toBe(404);
    expect((await raw(app, "POST", `/api/v1/tests/${second.testId}/complete`, { jar, body: typed(clock, asPlan(second) as never, 200) })).status).toBe(200);
  });

  it("follows a guest into the account once; the guest keeps no test rows", async () => {
    const clock = start();
    const app = makeApp(clock, { merge: { pageSize: 50, pages: 4 } });
    const jar = new Jar();
    // a guest with tests only (no lesson, no settings) is merged as well
    const plan = (await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body: typed(clock, asPlan(plan) as never, 200) })).status).toBe(200);
    await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} });
    const guestId = (await sha256Hex(jar.get("tg_guest")!)).slice(0, 32);
    await signInByEmail(app, clock, "merged@example.test", jar);
    await raw(app, "GET", "/api/v1/me", { jar });
    await raw(app, "GET", "/api/v1/me", { jar });
    const userId = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("merged@example.test").first<{ id: string }>())!.id;
    expect(await count("typing_tests", `owner_id = '${guestId}'`)).toBe(0);
    expect(await count("typing_tests", `owner_id = '${userId}' AND status = 'completed'`)).toBe(1);
    expect(await count("typing_tests")).toBe(1);
    // the merged test puts the account on the Test board
    expect(await count("leaderboard_tests", `user_id = '${userId}'`)).toBe(1);
    // the account can still be deleted completely
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } })).body).toEqual({ done: true });
    expect(await count("typing_tests")).toBe(0);
  });

  it("ranks accounts on the Test board by their best accurate test; guests and inaccurate tests are not on it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const take = async (jar: Jar, ms: number, errors = 0) => {
      const plan = (await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} })).body;
      const body = typed(clock, asPlan(plan) as never, ms);
      // wrong keys spread over the first words (at most what a word may take); no letter miss is claimed
      let left = errors;
      const wordErrors = plan.tokens.map((t: { text: string }, i: number) => { const n = Math.min(left, 10 * (t.text.length + (i > 0 ? 1 : 0))); left -= n; return n; });
      const extra = errors ? { errors, charsTyped: body.charsTyped + errors, wordErrors } : {};
      expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body: { ...body, ...extra } })).status).toBe(200);
    };
    const ada = await signInByEmail(app, clock, "ada@example.test");
    await take(ada, 200); // 60 WPM
    await take(ada, 300); // slower: does not replace the best
    const bob = await signInByEmail(app, clock, "bob@example.test");
    await take(bob, 150, 60); // faster but far below the accuracy limit: not counted
    await take(new Jar(), 100); // a guest: never on the board
    const eve = await signInByEmail(app, clock, "eve@example.test");
    await take(eve, 26); // about 460 WPM: over the anomaly guard, kept as a result but never on the board
    expect(await count("typing_tests", "plausible = 0")).toBe(1);
    const board = (await raw(app, "GET", "/api/v1/top/test", { jar: ada })).body;
    expect(TestBoardSchema.parse(board).rows).toHaveLength(1);
    expect(board.rows[0]).toMatchObject({ ranks: { "words-all": 1, "words-plain": 1, "average-all": 1, "average-plain": 1 }, tests: { words: { plain: { wpm: 60, accuracy: 100, tests: 2 }, extra: null }, books: { plain: null, extra: null } }, langs: ["en"] });
    expect(board.mySeed).toBe(board.rows[0].seed);
    expect((await raw(app, "GET", "/api/v1/top/test", { jar: bob })).body.me).toEqual([]);
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar: ada, body: { confirm: "DELETE" } })).body).toEqual({ done: true });
    expect(await count("leaderboard_tests")).toBe(0);
  });

  it("is removed with the account and with an idle guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "tester@example.test");
    const plan = (await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body: typed(clock, asPlan(plan) as never, 200) })).status).toBe(200);
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } })).body).toEqual({ done: true });
    expect(await count("typing_tests")).toBe(0);

    const guest = new Jar();
    const gplan = (await raw(app, "POST", "/api/v1/tests/start", { jar: guest, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/tests/${gplan.testId}/complete`, { jar: guest, body: typed(clock, asPlan(gplan) as never, 200) })).status).toBe(200);
    const guestId = (await sha256Hex(guest.get("tg_guest")!)).slice(0, 32);
    await env.DB.prepare("UPDATE owners SET last_seen_at = '2020-01-01T00:00:00.000Z' WHERE id = ?1").bind(guestId).run();
    await runCleanup(env as never, new Date(clock.ms));
    expect(await count("typing_tests")).toBe(0);
    expect(await count("owners", `id = '${guestId}'`)).toBe(0);
  });
});
