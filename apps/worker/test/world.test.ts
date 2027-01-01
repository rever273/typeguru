import { BuildersResponseSchema } from "@typeguru/contracts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { blockType, destroyPrice, lessonText, unpackChunk, WORLD_GUEST_BUILD_LIMIT } from "@typeguru/core";
import { guestOwnerId, hmacHex } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { LIMITS } from "../src/limits.js";
import { slowPath } from "../src/app.js";
import { count, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const db = env.DB;
const userIdOf = async (email: string): Promise<string> => (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
const wallet = (owner: string) => db.prepare("SELECT * FROM world_wallet WHERE owner_id = ?1").bind(owner).first<{ balance: number; earned: number; built: number }>();
const meta = () => db.prepare("SELECT * FROM world_meta WHERE id = 1").first<Record<string, any>>();
const give = (owner: string, points: number) => db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, ?2, ?2, 'x') ON CONFLICT(owner_id) DO UPDATE SET balance = balance + ?2, earned = earned + ?2").bind(owner, points).run();

let rid = 0;
const nextId = () => `req-${String(++rid).padStart(6, "0")}`;

interface Player {
  jar: Jar;
  id: string;
}
async function player(app: App, clock: Clock, email: string, points = 0): Promise<Player> {
  const jar = await signInByEmail(app, clock, email);
  const id = await userIdOf(email);
  if (points) await give(id, points);
  return { jar, id };
}

/** a build as the page sends it; the clock moves on, so the 8-per-2-seconds rule does not interfere unless a test wants it */
async function build(app: App, clock: Clock, p: Player, x: number, y: number, z: number, type = y === 0 ? "grass" : "red_brick", extra: Record<string, unknown> = {}) {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x, y, z, type, rot: 0, price: blockType(type)?.cost ?? 10, ...extra } });
}
async function destroy(app: App, clock: Clock, p: Player, blockId: number, x: number, y: number, z: number, type: string, extra: Record<string, unknown> = {}) {
  clock.ms += 300;
  // the price follows who built the block (D140): half for one's own, 3x for anybody else's
  const creator = (await db.prepare("SELECT creator_id FROM world_blocks WHERE id = ?1").bind(blockId).first<{ creator_id: string | null }>())?.creator_id;
  return raw(app, "POST", "/api/v1/world/destroy", { jar: p.jar, body: { requestId: nextId(), blockId, x, y, z, price: destroyPrice(blockType(type)!, creator === p.id), ...extra } });
}
const blockAt = (x: number, y: number, z: number) => db.prepare("SELECT * FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(x, y, z).first<Record<string, any>>();

beforeEach(async () => {
  await resetDb();
  // the boundary is the time the migration ran (now); the tests' clock is in the future of it
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
  // these tests start from an empty ocean; the starting island of migration 0021 is checked on its own below
  await db.batch([db.prepare("DELETE FROM world_blocks"), db.prepare("DELETE FROM world_chunks"), db.prepare("UPDATE world_meta SET land = 0, blocks = 0 WHERE id = 1")]);
});

describe("the starting island (migration 0021)", () => {
  it("a fresh database starts with one connected island of about 25×25 land cells and nothing else", async () => {
    await resetDb();
    const m = (await meta())!;
    // the land of the community ideas' islands (ids from -20001 down, D211) is another story: it stands far away and has its own test
    const all = (await db.prepare("SELECT x, y, z, type, creator_id, id FROM world_blocks").all<Record<string, any>>()).results;
    const rows = all.filter((r) => r.id > -20001);
    expect(all.length).toBe(m.land);
    expect(m.blocks).toBe(m.land);
    expect(rows.length).toBeGreaterThan(400);
    expect(rows.every((r) => r.y === 0 && r.creator_id === null && r.id < 0 && ["grass", "sand"].includes(r.type))).toBe(true);
    const xs = rows.map((r) => r.x);
    const zs = rows.map((r) => r.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(26);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThanOrEqual(26);
    expect(await count("world_chunks")).toBeGreaterThan(0);
    // land grows from its coast as usual, and the first build gets id 1 without meeting the island's ids
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    const r = await build(app, clock, a, 0, 1, 0, "red_brick");
    expect(r.status).toBe(201);
    expect(r.body.change[0]).toBe(1);
  });
});

it("offers the album hint only before a signed-in player's first typing or build", async () => {
  const clock = start();
  const app = makeApp(clock);
  const a = await player(app, clock, "album-typing@example.test");
  const b = await player(app, clock, "album-builder@example.test");
  const state = async (jar: Jar) => (await raw(app, "GET", "/api/v1/world/state", { jar })).body;

  expect((await state(new Jar())).albumHintKey).toBeUndefined();
  const key = (await state(a.jar)).albumHintKey;
  expect(key).toMatch(/^[a-f0-9]{24}$/);
  expect((await state(a.jar)).albumHintKey).toBe(key);
  expect((await state(b.jar)).albumHintKey).not.toBe(key);

  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: a.jar, body: {} })).body;
  expect((await state(a.jar)).albumHintKey).toBe(key);
  const abort = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/abort`, {
    jar: a.jar, body: { activeMs: 1000, charsTyped: 2, errors: 0 },
  });
  expect(abort.status).toBe(200);
  expect((await state(a.jar)).albumHintKey).toBeUndefined();

  await db.prepare("INSERT INTO world_wallet(owner_id, balance, updated_at) VALUES (?1, 100, 'x')").bind(b.id).run();
  const placed = await build(app, clock, b, 0, 0, 0);
  expect(placed.status).toBe(201);
  expect((await state(b.jar)).albumHintKey).toBeUndefined();
  const undone = await raw(app, "POST", "/api/v1/world/undo", {
    jar: b.jar, body: { requestId: nextId(), actionId: placed.body.change[0] },
  });
  expect(undone.status).toBe(201);
  expect((await state(b.jar))).toMatchObject({ wallet: { built: 0, earned: 0 } });
  expect((await state(b.jar)).albumHintKey).toBeUndefined();
});

describe("TypeWorld points", () => {
  it("a completed lesson pays its text length once, also to a guest who never opened the world; a replay pays nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const body = typed(clock, plan, 150);
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body });
    expect(done.status).toBe(200);
    const g = await guestOwnerId(jar.get("tg_guest")!);
    const chars = lessonText(plan.tokens).length;
    expect((await wallet(g))!.balance).toBe(chars);
    expect((await meta())!.typed).toBe(chars);
    // the same completion again (a retry, a refresh): no second award
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body })).status).toBe(200);
    expect((await wallet(g))!.balance).toBe(chars);
    const state = (await raw(app, "GET", "/api/v1/world/state", { jar })).body;
    expect(state.wallet.balance).toBe(chars);
    expect(state.signedIn).toBe(false);
    expect(state.canEdit).toBe(true);
  });

  it("wrong keys add nothing, an interrupted lesson pays nothing, a lesson before the activation pays nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const clean = typed(clock, plan, 150);
    const first = lessonText(plan.tokens);
    const letter = [...first].find((ch) => ch !== " ")!;
    // three wrong presses on the first letter: the presses grow, the award does not
    const messy = { ...clean, charsTyped: clean.charsTyped + 3, errors: 3, wordErrors: clean.wordErrors.map((v: number, i: number) => (i === 0 ? 3 : v)), keys: clean.keys.map((k: any) => (k.letter === letter ? { ...k, misses: 1 } : k)) };
    const messyDone = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: messy });
    expect(messyDone.body.error ?? null).toBeNull();
    const g = await guestOwnerId(jar.get("tg_guest")!);
    expect((await wallet(g))!.balance).toBe(first.length);
    const second = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${second.lessonId}/abort`, { jar, body: {} })).status).toBe(200);
    expect((await wallet(g))!.balance).toBe(first.length);
    await db.prepare("UPDATE world_meta SET activation_at = '2099-01-01T00:00:00.000Z' WHERE id = 1").run();
    const third = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${third.lessonId}/complete`, { jar, body: typed(clock, third, 150) })).status).toBe(200);
    expect((await wallet(g))!.balance).toBe(first.length);
  });

  it("a guest's points move to the account on sign-in, once", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    let total = 0;
    for (let i = 0; i < 2; i++) {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      total += lessonText(plan.tokens).length;
      expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
      clock.ms += 60_000;
    }
    const g = await guestOwnerId(jar.get("tg_guest")!);
    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = await userIdOf("ada@example.test");
    await give(u, 0);
    // a few requests finish the merge
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    expect(await wallet(g)).toBeNull();
    expect((await wallet(u))!.balance).toBe(total);
    expect((await raw(app, "GET", "/api/v1/world/state", { jar })).body.wallet.balance).toBe(total);
  });

  it("enforces guest placement limits and ownership, then transfers public blocks on sign-in", async () => {
    const clock = start();
    const app = makeApp(clock);
    const host = await player(app, clock, "host@example.test", 100);
    const foreign = await build(app, clock, host, 0, 0, 0);
    expect(foreign.status).toBe(201);
    const jar = new Jar();
    const lesson = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${lesson.lessonId}/complete`, { jar, body: typed(clock, lesson, 150) })).status).toBe(200);
    const guest = { jar, id: await guestOwnerId(jar.get("tg_guest")!) };
    await give(guest.id, 2000);
    const refused = await destroy(app, clock, guest, foreign.body.change[7], 0, 0, 0, "grass");
    expect(refused.body.error.code).toBe("GUEST_FOREIGN_DESTROY");
    expect((await build(app, clock, guest, 1, 0, 0, "grass", { admin: true })).status).toBe(403);
    for (let x = 1; x < WORLD_GUEST_BUILD_LIMIT; x++) {
      expect((await build(app, clock, guest, x, 0, 0)).status).toBe(201);
    }

    const requestId = nextId();
    const last = WORLD_GUEST_BUILD_LIMIT;
    const secondId = nextId();
    const [first, second] = await Promise.all([
      build(app, clock, guest, last, 0, 0, "grass", { requestId }),
      build(app, clock, guest, last - 1, 0, 1, "grass", { requestId: secondId }),
    ]);
    const winner = first.status === 201 ? first : second;
    const loser = first.status === 201 ? second : first;
    expect(winner.status).toBe(201);
    expect(loser.body.error.code).toBe("GUEST_BUILD_LIMIT");
    const [x, , z] = winner.body.change.slice(2, 5);
    expect((await build(app, clock, guest, x, 0, z, "grass", { requestId: first.status === 201 ? requestId : secondId })).body.replayed).toBe(true);
    expect((await blockAt(x, 0, z))?.creator_id).toBe(guest.id);
    const guestInfo = (await raw(app, "GET", `/api/v1/world/block/${winner.body.change[7]}`, { jar })).body;
    expect(guestInfo.mine).toBe(true);
    // a guest's block is signed as a guest's, with the Top-board guest name when the guest has one (not as a deleted account)
    expect(guestInfo.guest).toBe(true);
    const guestSeed = await db.prepare("SELECT seed FROM leaderboard WHERE user_id = ?1").bind(guest.id).first<{ seed: string }>();
    expect(guestInfo.creatorName).toBe(guestSeed ? `Guest-${guestSeed.seed.slice(1, 11).toUpperCase()}` : null);

    const ip = "192.0.2.10";
    const limit = LIMITS.worldGuestPerIp;
    const key = await hmacHex(env.BETTER_AUTH_SECRET!, `${limit.scope}|${ip}`);
    await db.prepare("INSERT INTO rate_limits(key, window_end, count) VALUES (?1, ?2, ?3)").bind(key, clock.ms + 3600000, limit.max).run();
    const limited = await raw(app, "POST", "/api/v1/world/undo", { jar, ip, body: { requestId: nextId(), actionId: winner.body.change[7] } });
    expect(limited.body.error.code).toBe("WORLD_RATE_LIMITED");

    await signInByEmail(app, clock, "builder@example.test", jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    const id = await userIdOf("builder@example.test");
    expect((await blockAt(x, 0, z))?.creator_id).toBe(id);
    expect((await blockAt(0, 0, 0))?.creator_id).toBe(host.id);
    expect((await wallet(id))?.built).toBe(WORLD_GUEST_BUILD_LIMIT);
    expect(await wallet(guest.id)).toBeNull();
    expect((await build(app, clock, { id, jar }, x, 1, z)).status).toBe(201);
    const fresh = await build(app, clock, { id, jar }, x, 2, z);
    expect(fresh.status).toBe(201);
    const free = await destroy(app, clock, { id, jar }, winner.body.change[7], x, 0, z, "grass");
    expect(free.body.error.code).toBe("FOUNDATION_IN_USE");
    // Remove both newer blocks, then the transferred build can still be undone at its original price.
    expect((await destroy(app, clock, { id, jar }, fresh.body.change[7], x, 2, z, "red_brick")).status).toBe(201);
    const above = (await blockAt(x, 1, z))!.id;
    expect((await destroy(app, clock, { id, jar }, above, x, 1, z, "red_brick")).status).toBe(201);
    const undo = await raw(app, "POST", "/api/v1/world/undo", { jar, body: { requestId: nextId(), actionId: winner.body.change[7] } });
    expect(undo.status).toBe(201);
    expect(await blockAt(x, 0, z)).toBeNull();
  });

});

