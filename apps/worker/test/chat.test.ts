import { env } from "cloudflare:workers";
import { runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CHAT_CLOSE, CHAT_MAX_CHARS, type ChatServerEvent } from "@typeguru/contracts";
import { signIdentity } from "../src/chat.js";
import { makeApp, typed, type Clock } from "./helpers.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { JPEG } from "./avatarFixture.js";
import { asRole, ident, inRoom, open, resetRoom, roomStub, Tab } from "./chatHelpers.js";

type Msg = Extract<ChatServerEvent, { t: "msg" }>;
const tabs: Tab[] = [];
const track = async (identity = ident("aaa")): Promise<Tab> => {
  const t = await open(identity);
  tabs.push(t);
  return t;
};
beforeEach(resetRoom);
afterEach(() => {
  for (const t of tabs.splice(0)) {
    try {
      t.ws.close(1000, "done");
    } catch {
      // closed
    }
  }
});

const code = (e: ChatServerEvent) => (e.t === "error" ? e.code : e.t);
const count = (table: string) => inRoom((_r, sql) => Number(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n));
const later = (ms: number) => inRoom((room) => { const base = Date.now(); room.now = () => base + ms; });

describe("sending", () => {
  it("a guest reads but cannot write", async () => {
    const guest = await track(ident(null));
    expect((await guest.next("hello")).you.canSend).toBe(false);
    expect(code(await guest.ask({ t: "send", text: "hi" }))).toBe("NOT_ALLOWED");
  });

  it("a signed-in person can write and everybody receives it", async () => {
    const a = await track(ident("aaa"));
    const g = await track(ident(null));
    const reply = await a.ask({ t: "send", text: "  Hello  " });
    expect(reply).toMatchObject({ t: "msg", m: { seed: "aaa", name: "Name-aaa", level: 3, text: "Hello" } });
    expect((await g.next("msg")).m.text).toBe("Hello");
  });

  it("an identity that is not verified cannot write", async () => {
    const a = await track(ident("aaa", { canSend: false }));
    expect(code(await a.ask({ t: "send", text: "hi" }))).toBe("NOT_ALLOWED");
  });

  it("refuses an expired permission and closes the socket", async () => {
    const a = await track(ident("aaa", { exp: Date.now() + 400 }));
    expect((await a.ask({ t: "send", text: "in time" })).t).toBe("msg");
    await new Promise((r) => setTimeout(r, 500));
    expect(code(await a.ask({ t: "send", text: "too late" }))).toBe("SESSION_EXPIRED");
    expect((await a.closedWith()).code).toBe(CHAT_CLOSE.reauth);
    expect(await count("messages")).toBe(1);
  });

  it("refuses an identity that is forged, unsigned or old", async () => {
    const stub = roomStub();
    const up = { Upgrade: "websocket" };
    expect((await stub.fetch("https://chat.internal/ws", { headers: up })).status).toBe(403);
    expect((await stub.fetch("https://chat.internal/ws", { headers: { ...up, "X-Chat-Identity": "e30.deadbeef" } })).status).toBe(403);
    const secret = (env as unknown as { BETTER_AUTH_SECRET: string }).BETTER_AUTH_SECRET;
    const old = await signIdentity(secret, ident("aaa", { iat: Date.now() - 120_000 }));
    expect((await stub.fetch("https://chat.internal/ws", { headers: { ...up, "X-Chat-Identity": old } })).status).toBe(403);
    const other = await signIdentity("another-secret-another-secret-another-secret", ident("aaa"));
    expect((await stub.fetch("https://chat.internal/ws", { headers: { ...up, "X-Chat-Identity": other } })).status).toBe(403);
  });

  it("validates the text: plain text, NFC, 1..300 characters, no control characters", async () => {
    const a = await track();
    for (const bad of ["", "   ", "x".repeat(CHAT_MAX_CHARS + 1), "a\u0000b", "a\nb", "a\tb", "a‮b"]) expect(code(await a.ask({ t: "send", text: bad }))).toBe("INVALID_TEXT");
    expect(code(await a.ask({ t: "send", text: "é".repeat(CHAT_MAX_CHARS) }))).toBe("msg");
    // NFC: "e" + a combining accent is stored as one character
    expect(await a.ask({ t: "send", text: "café" })).toMatchObject({ t: "msg", m: { text: "café" } });
    expect(code(await a.ask("not json"))).toBe("BAD_MESSAGE");
    expect(code(await a.ask({ t: "send", text: 5 }))).toBe("BAD_MESSAGE");
    expect(code(await a.ask({ t: "send", text: "x", extra: 1 }))).toBe("BAD_MESSAGE");
  });

  it("keeps markup as text: it is stored and returned unchanged, never interpreted", async () => {
    await inRoom((room) => { room.limits.rateMessages = 100; });
    const a = await track();
    const xss = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "\"><svg/onload=alert(1)>", "[click](javascript:alert(1)) https://example.test"];
    for (const text of xss) expect(await a.ask({ t: "send", text })).toMatchObject({ t: "msg", m: { text } });
    const res = await roomStub().fetch("https://chat.internal/history");
    expect(((await res.json()) as { messages: Array<{ text: string }> }).messages.map((m) => m.text)).toEqual(xss);
  });
});

