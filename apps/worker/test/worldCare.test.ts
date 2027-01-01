import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { BLOCK_TYPES, blockType, CARE } from "@typeguru/core";
import { runCleanup } from "../src/cleanup.js";
import type { Env } from "../src/env.js";
import { guestOwnerId } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { MeteredD1 } from "./d1meter.js";
import { makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

/** D226: limits by what a block is part of, abandoned buildings, putting blocks back, the history of a place, guests' loose blocks */
const DAY = 86_400_000;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const db = env.DB;
const userIdOf = async (email: string): Promise<string> => (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
const wallet = (owner: string) => db.prepare("SELECT * FROM world_wallet WHERE owner_id = ?1").bind(owner).first<Record<string, any>>();
const give = (owner: string, points: number) => db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, ?2, ?2, 'x') ON CONFLICT(owner_id) DO UPDATE SET balance = balance + ?2, earned = earned + ?2").bind(owner, points).run();
const blockAt = (x: number, y: number, z: number) => db.prepare("SELECT * FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(x, y, z).first<Record<string, any>>();
const makeAdmin = (id: string) => db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();

let rid = 0;
const nextId = () => `care-${String(++rid).padStart(6, "0")}`;
interface Player { jar: Jar; id: string }
async function player(app: App, clock: Clock, email: string, points = 20_000): Promise<Player> {
  const jar = await signInByEmail(app, clock, email);
  const id = await userIdOf(email);
  await give(id, points);
  // the sign-in library writes the machine's own time, which is after the tests' clock
  await db.prepare("UPDATE owners SET last_seen_at = ?2 WHERE id = ?1").bind(id, new Date(clock.ms).toISOString()).run();
  return { jar, id };
}
async function build(app: App, clock: Clock, p: { jar: Jar }, x: number, y: number, z: number, type = y === 0 ? "grass" : "red_brick", extra: Record<string, unknown> = {}) {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x, y, z, type, rot: 0, price: blockType(type)!.cost, ...extra } });
}
/** a removal at the price the server names (the page asks again with it in the same way) */
async function destroy(app: App, clock: Clock, p: { jar: Jar }, x: number, y: number, z: number) {
  clock.ms += 300;
  const b = (await blockAt(x, y, z))!;
  const send = (price: number) => raw(app, "POST", "/api/v1/world/destroy", { jar: p.jar, body: { requestId: nextId(), blockId: b.id, x, y, z, price } });
  const r = await send(blockType(b.type)!.cost * 3);
  return r.body.error?.code === "PRICE_CHANGED" ? send(r.body.error.details.price) : r;
}
/** a wall w wide and h high at z on the starting island */
async function wall(app: App, clock: Clock, p: Player, x0: number, z: number, w: number, h: number): Promise<void> {
  for (let y = 1; y <= h; y++) for (let x = x0; x < x0 + w; x++) expect((await build(app, clock, p, x, y, z)).status).toBe(201);
}

beforeEach(async () => {
  await resetDb();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
});