describe("TypeWorld map rules", () => {
  it("an empty world gives nothing away; the first block is paid and only at the centre; visitors without a guest session cannot build", async () => {
    const clock = start();
    const app = makeApp(clock);
    for (let i = 0; i < 3; i++) await raw(app, "GET", "/api/v1/world/state?coast=1", { jar: new Jar() });
    expect(await count("world_blocks")).toBe(0);
    expect(await count("world_chunks")).toBe(0);
    const guest = await raw(app, "POST", "/api/v1/world/build", { jar: new Jar(), body: { requestId: nextId(), x: 0, y: 0, z: 0, type: "grass", rot: 0, price: 10 } });
    expect(guest.status).toBe(401);
    const a = await player(app, clock, "a@example.test", 100);
    expect((await build(app, clock, a, 1, 0, 0)).body.error.code).toBe("FIRST_BLOCK_AT_CENTRE");
    expect((await build(app, clock, a, 0, 1, 0)).body.error.code).toBe("FIRST_BLOCK_AT_CENTRE");
    expect((await wallet(a.id))!.balance).toBe(100);
    const ok = await build(app, clock, a, 0, 0, 0);
    expect(ok.status).toBe(201);
    expect(ok.body.wallet.balance).toBe(90);
    expect(ok.body.figures).toMatchObject({ land: 1, blocks: 1, builders: 1, builtTotal: 1 });
  });

  it("land grows only from a side of existing land; a tower needs land in its column and a neighbour", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 500);
    expect((await build(app, clock, a, 0, 0, 0)).status).toBe(201);
    expect((await build(app, clock, a, 1, 0, 1)).body.error.code).toBe("NO_ADJACENT_LAND");
    expect((await build(app, clock, a, 5, 0, 5)).body.error.code).toBe("NO_ADJACENT_LAND");
    expect((await build(app, clock, a, -1, 0, 0)).status).toBe(201);
    // negative cells sit in chunk -1
    expect((await blockAt(-1, 0, 0))!.cx).toBe(-1);
    expect((await build(app, clock, a, 0, 0, 0)).body.error.code).toBe("CELL_OCCUPIED");
    // a wall over the ocean, even next to a building
    expect((await build(app, clock, a, 0, 1, 0)).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 0)).body.error.code).toBe("NO_FOUNDATION");
    // a floating block over land: no neighbour
    expect((await build(app, clock, a, -1, 3, 0)).body.error.code).toBe("NO_SUPPORT");
    expect((await build(app, clock, a, -1, 1, 0)).status).toBe(201);
    expect((await build(app, clock, a, -1, 2, 0)).status).toBe(201);
    // only land at sea level
    expect((await build(app, clock, a, 0, 0, 1, "red_brick")).body.error.code).toBe("TERRAIN_ONLY_AT_GROUND");
    expect((await build(app, clock, a, 0, 0, 1, "nonsense")).body.error.code).toBe("BLOCK_TYPE_INVALID");
    expect((await build(app, clock, a, 0, 2, 0, "red_brick", { rot: 4 })).status).toBe(400);
    expect((await build(app, clock, a, 0, 2, 0, "stairs_wood", { rot: 2 })).status).toBe(201);
    expect((await build(app, clock, a, 0, 64, 0)).status).toBe(400);
    expect((await build(app, clock, a, 0.5, 1, 0)).status).toBe(400);
    expect((await wallet(a.id))!.balance).toBe(500 - 20 - 15 * 4);
  });

  it("a foundation with something on it cannot go; a block holding others neither (D129); a split island stays", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    for (const x of [0, 1, 2]) expect((await build(app, clock, a, x, 0, 0)).status).toBe(201);
    const low = (await build(app, clock, a, 0, 1, 0)).body.change[7];
    const mid = (await build(app, clock, a, 0, 2, 0)).body.change[7];
    const top = (await build(app, clock, a, 0, 3, 0)).body.change[7];
    const base = (await blockAt(0, 0, 0))!.id;
    expect((await destroy(app, clock, a, base, 0, 0, 0, "grass")).body.error.code).toBe("FOUNDATION_IN_USE");
    expect((await destroy(app, clock, a, mid, 0, 2, 0, "red_brick")).body.error.code).toBe("WOULD_FLOAT");
    expect((await destroy(app, clock, a, top, 0, 3, 0, "red_brick")).status).toBe(201);
    expect((await destroy(app, clock, a, mid, 0, 2, 0, "red_brick")).status).toBe(201);
    expect((await blockAt(0, 1, 0))!.id).toBe(low);
    // the middle of three land blocks goes: both ends stay
    const middle = (await blockAt(1, 0, 0))!.id;
    expect((await destroy(app, clock, a, middle, 1, 0, 0, "grass")).status).toBe(201);
    expect(await blockAt(2, 0, 0)).not.toBeNull();
    expect((await meta())!.land).toBe(2);
  });

  it("exact balance succeeds to zero, one point less is refused and changes nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10);
    expect((await build(app, clock, a, 0, 0, 0)).body.wallet.balance).toBe(0);
    const b = await player(app, clock, "b@example.test", 9);
    const r = await build(app, clock, b, 1, 0, 0);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("NOT_ENOUGH_POINTS");
    expect(r.body.error.details.balance).toBe(9);
    expect((await wallet(b.id))!.balance).toBe(9);
    expect(await count("world_blocks")).toBe(1);
    expect(await count("world_actions")).toBe(1);
  });

  it("D167: a special piece needs its group of learned letters and lessons; the state route tells the progress", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    expect((await build(app, clock, a, 0, 0, 0)).status).toBe(201);
    const refused = await build(app, clock, a, 0, 1, 0, "fountain");
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("BLOCK_LOCKED");
    expect(refused.body.error.details).toMatchObject({ group: 1, need: { letters: 11, lessons: 15 }, progress: { letters: 0, lessons: 0 } });
    expect((await wallet(a.id))!.balance).toBe(990);
    expect(await count("world_blocks")).toBe(1);
    // an ordinary piece is open to everybody
    expect((await build(app, clock, a, 0, 1, 0, "red_brick")).status).toBe(201);
    // letters: the most in any layout (11 ever opened in English); lessons: all layouts together (10 + 5); Test mode counts for neither
    const state = (lang: string, m: number, open: string[], lessons: number) =>
      db.prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, lessons_done, state_json, rings_json, pairs_json, updated_at) VALUES (?1, ?2, 1, 'x', ?3, ?3, ?4, '{}', '{}', 'x')").bind(a.id, lang, lessons, JSON.stringify({ m, o: open, t: null, k: {}, l: {} }));
    await db.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 'x', 'x')").bind(a.id).run();
    await db.batch([state("en", 9, [..."enitrlsauo".split(""), "d"], 10), state("ru", 10, [], 4)]);
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body.progress).toEqual({ letters: 11, lessons: 14, bestWpm: 0, bestAccuracy: 0, bestStreak: 0, chars: 0, alphabet: 0 });
    expect((await build(app, clock, a, 1, 0, 0)).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 0, "fountain")).body.error.code).toBe("BLOCK_LOCKED");
    await db.prepare("UPDATE owner_state SET lessons_done = 5 WHERE owner_id = ?1 AND lang = 'ru'").bind(a.id).run();
    const placed = await build(app, clock, a, 1, 1, 0, "fountain");
    expect(placed.status).toBe(201);
    expect((await blockAt(1, 1, 0))!.type).toBe("fountain");
    for (const [x, base] of [[2, "asphalt"], [3, "paving_grey"]] as const) {
      expect((await build(app, clock, a, x, 0, 0)).status).toBe(201);
      expect((await build(app, clock, a, x, 1, 0, base)).status).toBe(201);
      const parked = await build(app, clock, a, x, 2, 0, "car");
      if (base === "asphalt") expect(parked.body.error.code).toBe("ON_FLAT");
      else expect(parked.status).toBe(201);
    }
    // group 2 needs 16 letters
    expect((await build(app, clock, a, 0, 2, 0, "treasure_chest")).body.error.code).toBe("BLOCK_LOCKED");
  });

  it("D172: an achievement piece needs its achievement, from the owner state of any layout; letters and lessons alone do not open it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    expect((await build(app, clock, a, 0, 0, 0)).status).toBe(201);
    await db.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', 'x', 'x')").bind(a.id).run();
    const state = (lang: string, open: number, wpm: number, chars: number) =>
      db
        .prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, lessons_done, best_wpm, chars_total, state_json, rings_json, pairs_json, updated_at) VALUES (?1, ?2, 1, 'x', 50, 50, ?3, ?4, ?5, '{}', '{}', 'x')")
        .bind(a.id, lang, wpm, chars, JSON.stringify({ m: open, o: [], t: null, k: {}, l: {} }));
    await db.batch([state("en", 26, 48.7, 400_000), state("ru", 12, 31, 650_000)]);
    const refused = await build(app, clock, a, 0, 1, 0, "keyboard_silver");
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("BLOCK_LOCKED");
    expect(refused.body.error.details).toMatchObject({ achievement: "speed50", need: 50, progress: { letters: 26, lessons: 100, bestWpm: 48.7, chars: 1_050_000, alphabet: 1 } });
    expect((await wallet(a.id))!.balance).toBe(990);
    // 30 WPM, a million characters over both layouts, every English letter: open; a hundred lessons over both layouts: the bell
    for (const [x, type] of [[0, "keyboard_bronze"], [1, "globe"], [2, "alphabet_tree"], [3, "great_bell"]] as const) {
      expect((await build(app, clock, a, x, 0, 1)).status).toBe(201);
      const placed = await build(app, clock, a, x, 1, 1, type);
      expect(placed.status, type).toBe(201);
    }
    // the rest stay closed: no 100% lesson, no long run, not 1000 lessons
    for (const type of ["crystal_quill", "golden_trophy", "typewriter", "keyboard_gold"])
      expect((await build(app, clock, a, 0, 1, 0, type)).body.error.code, type).toBe("BLOCK_LOCKED");
    await db.prepare("UPDATE owner_state SET best_wpm = 50.2 WHERE owner_id = ?1 AND lang = 'ru'").bind(a.id).run();
    expect((await build(app, clock, a, 0, 1, 0, "keyboard_silver")).status).toBe(201);
  });

  it("D191: a rare piece is paid with album letters, not points: the most plentiful go first, an overdraft or a guest is refused, an undo gives them back, a retry pays once", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    expect((await build(app, clock, a, 0, 0, 0)).status).toBe(201);
    const album = async () =>
      Object.fromEntries((await db.prepare("SELECT lang, letter, count FROM world_letter_album WHERE owner_id = ?1").bind(a.id).all<Record<string, any>>()).results.map((r) => [`${r.lang}:${r.letter}`, r.count]));
    const put = (lang: string, letter: string, n: number) => db.prepare("INSERT INTO world_letter_album(owner_id, lang, letter, count) VALUES (?1, ?2, ?3, ?4)").bind(a.id, lang, letter, n);
    // the manhole cover: 10 letters, at least 3 kinds. With two kinds the album cannot pay, whatever the total
    await db.batch([put("en", "e", 20), put("ru", "я", 5)]);
    const short = await build(app, clock, a, 0, 1, 0, "manhole_cover", { price: 1 });
    expect(short.status).toBe(409);
    expect(short.body.error).toMatchObject({ code: "NOT_ENOUGH_LETTERS", details: { need: { total: 10, kinds: 3 }, have: { total: 25, kinds: 2 } } });
    expect(await count("world_blocks")).toBe(1);
    await db.batch([put("en", "q", 1)]);
    // a rare piece takes 1 point besides its letters: the page names 1
    expect((await build(app, clock, a, 0, 1, 0, "manhole_cover")).body.error.code).toBe("PRICE_CHANGED");
    const body = { requestId: "rare-request-1", x: 0, y: 1, z: 0, type: "manhole_cover", rot: 0, price: 1 };
    clock.ms += 300;
    const placed = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body });
    expect(placed.status).toBe(201);
    // one of each of the three kinds, the other seven from the most plentiful (e); and 1 point
    expect(await album()).toEqual({ "en:e": 12, "en:q": 0, "ru:я": 4 });
    expect((await wallet(a.id))!.balance).toBe(989);
    const spend = await db.prepare("SELECT * FROM world_letter_spends WHERE action_id = ?1").bind(placed.body.change[0]).first<Record<string, any>>();
    expect(JSON.parse(spend!.paid_json)).toEqual({ "en:e": 8, "en:q": 1, "ru:я": 1 });
    // a retry of the same request answers the stored outcome and pays nothing again
    clock.ms += 300;
    const again = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body });
    expect(again.body.replayed).toBe(true);
    expect(await album()).toEqual({ "en:e": 12, "en:q": 0, "ru:я": 4 });
    // two kinds are left: the next one is refused and nothing changes
    expect((await build(app, clock, a, 1, 0, 0)).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 0, "manhole_cover", { price: 1 })).body.error.code).toBe("NOT_ENOUGH_LETTERS");
    // an undo within the minute gives exactly the letters paid back
    clock.ms += 300;
    const undo = await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: placed.body.change[0] } });
    expect(undo.status).toBe(201);
    expect(await album()).toEqual({ "en:e": 20, "en:q": 1, "ru:я": 5 });
    expect(await count("world_letter_spends")).toBe(0);
    // two builds at once that the album can pay only one of: both read enough letters, the second batch breaks the album's CHECK and is
    // rolled back whole (no block, no points, no spend)
    expect((await build(app, clock, a, 2, 0, 0)).status).toBe(201);
    const before = (await wallet(a.id))!.balance;
    clock.ms += 300;
    const race = await Promise.all(
      [1, 2].map((x) => raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body: { requestId: nextId(), x, y: 1, z: 0, type: "manhole_cover", rot: 0, price: 1 } })),
    );
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(race.find((r) => r.status === 409)!.body.error.code).toBe("NOT_ENOUGH_LETTERS");
    expect(await album()).toEqual({ "en:e": 12, "en:q": 0, "ru:я": 4 });
    expect((await wallet(a.id))!.balance).toBe(before - 1);
    expect(await count("world_letter_spends")).toBe(1);
    // taking one's fresh rare piece away (a free removal within the minute) also gives its letters back
    const won = race.find((r) => r.status === 201)!.body.change;
    expect((await destroy(app, clock, a, won[0], won[2], won[3], won[4], "manhole_cover")).status).toBe(201);
    expect(await album()).toEqual({ "en:e": 20, "en:q": 1, "ru:я": 5 });
    expect((await wallet(a.id))!.balance).toBe(before);
    // admin mode builds it for nothing
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(a.id).run();
    expect((await build(app, clock, a, 1, 1, 0, "manhole_cover", { price: 1, admin: true })).status).toBe(201);
    expect(await album()).toEqual({ "en:e": 20, "en:q": 1, "ru:я": 5 });
    // a guest has no album
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
    clock.ms += 300;
    const guest = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: nextId(), x: 0, y: 1, z: 0, type: "rubber_duck", rot: 0, price: 1 } });
    expect(guest.body.error.code).toBe("NOT_ENOUGH_LETTERS");
  });

  it("a retry with the same id answers the stored outcome without paying again; another payload under that id is refused", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    const body = { requestId: "same-request-1", x: 0, y: 0, z: 0, type: "grass", rot: 0, price: 10 };
    const first = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body });
    const again = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.change).toEqual(first.body.change);
    expect((await wallet(a.id))!.balance).toBe(90);
    const other = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body: { ...body, x: 1 } });
    expect(other.body.error.code).toBe("REQUEST_REUSED");
    expect((await wallet(a.id))!.balance).toBe(90);
  });

  it("an own build can be undone within seconds, refunded once; later, for others or under a block it cannot", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    const b = await player(app, clock, "b@example.test", 100);
    await build(app, clock, a, 0, 0, 0);
    const brick = (await build(app, clock, a, 0, 1, 0)).body.change[0];
    expect((await wallet(a.id))!.balance).toBe(100 - 10 - 15);
    // somebody else cannot take it back
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: b.jar, body: { requestId: nextId(), actionId: brick } })).body.error.code).toBe("UNDO_EXPIRED");
    clock.ms += 2000;
    const body = { requestId: nextId(), actionId: brick };
    const r = await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body });
    expect(r.status).toBe(201);
    expect(r.body.change[1]).toBe("destroy");
    expect(await blockAt(0, 1, 0)).toBeNull();
    expect((await wallet(a.id))!.balance).toBe(100 - 10);
    expect((await wallet(a.id))!.built).toBe(1);
    // the same request again: the stored outcome, no second refund
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body })).status).toBe(200);
    expect((await wallet(a.id))!.balance).toBe(100 - 10);
    // land with a block on it cannot be undone; an old build neither
    const ground = (await blockAt(0, 0, 0))!.id;
    await build(app, clock, a, 0, 1, 0);
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: ground } })).body.error.code).toMatch(/FOUNDATION_IN_USE|UNDO_EXPIRED/);
    const late = (await build(app, clock, a, 1, 0, 0)).body.change[0];
    // D152: half a minute later it still can (the page undoes up to five builds one after another); past the minute and its grace, no
    const mid = (await build(app, clock, a, 2, 0, 0)).body.change[0];
    clock.ms += 30_000;
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: mid } })).status).toBe(201);
    clock.ms += 46_000;
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: late } })).body.error.code).toBe("UNDO_EXPIRED");
    expect((await meta())!.blocks).toBe(3);
    // build and undo again and again: the Builders figure counts this person once
    expect((await meta())!.builders).toBe(1);
  });

  it("D129: no floating leftovers, nothing on a road, at most 60 high", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    const pillar: number[] = [];
    for (let y = 1; y <= 4; y++) pillar.push((await build(app, clock, a, 0, y, 0)).body.change[0]);
    const arm = (await build(app, clock, a, 1, 4, 0)).body.change[0];
    // the middle of the pillar holds the arm: refused, nothing charged
    const before = (await wallet(a.id))!.balance;
    const r = await destroy(app, clock, a, pillar[1]!, 0, 2, 0, "red_brick");
    expect(r.body.error.code).toBe("WOULD_FLOAT");
    expect((await wallet(a.id))!.balance).toBe(before);
    // the free end goes; then the top, then the pillar from the top down
    expect((await destroy(app, clock, a, arm, 1, 4, 0, "red_brick")).status).toBe(201);
    expect((await destroy(app, clock, a, pillar[3]!, 0, 4, 0, "red_brick")).status).toBe(201);
    // a road tile: nothing on it, and no road under a block
    await build(app, clock, a, 1, 1, 0, "asphalt");
    expect((await build(app, clock, a, 1, 2, 0)).body.error.code).toBe("ON_FLAT");
    expect((await build(app, clock, a, 0, 4, 0, "slab_stone")).status).toBe(201);
    // height limit
    for (let y = 1; y <= 60; y++) if (!(await blockAt(1, y, 0))) await build(app, clock, a, 1, y, 0);
    expect((await build(app, clock, a, 0, 61, 0)).body.error.code).toBe("OUT_OF_BOUNDS");
  });

  it("D206: above a floor tile a block hangs on a wall beside it, not on the tile alone", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    await build(app, clock, a, 2, 0, 0);
    await build(app, clock, a, 0, 1, 0, "oak_parquet");
    await build(app, clock, a, 2, 1, 0, "oak_parquet");
    await build(app, clock, a, 1, 1, 0);
    await build(app, clock, a, 1, 2, 0);
    // both tiles touch the wall at (1, 2, 0); the stairs stand at their normal height, and a block may go on top
    expect((await build(app, clock, a, 2, 2, 0, "stairs_wood")).status).toBe(201);
    expect((await build(app, clock, a, 0, 2, 0, "stairs_wood")).status).toBe(201);
    expect((await build(app, clock, a, 0, 3, 0)).status).toBe(201);
  });

  it("D206: a floor tile goes under stairs already hanging on a wall", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    await build(app, clock, a, 1, 1, 0);
    await build(app, clock, a, 1, 2, 0);
    expect((await build(app, clock, a, 0, 2, 0, "stairs_wood")).status).toBe(201);
    expect((await build(app, clock, a, 0, 1, 0, "oak_parquet")).status).toBe(201);
  });

  it("D206: a block over a floor tile with no wall beside it is refused", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 0, 1, 0, "oak_parquet");
    expect((await build(app, clock, a, 0, 2, 0, "stairs_wood")).body.error.code).toBe("ON_FLAT");
  });

  it("D143: wall decor hangs on a full block behind it, also above a floor", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 0, 0, 1);
    await build(app, clock, a, 1, 0, 0);
    await build(app, clock, a, 0, 1, 0);
    await build(app, clock, a, 0, 2, 0);
    await build(app, clock, a, 1, 1, 0, "column_white");
    await build(app, clock, a, 0, 1, 1, "sidewalk");
    // turned away from the wall: nothing behind it
    expect((await build(app, clock, a, 0, 2, 1, "painting_landscape", { rot: 2 })).body.error.code).toBe("NO_WALL");
    // facing out from the wall at (0, 2, 0), over the sidewalk: allowed
    expect((await build(app, clock, a, 0, 2, 1, "painting_landscape", { rot: 0 })).status).toBe(201);
    expect((await blockAt(0, 2, 1))!.rot).toBe(0);
    // a column is not a wall
    await build(app, clock, a, 1, 0, 1);
    expect((await build(app, clock, a, 1, 1, 1, "wall_lantern", { rot: 0 })).body.error.code).toBe("NO_WALL");
    // D144: the wall holding the painting stays until the painting goes, nothing charged meanwhile
    const wall = (await blockAt(0, 2, 0))!;
    const painting = (await blockAt(0, 2, 1))!;
    const before = (await wallet(a.id))!.balance;
    expect((await destroy(app, clock, a, wall.id, 0, 2, 0, "red_brick")).body.error.code).toBe("HOLDS_DECOR");
    expect((await wallet(a.id))!.balance).toBe(before);
    expect((await destroy(app, clock, a, painting.id, 0, 2, 1, "painting_landscape")).status).toBe(201);
    expect((await destroy(app, clock, a, wall.id, 0, 2, 0, "red_brick")).status).toBe(201);
  });

  it("D154: the inner corner of two walls holds decor on each wall, never two on one wall or a block with decor", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 10_000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    await build(app, clock, a, 0, 0, 1);
    await build(app, clock, a, 1, 0, 1);
    // walls at -z (rot 0) and at -x (rot 1) of the corner cell (1, 1, 1)
    await build(app, clock, a, 1, 1, 0);
    await build(app, clock, a, 0, 1, 1);
    expect((await build(app, clock, a, 1, 1, 1, "ivy", { rot: 0 })).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 1, "painting_landscape", { rot: 1 })).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 1, "wall_clock", { rot: 0 })).body.error.code).toBe("CELL_OCCUPIED");
    expect((await build(app, clock, a, 1, 1, 1)).body.error.code).toBe("CELL_OCCUPIED");
    const cell = await db.prepare("SELECT id, type, rot, slot FROM world_blocks WHERE x = 1 AND y = 1 AND z = 1 ORDER BY id").all<Record<string, any>>();
    expect(cell.results.map((r) => [r.type, r.rot, r.slot])).toEqual([["ivy", 0, 1], ["painting_landscape", 1, 2]]);
    // the second piece holds its own wall
    const wall = (await blockAt(0, 1, 1))!;
    expect((await destroy(app, clock, a, wall.id, 0, 1, 1, "red_brick")).body.error.code).toBe("HOLDS_DECOR");
    // a block held up only by the corner cell: one piece may go, the other keeps the cell
    expect((await build(app, clock, a, 1, 2, 1)).status).toBe(201);
    expect((await destroy(app, clock, a, cell.results[1]!.id, 1, 1, 1, "painting_landscape")).status).toBe(201);
    expect((await destroy(app, clock, a, wall.id, 0, 1, 1, "red_brick")).status).toBe(201);
    // with that wall gone, nothing hangs on it
    expect((await build(app, clock, a, 1, 1, 1, "wall_clock", { rot: 1 })).body.error.code).toBe("NO_WALL");
  });

  it("two copies of one request in parallel: one change, one charge, both answers succeed; an unknown stored type is never priced by the client", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    const body = { requestId: "parallel-req-1", x: 0, y: 0, z: 0, type: "grass", rot: 0, price: 10 };
    const both = await Promise.all([1, 2].map(() => raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect((await wallet(a.id))!.balance).toBe(90);
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (999999, 0, 1, 0, 0, 0, 'retired_type', 0, NULL, 'x')").run();
    const r = await destroy(app, clock, a, 999999, 0, 1, 0, "grass", { price: 1 });
    expect(r.body.error.code).toBe("STALE_TARGET");
    expect((await wallet(a.id))!.balance).toBe(90);
  });

  it("a stale block id never removes the newer block in the same cell; a changed price is refused, not charged", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    const old = (await build(app, clock, a, 0, 1, 0)).body.change[7];
    expect((await destroy(app, clock, a, old, 0, 1, 0, "red_brick")).status).toBe(201);
    const fresh = (await build(app, clock, a, 0, 1, 0)).body.change[7];
    expect(fresh).not.toBe(old);
    const before = (await wallet(a.id))!.balance;
    expect((await destroy(app, clock, a, old, 0, 1, 0, "red_brick")).body.error.code).toBe("STALE_TARGET");
    expect((await blockAt(0, 1, 0))!.id).toBe(fresh);
    expect((await build(app, clock, a, 0, 2, 0, "red_brick", { price: 12 })).body.error.code).toBe("PRICE_CHANGED");
    // past the free minute (D148)
    clock.ms += 80_000;
    expect((await destroy(app, clock, a, fresh, 0, 1, 0, "red_brick", { price: 15 })).body.error.code).toBe("PRICE_CHANGED");
    expect((await wallet(a.id))!.balance).toBe(before);
  });

  it("destroying costs half for one's own blocks (no limit) and 3x for other people's (limited per day)", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.prepare("UPDATE world_meta SET foreign_destroy_limit = 2 WHERE id = 1").run();
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    const ids: number[] = [];
    for (let y = 1; y <= 4; y++) ids.push((await build(app, clock, a, 0, y, 0)).body.change[7]);
    // D151: on top of somebody else's block a block costs twice
    expect((await build(app, clock, b, 0, 5, 0)).body.error.code).toBe("PRICE_CHANGED");
    const own = (await build(app, clock, b, 0, 5, 0, "red_brick", { price: 30 })).body.change[7];
    // past the free minute (D148)
    clock.ms += 80_000;
    // own blocks do not count against the limit
    expect((await destroy(app, clock, b, own, 0, 5, 0, "red_brick")).status).toBe(201);
    const r1 = await destroy(app, clock, b, ids[3]!, 0, 4, 0, "red_brick");
    expect(r1.status).toBe(201);
    // own: 30 to build on A's tower, 8 (half of 15, rounded up) to remove; somebody else's: 45
    expect(r1.body.wallet.balance).toBe(1000 - 30 - 8 - 45);
    expect((await destroy(app, clock, b, ids[2]!, 0, 3, 0, "red_brick")).status).toBe(201);
    const third = await destroy(app, clock, b, ids[1]!, 0, 2, 0, "red_brick");
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("DESTROY_LIMIT");
    expect(third.body.error.details.retryAt).toBeTruthy();
    expect((await wallet(b.id))!.balance).toBe(1000 - 30 - 8 - 45 * 2);
    // a day later the limit is free again
    clock.ms += 86_400_000;
    expect((await destroy(app, clock, b, ids[1]!, 0, 2, 0, "red_brick")).status).toBe(201);
    // the author is untouched (no refund, no reward)
    expect((await wallet(a.id))!.balance).toBe(1000 - 10 - 4 * 15);
  });

  it("one's own blocks can be taken down without any limit, for half their price; the price of a block built by somebody else is refused at the own rate", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.prepare("UPDATE world_meta SET foreign_destroy_limit = 1 WHERE id = 1").run();
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    const ids: number[] = [];
    for (let y = 1; y <= 6; y++) ids.push((await build(app, clock, a, 0, y, 0)).body.change[7]);
    const before = (await wallet(a.id))!.balance;
    // past the free minute (D148)
    clock.ms += 80_000;
    // a whole house of one's own: six removals with a limit of one for others
    for (let y = 6; y >= 1; y--) {
      const r = await destroy(app, clock, a, ids[y - 1]!, 0, y, 0, "red_brick");
      expect(r.status).toBe(201);
    }
    expect(before - (await wallet(a.id))!.balance).toBe(6 * 8);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_actions WHERE kind = 'destroy' AND foreign_destroy = 1").first<{ c: number }>())!.c).toBe(0);
    // a block of 10 points costs 5 to remove, 30 for somebody else
    const grass = (await build(app, clock, a, 1, 0, 0)).body.change[7];
    const wrong = await destroy(app, clock, b, grass, 1, 0, 0, "grass", { price: 5 });
    expect(wrong.body.error.code).toBe("PRICE_CHANGED");
    expect(wrong.body.error.details.price).toBe(30);
    clock.ms += 80_000;
    const own = await destroy(app, clock, a, grass, 1, 0, 0, "grass");
    expect(own.status).toBe(201);
    expect(own.body.wallet.balance).toBe(before - 6 * 8 - 10 - 5);
  });

  it("the block info says whether the block is yours; the starting island and guests never are", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    const b = await player(app, clock, "b@example.test", 100);
    const id = (await build(app, clock, a, 0, 0, 0)).body.change[7];
    expect((await raw(app, "GET", `/api/v1/world/block/${id}`, { jar: a.jar })).body.mine).toBe(true);
    expect((await raw(app, "GET", `/api/v1/world/block/${id}`, { jar: b.jar })).body.mine).toBe(false);
    expect((await raw(app, "GET", `/api/v1/world/block/${id}`, {})).body.mine).toBe(false);
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (-5, 3, 0, 0, 0, 0, 'grass', 0, NULL, 'x')").run();
    expect((await raw(app, "GET", "/api/v1/world/block/-5", { jar: a.jar })).body.mine).toBe(false);
    // a block of nobody (the island) costs the full rate for everyone
    expect((await destroy(app, clock, a, -5, 3, 0, 0, "grass", { price: 5 })).body.error.code).toBe("PRICE_CHANGED");
  });

  it("parallel requests: two players on one cell, two tabs on one balance, foundation removal against a build above", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 25);
    const b = await player(app, clock, "b@example.test", 100);
    await build(app, clock, b, 0, 0, 0);
    clock.ms += 300;
    const same = await Promise.all([a, b].map((p) => raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x: 1, y: 0, z: 0, type: "grass", rot: 0, price: 10 } })));
    expect(same.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await count("world_blocks", "x = 1 AND y = 0 AND z = 0")).toBe(1);
    const spent = (await wallet(a.id))!.balance + (await wallet(b.id))!.balance;
    expect(spent).toBe(25 + 90 - 10);
    // two tabs of a, 150 or 250 left: never below zero, the debits equal what was built
    const before = (await wallet(a.id))!.balance;
    clock.ms += 300;
    const tabs = await Promise.all([[0, 1], [0, -1], [1, 1], [-1, 0]].map(([x, z]) => raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body: { requestId: nextId(), x: x!, y: 0, z: z!, type: "grass", rot: 0, price: 10 } })));
    const won = tabs.filter((r) => r.status === 201).length;
    expect((await wallet(a.id))!.balance).toBe(before - 10 * won);
    expect((await wallet(a.id))!.balance).toBeGreaterThanOrEqual(0);
    // foundation removal against a build on it
    await give(b.id, 500);
    const base = (await blockAt(0, 0, 0))!;
    clock.ms += 300;
    const race = await Promise.all([
      raw(app, "POST", "/api/v1/world/destroy", { jar: b.jar, body: { requestId: nextId(), blockId: base.id, x: 0, y: 0, z: 0, price: 30 } }),
      raw(app, "POST", "/api/v1/world/build", { jar: b.jar, body: { requestId: nextId(), x: 0, y: 1, z: 0, type: "red_brick", rot: 0, price: 15 } }),
    ]);
    const tower = await blockAt(0, 1, 0);
    const ground = await blockAt(0, 0, 0);
    expect(Boolean(tower) && !ground).toBe(false);
    expect(race.filter((r) => r.status === 201).length).toBe(1);
  });

  it("D148: one's own block removed within a minute is taken back free, its price returned; later it costs half; never somebody else's", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    const ground = (await build(app, clock, a, 0, 0, 0)).body.change[7];
    const brick = (await build(app, clock, a, 0, 1, 0)).body.change[7];
    const before = (await wallet(a.id))!.balance;
    clock.ms += 55_000;
    const body = { requestId: nextId(), blockId: brick, x: 0, y: 1, z: 0, price: 8 };
    const r = await raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body });
    expect(r.status).toBe(201);
    expect(r.body.change[1]).toBe("destroy");
    expect(r.body.wallet.balance).toBe(before + 15);
    expect(await blockAt(0, 1, 0)).toBeNull();
    // a retry of the same request answers the stored outcome and pays nothing twice
    const again = await raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body });
    expect(again.status).toBe(200);
    expect((await wallet(a.id))!.balance).toBe(before + 15);
    // the land under it, still fresh, is taken back too (nothing stands on it any more)
    expect((await destroy(app, clock, a, ground, 0, 0, 0, "grass")).status).toBe(201);
    expect((await wallet(a.id))!.balance).toBe(before + 15 + 10);
    // somebody else's fresh block costs the full rate; one's own after the minute costs half
    await build(app, clock, a, 0, 0, 0);
    const other = (await build(app, clock, b, 0, 1, 0)).body.change[7];
    // D151: on top of B's block it costs twice
    const late = (await build(app, clock, a, 0, 2, 0, "red_brick", { price: 30 })).body.change[7];
    expect((await destroy(app, clock, a, other, 0, 1, 0, "red_brick", { price: 8 })).body.error.code).toBe("PRICE_CHANGED");
    clock.ms += 80_000;
    const w = (await wallet(a.id))!.balance;
    const requestId = "destroy-requote";
    const wrongQuote = await destroy(app, clock, a, late, 0, 2, 0, "red_brick", { requestId, price: 45 });
    expect(wrongQuote.body.error).toMatchObject({ code: "PRICE_CHANGED", details: { price: 8 } });
    expect((await wallet(a.id))!.balance).toBe(w);
    expect((await destroy(app, clock, a, late, 0, 2, 0, "red_brick", { requestId, price: 8 })).status).toBe(201);
    expect((await destroy(app, clock, a, late, 0, 2, 0, "red_brick", { requestId, price: 8 })).status).toBe(200);
    expect((await wallet(a.id))!.balance).toBe(w - 8);
  });

  it("a burst of changes is limited; read-only and no-destroy modes and a blocked account change nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    clock.ms += 3000;
    const codes: number[] = [];
    for (let x = 1; x <= 9; x++) codes.push((await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, body: { requestId: nextId(), x, y: 0, z: 0, type: "grass", rot: 0, price: 10 } })).status);
    expect(codes.slice(0, 8).every((s) => s === 201)).toBe(true);
    expect(codes[8]).toBe(429);
    clock.ms += 80_000;
    await db.prepare("UPDATE world_meta SET mode = 'no_destroy' WHERE id = 1").run();
    const base = (await blockAt(9 - 1, 0, 0))!;
    expect((await destroy(app, clock, a, base.id, base.x, 0, 0, "grass")).body.error.code).toBe("WORLD_DESTROY_OFF");
    expect((await build(app, clock, a, 0, 1, 0)).status).toBe(201);
    await db.prepare("UPDATE world_meta SET mode = 'read_only' WHERE id = 1").run();
    expect((await build(app, clock, a, 0, 2, 0)).body.error.code).toBe("WORLD_READ_ONLY");
    await db.prepare("UPDATE world_meta SET mode = 'open' WHERE id = 1").run();
    await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(a.id).run();
    expect((await build(app, clock, a, 0, 2, 0)).body.error.code).toBe("WORLD_BLOCKED");
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body.canEdit).toBe(false);
    // lessons still pay a blocked account
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar: a.jar, body: {} })).body;
    const before = (await wallet(a.id))!.balance;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar: a.jar, body: typed(clock, plan, 150) })).status).toBe(200);
    expect((await wallet(a.id))!.balance).toBe(before + lessonText(plan.tokens).length);
  });
});