describe("limits", () => {
  it("5 messages per 30 s, then a 60 s cooldown that is announced", async () => {
    const a = await track();
    for (let i = 0; i < 5; i++) expect((await a.ask({ t: "send", text: `m${i}` })).t).toBe("msg");
    expect(await a.ask({ t: "send", text: "m5" })).toMatchObject({ t: "error", code: "RATE_LIMITED", retryAfterSec: 60 });
    expect(await a.ask({ t: "send", text: "m6" })).toMatchObject({ t: "error", code: "COOLDOWN" });
    // somebody else is not affected
    const b = await track(ident("bbb"));
    expect((await b.ask({ t: "send", text: "hello" })).t).toBe("msg");
    // after the cooldown (and the window) the person can write again
    await later(61_000);
    expect((await a.ask({ t: "send", text: "back" })).t).toBe("msg");
  });

  it("refuses the same text again within 60 s, not a different one", async () => {
    const a = await track();
    expect((await a.ask({ t: "send", text: "same" })).t).toBe("msg");
    expect(code(await a.ask({ t: "send", text: "same" }))).toBe("DUPLICATE");
    expect((await a.ask({ t: "send", text: "other" })).t).toBe("msg");
    await later(61_000);
    expect((await a.ask({ t: "send", text: "same" })).t).toBe("msg");
  });

  it("at most 3 sockets per person: the oldest is closed", async () => {
    const first = await track();
    await track();
    await track();
    expect(first.closed).toBeNull();
    const fourth = await track();
    expect((await first.closedWith()).code).toBe(CHAT_CLOSE.replaced);
    expect(fourth.closed).toBeNull();
  });

  it("in a full room a person with 3 sockets can still replace the oldest", async () => {
    await inRoom((room) => { room.limits.maxSockets = 3; });
    const first = await track(ident("aaa"));
    await track(ident("aaa"));
    await track(ident("aaa"));
    const fourth = await track(ident("aaa"));
    expect((await first.closedWith()).code).toBe(CHAT_CLOSE.replaced);
    expect((await fourth.next("hello")).you.seed).toBe("aaa");
    expect(fourth.closed).toBeNull();
    // somebody new is still refused
    const late = await track(ident("bbb"));
    expect(await late.next("error")).toMatchObject({ code: "CHAT_FULL" });
  });

  it("a full room tells the newcomer and closes; a moderator still gets in", async () => {
    await inRoom((room) => { room.limits.maxSockets = 2; });
    await track(ident("aaa"));
    await track(ident("bbb"));
    const late = await track(ident("ccc"));
    expect(await late.next("error")).toMatchObject({ code: "CHAT_FULL" });
    expect((await late.closedWith()).code).toBe(CHAT_CLOSE.full);
    const mod = await track(asRole("mmm", "moderator"));
    expect(mod.closed).toBeNull();
    // reading over HTTP still works
    expect((await roomStub().fetch("https://chat.internal/history")).status).toBe(200);
  });
});