describe("removing other people's blocks (D226)", () => {
  it("one block of a building a day for a newcomer, five loose ones; a builder's allowance grows with what stands", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    await wall(app, clock, a, -4, 0, 9, 6);
    // a newcomer's fresh wall is not a building yet; after three days it is
    clock.ms += CARE.matureDays * DAY + 60_000;
    await build(app, clock, a, 4, 1, 5);
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: b.jar })).body).toMatchObject({ foreignDestroyLimit: 5, solidDestroyLimit: 1 });
    expect((await raw(app, "GET", "/api/v1/world/state", { jar: a.jar })).body).toMatchObject({ foreignDestroyLimit: 15, solidDestroyLimit: 5 });
    expect((await destroy(app, clock, b, 0, 6, 0)).status).toBe(201);
    const second = await destroy(app, clock, b, 1, 6, 0);
    expect(second.status).toBe(429);
    expect(second.body.error).toMatchObject({ code: "DESTROY_LIMIT", details: { solid: true, limit: 1 } });
    expect(Date.parse(second.body.error.details.retryAt)).toBeGreaterThan(clock.ms);
    // a loose block is counted apart
    expect((await destroy(app, clock, b, 4, 1, 5)).status).toBe(201);
    // two requests at once: still one a day
    clock.ms += DAY;
    const ids = await Promise.all([[-1, 6], [1, 6], [2, 6]].map(async ([x, y]) => (await blockAt(x!, y!, 0))!.id));
    const both = await Promise.all(ids.map((blockId, i) => raw(app, "POST", "/api/v1/world/destroy", { jar: b.jar, body: { requestId: nextId(), blockId, x: [-1, 1, 2][i], y: 6, z: 0, price: 45 } })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 429, 429]);
  });

  it("a building whose author left is open: the plain price, and one more removal for each block added there; a big one waits longer", async () => {
    const clock = start();
    const app = makeApp(clock);
    const big = await player(app, clock, "big@example.test");
    const small = await player(app, clock, "small@example.test");
    const c = await player(app, clock, "c@example.test");
    await wall(app, clock, big, -4, 0, 9, 5);
    await wall(app, clock, small, -4, 5, 5, 3);
    clock.ms += 4 * DAY;
    // four days: the small one is open, the big one (45 blocks) is not
    const before = (await wallet(c.id))!.balance;
    expect((await destroy(app, clock, c, -4, 3, 5)).status).toBe(201);
    expect((await wallet(c.id))!.balance).toBe(before - 15);
    expect((await destroy(app, clock, c, 0, 5, 0)).status).toBe(201);
    expect((await wallet(c.id))!.balance).toBe(before - 15 - 45);
    expect((await destroy(app, clock, c, 1, 5, 0)).body.error.details.solid).toBe(true);
    clock.ms += 4 * DAY;
    // building on it costs the plain price now, whichever price the page named
    const paid = (await wallet(c.id))!.balance;
    expect((await build(app, clock, c, -3, 6, 0, "red_brick", { price: 30 })).status).toBe(201);
    expect((await build(app, clock, c, -2, 6, 0)).status).toBe(201);
    expect((await wallet(c.id))!.balance).toBe(paid - 30);
    const taken: number[] = [];
    for (const x of [-1, 1, 2, 3, 4]) taken.push((await destroy(app, clock, c, x, 5, 0)).status);
    taken.push((await destroy(app, clock, c, 4, 4, 0)).status, (await destroy(app, clock, c, 3, 4, 0)).status, (await destroy(app, clock, c, 2, 4, 0)).status);
    // five a day and two earned (the trigger's own ceiling is above both)
    expect(taken).toEqual([201, 201, 201, 201, 201, 201, 201, 429]);
  });

  it("a rare piece of an open building costs its plain price to remove, not the one point it is built for", async () => {
    const clock = start();
    const app = makeApp(clock);
    const small = await player(app, clock, "small@example.test");
    const c = await player(app, clock, "c@example.test");
    await wall(app, clock, small, -4, 5, 5, 3);
    const rare = BLOCK_TYPES.find((t) => t.letters && t.cost > 1)!;
    await db.prepare("UPDATE world_blocks SET type = ?1 WHERE x = -4 AND y = 3 AND z = 5").bind(rare.id).run();
    clock.ms += 4 * DAY;
    const before = (await wallet(c.id))!.balance;
    expect((await destroy(app, clock, c, -4, 3, 5)).status).toBe(201);
    expect((await wallet(c.id))!.balance).toBe(before - rare.cost);
  });

  it("an administrator's buildings are never abandoned", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    const c = await player(app, clock, "c@example.test");
    await wall(app, clock, boss, -4, 0, 9, 4);
    await makeAdmin(boss.id);
    clock.ms += 40 * DAY;
    expect((await destroy(app, clock, c, 2, 4, 0)).status).toBe(201);
    expect((await destroy(app, clock, c, -2, 4, 0)).body.error.details).toMatchObject({ solid: true });
  });
});

