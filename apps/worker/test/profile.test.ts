import { env } from "cloudflare:workers";
import type { TypingKeysStartResponse } from "@typeguru/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { mailSink } from "../src/mail.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type App, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });

beforeEach(() => mailSink.clear());

/** one finished lesson of a browser (guest or account) */
async function lesson(app: App, clock: Clock, jar: Jar) {
  const plan = (await raw<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
  const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 250) });
  expect(done.status).toBe(200);
  return { plan, done };
}

describe("display name", () => {
  it("an account sets a valid name; it is cleaned and shown back; a guest cannot", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "a@example.test");
    const r = await raw(app, "PUT", "/api/v1/profile", { jar, body: { name: "  Ada   Lovelace " } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ name: "Ada Lovelace" });
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user.name).toBe("Ada Lovelace");
    expect((await raw(app, "PUT", "/api/v1/profile", { body: { name: "Ada Lovelace" } })).status).toBe(401);
  });

  it("refuses invisible characters, markup, reserved words and bad lengths with 422, and keeps the old name", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "a@example.test");
    const before = (await raw(app, "GET", "/api/v1/me", { jar })).body.user.name;
    for (const bad of ["Ad​a", "<script>alert(1)</script>", "admin", "TypeGuru", "A", "x".repeat(25), "Ad\u0000a"]) {
      const r = await raw(app, "PUT", "/api/v1/profile", { jar, body: { name: bad } });
      expect(r.status, JSON.stringify(bad)).toBe(422);
      expect(r.body.error.code).toBe("NAME_INVALID");
    }
    expect((await raw(app, "GET", "/api/v1/me", { jar })).body.user.name).toBe(before);
    // not unique: two accounts may share a name
    const other = await signInByEmail(app, clock, "b@example.test");
    expect((await raw(app, "PUT", "/api/v1/profile", { jar, body: { name: "Same Name" } })).status).toBe(200);
    expect((await raw(app, "PUT", "/api/v1/profile", { jar: other, body: { name: "Same Name" } })).status).toBe(200);
    // the library's own update route cannot be used to skip the rules
    expect((await raw(app, "POST", "/api/auth/update-user", { jar, body: { name: "admin" } })).status).toBe(404);
  });

  it("a name from the sign-in request or from Google never becomes the display name", async () => {
    const clock = start();
    const app = makeApp(clock);
    clock.ms += 61_000;
    await raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "a@example.test", type: "sign-in" } });
    const code = /\b(\d{6})\b/.exec(mailSink.to("a@example.test")[0]!.text)![1];
    const jar = new Jar();
    await raw(app, "POST", "/api/auth/sign-in/email-otp", { jar, body: { email: "a@example.test", otp: code, name: "<img src=x>", image: "https://example.test/x.png" } });
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    expect(me.body.user.name).toMatch(/^Typist-/);
    expect((await env.DB.prepare('SELECT image FROM "user"').first<{ image: string | null }>())!.image).toBeNull();
  });
});