describe("TypeWorld sync, audit and deletion", () => {
  it("chunks and changes: a snapshot, then deltas after it; an emptied chunk answers empty", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, -1, 0, 0);
    const snap = (await raw(app, "GET", "/api/v1/world/chunks?keys=0:0,-1:0,5:5")).body;
    expect(snap.chunks.map((c: any) => c.data.length / 5)).toEqual([1, 1, 0]);
    expect(unpackChunk(-1, 0, snap.chunks[1].types, snap.chunks[1].data)).toMatchObject([{ x: -1, y: 0, z: 0, type: "grass", rot: 0 }]);
    const since = snap.revision;
    const neg = (await blockAt(-1, 0, 0))!;
    await destroy(app, clock, a, neg.id, -1, 0, 0, "grass");
    await build(app, clock, a, 0, 1, 0);
    const changes = (await raw(app, "GET", `/api/v1/world/changes?since=${since}`)).body;
    expect(changes.changes.map((c: any) => [c[1], c[2], c[3], c[4]])).toEqual([["destroy", -1, 0, 0], ["build", 0, 1, 0]]);
    expect(changes.changes[0][7]).toBe(neg.id);
    expect(changes.more).toBe(false);
    expect(changes.revision).toBe(changes.changes[1][0]);
    // another person sees who built (for a short highlight), never the removal; the builder's own poll carries no names
    const aName = (await db.prepare('SELECT name FROM "user" WHERE id = ?1').bind(a.id).first<{ name: string }>())!.name;
    expect(changes.who).toEqual([[changes.changes[1][0], aName]]);
    expect((await raw(app, "GET", `/api/v1/world/changes?since=${since}`, { jar: a.jar })).body.who).toBeUndefined();
    // a person hidden from Top (anomaly guard, suspension) is not named either: the block still flashes
    await db.prepare("INSERT INTO leaderboard(user_id, seed, hidden, updated_at) VALUES (?1, 'u-test-seed', 1, '2026-12-01T00:00:00.000Z') ON CONFLICT(user_id) DO UPDATE SET hidden = 1").bind(a.id).run();
    expect((await raw(app, "GET", `/api/v1/world/changes?since=${since}`)).body.who).toEqual([[changes.changes[1][0], null]]);
    expect((await raw(app, "GET", `/api/v1/world/changes?since=${changes.revision}`)).body.changes).toEqual([]);
    expect((await raw(app, "GET", "/api/v1/world/chunks?keys=-1:0")).body.chunks[0].data).toEqual([]);
    expect((await raw(app, "GET", "/api/v1/world/chunks?keys=a:b")).status).toBe(400);
    const coast = (await raw(app, "GET", "/api/v1/world/state?coast=1")).body;
    expect(coast.landChunks).toEqual([[0, 0, 1]]);
  });

  it("tiles: keys for the asked tiles, one answer per key (cached, the same for everybody), an old key sent on, own blocks only to their builder", async () => {
    const clock = start();
    const stored = new Map<string, Response>();
    const app = makeApp(clock, { tileCache: { match: async (k) => stored.get(k)?.clone(), put: async (k, r) => void stored.set(k, r) } });
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, -1, 0, 0);
    await build(app, clock, a, 0, 0, 1);
    // tile 0:0 holds chunk 0:0 (cells 0..63), tile -1:0 holds chunk -1:0; tile 5:5 is sea
    const index = (await raw(app, "GET", "/api/v1/world/tiles?tiles=0:0,-1:0,5:5", { jar: a.jar })).body;
    expect(index.tiles.map((t: any) => `${t[0]}:${t[1]}`).sort()).toEqual(["-1:0", "0:0"]);
    expect(index.mine.length).toBe(3);
    const other = (await raw(app, "GET", "/api/v1/world/tiles?tiles=0:0,-1:0", { jar: b.jar })).body;
    expect(other.mine).toEqual([]);
    const guest = (await raw(app, "GET", "/api/v1/world/tiles?tiles=0:0")).body;
    expect(guest.mine).toBeUndefined();
    const key0 = index.tiles.find((t: any) => t[0] === 0)[2];
    const tile = await raw(app, "GET", `/api/v1/world/tile/0/0/${key0}`);
    expect(tile.status).toBe(200);
    expect(tile.res.headers.get("Cache-Control")).toMatch(/^public, max-age=\d+, immutable$/);
    expect(tile.body.chunks.length).toBe(16);
    expect(tile.body.chunks.reduce((s: number, c: any) => s + c.data.length / 5, 0)).toBe(2);
    expect(JSON.stringify(tile.body)).not.toContain(a.id);
    // the second ask is the cached answer (no database read)
    await db.prepare("UPDATE world_blocks SET type = 'sand' WHERE x = 0 AND z = 1").run();
    expect((await raw(app, "GET", `/api/v1/world/tile/0/0/${key0}`)).body).toEqual(tile.body);
    // a change gives the tile a new key; the old key is sent on to it
    await build(app, clock, b, 1, 0, 0);
    const key1 = (await raw(app, "GET", "/api/v1/world/tiles?tiles=0:0")).body.tiles[0][2];
    expect(key1).not.toBe(key0);
    stored.clear();
    const moved = await raw(app, "GET", `/api/v1/world/tile/0/0/${index.tiles.find((t: any) => t[0] === 0)[2].replace(/\.\d+$/, ".999")}`);
    expect(moved.status).toBe(307);
    expect(moved.res.headers.get("Location")).toBe(`/api/v1/world/tile/0/0/${key1}`);
    expect(moved.res.headers.get("Cache-Control")).toBe("no-store");
    // a removal changes the key too, also when the block count comes back to an earlier number
    const one = (await blockAt(1, 0, 0))!;
    await destroy(app, clock, b, one.id, 1, 0, 0, "grass");
    const key2 = (await raw(app, "GET", "/api/v1/world/tiles?tiles=0:0")).body.tiles[0][2];
    expect(new Set([key0, key1, key2]).size).toBe(3);
    expect((await raw(app, "GET", "/api/v1/world/tile/5/5/1.1.1")).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/world/tile/0/0/abc")).status).toBe(400);
    expect((await raw(app, "GET", "/api/v1/world/tiles?tiles=x:1")).status).toBe(400);
  });

  it("pointing at a block tells its author's public name and time, never an id; the island and deleted authors have no name", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    await build(app, clock, a, 0, 0, 0);
    const id = (await blockAt(0, 0, 0))!.id;
    await db.prepare('UPDATE "user" SET name = ?2 WHERE id = ?1').bind(a.id, "Ada").run();
    const info = (await raw(app, "GET", `/api/v1/world/block/${id}`)).body;
    expect(info).toMatchObject({ id, type: "grass", creatorName: "Ada", island: false });
    expect(info.createdAt).toMatch(/^2026-/);
    expect(JSON.stringify(info)).not.toContain(a.id);
    // no sign-in is needed to look
    expect((await raw(app, "GET", `/api/v1/world/block/${id}`, { jar: new Jar() })).status).toBe(200);
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (-7, 5, 0, 5, 0, 0, 'sand', 0, NULL, 'x')").run();
    expect((await raw(app, "GET", "/api/v1/world/block/-7")).body).toMatchObject({ creatorName: null, island: true });
    // a block put in by the operator without any build action is signed "admin", not with the account it is filed under
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (900001, 6, 0, 6, 0, 0, 'sand', 0, ?1, 'x')").bind(a.id).run();
    const seeded = (await raw(app, "GET", "/api/v1/world/block/900001")).body;
    expect(seeded).toMatchObject({ admin: true, creatorName: null, island: false });
    expect(info).not.toHaveProperty("admin");
    expect((await raw(app, "GET", "/api/v1/world/block/424242")).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/world/block/abc")).status).toBe(400);
  });

  it("the audit is append-only; an account deletion keeps the blocks and forgets the person", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 100);
    await build(app, clock, a, 0, 0, 0);
    await expect(db.prepare("DELETE FROM world_actions").run()).rejects.toThrow();
    await expect(db.prepare("UPDATE world_actions SET price = 1").run()).rejects.toThrow();
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = (await raw(app, "POST", "/api/v1/account/delete", { jar: a.jar, body: { confirm: "DELETE" } })).body?.done === true;
    expect(done).toBe(true);
    expect(await wallet(a.id)).toBeNull();
    expect((await blockAt(0, 0, 0))!.creator_id).toBeNull();
    expect(await count("world_actions", `owner_id = '${a.id}'`)).toBe(0);
    expect(await count("world_actions")).toBe(1);
    expect((await meta())!.builders).toBe(1);
  });
});

