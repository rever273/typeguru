import { env } from "cloudflare:workers";
import { StatsSchema, PracticeBoardSchema, TypingKeysStartResponseSchema, TYPING_PROFILES, type TypingKeysStartResponse, type TypingLanguage } from "@typeguru/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { call, count, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
// the data-centre cache outlives a reset of the database, so these boards are read live
const live = { topCache: { get: async () => null, put: async () => undefined } };
beforeEach(resetDb);

const userIdOf = async (email: string) => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;

/** one lesson typed cleanly in the layout the settings say */
async function lesson(app: App, clock: Clock, jar: Jar, layout: TypingLanguage) {
  expect((await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingLanguage: layout } })).status).toBe(200);
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body as TypingKeysStartResponse;
  TypingKeysStartResponseSchema.parse(plan);
  clock.ms += 60_000;
  const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 250) });
  expect(done.status).toBe(200);
  return { plan, result: done.body };
}

describe("Russian typing", () => {
  it("makes a lesson of Russian letters with its own keys and figures, and pays into the one XP total", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const en = await lesson(app, clock, jar, "en");
    const ru = await lesson(app, clock, jar, "ru");
    expect(ru.plan.lang).toBe("ru");
    expect(ru.plan.lessonNumber).toBe(1);
    expect(ru.plan.keys).toHaveLength(32);
    expect(ru.plan.tokens.map((t) => t.text).join(" ")).toMatch(/^[а-я ]+$/);
    expect(ru.result.keys).toHaveLength(32);
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.xp.total).toBe(en.result.xpAwarded + ru.result.xpAwarded);

    // the statistics: English by default, Russian when asked, each with its own lesson only
    const byDefault = (await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar })).body;
    StatsSchema.parse(byDefault);
    expect(byDefault).toMatchObject({ language: "en", languages: ["en", "ru"], summary: { completed: 1 } });
    expect(byDefault.summary.keyBuilder.keys).toHaveLength(26);
    const russian = (await raw(app, "GET", "/api/v1/stats?timezone=UTC&lang=ru", { jar })).body;
    expect(russian).toMatchObject({ language: "ru", summary: { completed: 1 } });
    expect(russian.summary.keyBuilder.keys).toHaveLength(32);
    expect(await count("owner_state")).toBe(2);
    expect(await count("owner_daily")).toBe(2);
  });

  it("shows the Russian figures by default to someone who practises only Russian", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await lesson(app, clock, jar, "ru");
    expect((await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar })).body).toMatchObject({ language: "ru", languages: ["ru"] });
  });

  it("refuses Latin key facts for a Russian lesson", async () => {
    const clock = start();
    const app = makeApp(clock);
    const saved = await call(app, "PUT", "/api/v1/settings", { body: { typingLanguage: "ru" } });
    const plan = (await call<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { cookie: saved.cookie, body: {} })).body;
    const body = typed(clock, plan, 250);
    const bad = { ...body, keys: [...body.keys, { letter: "e", hits: 1, misses: 0, meanMs: 200 }] };
    expect((await call(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { cookie: saved.cookie, body: bad })).status).toBe(400);
    expect((await call(app, "PUT", "/api/v1/settings", { cookie: saved.cookie, body: { typingLanguage: "xx" } })).status).toBe(400);
  });

  it("gives an account that was merged with one layout only its Level row", async () => {
    const clock = start();
    const app = makeApp(clock, live);
    const jar = new Jar();
    const en = await lesson(app, clock, jar, "en");
    await signInByEmail(app, clock, "bo@example.test", jar);
    for (let i = 0; i < 6; i++) await raw(app, "GET", "/api/v1/me", { jar });
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4 WHERE lessons < 4").run();
    expect((await raw(app, "GET", "/api/v1/top/practice")).body.rows).toMatchObject([{ langs: ["en"], xp: en.result.xpAwarded }]);
  });

  it("keeps both layouts through a guest merge, ranks an account once on Level with its layouts, and deletes everything", async () => {
    const clock = start();
    const app = makeApp(clock, live);
    const jar = new Jar();
    const en = await lesson(app, clock, jar, "en");
    const ru = await lesson(app, clock, jar, "ru");
    await signInByEmail(app, clock, "ada@example.test", jar);
    // the merge moves the lessons and rebuilds both states over the next requests
    for (let i = 0; i < 6; i++) await raw(app, "GET", "/api/v1/me", { jar });
    const u = await userIdOf("ada@example.test");
    expect((await env.DB.prepare("SELECT status FROM merges WHERE user_id = ?1").bind(u).first())).toEqual({ status: "done" });
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.xp.total).toBe(en.result.xpAwarded + ru.result.xpAwarded);
    for (const lang of ["en", "ru"]) expect((await raw(app, "GET", `/api/v1/stats?timezone=UTC&lang=${lang}`, { jar })).body.summary.completed).toBe(1);
    await env.DB.prepare("UPDATE leaderboard_practice SET lessons = 4 WHERE lessons < 4").run();
    const level = (await raw(app, "GET", "/api/v1/top/practice")).body;
    PracticeBoardSchema.parse(level);
    expect(level.rows).toHaveLength(1);
    expect(level.rows[0]).toMatchObject({ langs: ["en", "ru"], xp: en.result.xpAwarded + ru.result.xpAwarded });
    expect(await count("leaderboard_lang", `user_id = '${u}'`)).toBe(2);
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } })).body.done).toBe(true);
    for (const table of ["key_lessons", "owner_state", "owner_daily", "leaderboard", "leaderboard_lang"]) expect(await count(table), table).toBe(0);
  });
});