describe("sign-in reminders", () => {
  it("a guest gets one reminder after the 5th and one after the 10th completed lesson, never again", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const reminded: Array<number | undefined> = [];
    let fifth: Awaited<ReturnType<typeof lesson>> | undefined;
    for (let i = 1; i <= 12; i++) {
      // an interrupted lesson in between counts for nothing
      if (i === 5) {
        const p = (await raw<TypingKeysStartResponse>(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
        expect((await raw(app, "POST", `/api/v1/keys/${p.lessonId}/abort`, { jar, body: {} })).status).toBe(200);
      }
      const l = await lesson(app, clock, jar);
      reminded.push(l.done.body.remind);
      if (i === 5) fifth = l;
    }
    expect(reminded).toEqual([undefined, undefined, undefined, undefined, 5, undefined, undefined, undefined, undefined, 10, undefined, undefined]);
    // the same request again (a retry after a lost answer) returns the report without a second reminder
    const replay = await raw(app, "POST", `/api/v1/keys/${fifth!.plan.lessonId}/complete`, { jar, body: typed(clock, fifth!.plan, 250) });
    expect([200, 409]).toContain(replay.status);
    if (replay.status === 200) expect(replay.body.remind).toBeUndefined();
    // stored once per owner, as a bit set
    const owner = await env.DB.prepare("SELECT reminders_shown FROM owners WHERE kind = 'guest'").first<{ reminders_shown: number }>();
    expect(owner!.reminders_shown).toBe(3);
  });

  it("a replay of the very lesson that carried the reminder does not carry it again", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    let last!: Awaited<ReturnType<typeof lesson>>;
    for (let i = 1; i <= 5; i++) last = await lesson(app, clock, jar);
    expect(last.done.body.remind).toBe(5);
    const again = await raw(app, "POST", `/api/v1/keys/${last.plan.lessonId}/complete`, { jar, body: typed(clock, last.plan, 250) });
    expect(again.status).toBe(200);
    expect(again.body.remind).toBeUndefined();
    expect(again.body.lessonId).toBe(last.plan.lessonId);
  });

  it("an account never gets a reminder", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "a@example.test");
    for (let i = 1; i <= 11; i++) expect((await lesson(app, clock, jar)).done.body.remind).toBeUndefined();
    expect((await env.DB.prepare("SELECT reminders_shown FROM owners WHERE kind = 'user'").first<{ reminders_shown: number }>())!.reminders_shown).toBe(0);
  });
});