describe("history", () => {
  it("sends the last 50 on connect and pages older ones by id", async () => {
    await inRoom((_r, sql) => {
      for (let i = 1; i <= 120; i++) sql.exec("INSERT INTO messages(user_seed, name, level, text, created_at) VALUES ('s', 'N', 1, ?1, ?2)", `t${i}`, Date.now() - (121 - i) * 1000);
    });
    const a = await track();
    const hello = await a.next("hello");
    expect(hello.messages.length).toBe(50);
    expect(hello.messages[0]!.text).toBe("t71");
    expect(hello.messages[49]!.text).toBe("t120");
    expect(hello.more).toBe(true);
    const page = (await (await roomStub().fetch(`https://chat.internal/history?before=${hello.messages[0]!.id}`)).json()) as { messages: Array<{ id: number; text: string }>; more: boolean };
    expect(page.messages.length).toBe(50);
    expect(page.messages[49]!.text).toBe("t70");
    expect(page.more).toBe(true);
    const last = (await (await roomStub().fetch(`https://chat.internal/history?before=${page.messages[0]!.id}`)).json()) as { messages: unknown[]; more: boolean };
    expect(last.messages.length).toBe(20);
    expect(last.more).toBe(false);
  });

  it("removes messages older than 30 days and the oldest beyond the row cap; reports of removed messages go too", async () => {
    const day = 86_400_000;
    await inRoom((room, sql) => {
      room.limits.maxRows = 3;
      const ins = (text: string, age: number) => Number(sql.exec("INSERT INTO messages(user_seed, name, level, text, created_at) VALUES ('s', 'N', 1, ?1, ?2) RETURNING id", text, Date.now() - age).one().id);
      const oldId = ins("ancient", 31 * day);
      sql.exec("INSERT INTO reports(message_id, reporter_seed, created_at) VALUES (?1, 'r', ?2)", oldId, Date.now());
      for (let i = 1; i <= 5; i++) ins(`new${i}`, (6 - i) * 1000);
    });
    await runDurableObjectAlarm(roomStub());
    const texts = await inRoom((_r, sql) => sql.exec("SELECT text FROM messages ORDER BY id").toArray().map((r) => r.text));
    expect(texts).toEqual(["new3", "new4", "new5"]);
    expect(await count("reports")).toBe(0);
  });

  it("a new connection brings back the hourly alarm that an empty room had put far ahead", async () => {
    const a = await track();
    await a.ask({ t: "send", text: "kept" });
    a.ws.close(1000, "done");
    await new Promise((r) => setTimeout(r, 50));
    await runDurableObjectAlarm(roomStub());
    // nobody here: the next clean-up waits for the oldest message to age out
    expect(await inRoom((room) => room["ctx"].storage.getAlarm())).toBeGreaterThan(Date.now() + 86_400_000);
    await track();
    expect(await inRoom((room) => room["ctx"].storage.getAlarm())).toBeLessThanOrEqual(Date.now() + 3_600_000);
  });

  it("an empty room schedules no alarm after the clean-up", async () => {
    await runDurableObjectAlarm(roomStub());
    expect(await inRoom((room) => room["ctx"].storage.getAlarm())).toBeNull();
  });
});