describe("letters outside a-z", () => {
  const WORDS: Array<[TypingLanguage, string, string]> = [["es", "ñ", "mañana"], ["de", "ß", "größe"], ["fr", "è", "mère"], ["pt", "ç", "cabeça"]];

  it.each(WORDS)("%s: %s keeps its figures through a rebuild of the state from the stored lessons and through a guest merge", async (lang, letter, word) => {
    const clock = start();
    const app = makeApp(clock, live);
    const jar = new Jar();
    expect((await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingLanguage: lang } })).status).toBe(200);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body as TypingKeysStartResponse;
    expect(plan.keys).toHaveLength(TYPING_PROFILES[lang].alphabet.length);
    // a text with the letter in it, as if it had been issued
    const tokens = Array.from({ length: 12 }, () => ({ text: word, kind: "word" as const }));
    await env.DB.prepare("DROP TRIGGER key_lessons_identity").run();
    await env.DB.prepare("UPDATE key_lessons SET text_json = ?2 WHERE id = ?1").bind(plan.lessonId, JSON.stringify(tokens)).run();
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, { ...plan, tokens }, 250) })).status).toBe(200);
    const figures = async () => {
      const stats = (await raw(app, "GET", `/api/v1/stats?timezone=UTC&lang=${lang}`, { jar })).body;
      expect(stats.rebuilding).toBe(false);
      return stats.keyboard.keys.find((key: { letter: string }) => key.letter === letter);
    };
    const before = await figures();
    expect(before.cpm).toBeGreaterThan(0);
    // the version of the rebuild that lost ñ: a Spanish state of it is made again; the other languages never had one
    await env.DB.prepare("UPDATE owner_state SET rules_version = ?1, state_json = replace(state_json, ?2, '')").bind(lang === "es" ? "typeguru-keys-v11/top-v2" : "older", letter).run();
    expect(await figures()).toEqual(before);
    await signInByEmail(app, clock, `${lang}@example.test`, jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    expect(await figures()).toEqual(before);
  });

  it("shows English first to somebody who practises it, whatever the other language is called", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    await lesson(app, clock, jar, "de");
    await lesson(app, clock, jar, "en");
    expect((await raw(app, "GET", "/api/v1/stats?timezone=UTC", { jar })).body).toMatchObject({ language: "en", languages: ["en", "de"] });
  });
});

describe("Spanish typing", () => {
  it("keeps Spanish progress separate and follows the issued layout even after switching settings", async () => {
    const clock = start();
    const app = makeApp(clock, live);
    const jar = new Jar();
    const en = await lesson(app, clock, jar, "en");
    const ru = await lesson(app, clock, jar, "ru");
    const es = await lesson(app, clock, jar, "es");
    expect(es.plan).toMatchObject({ lang: "es", lessonNumber: 1 });
    expect(es.plan.keys).toHaveLength(27);
    expect(es.plan.keys.some((key) => key.letter === "ñ")).toBe(true);
    const me = (await raw(app, "GET", "/api/v1/me", { jar })).body;
    expect(me.xp.total).toBe(en.result.xpAwarded + ru.result.xpAwarded + es.result.xpAwarded);
    const stats = (await raw(app, "GET", "/api/v1/stats?lang=es&timezone=UTC", { jar })).body;
    expect(stats).toMatchObject({ language: "es", summary: { completed: 1 } });
    expect(stats.languages).toEqual(expect.arrayContaining(["en", "ru", "es"]));

    const test = await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} });
    expect(test.status).toBe(201);
    expect(test.body.lang).toBe("es");
    const testPlan = { ...es.plan, tokens: test.body.tokens };
    await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingLanguage: "en" } });
    const completed = await raw(app, "POST", `/api/v1/tests/${test.body.testId}/complete`, { jar, body: typed(clock, testPlan, 225) });
    expect(completed.status).toBe(200);
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.xp.total).toBe(me.xp.total);

    await signInByEmail(app, clock, "spanish@example.test", jar);
    for (let i = 0; i < 6; i++) await raw(app, "GET", "/api/v1/me", { jar });
    const board = await raw(app, "GET", "/api/v1/top/test?lang=es", { jar });
    expect(board.body.rows).toHaveLength(1);
    expect(board.body.rows[0].langs).toEqual(["es"]);
    expect((await raw(app, "GET", "/api/v1/top/test?lang=en", { jar })).body.rows).toEqual([]);
    const merged = (await raw(app, "GET", "/api/v1/stats?lang=es&timezone=UTC", { jar })).body;
    expect(merged).toMatchObject({ language: "es", summary: { completed: 1 } });
  });
});