describe("account deletion", () => {
  /** extra raw rows for an owner: lessons with XP and daily rows, enough to need several delete chunks */
  async function seedOwner(owner: string, n: number): Promise<void> {
    const at = "2026-02-01T10:00:00.000Z";
    await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', ?2, ?2) ON CONFLICT(id) DO NOTHING").bind(owner, at).run();
    const statements: D1PreparedStatement[] = [];
    for (let i = 0; i < n; i++) {
      const id = `${owner.slice(0, 6)}-l${i}`;
      statements.push(
        env.DB.prepare(
          "INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, active_ms, chars_typed, errors, facts_version, facts_json) VALUES (?1, ?2, 'completed', 'keys-guided-v4', 200, '{\"open\":[\"e\"],\"focused\":\"e\"}', '[]', ?3, ?3, 1000, 10, 0, 1, '[[\"e\",5,0,200]]')",
        ).bind(id, owner, at),
        env.DB.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) VALUES (?1, ?2, ?3, 1, 'typing-keys-xp-v1', ?4)").bind(`x-${id}`, owner, id, at),
        env.DB.prepare("INSERT INTO owner_daily(owner_id, day, lessons) VALUES (?1, ?2, 1)").bind(owner, `2026-01-${String(1 + (i % 28)).padStart(2, "0")}-${i}`),
      );
    }
    await env.DB.batch(statements);
  }
  const ownerRows = async (owner: string) =>
    (await Promise.all(["owners", "owner_settings", "owner_state", "owner_daily", "key_lessons", "xp_events"].map((t) => count(t, `${t === "owners" ? "id" : "owner_id"} = '${owner}'`)))).reduce((a, b) => a + b, 0);

  it("needs the word DELETE and a session; it removes all of that owner's data and nobody else's", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "a@example.test");
    const b = await signInByEmail(app, clock, "b@example.test");
    const guest = new Jar();
    await raw(app, "PUT", "/api/v1/settings", { jar: a, body: { typingKeysTargetWpm: 50 } });
    await lesson(app, clock, a);
    await lesson(app, clock, a);
    await lesson(app, clock, b);
    await lesson(app, clock, guest);
    const ids = (await env.DB.prepare('SELECT id, email FROM "user"').all<{ id: string; email: string }>()).results;
    const idA = ids.find((u) => u.email === "a@example.test")!.id;
    const idB = ids.find((u) => u.email === "b@example.test")!.id;
    const guestId = (await env.DB.prepare("SELECT id FROM owners WHERE kind = 'guest'").first<{ id: string }>())!.id;
    await seedOwner(idA, 7);
    const bBefore = await ownerRows(idB);
    const gBefore = await ownerRows(guestId);

    expect((await raw(app, "POST", "/api/v1/account/delete", { body: { confirm: "DELETE" } })).status).toBe(401);
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: { confirm: "delete" } })).status).toBe(400);
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: {} })).status).toBe(400);
    expect(await ownerRows(idA)).toBeGreaterThan(0);

    // someone else's id in the body is not a thing
    const r = await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: { confirm: "DELETE" } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ done: true });
    expect(await ownerRows(idA)).toBe(0);
    expect(await count("session", `userId = '${idA}'`)).toBe(0);
    expect(await count("account", `userId = '${idA}'`)).toBe(0);
    expect(await count('"user"', `id = '${idA}'`)).toBe(0);
    expect(await count("verification", "identifier LIKE '%a@example.test'")).toBe(0);
    // the browser forgot the session; the old cookie is dead
    expect(a.has("tg.session_token")).toBe(false);
    // the others are untouched
    expect(await ownerRows(idB)).toBe(bBefore);
    expect(await ownerRows(guestId)).toBe(gBefore);
    expect(await count('"user"')).toBe(1);
    expect((await raw(app, "GET", "/api/v1/me", { jar: b })).body.guest).toBe(false);
    // the same address can sign up again, with nothing from before
    const again = await signInByEmail(app, clock, "a@example.test");
    expect((await raw(app, "GET", "/api/v1/me", { jar: again })).body.xp.total).toBe(0);
  });

  it("is resumable and idempotent: a small budget needs several requests, a repeat after the end is harmless", async () => {
    const clock = start();
    const app = makeApp(clock, { deletion: { chunk: 3, rounds: 2 } });
    const a = await signInByEmail(app, clock, "a@example.test");
    const idA = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    await seedOwner(idA, 10);
    let calls = 0;
    let done = false;
    while (!done && calls < 20) {
      const r = await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: { confirm: "DELETE" } });
      expect(r.status).toBe(200);
      done = r.body.done;
      calls++;
      // while it is unfinished the person is still signed in and can continue
      if (!done) expect((await raw(app, "GET", "/api/v1/me", { jar: a })).body.guest).toBe(false);
    }
    expect(done).toBe(true);
    expect(calls).toBeGreaterThan(2);
    expect(await ownerRows(idA)).toBe(0);
    expect(await count('"user"')).toBe(0);
    // the session is gone, so a repeat is simply "not signed in"
    expect((await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: { confirm: "DELETE" } })).status).toBe(401);
  });

  it("a deleting owner is the only one whose finished lessons and XP can be removed; the append-only guards hold otherwise", async () => {
    const owner = "o".repeat(64);
    await seedOwner(owner, 2);
    const del = (sql: string) => env.DB.prepare(sql).bind(owner).run();
    await expect(del("DELETE FROM xp_events WHERE owner_id = ?1")).rejects.toThrow(/append-only/);
    await expect(del("DELETE FROM key_lessons WHERE owner_id = ?1")).rejects.toThrow(/never deleted/);
    await expect(env.DB.prepare("UPDATE xp_events SET amount = 9 WHERE owner_id = ?1").bind(owner).run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("UPDATE key_lessons SET errors = 9 WHERE owner_id = ?1").bind(owner).run()).rejects.toThrow(/never changes/);
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-03-02T00:00:00.000Z' WHERE id = ?1").bind(owner).run();
    // another owner is still protected while this one is being deleted
    const other = "p".repeat(64);
    await seedOwner(other, 1);
    await expect(del(`DELETE FROM xp_events WHERE owner_id = '${other}' AND ?1 = ?1`)).rejects.toThrow(/append-only/);
    await del("DELETE FROM xp_events WHERE owner_id = ?1");
    await del("DELETE FROM key_lessons WHERE owner_id = ?1");
    expect(await count("key_lessons", `owner_id = '${owner}'`)).toBe(0);
    // even while deleting, a finished lesson cannot be edited
    expect(await count("key_lessons", `owner_id = '${other}'`)).toBe(1);
  });
});