describe("reports and moderation", () => {
  it("a report is stored once per person and message", async () => {
    const a = await track(ident("aaa"));
    const b = await track(ident("bbb"));
    const id = ((await a.ask({ t: "send", text: "rude" })) as Msg).m.id;
    expect((await b.ask({ t: "report", id })).t).toBe("reported");
    expect((await b.ask({ t: "report", id })).t).toBe("reported");
    expect(await count("reports")).toBe(1);
    // not your own message, not a missing one, not as a guest
    expect(code(await a.ask({ t: "report", id }))).toBe("NOT_FOUND");
    expect(code(await b.ask({ t: "report", id: 99999 }))).toBe("NOT_FOUND");
    const g = await track(ident(null));
    expect(code(await g.ask({ t: "report", id }))).toBe("NOT_ALLOWED");
  });

  it("moderation needs the role in the signed identity", async () => {
    const a = await track(ident("aaa"));
    const m = (await a.ask({ t: "send", text: "x" })) as Msg;
    for (const ev of [{ t: "delete", id: m.m.id }, { t: "mute", seed: "aaa", minutes: 10 }, { t: "ban", seed: "aaa" }, { t: "unban", seed: "aaa" }, { t: "reports" }, { t: "dismiss", id: m.m.id }]) expect(code(await a.ask(ev))).toBe("FORBIDDEN");
    // a client cannot claim a role by sending one
    expect(code(await a.ask({ t: "send", text: "y", role: "admin" }))).toBe("BAD_MESSAGE");
    expect(await count("mod_log")).toBe(0);
  });

  it("a moderator deletes (soft, broadcast), lists reports, mutes and bans; everything is logged", async () => {
    const a = await track(ident("aaa", { exp: Date.now() + 3_600_000 }));
    const b = await track(ident("bbb"));
    const mod = await track(asRole("mmm", "moderator"));
    const m1 = (await a.ask({ t: "send", text: "bad one" })) as Msg;
    const m2 = (await a.ask({ t: "send", text: "ok one" })) as Msg;
    await b.ask({ t: "report", id: m1.m.id });
    const list = (await mod.ask({ t: "reports" })) as Extract<ChatServerEvent, { t: "reports" }>;
    expect(list.items).toEqual([expect.objectContaining({ id: m1.m.id, seed: "aaa", text: "bad one", reports: 1 })]);

    const from = b.events.length;
    const sent = mod.events.length;
    mod.say({ t: "delete", id: m1.m.id });
    await mod.next("ok", sent);
    expect(await b.until((e): e is Extract<ChatServerEvent, { t: "del" }> => e.t === "del", from)).toMatchObject({ id: m1.m.id });
    const hist = (await (await roomStub().fetch("https://chat.internal/history")).json()) as { messages: Array<{ id: number }> };
    expect(hist.messages.map((x) => x.id)).toEqual([m2.m.id]);
    // soft: the row stays, marked
    expect(await inRoom((_r, sql) => sql.exec("SELECT deleted_at FROM messages WHERE id = ?1", m1.m.id).one().deleted_at)).not.toBeNull();
    expect(((await mod.ask({ t: "reports" })) as Extract<ChatServerEvent, { t: "reports" }>).items).toEqual([]);

    // mute 10 minutes: told, refused, lifted after the time
    expect((await mod.ask({ t: "mute", seed: "aaa", minutes: 10 })).t).toBe("ok");
    expect(await a.next("sanction")).toMatchObject({ sanction: { kind: "mute" } });
    expect(code(await a.ask({ t: "send", text: "still here" }))).toBe("MUTED");
    await later(11 * 60_000);
    expect(await a.ask({ t: "send", text: "after the mute" })).toMatchObject({ t: "msg" });
    await inRoom((room) => { room.now = () => Date.now(); });

    // ban: refused, and read-only on the next connection too; unban lifts it
    expect((await mod.ask({ t: "ban", seed: "aaa" })).t).toBe("ok");
    expect(code(await a.ask({ t: "send", text: "banned" }))).toBe("BANNED");
    const again = await track(ident("aaa"));
    expect((await again.next("hello")).you).toMatchObject({ canSend: true, sanction: { kind: "ban", until: null } });
    expect((await mod.ask({ t: "unban", seed: "aaa" })).t).toBe("ok");
    expect(await a.ask({ t: "send", text: "forgiven" })).toMatchObject({ t: "msg" });

    // the log has actions and seeds only
    const log = await inRoom((_r, sql) => sql.exec("SELECT * FROM mod_log ORDER BY id").toArray());
    expect(log.map((r) => r.action)).toEqual(["delete", "mute 10m", "ban", "unban"]);
    expect(Object.keys(log[0]!).sort()).toEqual(["action", "created_at", "id", "message_id", "mod_seed", "target_seed"]);
    // nobody sanctions themselves, a stranger or a connected moderator
    expect(code(await mod.ask({ t: "ban", seed: "mmm" }))).toBe("NOT_FOUND");
    expect(code(await mod.ask({ t: "ban", seed: "nobody" }))).toBe("NOT_FOUND");
    const mod2 = await track(asRole("nnn", "admin"));
    await mod2.ask({ t: "send", text: "i am a mod" });
    expect(code(await mod.ask({ t: "ban", seed: "nnn" }))).toBe("FORBIDDEN");
  });

  it("unban works after the person's messages are gone (a ban outlives the history)", async () => {
    const long = { exp: Date.now() + 40 * 86_400_000 };
    const a = await track(ident("aaa", long));
    const mod = await track(ident("mmm", { ...long, role: "moderator" }));
    await a.ask({ t: "send", text: "once" });
    expect((await mod.ask({ t: "ban", seed: "aaa" })).t).toBe("ok");
    await inRoom((room) => { const base = Date.now(); room.now = () => base + 31 * 86_400_000; });
    await runDurableObjectAlarm(roomStub());
    expect(await count("messages")).toBe(0);
    expect(await count("sanctions")).toBe(1);
    expect((await mod.ask({ t: "unban", seed: "aaa" })).t).toBe("ok");
    expect(await count("sanctions")).toBe(0);
    expect(code(await mod.ask({ t: "unban", seed: "nobody" }))).toBe("NOT_FOUND");
  });

  it("staff cannot be sanctioned even when they are offline", async () => {
    const other = await track(ident("sss"));
    await other.ask({ t: "send", text: "i am staff" });
    other.ws.close(1000, "bye");
    await other.closedWith();
    const mod = await track(ident("mmm", { role: "moderator", staff: ["sss"] }));
    expect(code(await mod.ask({ t: "ban", seed: "sss" }))).toBe("FORBIDDEN");
    expect(await count("sanctions")).toBe(0);
  });

  it("a moderator lists mutes and bans and lifts them; others cannot", async () => {
    const a = await track(ident("aaa"));
    const b = await track(ident("bbb"));
    const mod = await track(asRole("mmm", "moderator"));
    await a.ask({ t: "send", text: "x" });
    await b.ask({ t: "send", text: "y" });
    await mod.ask({ t: "mute", seed: "aaa", minutes: 10 });
    await mod.ask({ t: "ban", seed: "bbb" });
    const list = (await mod.ask({ t: "sanctions" })) as Extract<ChatServerEvent, { t: "sanctions" }>;
    expect(list.items.map((i) => [i.seed, i.name, i.kind, i.until === null]).sort()).toEqual([["aaa", "Name-aaa", "mute", false], ["bbb", "Name-bbb", "ban", true]]);
    expect(code(await a.ask({ t: "sanctions" }))).toBe("FORBIDDEN");
    expect(code(await (await track(ident(null))).ask({ t: "sanctions" }))).toBe("FORBIDDEN");
    await mod.ask({ t: "unban", seed: "bbb" });
    expect(((await mod.ask({ t: "sanctions" })) as Extract<ChatServerEvent, { t: "sanctions" }>).items.map((i) => i.seed)).toEqual(["aaa"]);
  });

  it("purging an account removes its messages and closes its sockets", async () => {
    const a = await track(ident("aaa"));
    await a.ask({ t: "send", text: "mine" });
    await roomStub().fetch("https://chat.internal/purge", { method: "POST", body: JSON.stringify({ seed: "aaa" }) });
    expect((await a.closedWith()).code).toBe(CHAT_CLOSE.signedOut);
    expect(await count("messages")).toBe(0);
  });
});

