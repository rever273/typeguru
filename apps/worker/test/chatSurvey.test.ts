import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CHAT_SURVEY_QUESTIONS } from "@typeguru/contracts";
import { guestOwnerId } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { call, count, makeApp, typed } from "./helpers.js";

const PATH = "/api/v1/chat/survey";
const START = "2026-06-01T00:00:00Z";
const DAY = 86_400_000;

it("uses each profile's own response dates and stops after three distinct questions", async () => {
  const clock = { ms: Date.parse(START) };
  const app = makeApp(clock);
  const first = await call(app, "POST", "/api/v1/keys/start", { body: {} });
  const cookie = first.cookie!;
  const complete = (start: typeof first) => call(app, "POST", `/api/v1/keys/${start.body.lessonId}/complete`, {
    cookie, body: typed(clock, start.body, 450),
  });
  expect((await complete(first)).status).toBe(200);
  await env.DB.prepare("INSERT INTO chat_survey (owner_id, question, shown_at) VALUES (?, 'start-practice', ?)")
    .bind(await guestOwnerId(cookie), clock.ms).run();
  const open = async () => (await call(app, "POST", PATH, { cookie, body: { action: "open" } })).body.question as string | null;
  const respond = (question: string, score: number | null) => call(app, "POST", PATH, { cookie, body: { action: "respond", question, score } });
  const [one, same] = await Promise.all([open(), open()]);
  expect(one).toBeTruthy();
  expect(one).not.toBe("start-practice");
  expect((await respond("start-practice", 4)).status).toBe(409);
  expect(same).toBe(one);
  expect(await count("chat_survey")).toBe(2);
  clock.ms += 10 * DAY;
  expect(await open()).toBe(one);
  expect((await respond(one!, 4)).status).toBe(200);
  clock.ms += 7 * DAY - 1;
  expect(await open()).toBeNull();
  clock.ms++;
  const two = await open();
  expect(two).toBeTruthy();
  expect(two).not.toBe(one);
  expect((await respond(CHAT_SURVEY_QUESTIONS.find((key) => key !== one && key !== two)!, 4)).status).toBe(409);
  expect((await respond(two!, null)).status).toBe(200);
  clock.ms += 14 * DAY - 1;
  expect(await open()).toBeNull();
  clock.ms++;
  const three = await open();
  expect(three).toBeTruthy();
  expect(new Set([one, two, three]).size).toBe(3);
  expect((await respond(three!, 5)).status).toBe(200);
  clock.ms += 100 * DAY;
  expect(await open()).toBeNull();
  expect(await count("chat_survey")).toBe(4);
});

it("requires verified lesson facts, saves the experience snapshot once, and gives only admins the summary", async () => {
  const clock = { ms: Date.parse(START) };
  const app = makeApp(clock);
  const open = { action: "open" };
  expect((await call(app, "POST", PATH, { body: open })).body.question).toBeNull();
  const first = await call(app, "POST", "/api/v1/keys/start", { body: {} });
  const cookie = first.cookie!;
  const post = (body: unknown) => call(app, "POST", PATH, { cookie, body });
  expect((await post(open)).body.question).toBeNull();
  expect((await post({ action: "respond", question: "next-step", score: 2 })).status).toBe(409);
  expect(await count("chat_survey")).toBe(0);

  const result = typed(clock, first.body, 450);
  expect((await call(app, "POST", `/api/v1/keys/${first.body.lessonId}/complete`, { cookie, body: result })).status).toBe(200);
  clock.ms += 2 * DAY;
  const question = (await post(open)).body.question;
  expect(question).toBeTruthy();
  const response = { action: "respond", question, score: 2 };
  expect((await post(open)).body.question).toBe(question);
  expect((await post({ ...response, lessons: 100 })).status).toBe(400);
  expect((await post(response)).status).toBe(200);
  expect((await post(response)).status).toBe(200);
  expect((await post({ ...response, score: 5 })).status).toBe(409);
  expect((await post(open)).body.question).toBeNull();
  expect((await post({ action: "comment", question, comment: "<b>Hard to find the next lesson</b>" })).status).toBe(200);
  expect(await env.DB.prepare("SELECT lessons, practice_ms, project_days FROM chat_survey").first()).toEqual({
    lessons: 1, practice_ms: result.activeMs, project_days: 2,
  });
  expect((await call(app, "GET", `${PATH}/summary`, { cookie })).status).toBe(401);
  const authClock = { ms: Date.parse("2026-03-02T12:00:00Z") };
  const admin = await signInByEmail(makeApp(authClock), authClock, "boss@example.test", new Jar());
  const id = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?').bind("boss@example.test").first<{ id: string }>())!.id;
  await env.DB.prepare("INSERT INTO user_roles (user_id, role) VALUES (?, 'moderator')").bind(id).run();
  expect((await raw(app, "GET", `${PATH}/summary`, { jar: admin })).status).toBe(403);
  await env.DB.prepare("UPDATE user_roles SET role = 'admin' WHERE user_id = ?").bind(id).run();
  const report = await raw(app, "GET", `${PATH}/summary`, { jar: admin });
  expect(report.status).toBe(200);
  expect(report.body).toEqual({
    rows: [{ question, experience: 1, score: 2, responded: 1, count: 1 }],
    comments: [{
      question, score: 2, comment: "<b>Hard to find the next lesson</b>",
      lessons: 1, practice_ms: result.activeMs, project_days: 2,
    }],
  });

  const guest = await guestOwnerId(cookie);
  await env.DB.prepare("UPDATE owners SET merged_into = ? WHERE id = ?").bind(id, guest).run();
  expect(await env.DB.prepare("SELECT owner_id FROM chat_survey").first()).toEqual({ owner_id: guest });
  await env.DB.prepare("UPDATE owners SET merged_into = NULL WHERE id = ?").bind(guest).run();
  expect(await env.DB.prepare("SELECT owner_id FROM chat_survey").first()).toEqual({ owner_id: guest });
  await env.DB.prepare("INSERT INTO chat_survey (owner_id, question, shown_at) VALUES (?, ?, ?)").bind(id, question, clock.ms).run();
  await env.DB.prepare("UPDATE owners SET merged_into = ?, merged_at = ? WHERE id = ?").bind(id, new Date(clock.ms).toISOString(), guest).run();
  expect(await count("chat_survey")).toBe(1);
  expect(await env.DB.prepare("SELECT owner_id, score FROM chat_survey").first()).toEqual({ owner_id: id, score: 2 });
  expect((await post(open)).body.question).toBeNull();
  // An owner without lesson dependencies can be erased directly in this fixture.
  await env.DB.prepare("DELETE FROM owners WHERE id = ?").bind(id).run();
  expect(await count("chat_survey")).toBe(0);
});