describe("D151: administrators, bans, fair removals, the first view and bridges", () => {
  const makeAdmin = (id: string) => db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();

  it("an administrator in admin mode builds and removes without points, starts islands anywhere, and the blocks are signed admin", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    const boss = await player(app, clock, "boss@example.test");
    await build(app, clock, a, 0, 0, 0);
    const tower = (await build(app, clock, a, 0, 1, 0)).body.change[7];
    // without the role the flag is refused, and nothing is written
    const refused = await build(app, clock, boss, 50, 0, 50, "grass", { admin: true });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("NOT_ADMIN");
    await makeAdmin(boss.id);
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: boss.jar })).body).toMatchObject({ admin: true, canEdit: true, blocked: false });
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body.admin).toBe(false);
    // an island far from any land, with no points at all
    const island = await build(app, clock, boss, 50, 0, 50, "grass", { admin: true });
    expect(island.status).toBe(201);
    const top = await build(app, clock, boss, 50, 1, 50, "red_brick", { admin: true, price: 1 });
    expect(top.status).toBe(201);
    expect((await db.prepare("SELECT rule, price FROM world_actions WHERE id = ?1").bind(top.body.change[0]).first<Record<string, any>>())).toMatchObject({ rule: "admin", price: 15 });
    // without admin mode it is an ordinary build: the points apply (this administrator has none)
    expect((await build(app, clock, boss, 60, 0, 60)).body.error.code).toBe("NOT_ENOUGH_POINTS");
    const info = (await raw(app, "GET", `/api/v1/world/block/${top.body.change[7]}`)).body;
    expect(info).toMatchObject({ admin: true, creatorName: null });
    // removing somebody else's block: free, not counted against the daily limit
    clock.ms += 80_000;
    const gone = await destroy(app, clock, boss, tower, 0, 1, 0, "red_brick", { admin: true, price: 15 });
    expect(gone.status).toBe(201);
    expect(await count("world_actions", "foreign_destroy = 1")).toBe(0);
    expect(await wallet(boss.id)).toBeNull();
    // the trigger checks the role too
    await expect(
      db.prepare("INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms, rule) VALUES (?1, 'manual-1', 'build', 70, 0, 70, 4, 4, 'grass', 0, 10, 'x', 1, 'admin')").bind(a.id).run(),
    ).rejects.toThrow(/NOT_ADMIN/);
    // an undo of an admin build gives no points back
    const fresh = await build(app, clock, boss, 51, 0, 50, "grass", { admin: true });
    const undone = await raw(app, "POST", "/api/v1/world/undo", { jar: boss.jar, body: { requestId: nextId(), actionId: fresh.body.change[0] } });
    expect(undone.status).toBe(201);
    expect(await wallet(boss.id)).toBeNull();
  });

  it("an administrator bans and unbans by name; a banned account still looks but cannot change anything; others never see the routes", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    const boss = await player(app, clock, "boss@example.test");
    await db.prepare('UPDATE "user" SET name = ?2 WHERE id = ?1').bind(a.id, "Vandal_50%").run();
    await build(app, clock, a, 0, 0, 0);
    // a person without the role: the unknown-route answer
    expect((await raw(app, "GET", "/api/v1/world/admin/users?q=van", { jar: a.jar })).status).toBe(404);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: a.jar, body: { userId: boss.id, banned: true } })).status).toBe(404);
    await makeAdmin(boss.id);
    const found = (await raw(app, "GET", "/api/v1/world/admin/users?q=dal_5", { jar: boss.jar })).body.users;
    expect(found).toEqual([{ id: a.id, name: "Vandal_50%", built: 1, banned: false }]);
    // LIKE's own characters are matched literally
    expect((await raw(app, "GET", "/api/v1/world/admin/users?q=%25", { jar: boss.jar })).body.users.map((u: any) => u.id)).toEqual([a.id]);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: a.id, banned: true } })).status).toBe(200);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: boss.id, banned: true } })).status).toBe(403);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: "nobody", banned: true } })).status).toBe(404);
    const bans = (await raw(app, "GET", "/api/v1/world/admin/bans", { jar: boss.jar })).body.users;
    expect(bans).toHaveLength(1);
    expect(bans[0]).toMatchObject({ id: a.id, name: "Vandal_50%", banned: true });
    const state = (await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body;
    expect(state).toMatchObject({ blocked: true, canEdit: false });
    expect((await build(app, clock, a, 1, 0, 0)).body.error.code).toBe("WORLD_BLOCKED");
    // looking is still open
    expect((await raw(app, "GET", "/api/v1/world/chunks?keys=0:0", { jar: a.jar })).status).toBe(200);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: a.id, banned: false } })).status).toBe(200);
    expect((await build(app, clock, a, 1, 0, 0)).status).toBe(201);
  });

  it("an addition put onto one's building later is removed at its build price, outside the daily limit; the ceiling is 15", async () => {
    const clock = start();
    const app = makeApp(clock);
    expect((await meta())!.foreign_destroy_limit).toBe(15);
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    await build(app, clock, a, 2, 0, 0);
    await build(app, clock, a, 0, 1, 0);
    await build(app, clock, a, 2, 1, 0);
    // B fills the gap between A's two walls (land below is common: a plain build) and adds a block on top of A's wall (twice the price)
    const gapRes = await build(app, clock, b, 1, 1, 0);
    expect(gapRes.body.error ?? null).toBeNull();
    const gap = gapRes.body.change[7];
    const onTop = (await build(app, clock, b, 0, 2, 0, "red_brick", { price: 30 })).body.change[7];
    clock.ms += 80_000;
    // 3x would be 45: A pays 15 for each, and nothing counts against the limit
    expect((await destroy(app, clock, a, onTop, 0, 2, 0, "red_brick")).body.error.code).toBe("PRICE_CHANGED");
    const before = (await wallet(a.id))!.balance;
    const r1 = await destroy(app, clock, a, onTop, 0, 2, 0, "red_brick", { price: 15 });
    expect(r1.status).toBe(201);
    const r2 = await destroy(app, clock, a, gap, 1, 1, 0, "red_brick", { price: 15 });
    expect(r2.status).toBe(201);
    expect(before - (await wallet(a.id))!.balance).toBe(30);
    expect(await count("world_actions", "rule = 'restore' AND foreign_destroy = 0")).toBe(2);
    // B taking A's wall down is the full rate
    const wall = (await blockAt(2, 1, 0))!.id;
    expect((await destroy(app, clock, b, wall, 2, 1, 0, "red_brick", { price: 15 })).body.error.code).toBe("PRICE_CHANGED");
    // a page may not claim the cheap rule for itself
    await expect(
      db
        .prepare("INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, foreign_destroy, created_at, created_ms, rule) VALUES (?1, 'manual-2', 'destroy', 2, 1, 0, 0, 0, 'red_brick', 0, 15, ?2, ?3, 1, 'x', 1, 'restore')")
        .bind(b.id, wall, a.id)
        .run(),
    ).rejects.toThrow(/STALE_TARGET/);
  });

  it("a builder's first view opens at their newest block; chunks tell the signed-in person which blocks are theirs", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    await build(app, clock, a, 1, 0, 0);
    const bs = (await build(app, clock, b, 2, 0, 0)).body.change[7];
    expect((await raw(app, "GET", "/api/v1/world/state?coast=1", { jar: a.jar })).body.home).toEqual([1, 0]);
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body.home).toBeUndefined();
    expect((await raw(app, "GET", "/api/v1/world/state?coast=1", { jar: new Jar() })).body.home).toBeUndefined();
    const chunks = (await raw(app, "GET", "/api/v1/world/chunks?keys=0:0", { jar: b.jar })).body;
    expect(chunks.mine).toEqual([bs]);
    expect((await raw(app, "GET", "/api/v1/world/chunks?keys=0:0", { jar: new Jar() })).body.mine).toBeUndefined();
  });

  it("a bridge goes over the water next to land, land may follow it, and nothing stands on it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    expect((await build(app, clock, a, 1, 1, 0, "bridge_wood")).body.error.code).toBe("BRIDGE_AT_SEA_LEVEL");
    expect((await build(app, clock, a, 1, 0, 0, "bridge_wood")).status).toBe(201);
    expect((await build(app, clock, a, 2, 0, 0, "bridge_stone", { rot: 1 })).status).toBe(201);
    expect((await build(app, clock, a, 3, 0, 0, "grass")).status).toBe(201);
    expect((await build(app, clock, a, 1, 1, 0)).body.error.code).toBe("ON_FLAT");
  });

  it("a boat or a buoy floats anywhere within four cells of land without touching it: further out, or carried by another boat, is refused; a bridge extends the land", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 1000);
    await build(app, clock, a, 0, 0, 0);
    expect((await build(app, clock, a, 3, 0, 0, "rowboat")).status).toBe(201);
    expect((await build(app, clock, a, 4, 0, 4, "buoy")).status).toBe(201);
    for (const [x, z] of [[5, 0], [4, 5], [7, 0]] as const) {
      const far = await build(app, clock, a, x, z === 0 ? 0 : 0, z, "rowboat");
      expect(far.status).toBe(422);
      expect(far.body.error.code).toBe("TOO_FAR_FROM_LAND");
    }
    // a bridge is land for this rule: a boat floats four cells past its end, and no further
    for (let z = 1; z <= 3; z++) expect((await build(app, clock, a, 0, 0, -z, "bridge_wood")).status).toBe(201);
    expect((await build(app, clock, a, 0, 0, -7, "rowboat")).status).toBe(201);
    expect((await build(app, clock, a, 0, 0, -8, "rowboat")).body.error.code).toBe("TOO_FAR_FROM_LAND");
    // land still has to touch land
    expect((await build(app, clock, a, 9, 0, 9)).body.error.code).toBe("NO_ADJACENT_LAND");
  });
});