// ---------- through the Worker: origin, session, verified identity, no personal data ----------

const clock: Clock = { ms: Date.UTC(2026, 10, 28, 12) };
const app = makeApp(clock);

async function upgrade(jar: Jar | null, headers: Record<string, string> = { Origin: "http://example.test" }, ip?: string): Promise<Response> {
  const h: Record<string, string> = { Upgrade: "websocket", ...headers };
  if (jar) h.Cookie = jar.header();
  if (ip) h["CF-Connecting-IP"] = ip;
  return app.fetch(new Request("http://example.test/api/v1/chat/ws", { headers: h }), env as typeof env);
}
async function connect(jar: Jar | null): Promise<Tab> {
  const res = await upgrade(jar);
  expect(res.status).toBe(101);
  const t = new Tab(res.webSocket!);
  tabs.push(t);
  await t.next("hello");
  return t;
}

describe("the Worker in front of the room", () => {
  it("checks the origin and the upgrade", async () => {
    expect((await upgrade(null, { Origin: "http://evil.test" })).status).toBe(403);
    expect((await upgrade(null, {})).status).toBe(403);
    const plain = await app.fetch(new Request("http://example.test/api/v1/chat/ws", { headers: { Origin: "http://example.test" } }), env as typeof env);
    expect(plain.status).toBe(426);
  });

  it("shows the level of the XP of both typing layouts together", async () => {
    const jar = await signInByEmail(app, clock, "two@example.test");
    const id = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("two@example.test").first<{ id: string }>())!.id;
    await env.DB.batch(["en", "ru"].map((lang) => env.DB.prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, xp_total, state_json, rings_json, pairs_json, updated_at) VALUES (?1, ?2, 2, 'x', 0, 130, '{}', '{}', '{}', 't')").bind(id, lang)));
    // 130 XP in one layout is level 2; 260 together is level 3
    expect((await (await connect(jar)).next("hello")).you.level).toBe(3);
  });

  it("a message shows the writer's average practice speed (the fastest language), none before any practice", async () => {
    const jar = await signInByEmail(app, clock, "speedy@example.test");
    const before = await connect(jar);
    expect((await before.ask({ t: "send", text: "nothing typed yet" }) as Msg).m).not.toHaveProperty("wpm");
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
    const row = (await env.DB.prepare("SELECT chars_correct_total AS c, active_ms_total AS ms FROM owner_state").first<{ c: number; ms: number }>())!;
    const tab = await connect(jar);
    expect((await tab.ask({ t: "send", text: "after a lesson", wpm: 250 }) as Msg).m.wpm).toBe(Math.round((row.c * 12000) / row.ms));
  });

  it("a guest reads; a signed-in person writes with the name and level of the account; logout closes the socket", async () => {
    const guest = await connect(null);
    expect((await guest.next("hello")).you).toMatchObject({ seed: null, canSend: false });

    const jar = await signInByEmail(app, clock, "typist@example.test");
    const me = await raw(app, "GET", "/api/v1/me", { jar });
    const tab = await connect(jar);
    expect((await tab.next("hello")).you).toMatchObject({ seed: me.body.user.avatarSeed, name: me.body.user.name, canSend: true, role: null });
    const sent = (await tab.ask({ t: "send", text: "hello from an account" })) as Msg;
    expect(sent.m.seed).toBe(me.body.user.avatarSeed);
    expect((await guest.next("msg")).m.text).toBe("hello from an account");

    // no e-mail, user id or address anywhere in what the room says or keeps
    const userId = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    const history = await (await app.fetch(new Request("http://example.test/api/v1/chat/history"), env as typeof env)).json();
    const everything = JSON.stringify([tab.events, guest.events, history, await inRoom((_r, sql) => [sql.exec("SELECT * FROM messages").toArray(), sql.exec("SELECT * FROM sanctions").toArray()])]);
    expect(everything).not.toContain("typist@example.test");
    expect(everything).not.toContain(userId);

    // logging out ends the socket with a reason, and nothing more can be sent on it
    const out = await raw(app, "POST", "/api/auth/sign-out", { jar, body: {} });
    expect(out.status).toBe(200);
    expect((await tab.closedWith()).code).toBe(CHAT_CLOSE.signedOut);
    expect(await count("messages")).toBe(1);
    // the old cookie no longer signs in: a new connection is a read-only guest
    const old = new Jar();
    old.set("tg.session_token", "x");
    expect((await (await connect(old)).next("hello")).you.canSend).toBe(false);
  });

  it("a moderator removes a picture: role from the database, staff protected, logged, open chats told", async () => {
    const jarT = await signInByEmail(app, clock, "pictured@example.test");
    const jarM = await signInByEmail(app, clock, "remover@example.test");
    const seedOf = async (jar: Jar) => (await raw(app, "GET", "/api/v1/me", { jar })).body.user.avatarSeed as string;
    const [target, mod] = [await seedOf(jarT), await seedOf(jarM)];
    const idOf = async (email: string) => (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
    const [targetId, modId] = [await idOf("pictured@example.test"), await idOf("remover@example.test")];
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar: jarT, body: { image: JPEG } })).status).toBe(200);
    expect((await raw(app, "PUT", "/api/v1/profile/avatar", { jar: jarM, body: { image: JPEG } })).status).toBe(200);
    const remove = (jar: Jar | undefined, seed: string) => raw(app, "POST", "/api/v1/moderation/avatar/remove", { jar, body: { seed } });
    const has = async (id: string) => (await env.DB.prepare('SELECT image FROM "user" WHERE id = ?1').bind(id).first<{ image: string | null }>())!.image !== null;

    expect((await remove(undefined, target)).status).toBe(401);
    expect((await remove(jarM, target)).status).toBe(403);
    expect((await remove(jarT, mod)).status).toBe(403);
    expect(await has(targetId)).toBe(true);

    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'moderator')").bind(modId).run();
    const watcher = await track(ident(null));
    expect((await remove(jarM, "0".repeat(24))).status).toBe(404);
    expect((await remove(jarM, mod)).status).toBe(403);
    expect((await remove(jarM, target)).body).toEqual({ removed: true });
    expect((await watcher.next("avatarRemoved")).seed).toBe(target);
    expect(await has(targetId)).toBe(false);
    expect(await has(modId)).toBe(true);
    expect((await raw(app, "GET", `/api/v1/avatars/${target}`)).status).toBe(404);
    expect((await env.DB.prepare("SELECT avatar_mode FROM user_profile WHERE user_id = ?1").bind(targetId).first<{ avatar_mode: string }>())!.avatar_mode).toBe("default");
    expect((await remove(jarM, target)).body).toEqual({ removed: false });
    const log = await inRoom((_r, sql) => sql.exec("SELECT action, mod_seed, target_seed FROM mod_log").toArray());
    expect(log).toEqual([{ action: "remove avatar", mod_seed: mod, target_seed: target }]);

    // nobody without a picture loses the right to their Google one, and an account being deleted is left alone
    await env.DB.prepare("UPDATE user_profile SET avatar_mode = 'google' WHERE user_id = ?1").bind(targetId).run();
    expect((await remove(jarM, target)).body).toEqual({ removed: false });
    expect((await env.DB.prepare("SELECT avatar_mode FROM user_profile WHERE user_id = ?1").bind(targetId).first<{ avatar_mode: string }>())!.avatar_mode).toBe("google");
    await env.DB.prepare("UPDATE owners SET deleting_at = '2026-11-28' WHERE id = ?1").bind(targetId).run();
    expect((await remove(jarM, target)).status).toBe(404);
  });

  it("an unverified address cannot write, and a role comes from the database only", async () => {
    const jar = await signInByEmail(app, clock, "unverified@example.test");
    await env.DB.prepare('UPDATE "user" SET emailVerified = 0').run();
    expect((await (await connect(jar)).next("hello")).you.canSend).toBe(false);
    await env.DB.prepare('UPDATE "user" SET emailVerified = 1').run();
    const userId = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    expect((await (await connect(jar)).next("hello")).you.role).toBeNull();
    await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'moderator')").bind(userId).run();
    expect((await (await connect(jar)).next("hello")).you.role).toBe("moderator");
    await expect(env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES ('x', 'owner')").run()).rejects.toThrow();
  });

  it("deleting an account removes its messages from the room", async () => {
    const jar = await signInByEmail(app, clock, "leaving@example.test");
    const tab = await connect(jar);
    expect((await tab.ask({ t: "send", text: "goodbye" })).t).toBe("msg");
    expect(await count("messages")).toBe(1);
    const del = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } });
    expect(del.body).toEqual({ done: true });
    expect(await count("messages")).toBe(0);
    expect((await tab.closedWith()).code).toBe(CHAT_CLOSE.signedOut);
  });

  it("a moderator's identity carries the seeds of all staff, offline ones too", async () => {
    const jarB = await signInByEmail(app, clock, "bee@example.test");
    const seedB = (await raw(app, "GET", "/api/v1/me", { jar: jarB })).body.user.avatarSeed as string;
    const tabB = await connect(jarB);
    await tabB.ask({ t: "send", text: "from staff" });
    tabB.ws.close(1000, "bye");
    const jarA = await signInByEmail(app, clock, "ay@example.test");
    const rows = (await env.DB.prepare('SELECT id, email FROM "user"').all<{ id: string; email: string }>()).results;
    for (const r of rows) await env.DB.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'moderator')").bind(r.id).run();
    const mod = await connect(jarA);
    expect((await mod.next("hello")).you.role).toBe("moderator");
    expect(code(await mod.ask({ t: "ban", seed: seedB }))).toBe("FORBIDDEN");
  });

  it("an account whose chat purge fails is not deleted; a retry finishes it", async () => {
    const jar = await signInByEmail(app, clock, "stuck@example.test");
    const tab = await connect(jar);
    await tab.ask({ t: "send", text: "still here" });
    const broken = { idFromName: () => "x", get: () => ({ fetch: async () => new Response("down", { status: 500 }) }) };
    const first = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" }, vars: { CHAT: broken as unknown as string } });
    expect(first.body).toEqual({ done: false });
    expect(await count("messages")).toBe(1);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM "user"').first("n")).toBe(1);
    const second = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } });
    expect(second.body).toEqual({ done: true });
    expect(await count("messages")).toBe(0);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM "user"').first("n")).toBe(0);
  });

  it("limits connection attempts per address and serves history over HTTP", async () => {
    for (let i = 0; i < 40; i++) {
      const res = await upgrade(null, { Origin: "http://example.test" }, "198.51.100.7");
      expect(res.status).toBe(101);
      res.webSocket!.accept();
      res.webSocket!.close(1000, "x");
    }
    expect((await upgrade(null, { Origin: "http://example.test" }, "198.51.100.7")).status).toBe(429);
    const other = await upgrade(null, { Origin: "http://example.test" }, "198.51.100.8");
    expect(other.status).toBe(101);
    other.webSocket!.accept();
    other.webSocket!.close(1000, "x");
    expect((await app.fetch(new Request("http://example.test/api/v1/chat/history?before=abc"), env as typeof env)).status).toBe(400);
    const ok = await app.fetch(new Request("http://example.test/api/v1/chat/history"), env as typeof env);
    expect(await ok.json()).toEqual({ messages: [], more: false });
  });
});