describe("putting blocks back (D226)", () => {
  it("the author puts back what others removed, for nothing, as the same blocks; two such authors pause the remover until an administrator allows it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    const v = await player(app, clock, "vandal@example.test");
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    await wall(app, clock, a, -4, 0, 5, 4);
    await wall(app, clock, b, -4, 6, 5, 4);
    clock.ms += 2 * DAY;
    // both authors are around (they built today), and the walls are old enough on the next day
    await build(app, clock, a, 4, 1, 3);
    await build(app, clock, b, 4, 1, 9);
    clock.ms += 1.5 * DAY;
    const old = (await blockAt(-2, 4, 0))!;
    expect((await destroy(app, clock, v, -2, 4, 0)).status).toBe(201);
    // the vandal, a stranger and a visitor have nothing to put back
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar: v.jar })).body).toEqual({ count: 0 });
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar: new Jar() })).body).toEqual({ count: 0 });
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: b.jar, body: {} })).body).toEqual({ restored: 0, left: 0 });
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar: a.jar })).body).toMatchObject({ count: 1, x: -2, z: 0 });
    const purse = await wallet(a.id);
    const since = (await raw(app, "GET", "/api/v1/world/changes?since=0")).body.revision as number;
    const meta = await db.prepare("SELECT blocks FROM world_meta").first<{ blocks: number }>();
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {} })).body).toEqual({ restored: 1, left: 0 });
    expect(await blockAt(-2, 4, 0)).toMatchObject({ id: old.id, type: "red_brick", rot: old.rot, creator_id: a.id, created_at: old.created_at });
    // the feed tells the author, and nobody else, that the block put back is theirs: the price of removing it depends on that
    expect((await raw(app, "GET", `/api/v1/world/changes?since=${since}`, { jar: a.jar })).body.mine).toEqual([old.id]);
    expect((await raw(app, "GET", `/api/v1/world/changes?since=${since}`, { jar: v.jar })).body.mine).toBeUndefined();
    expect(await wallet(a.id)).toEqual(purse);
    expect((await db.prepare("SELECT blocks FROM world_meta").first<{ blocks: number }>())!.blocks).toBe(meta!.blocks + 1);
    // signed as the author's, not as a monument's
    const info = (await raw(app, "GET", `/api/v1/world/block/${(await blockAt(-2, 4, 0))!.id}`, { jar: a.jar })).body;
    expect(info.mine).toBe(true);
    expect(info.community).toBeUndefined();
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {} })).body).toEqual({ restored: 0, left: 0 });

    clock.ms += DAY;
    expect((await destroy(app, clock, v, -2, 4, 6)).status).toBe(201);
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: b.jar, body: {} })).body.restored).toBe(1);
    clock.ms += DAY;
    expect((await destroy(app, clock, v, -2, 4, 6)).body.error.code).toBe("REMOVAL_PAUSED");
    expect((await build(app, clock, v, 4, 1, -3)).status).toBe(201);
    const list = (await raw(app, "GET", "/api/v1/world/admin/bans", { jar: boss.jar })).body.users;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: v.id, banned: false, paused: true });
    expect((await raw(app, "POST", "/api/v1/world/admin/allow", { jar: v.jar, body: { userId: v.id } })).status).toBe(404);
    expect((await raw(app, "POST", "/api/v1/world/admin/allow", { jar: boss.jar, body: { userId: v.id } })).status).toBe(200);
    expect((await destroy(app, clock, v, -2, 4, 6)).status).toBe(201);
  });

  it("an administrator sees who broke what at a place and puts everything back; cells rebuilt meanwhile are left alone", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const v = await player(app, clock, "vandal@example.test");
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    await wall(app, clock, a, -4, 0, 1, 5);
    // a column of five taken down from the top: each needs the one under it to come back
    for (let y = 5; y >= 1; y--) expect((await destroy(app, clock, v, -4, y, 0)).status).toBe(201);
    expect((await build(app, clock, a, -4, 1, 0, "blue_wood")).status).toBe(201);
    expect((await raw(app, "GET", "/api/v1/world/admin/removals?x=0&z=0", { jar: a.jar })).status).toBe(404);
    const seen = (await raw(app, "GET", "/api/v1/world/admin/removals?x=0&z=0", { jar: boss.jar })).body.people;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: v.id, removed: 5, holes: 4, banned: false, paused: false });
    expect(seen[0].admin).toBeUndefined();
    // an administrator is marked, in the history and in the search: the page switches the ban off
    expect((await destroy(app, clock, boss, -4, 1, 0)).status).toBe(201);
    expect((await raw(app, "GET", "/api/v1/world/admin/removals?x=0&z=0", { jar: boss.jar })).body.people.find((p: any) => p.id === boss.id)).toMatchObject({ admin: true });
    const named = (await raw(app, "GET", "/api/v1/world/admin/users?q=Typist", { jar: boss.jar })).body.users;
    expect(named.filter((u: any) => u.admin).map((u: any) => u.id)).toEqual([boss.id]);
    expect((await build(app, clock, a, -4, 1, 0, "blue_wood")).status).toBe(201);
    expect((await raw(app, "GET", "/api/v1/world/admin/removals?x=60&z=0", { jar: boss.jar })).body.people).toEqual([]);
    expect((await raw(app, "POST", "/api/v1/world/admin/restore", { jar: v.jar, body: { userId: v.id } })).status).toBe(404);
    expect((await raw(app, "POST", "/api/v1/world/admin/restore", { jar: boss.jar, body: { userId: v.id } })).body).toEqual({ restored: 4, left: 0 });
    expect((await blockAt(-4, 1, 0))!.type).toBe("blue_wood");
    for (let y = 2; y <= 5; y++) expect(await blockAt(-4, y, 0)).toMatchObject({ type: "red_brick", creator_id: a.id });
    expect((await raw(app, "GET", "/api/v1/world/admin/removals?x=0&z=0", { jar: boss.jar })).body.people[0].holes).toBe(0);
    // the pages learn of it through the ordinary change feed
    const feed = (await raw(app, "GET", "/api/v1/world/changes?since=0", { jar: a.jar })).body.changes;
    expect(feed.slice(-4).every((c: unknown[]) => c[1] === "build")).toBe(true);
    // each names the block by the id it always had
    for (const c of feed.slice(-4)) expect((await blockAt(c[2], c[3], c[4]))!.id).toBe(c[7]);
  });

  it("a removal near by between the read and the write does not lose the restore: it is made again", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const v = await player(app, clock, "vandal@example.test");
    await wall(app, clock, a, -4, 0, 3, 2);
    expect((await destroy(app, clock, v, -4, 2, 0)).status).toBe(201);
    const near = (await blockAt(-3, 2, 0))!;
    // another block of the same place goes just before the restore is written
    let armed = false;
    let raced = 0;
    class Racing extends MeteredD1 {
      override prepare(sql: string) {
        if (sql.includes("'restore', json_extract")) armed = true;
        return super.prepare(sql);
      }
      override async batch<T>(statements: Parameters<MeteredD1["batch"]>[0]): Promise<D1Result<T>[]> {
        if (armed && !raced++)
          await db.prepare("INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, created_at, created_ms, community) VALUES (NULL, 'race', 'destroy', -3, 2, 0, -1, 0, ?1, 0, 10, ?2, ?3, 'x', ?4, 1)").bind(near.type, near.id, a.id, clock.ms).run();
        return super.batch<T>(statements);
      }
    }
    const r = await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {}, vars: { DB: new Racing(db).binding as never } });
    expect(raced).toBeGreaterThan(1);
    expect(r.body).toEqual({ restored: 1, left: 0 });
    expect((await blockAt(-4, 2, 0))!.creator_id).toBe(a.id);
    expect(await blockAt(-3, 2, 0)).toBeNull();
  });

  it("two pieces of wall decor taken from one cell both come back (D154)", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const v = await player(app, clock, "vandal@example.test");
    for (const [x, z] of [[0, -1], [-1, 0]] as const) expect((await build(app, clock, a, x, 1, z)).status).toBe(201);
    for (const rot of [0, 1]) expect((await build(app, clock, a, 0, 1, 0, "wall_clock", { rot })).status).toBe(201);
    for (let i = 0; i < 2; i++) expect((await destroy(app, clock, v, 0, 1, 0)).status).toBe(201);
    expect(await blockAt(0, 1, 0)).toBeNull();
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar: a.jar })).body.count).toBe(2);
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {} })).body).toEqual({ restored: 2, left: 0 });
    const back = await db.prepare("SELECT rot, slot, creator_id FROM world_blocks WHERE x = 0 AND y = 1 AND z = 0 ORDER BY rot").all();
    expect(back.results).toEqual([0, 1].map((rot) => ({ rot, slot: 1 + rot, creator_id: a.id })));
  });

  it("damage inside a locked building: the author is refused, an administrator's restore repairs it (D228)", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const v = await player(app, clock, "vandal@example.test");
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    await build(app, clock, a, 0, 1, 0);
    clock.ms += 80_000;
    expect((await destroy(app, clock, v, 0, 1, 0)).status).toBe(201);
    await db.prepare("INSERT INTO community_reserved(x, z, slug) VALUES (0, 0, 'eiffel_tower')").run();
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {} })).body).toEqual({ restored: 0, left: 1 });
    expect((await raw(app, "POST", "/api/v1/world/admin/restore", { jar: boss.jar, body: { userId: v.id } })).body).toEqual({ restored: 1, left: 0 });
    expect((await blockAt(0, 1, 0))!.creator_id).toBe(a.id);
  });

  it("a block put back is as old as it was: the remover's own blocks beside it give no cheap, unlimited removal", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const v = await player(app, clock, "vandal@example.test");
    await build(app, clock, a, 0, 1, 0);
    await build(app, clock, a, 0, 2, 0);
    clock.ms += 80_000;
    expect((await destroy(app, clock, v, 0, 2, 0)).status).toBe(201);
    // the vandal closes in on the hole from two sides
    for (const x of [-1, 1]) for (const y of [1, 2]) expect((await build(app, clock, v, x, y, 0)).status).toBe(201);
    expect((await raw(app, "POST", "/api/v1/world/lost/restore", { jar: a.jar, body: {} })).body).toEqual({ restored: 1, left: 0 });
    const back = (await blockAt(0, 2, 0))!;
    const cheap = await raw(app, "POST", "/api/v1/world/destroy", { jar: v.jar, body: { requestId: nextId(), blockId: back.id, x: 0, y: 2, z: 0, price: 15 } });
    expect(cheap.body.error).toMatchObject({ code: "PRICE_CHANGED", details: { price: 45 } });
    expect((await destroy(app, clock, v, 0, 2, 0)).status).toBe(201);
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar: a.jar })).body.count).toBe(1);
    // the block still counts as the author's own work
    expect(await db.prepare("SELECT COUNT(*) AS c FROM world_actions WHERE foreign_destroy = 1 AND owner_id = ?1").bind(v.id).first()).toEqual({ c: 2 });
  });

  it("an owner's cleaning of additions to their building is not damage; a guest's block comes back as the account's after the merge", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) });
    const guest = await guestOwnerId(jar.get("tg_guest")!);
    await give(guest, 5000);
    await build(app, clock, a, 0, 1, 0);
    expect((await build(app, clock, { jar }, 0, 2, 0, "red_brick", { price: 30 })).status).toBe(201);
    expect((await build(app, clock, { jar }, 3, 1, 0)).status).toBe(201);
    clock.ms += 80_000;
    expect((await destroy(app, clock, a, 0, 2, 0)).status).toBe(201);
    expect((await destroy(app, clock, a, 3, 1, 0)).status).toBe(201);
    await signInByEmail(app, clock, "guest@example.test", jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    const account = await userIdOf("guest@example.test");
    expect((await raw(app, "GET", "/api/v1/world/lost", { jar })).body.count).toBe(1);
    expect((await raw(app, "POST", "/api/v1/world/admin/restore", { jar: boss.jar, body: { userId: a.id } })).body).toEqual({ restored: 1, left: 0 });
    expect(await blockAt(0, 2, 0)).toBeNull();
    expect((await blockAt(3, 1, 0))!.creator_id).toBe(account);
  });
});