describe("D151: the changes feed names the caller's own blocks", () => {
  it("to its builder only, so another tab knows the price of removing them", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "tab@example.test", 500);
    const b = await player(app, clock, "else@example.test", 500);
    const id = (await build(app, clock, a, 0, 0, 0)).body.change[7] as number;
    const changes = (jar: Jar) => raw(app, "GET", "/api/v1/world/changes?since=0", { jar });
    expect((await changes(a.jar)).body.mine).toEqual([id]);
    expect((await changes(b.jar)).body.mine).toBeUndefined();
    expect((await changes(new Jar())).body.mine).toBeUndefined();
  });
});

describe("D243: a page closed with changes on their way", () => {
  it("applies them in order, all of them however many, and each once", async () => {
    const clock = start();
    // the pause between two changes is what keeps them under 8 in 2 s
    const app = makeApp(clock, { pause: async (ms) => void (clock.ms += ms) });
    const p = await player(app, clock, "leaver@example.test", 5000);
    expect((await build(app, clock, p, 0, 0, 0)).status).toBe(201);
    const stack = [];
    for (let y = 1; y <= 10; y++) {
      const placed = await build(app, clock, p, 0, y, 0);
      expect(placed.status).toBe(201);
      stack.push(placed.body.change[7] as number);
    }
    // from the top down: the lower ones can go only after the upper ones
    const own = destroyPrice(blockType("red_brick")!, true);
    const changes: unknown[] = stack.map((blockId, i) => ({ kind: "destroy", body: { requestId: nextId(), blockId, x: 0, y: i + 1, z: 0, price: own } })).reverse();
    const last = await build(app, clock, p, 1, 0, 0);
    const unseen = nextId();
    // a refused change does not stop those after it
    changes.push({ kind: "destroy", body: { requestId: nextId(), blockId: 999_999, x: 5, y: 1, z: 5, price: own } });
    changes.push({ kind: "undo", body: { requestId: nextId(), actionId: last.body.change[7] } });
    // two builds whose answers the page never saw, the upper one undone first
    const under = nextId();
    changes.push({ kind: "build", body: { requestId: under, x: 0, y: 0, z: 1, type: "grass", rot: 0, price: blockType("grass")!.cost } });
    changes.push({ kind: "build", body: { requestId: unseen, x: 0, y: 1, z: 1, type: "red_brick", rot: 0, price: blockType("red_brick")!.cost } });
    changes.push({ kind: "undo-of", body: { requestId: nextId(), build: unseen } }, { kind: "undo-of", body: { requestId: nextId(), build: under } });
    changes.push({ kind: "undo-of", body: { requestId: nextId(), build: "req-never-sent" } });
    changes.push({ kind: "build", body: { requestId: nextId(), x: 0, y: 1, z: 0, type: "red_brick", rot: 0, price: blockType("red_brick")!.cost } });
    const left = await raw(app, "POST", "/api/v1/world/leave", { jar: p.jar, body: { changes } });
    expect(left.status).toBe(202);
    expect(left.body).toEqual({ accepted: 18 });
    expect(await count("world_blocks")).toBe(2);
    expect(await blockAt(0, 1, 0)).not.toBeNull();
    expect(await blockAt(1, 0, 0)).toBeNull();
    const actions = await count("world_actions");
    const { balance } = (await wallet(p.id))!;
    // the page lived on and its queue, or a second request, sends the same again
    expect((await raw(app, "POST", "/api/v1/world/leave", { jar: p.jar, body: { changes } })).status).toBe(202);
    expect(await count("world_actions")).toBe(actions);
    expect((await wallet(p.id))!.balance).toBe(balance);
  });

  it("waits once when the rate rule refuses, and stops when it goes on refusing", async () => {
    const clock = start();
    const pauses: number[] = [];
    const p = await player(makeApp(clock), clock, "fast@example.test", 5000);
    // the clock moves only with the long pause: the ninth change within 2 s is refused, goes in after it, and so on
    const app = makeApp(clock, { pause: async (ms) => { pauses.push(ms); if (ms > 1000) clock.ms += ms; } });
    const changes = Array.from({ length: 12 }, (_, x) => ({ kind: "build", body: { requestId: nextId(), x, y: 0, z: 0, type: "grass", rot: 0, price: blockType("grass")!.cost } }));
    await raw(app, "POST", "/api/v1/world/leave", { jar: p.jar, body: { changes } });
    expect(await count("world_blocks")).toBe(12);
    expect(pauses.filter((ms) => ms > 1000)).toHaveLength(1);
    const stuck = makeApp(clock, { pause: async () => undefined });
    const more = Array.from({ length: 12 }, (_, x) => ({ kind: "build", body: { requestId: nextId(), x, y: 0, z: 1, type: "grass", rot: 0, price: blockType("grass")!.cost } }));
    await raw(stuck, "POST", "/api/v1/world/leave", { jar: p.jar, body: { changes: more } });
    expect(await count("world_blocks")).toBeLessThan(24);
  });

  it("goes on after a removal over the daily limit, which is a 429 too", async () => {
    const clock = start();
    const app = makeApp(clock, { pause: async (ms) => void (clock.ms += ms) });
    const owner = await player(app, clock, "neighbour@example.test", 5000);
    const p = await player(app, clock, "limited@example.test", 5000);
    expect((await build(app, clock, owner, 0, 0, 0)).status).toBe(201);
    const theirs = (await build(app, clock, owner, 0, 1, 0)).body.change[7] as number;
    await db.prepare("UPDATE world_meta SET foreign_destroy_limit = 0 WHERE id = 1").run();
    const changes = [
      { kind: "destroy", body: { requestId: nextId(), blockId: theirs, x: 0, y: 1, z: 0, price: destroyPrice(blockType("red_brick")!, false) } },
      { kind: "build", body: { requestId: nextId(), x: 1, y: 0, z: 0, type: "grass", rot: 0, price: blockType("grass")!.cost } },
    ];
    expect((await raw(app, "POST", "/api/v1/world/leave", { jar: p.jar, body: { changes } })).status).toBe(202);
    expect(await blockAt(0, 1, 0)).not.toBeNull();
    expect(await blockAt(1, 0, 0)).not.toBeNull();
  });

  it("does nothing for a visitor without an account or lessons, and refuses other shapes", async () => {
    const clock = start();
    const app = makeApp(clock, { pause: async () => undefined });
    const change = { kind: "build", body: { requestId: nextId(), x: 0, y: 0, z: 0, type: "grass", rot: 0, price: 10 } };
    expect((await raw(app, "POST", "/api/v1/world/leave", { jar: new Jar(), body: { changes: [change] } })).status).toBe(401);
    expect(await count("world_blocks")).toBe(0);
    for (const body of [{ changes: [] }, { changes: [{ ...change, kind: "admin" }] }, { changes: Array.from({ length: 41 }, () => change) }])
      expect((await raw(app, "POST", "/api/v1/world/leave", { jar: new Jar(), body })).status).toBe(400);
  });
});

