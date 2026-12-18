import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, resetDb, type App, type Clock } from "./helpers.js";
import { checkSignText } from "@typeguru/core/bad-words";
import { worldForgetStatements } from "../src/world.js";
import { Store } from "../src/store.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-18T12:00:00Z") });

const putBlock = (id: number, x: number, y: number, z: number, type: string) =>
  db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, NULL, 'x', 0)").bind(id, x, y, z, x >> 4, z >> 4, type).run();
const idOf = async (email: string) => (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;

describe("D196: name board text check", () => {
  it("lets ordinary names through, tidied", () => {
    for (const ok of ["Bakery", "Пекарня Анны", "图书馆", "पुस्तकालय", "Café #1", "Мандарин", "Бляха-муха", "Хлебная лавка", "Небанальный дом", "Martillo", "Scunthorpe", "Concha", "Классная мебель", "Gol!", "Маникюр и педикюр", "Café Negro", "Li Hui", "Ebanistería", "Пастух уйти"]) {
      expect(checkSignText(ok), ok).toEqual({ ok: true, text: ok });
    }
    expect(checkSignText("  Town   hall ")).toEqual({ ok: true, text: "Town hall" });
    expect(checkSignText("   ")).toEqual({ ok: true, text: "" });
  });
  it("refuses listed words in their disguises", () => {
    for (const bad of ["fuck", "F.U.C.K shop", "fuuuck", "fvck", "sh1t", "хуй", "xуй", "Пиздец", "п и з д а", "ёбаный", "заебись", "傻逼", "Hijo de puta", "madarchod", "मादरचोद", "nigger"]) {
      expect(checkSignText(bad), bad).toEqual({ ok: false, code: "SIGN_TEXT_BLOCKED" });
    }
  });
  it("refuses links, odd characters and long texts", () => {
    for (const bad of ["www.example.test", "shop.com", "http://x", "Hi 😀", "a".repeat(33), "<b>"]) expect(checkSignText(bad).ok, bad).toBe(false);
    expect(checkSignText("a".repeat(32)).ok).toBe(true);
  });
});

describe("D196: name board routes", () => {
  let clock: Clock;
  let app: App;
  let a: Jar;
  let b: Jar;
  beforeEach(async () => {
    await resetDb();
    await db.batch([db.prepare("DELETE FROM world_blocks"), db.prepare("DELETE FROM world_chunks")]);
    clock = start();
    app = makeApp(clock);
    a = await signInByEmail(app, clock, "a@example.test");
    b = await signInByEmail(app, clock, "b@example.test");
    await putBlock(-5, 0, 0, 0, "grass");
    await putBlock(77, 0, 1, 0, "name_board");
    await putBlock(78, 1, 1, 0, "red_brick");
  });
  const write = (jar: Jar | undefined, id: number, text: string) => raw(app, "POST", "/api/v1/world/sign", { jar, body: { id, text } });
  const read = (jar: Jar | undefined, id: number) => raw(app, "GET", `/api/v1/world/sign/${id}`, { jar });

  it("the first writer owns the text; others read it and cannot change it", async () => {
    expect((await read(a, 77)).body).toMatchObject({ id: 77, text: null, canWrite: true, canErase: false });
    expect((await read(undefined, 77)).body).toMatchObject({ canWrite: false, reason: "SIGN_IN_REQUIRED" });
    expect((await write(undefined, 77, "Mine")).status).toBe(401);

    const first = await write(a, 77, "  Anna's  bakery ");
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ text: "Anna's bakery", mine: true, canWrite: true, canErase: true });

    expect((await read(b, 77)).body).toMatchObject({ text: "Anna's bakery", mine: false, canWrite: false, canErase: false, reason: "SIGN_TAKEN" });
    expect((await write(b, 77, "Bob's")).status).toBe(403);
    expect((await write(b, 77, "")).status).toBe(403);

    expect((await write(a, 77, "Anna's cafe")).body).toMatchObject({ text: "Anna's cafe" });
    const texts = await raw(app, "GET", "/api/v1/world/signs?ids=77,78,999");
    expect(texts.body).toEqual({ signs: [[77, "Anna's cafe"]] });

    // the author erases it: the board is free again
    expect((await write(a, 77, "")).body).toMatchObject({ text: null, canWrite: true });
    expect((await write(b, 77, "Bob's")).body).toMatchObject({ text: "Bob's", mine: true });
  });

  it("refuses bad words, non-boards and missing blocks", async () => {
    expect((await write(a, 77, "fuck off")).status).toBe(422);
    expect((await write(a, 77, "www.spam.com")).status).toBe(422);
    expect(await count("world_sign_texts")).toBe(0);
    expect((await write(a, 78, "Brick")).status).toBe(404);
    expect((await write(a, 4040, "Nothing")).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/world/signs?ids=x")).status).toBe(400);
    const many = Array.from({ length: 61 }, (_, i) => i + 1).join(",");
    expect((await raw(app, "GET", `/api/v1/world/signs?ids=${many}`)).status).toBe(400);
    await db.prepare("UPDATE world_meta SET mode = 'read_only' WHERE id = 1").run();
    expect((await write(a, 77, "Closed")).status).toBe(403);
  });

  it("a parallel first text of somebody else wins over a later write", async () => {
    await db.prepare("INSERT INTO world_sign_texts(block_id, text, author_id, created_at, updated_at) VALUES (77, 'First', ?1, 'x', 'x')").bind(await idOf("b@example.test")).run();
    expect((await write(a, 77, "Second")).status).toBe(403);
    expect((await read(a, 77)).body).toMatchObject({ text: "First", reason: "SIGN_TAKEN" });
  });

  it("an administrator erases somebody else's text but cannot rewrite it; a stopped account cannot write", async () => {
    await write(a, 77, "Hello");
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(await idOf("b@example.test")).run();
    expect((await read(b, 77)).body).toMatchObject({ canErase: true, canWrite: false });
    expect((await write(b, 77, "Other")).status).toBe(403);
    expect((await write(b, 77, "")).body).toMatchObject({ text: null });
    await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(await idOf("a@example.test")).run();
    expect((await write(a, 77, "Again")).status).toBe(403);
  });

  it("the text goes with its board and with its author's account", async () => {
    await write(a, 77, "Hello");
    await db.prepare("DELETE FROM world_blocks WHERE id = 77").run();
    expect(await count("world_sign_texts")).toBe(0);
    await putBlock(79, 2, 1, 0, "name_board");
    await write(a, 79, "Again");
    expect(await count("world_sign_texts")).toBe(1);
    const s = new Store(db, env);
    await s.batch(worldForgetStatements(s, await idOf("a@example.test")));
    expect(await count("world_sign_texts")).toBe(0);
  });
});
