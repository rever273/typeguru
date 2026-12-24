import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { guestOwnerId } from "../src/guest.js";
import { call, makeApp, typed } from "./helpers.js";
import { DAY0 } from "./seed.js";

/**
 * These tests keep sending one fixed cookie and ignore Set-Cookie, so its guest must already exist: a cookie with no owner row is treated as
 * a retired guest and replaced (owner.ts), which a real browser follows through the new cookie.
 */
async function knownGuest(cookie: string): Promise<void> {
  await env.DB.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', ?2, ?2)").bind(await guestOwnerId(cookie), new Date(DAY0).toISOString()).run();
}

describe("adaptive training", () => {
  it("persists provisional and explicit layouts with revision protection", async () => {
    const cookie = "fc".repeat(32);
    await knownGuest(cookie);
    const app = makeApp({ ms: DAY0 });
    const initial = await call(app, "GET", "/api/v1/settings/practice", { cookie });
    const provisional = await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: initial.body.revision, values: { typingLanguage: "ru", typingLanguageAuto: true } } });
    expect(provisional.status).toBe(200);
    expect((await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} })).body.lang).toBe("ru");
    const manual = await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: provisional.body.revision, values: { typingLanguage: "es", typingLanguageAuto: false } } });
    expect(manual.status).toBe(200);
    const stale = await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: provisional.body.revision, values: { typingLanguage: "en", typingLanguageAuto: true } } });
    expect(stale.status).toBe(409);
    // a closing page: its newest values are taken whatever it knew of the revision, and only they
    const closing = await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: null, values: { typingKeysWords: 50 }, last: true } });
    expect(closing.status).toBe(200);
    expect(closing.body.values).toMatchObject({ typingLanguage: "es", typingKeysWords: 50 });
    expect((await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} })).body.lang).toBe("es");
  });
  it("keeps manual thresholds separate, validates the new floor and rejects a stale save", async () => {
    const cookie = "f".repeat(64);
    await knownGuest(cookie);
    const app = makeApp({ ms: DAY0 });
    await call(app, "PUT", "/api/v1/settings", { cookie, body: { typingKeysTargetWpm: 44 } });
    const initial = await call(app, "GET", "/api/v1/settings/practice", { cookie });
    const save = (values: unknown) => call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: initial.body.revision, values } });
    expect((await save({ trainingTargets: { ru: { typingKeysTargetWpm: 9 } } })).status).toBe(400);
    expect((await save({ typingLanguage: "ru", trainingRecommendations: false, trainingTargets: { ru: { typingKeysTargetWpm: 10 } } })).status).toBe(200);
    expect((await save({ typingKeysWords: 25 })).status).toBe(409);
    const ru = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(ru.body.targetCpm).toBe(50);
    await call(app, "PUT", "/api/v1/settings", { cookie, body: { typingSoundsEnabled: false } });
    const current = await call(app, "GET", "/api/v1/settings/practice", { cookie });
    expect(current.body.values.trainingRecommendations).toBe(false);
    expect(current.body.values.trainingTargets.ru.typingKeysTargetWpm).toBe(10);
    await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: current.body.revision, values: { typingLanguage: "en" } } });
    const en = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(en.body.targetCpm).toBe(220);
  });

  it("uses the issued threshold when another tab edits settings during the lesson", async () => {
    const cookie = "f3".repeat(32);
    await knownGuest(cookie);
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    await call(app, "PUT", "/api/v1/settings", { cookie, body: { typingKeysTargetWpm: 10 } });
    const done = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body: typed(clock, start.body, 750) });
    expect(done.status).toBe(200);
    expect(done.body.newKeys).toEqual([]);
    expect(done.body.targetCpm).toBe(200);
  });

  it("claims a slow-learner offer once and applies only the accepted change", async () => {
    const cookie = "f1".repeat(32);
    await knownGuest(cookie);
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    let lessonId = "";
    let completion = {};
    for (let i = 0; i < 3; i++) {
      const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      lessonId = start.body.lessonId;
      completion = typed(clock, start.body, 1150);
      const done = await call(app, "POST", `/api/v1/keys/${lessonId}/complete`, { cookie, body: completion, vars: { LOG_DB_META: "1" } });
      expect(done.status).toBe(200);
      if (i < 2) expect(done.body.recommendation).toBeUndefined();
      else expect(done.body.recommendation?.changes).toEqual([
        { field: "typingKeysTargetWpm", current: 40, proposed: 11 },
        { field: "typingKeysGoalWpm", current: 75, proposed: 25, options: [25, 30, 35] },
      ]);
    }
    const replay = await call(app, "POST", `/api/v1/keys/${lessonId}/complete`, { cookie, body: completion });
    expect(replay.body.recommendation).toBeUndefined();
    const path = "/api/v1/settings/recommendation";
    expect((await call(app, "POST", path, { cookie: "12".repeat(32), body: { lessonId, action: "apply", fields: ["typingKeysTargetWpm"] } })).status).toBe(409);
    expect((await call(app, "POST", path, { cookie, body: { lessonId, action: "apply", fields: ["typingKeysGoalWpm"] } })).status).toBe(409);
    expect((await call(app, "POST", path, { cookie, body: { lessonId, action: "apply", fields: ["typingKeysTargetWpm", "typingKeysGoalWpm"], goalWpm: 99 } })).status).toBe(409);
    expect((await call(app, "POST", path, { cookie, body: { lessonId, action: "apply", fields: ["typingKeysTargetWpm"] } })).status).toBe(200);
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(next.body.targetCpm).toBe(55);
    expect(next.body.goalCpm).toBe(375);
  });

  it("applies a learner's selected goal together with the linked unlock threshold", async () => {
    const cookie = "f5".repeat(32);
    await knownGuest(cookie);
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    let offerLesson = "";
    for (let i = 0; i < 3; i++) {
      const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      const done = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body: typed(clock, start.body, 1150) });
      if (done.body.recommendation) offerLesson = start.body.lessonId;
    }
    expect(offerLesson).not.toBe("");
    const applied = await call(app, "POST", "/api/v1/settings/recommendation", { cookie, body: {
      lessonId: offerLesson, action: "apply", fields: ["typingKeysTargetWpm", "typingKeysGoalWpm"], goalWpm: 35,
    } });
    expect(applied.status).toBe(200);
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(next.body.targetCpm).toBe(55);
    expect(next.body.goalCpm).toBe(175);
  });

  it("records a dismissal and keeps the manual unlock setting", async () => {
    const cookie = "f4".repeat(32);
    await knownGuest(cookie);
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    const complete = async () => {
      const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
      return call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body: typed(clock, start.body, 1150) });
    };
    await complete();
    await complete();
    const third = await complete();
    expect(third.body.recommendation).toBeDefined();
    expect((await call(app, "POST", "/api/v1/settings/recommendation", { cookie, body: { lessonId: third.body.lessonId, action: "dismiss" } })).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await complete()).body.recommendation).toBeUndefined();
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(next.body.targetCpm).toBe(200);
  });

  it("keeps a newly opened letter after raising the threshold and rebuilding the state", async () => {
    const cookie = "f2".repeat(32);
    await knownGuest(cookie);
    const clock = { ms: DAY0 };
    const app = makeApp(clock);
    const start = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    const done = await call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, { cookie, body: typed(clock, start.body, 170) });
    expect(done.body.newKeys).toHaveLength(1);
    const initial = await call(app, "GET", "/api/v1/settings/practice", { cookie });
    await call(app, "PUT", "/api/v1/settings/practice", { cookie, body: { revision: initial.body.revision, values: { trainingTargets: { en: { typingKeysTargetWpm: 150 } } } } });
    await env.DB.prepare("DELETE FROM owner_state WHERE owner_id = ?1").bind(await guestOwnerId(cookie)).run();
    const next = await call(app, "POST", "/api/v1/keys/start", { cookie, body: {} });
    expect(next.body.keys.find((key: { letter: string }) => key.letter === done.body.newKeys[0]).included).toBe(true);
  });
});