describe("D157: lag reports", () => {
  const makeAdmin = (id: string) => db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
  const report = (extra: Record<string, unknown> = {}) => ({
    v: 1, seconds: 120, frameP50: 16.7, frameP90: 40, frameMax: 220, movingFrames: 300, renderP50: 2.1, renderP90: 6, rebuilds: 12, rebuildLast: 3.9, rebuildMax: 18,
    slowSteps: 1, drawCalls: 80, triangles: 120000, meshes: 60, blocks: 12000, drawn: 4000, quality: "simple", shadows: false, pixelRatio: 1, devicePixelRatio: 2,
    width: 1400, height: 900, gpu: "ANGLE (Intel, Intel(R) UHD Graphics 620)", software: false, cores: 8, memoryGb: 8, netType: "4g", netRtt: 250, chunks: 40, chunkRequests: 3,
    requests: [{ route: "tiles", ms: 820, app: 310, db: 300, cached: false, ago: 5000 }, { route: "tile", ms: 12, cached: true, ago: 4000 }], ua: "Mozilla/5.0 (Windows NT 10.0) Test",
    ...extra,
  });

  it("a guest or account sends a validated report; only an administrator reads them, with country and data centre", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const sent = await raw(app, "POST", "/api/v1/world/report", { jar: a.jar, ip: "198.51.100.7", body: report(), cf: { country: "IN", colo: "BOM" } });
    expect(sent.status).toBe(200);
    expect(sent.body.id).toMatch(/^[0-9A-F]{10}$/);
    const row = await db.prepare("SELECT owner_id, country, colo, report FROM world_perf_reports WHERE id = ?1").bind(sent.body.id).first<Record<string, any>>();
    expect(row).toMatchObject({ owner_id: a.id, country: "IN", colo: "BOM" });
    expect(JSON.parse(row!.report).gpu).toContain("UHD");
    // a visitor without a cookie: stored without an owner, and no guest is created
    const owners = await count("owners");
    expect((await raw(app, "POST", "/api/v1/world/report", { ip: "198.51.100.8", body: report() })).status).toBe(200);
    expect(await count("owners")).toBe(owners);
    expect(await count("world_perf_reports", "owner_id IS NULL")).toBe(1);
    // the shape is strict: free text, unknown routes or fields are refused
    expect((await raw(app, "POST", "/api/v1/world/report", { ip: "198.51.100.9", body: report({ note: "hello" }) })).status).toBe(400);
    expect((await raw(app, "POST", "/api/v1/world/report", { ip: "198.51.100.9", body: report({ requests: [{ route: "admin", ms: 1, cached: false, ago: 0 }] }) })).status).toBe(400);
    expect((await raw(app, "POST", "/api/v1/world/report", { ip: "198.51.100.9", body: report({ gpu: "Привет" }) })).status).toBe(400);
    // only administrators read them
    expect((await raw(app, "GET", "/api/v1/world/admin/reports", { jar: a.jar })).status).toBe(404);
    expect((await raw(app, "GET", "/api/v1/world/admin/reports")).status).toBe(404);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const list = (await raw(app, "GET", "/api/v1/world/admin/reports", { jar: boss.jar })).body.reports;
    expect(list).toHaveLength(2);
    expect(list.find((r: any) => r.id === sent.body.id)).toMatchObject({ kind: "user", country: "IN", colo: "BOM", report: { frameP90: 40 } });
    expect(list.find((r: any) => r.id !== sent.body.id)).toMatchObject({ kind: "none", name: "" });
  });

  it("is limited per IP and per day, and goes with the account", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    for (let i = 0; i < 3; i++) expect((await raw(app, "POST", "/api/v1/world/report", { jar: a.jar, ip: "198.51.100.7", body: report() })).status).toBe(200);
    expect((await raw(app, "POST", "/api/v1/world/report", { jar: a.jar, ip: "198.51.100.7", body: report() })).status).toBe(429);
    // the day's cap of all reports
    const stmt = db.prepare("INSERT INTO world_perf_reports(id, owner_id, created_at, report) VALUES (?1, NULL, ?2, '{}')");
    await db.batch(Array.from({ length: 297 }, (_, i) => stmt.bind(`fill-${i}`, new Date(clock.ms).toISOString())));
    expect((await raw(app, "POST", "/api/v1/world/report", { ip: "198.51.100.20", body: report() })).status).toBe(429);
    // an account deletion removes its reports
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = (await raw(app, "POST", "/api/v1/account/delete", { jar: a.jar, body: { confirm: "DELETE" } })).body?.done === true;
    expect(done).toBe(true);
    expect(await count("world_perf_reports", `owner_id = '${a.id}'`)).toBe(0);
    expect(await count("world_perf_reports")).toBe(297);
  });
});