describe("typing speed of a message", () => {
  it("a room of the first schema gains the column and keeps its messages; a lowered schema number does no harm", async () => {
    await inRoom((room, sql) => {
      const upgrade = () => (room as unknown as { upgrade(): void }).upgrade();
      const kv = (room as unknown as { ctx: DurableObjectState }).ctx.storage.kv;
      sql.exec("ALTER TABLE messages DROP COLUMN wpm");
      sql.exec("INSERT INTO messages(user_seed, name, level, text, created_at) VALUES ('s', 'N', 1, 'from before', ?1)", Date.now());
      kv.put("schema", 1);
      upgrade();
      kv.put("schema", 1);
      upgrade();
      expect(kv.get("schema")).toBe(2);
    });
    const history = (await (await roomStub().fetch("https://chat.internal/history")).json()) as { messages: Array<{ text: string; wpm?: number }> };
    expect(history.messages).toMatchObject([{ text: "from before" }]);
    expect(history.messages[0]).not.toHaveProperty("wpm");
  });

  it("is the writer's own average speed from the signed identity, stored with the message; a figure the browser sends is ignored", async () => {
    const a = await track(ident("aaa", { wpm: 37 }));
    expect(await a.ask({ t: "send", text: "a long enough message", wpm: 52 })).toMatchObject({ t: "msg", m: { wpm: 37 } });
    expect((await a.ask({ t: "send", text: "short" }) as Msg).m.wpm).toBe(37);
    for (const wpm of [0, 301, 1.5, "52"]) expect(code(await a.ask({ t: "send", text: "a third long message", wpm }))).toBe("BAD_MESSAGE");
    const b = await track(ident("bbb"));
    expect((await b.ask({ t: "send", text: "no practice yet", wpm: 52 }) as Msg).m).not.toHaveProperty("wpm");
    const history = (await (await roomStub().fetch("https://chat.internal/history")).json()) as { messages: Array<{ wpm?: number }> };
    expect(history.messages.map((m) => m.wpm)).toEqual([37, 37, undefined]);
  });
});