describe("newcomers' and guests' blocks (D226)", () => {
  it("land on top of land opens after 50 placed blocks; the shore is always open", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    expect((await build(app, clock, a, 0, 1, 0, "grass")).body.error.code).toBe("LAND_ON_LAND");
    await db.prepare("UPDATE world_wallet SET built = 50 WHERE owner_id = ?1").bind(a.id).run();
    expect((await build(app, clock, a, 0, 1, 0, "grass")).status).toBe(201);
  });

  it("a guest's loose walls go after a week; roads, plants, what somebody built on and pieces of a building stay; an account's stay", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) });
    const g = { jar, id: await guestOwnerId(jar.get("tg_guest")!) };
    await give(g.id, 5000);
    const place = async (p: Player, x: number, y: number, z: number, type: string, extra = {}) => expect((await build(app, clock, p, x, y, z, type, extra)).status).toBe(201);
    // loose: a wall of its own, two high
    await place(g, -4, 1, 0, "red_brick");
    await place(g, -4, 2, 0, "red_brick");
    // kept by what it is
    await place(g, -2, 1, 0, "asphalt");
    await place(g, -2, 1, 2, "oak_tree");
    // kept: somebody built on it
    await place(g, 0, 1, 0, "red_brick");
    await place(a, 0, 2, 0, "red_brick", { price: 30 });
    // kept: part of somebody's wall, and the guest's next block of that wall
    await place(a, 3, 1, 0, "red_brick");
    await place(g, 4, 1, 0, "red_brick");
    await place(g, 5, 1, 0, "red_brick");
    // an account's loose block
    await place(a, 0, 1, 5, "red_brick");
    const sweep = () => runCleanup(env as unknown as Env, new Date(clock.ms));
    expect((await sweep()).guestBlocks).toBe(0);
    clock.ms += CARE.guestDays * DAY + 60_000;
    expect((await sweep()).guestBlocks).toBe(2);
    expect(await blockAt(-4, 1, 0)).toBeNull();
    expect(await blockAt(-4, 2, 0)).toBeNull();
    for (const [x, y, z] of [[-2, 1, 0], [-2, 1, 2], [0, 1, 0], [0, 2, 0], [3, 1, 0], [4, 1, 0], [5, 1, 0], [0, 1, 5]] as const) expect(await blockAt(x, y, z), `${x},${y},${z}`).not.toBeNull();
    // nothing to put back, and a second run finds nothing
    expect((await sweep()).guestBlocks).toBe(0);
    const figures = await db.prepare("SELECT blocks, (SELECT COUNT(*) FROM world_blocks) AS real, (SELECT SUM(blocks) FROM world_chunks) AS chunks FROM world_meta").first<Record<string, number>>();
    expect(figures!.blocks).toBe(figures!.real);
    expect(figures!.chunks).toBe(figures!.real);
  });
});