describe("D157: lag reports of a guest and the slow-request log", () => {
  it("reports sent as a guest go when the account it merged into is deleted", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
    const g = await guestOwnerId(jar.get("tg_guest")!);
    const body = { v: 1, seconds: 1, frameP50: 1, frameP90: 1, frameMax: 1, movingFrames: 1, renderP50: 1, renderP90: 1, rebuilds: 0, rebuildLast: 0, rebuildMax: 0, slowSteps: 0, drawCalls: 1, triangles: 1, meshes: 1, blocks: 1, drawn: 1, quality: "simple", shadows: false, pixelRatio: 1, devicePixelRatio: 1, width: 1, height: 1, gpu: "", software: false, chunks: 0, chunkRequests: 0, requests: [], ua: "" };
    expect((await raw(app, "POST", "/api/v1/world/report", { jar, ip: "198.51.100.30", body })).status).toBe(200);
    expect(await count("world_perf_reports", `owner_id = '${g}'`)).toBe(1);
    await signInByEmail(app, clock, "ada@example.test", jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = (await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } })).body?.done === true;
    expect(done).toBe(true);
    expect(await count("world_perf_reports")).toBe(0);
  });

  it("logs paths without ids", () => {
    expect(slowPath("/api/v1/world/tile/-1/3/1.2965.679")).toBe("/api/v1/world/tile/:n/:n/:n");
    expect(slowPath("/api/v1/keys/0f3c2a4e-aaaa-bbbb-cccc-1234567890ab/complete")).toBe("/api/v1/keys/:n/complete");
    expect(slowPath("/api/v1/world/changes")).toBe("/api/v1/world/changes");
  });
});

describe("Top: the builders table", () => {
  const board = (app: App, jar?: Jar) => raw(app, "GET", "/api/v1/top/builders", { jar });
  const onBoard = (id: string, seed: string, hidden = 0) =>
    db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 500, 'x', ?3, 'x')").bind(id, seed, hidden).run();

  it("ranks by blocks placed; the pace counts gaps of up to 3 minutes and leaves pauses out", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: { get: async () => null, put: async () => {} } });
    const a = await player(app, clock, "a@example.test", 1000);
    const b = await player(app, clock, "b@example.test", 1000);
    await onBoard(a.id, "a".repeat(24));
    await onBoard(b.id, "b".repeat(24));
    // a: 7 blocks 300 ms apart, a 10-minute pause, then one more block (that gap is a pause)
    for (let x = 0; x < 7; x++) expect((await build(app, clock, a, x, 0, 0, "grass"))).toMatchObject({ status: 201 });
    clock.ms += 10 * 60000;
    expect((await build(app, clock, a, 7, 0, 0, "grass")).status).toBe(201);
    // b: 2 blocks only
    for (let x = 0; x < 2; x++) expect((await build(app, clock, b, x, 1, 0, "red_brick")).status).toBe(201);
    const w = (await wallet(a.id))!;
    expect(w).toMatchObject({ built: 8, gaps: 6, active_ms: 1800 });
    const r = await board(app, a.jar);
    expect(r.status).toBe(200);
    expect(r.body.rows.map((x: any) => [x.seed[0], x.blocks]).sort()).toEqual([["a", 8], ["b", 2]]);
    r.body.rows.sort((x: any, y: any) => x.ranks.blocks - y.ranks.blocks);
    expect(r.body.rows[0]).toMatchObject({ ranks: { blocks: 1, time: 1 }, buildMs: 1800, pace: 200, level: expect.any(Number) });
    // b has too few gaps for a pace
    expect(r.body.rows[1].pace).toBeNull();
    expect(r.body.me).toBeNull();
    expect(r.body.mySeed).toBe("a".repeat(24));
  });

  it("gives a builder outside the first hundred its own row with its real place", async () => {
    const clock = start();
    const kept = new Map<string, string>();
    const app = makeApp(clock, { topCache: { get: async (k) => kept.get(k) ?? null, put: async (k, v) => void kept.set(k, v) } });
    const a = await player(app, clock, "a@example.test", 100);
    await onBoard(a.id, "a".repeat(24));
    expect((await build(app, clock, a, 0, 0, 0, "grass")).status).toBe(201);
    await db.batch(Array.from({ length: 104 }, (_, i) => [
      db.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', 't', 't')").bind(`b${i}`),
      db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, 500, 'x', ?3, 'x')").bind(`b${i}`, `g${i.toString(16).padStart(24, "0")}`, i < 2 ? 1 : 0),
      db.prepare("INSERT INTO world_wallet(owner_id, built, updated_at) VALUES (?1, ?2, 't')").bind(`b${i}`, 10 + i),
    ]).flat());
    // cold, then from the cache; the two hidden builders do not count
    for (let i = 0; i < 2; i++) {
      const r = await board(app, a.jar);
      expect(r.body.rows).toHaveLength(100);
      expect(r.body.me).toMatchObject({ ranks: { blocks: 103, time: 103 }, blocks: 1 });
    }
    // the longest builder is not among the first hundred by blocks: listed for the time, the place by blocks comes with the own row
    await db.prepare("UPDATE world_wallet SET active_ms = 5000 WHERE owner_id = ?1").bind(a.id).run();
    kept.clear();
    const r = await board(app, a.jar);
    BuildersResponseSchema.parse(r.body);
    expect(r.body.rows.find((x: any) => x.seed === "a".repeat(24)).ranks).toEqual({ time: 1 });
    expect(r.body.me.ranks).toEqual({ blocks: 103 });
    expect(r.body.rows.filter((x: any) => x.ranks.time)).toHaveLength(100);
    expect(r.body.rows.filter((x: any) => x.ranks.blocks)).toHaveLength(100);
  });

  it("breaks a tie across the hundredth place the same way in the list and in the own place", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: { get: async () => null, put: async () => {} } });
    const a = await player(app, clock, "a@example.test", 100);
    await onBoard(a.id, "f".repeat(24));
    expect((await build(app, clock, a, 0, 0, 0, "grass")).status).toBe(201);
    // 95 with more blocks, 20 with as many as the caller; the ids run against the seeds, ten of the 20 are the longest builders
    await db.batch(Array.from({ length: 115 }, (_, i) => [
      db.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'guest', 't', 't')").bind(`0${String(999 - i)}`),
      db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, ?2, ?3, 'x', 0, 'x')").bind(`0${String(999 - i)}`, `g${i.toString(16).padStart(24, "0")}`, 500 + i),
      db.prepare("INSERT INTO world_wallet(owner_id, built, active_ms, updated_at) VALUES (?1, ?2, ?3, 't')").bind(`0${String(999 - i)}`, i < 95 ? 10 : 1, i < 105 ? i : 9000 + i),
    ]).flat());
    const r = await board(app, a.jar);
    const places = r.body.rows.filter((x: any) => x.ranks.blocks).sort((x: any, y: any) => x.ranks.blocks - y.ranks.blocks);
    expect(places).toHaveLength(100);
    // the caller's seed (f...) goes before the guests' (g...)
    expect(places.slice(95).map((x: any) => x.seed)).toEqual(["f".repeat(24), ...[95, 96, 97, 98].map((i) => `g${i.toString(16).padStart(24, "0")}`)]);
    await db.prepare("UPDATE leaderboard SET seed = ?2 WHERE user_id = ?1").bind(a.id, "h".repeat(24)).run();
    expect((await board(app, a.jar)).body.me.ranks.blocks).toBe(116);
  });

  it("leaves out hidden people and people without blocks, and answers a guest too", async () => {
    const clock = start();
    const app = makeApp(clock, { topCache: { get: async () => null, put: async () => {} } });
    const a = await player(app, clock, "a@example.test", 100);
    await onBoard(a.id, "a".repeat(24), 1);
    expect((await build(app, clock, a, 0, 0, 0, "grass")).status).toBe(201);
    const r = await board(app, new Jar());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ rows: [], me: null, mySeed: null });
  });
});

describe("TypeWorld online", () => {
  const beat = (app: App, viewer: string) => raw(app, "POST", "/api/v1/world/presence", { body: { viewer } });
  it("counts pages seen in the last 150 seconds, forgets old rows and refuses a bad id", async () => {
    const clock = start();
    const app = makeApp(clock);
    expect((await beat(app, "a".repeat(24))).body).toEqual({ online: 1 });
    expect((await beat(app, "b".repeat(24))).body).toEqual({ online: 2 });
    expect((await beat(app, "a".repeat(24))).body).toEqual({ online: 2 });
    clock.ms += 200_000;
    expect((await beat(app, "c".repeat(24))).body).toEqual({ online: 1 });
    clock.ms += 600_001;
    await beat(app, "c".repeat(24));
    expect(await count("world_presence")).toBe(1);
    expect((await beat(app, "not hex!")).status).toBe(400);
  });

  // D173: the crowd answer carries one look code per page and the shared celebration clocks of the last 150 seconds
  const crowd = (app: App, viewer: string, jar?: Jar) => raw(app, "POST", "/api/v1/world/presence?crowd=1", { body: { viewer }, jar });
  it("answers the crowd's look codes: a guest's from its id's last two hex digits, an account's from its id", async () => {
    const clock = start();
    const app = makeApp(clock);
    expect((await crowd(app, "a".repeat(22) + "11")).body).toEqual({ online: 1, costumes: [17], you: 17, events: {} });
    expect((await crowd(app, "b".repeat(22) + "63")).body).toEqual({ online: 2, costumes: [17, 99], you: 99, events: {} });
    // the same page again: still one page and one code
    expect((await crowd(app, "b".repeat(22) + "63")).body).toEqual({ online: 2, costumes: [17, 99], you: 99, events: {} });
    const a = await player(app, clock, "crowd@example.test", 0);
    const r = await crowd(app, "c".repeat(24), a.jar);
    const digits = a.id.replace(/\D/g, "").slice(-2);
    const code = digits ? Number(digits) : Array.from(a.id).reduce((v, ch) => (31 * v + ch.charCodeAt(0)) % 100, 0);
    expect(r.body.costumes).toEqual([17, 99, code].sort((x, y) => x - y));
    // the page learns only its own look (guests: its own walker), never anybody else's
    expect(r.body.you).toBe(code);
    expect((await beat(app, "d".repeat(24))).body).toEqual({ online: 4 });
  });

  it("shares one anonymous, short-lived celebration per recent owned hand build", async () => {
    const clock = start();
    const app = makeApp(clock);
    const builder = await player(app, clock, "celebration@example.test", 100);
    const other = await player(app, clock, "viewer@example.test");
    const placed = await build(app, clock, builder, 0, 0, 0);
    expect(placed.status).toBe(201);
    const body = { actionId: Number(placed.body.change[7]), x: 1, y: 4, z: 2 };
    const publish = (jar?: Jar, input = body) =>
      raw(app, "POST", "/api/v1/world/build-celebration", { jar, body: input });
    expect((await publish()).status).toBe(401);
    expect((await publish(other.jar)).body.event).toBeNull();
    expect((await publish(builder.jar, { ...body, x: 100 })).body.event).toBeNull();
    const event = (await publish(builder.jar)).body.event;
    expect(event).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), x: 1, y: 4, z: 2 });
    expect((await publish(builder.jar, { ...body, z: 3 })).body.event).toEqual(event);
    expect((await crowd(app, "e".repeat(24), other.jar)).body.builds).toEqual([event]);
    expect((await crowd(app, "f".repeat(24))).body.builds).toEqual([event]);
    const undone = await raw(app, "POST", "/api/v1/world/undo", { jar: builder.jar, body: { requestId: nextId(), actionId: body.actionId } });
    expect(undone.status).toBe(201);
    expect((await crowd(app, "f".repeat(24))).body.builds).toBeUndefined();
    clock.ms += 151_000;
    expect((await crowd(app, "f".repeat(24))).body.builds).toBeUndefined();
    expect((await publish(builder.jar)).body.event).toBeNull();
  });

  it("a lesson that opens a letter sets the shared letter clock, which the crowd sees for 150 seconds", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    let opened = false;
    for (let i = 0; i < 8 && !opened; i++) {
      const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
      const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 60000 / plan.targetCpm / 1.5) });
      expect(done.status).toBe(200);
      opened = done.body.newKeys.length > 0;
      if (!opened) clock.ms += 60_000;
    }
    expect(opened).toBe(true);
    const events = (await crowd(app, "e".repeat(24))).body.events;
    expect(events.letter).toBe(Math.floor(clock.ms / 10_000) * 10_000);
    clock.ms += 160_000;
    expect((await crowd(app, "e".repeat(24))).body.events).toEqual({});
  });
});
