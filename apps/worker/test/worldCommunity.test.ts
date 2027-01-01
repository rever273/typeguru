import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { blockType, COMMUNITY_HOME, communityBlocks, communityBlueprint, communityBuilding, defaultRecipe, touchesShared } from "@typeguru/core";
import { guestOwnerId } from "../src/guest.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const db = env.DB;
const userIdOf = async (email: string): Promise<string> => (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
const give = (owner: string, points: number) => db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, ?2, ?2, 'x') ON CONFLICT(owner_id) DO UPDATE SET balance = balance + ?2, earned = earned + ?2").bind(owner, points).run();
const makeAdmin = (id: string) => db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
const blockAt = (x: number, y: number, z: number) => db.prepare("SELECT * FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(x, y, z).first<Record<string, any>>();

let rid = 0;
const nextId = () => `cmty-${String(++rid).padStart(6, "0")}`;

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
/** a guest that finished a lesson (so it has points, an owner row and a Top-board name) */
async function guest(app: App, clock: Clock, points = 500): Promise<{ jar: Jar; id: string; name: string }> {
  const jar = new Jar();
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
  expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
  const id = await guestOwnerId(jar.get("tg_guest")!);
  await give(id, points);
  const seed = (await db.prepare("SELECT seed FROM leaderboard WHERE user_id = ?1").bind(id).first<{ seed: string }>())!.seed;
  return { jar, id, name: `Guest-${seed.slice(1, 11).toUpperCase()}` };
}
async function build(app: App, clock: Clock, p: { jar: Jar }, x: number, y: number, z: number, type: string, extra: Record<string, unknown> = {}) {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x, y, z, type, rot: 0, price: blockType(type)?.cost ?? 10, ...extra } });
}

const LIGHTHOUSE = communityBlueprint("lighthouse")!;
const O = COMMUNITY_HOME.lighthouse!;

beforeEach(async () => {
  await resetDb();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
});

describe("admin bans of guests (D209)", () => {
  it("finds a guest by its name or a part of it, bans it, keeps the ban through the merge into an account, and the account stays banned", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock);
    // a guest places a block at the empty centre of the old island's land (the area is open to everybody)
    expect((await build(app, clock, g, 0, 1, 0, "red_brick")).status).toBe(201);

    const by = async (q: string) => (await raw(app, "GET", `/api/v1/world/admin/users?q=${encodeURIComponent(q)}`, { jar: boss.jar })).body.users as Array<Record<string, any>>;
    expect((await by(g.name)).map((u) => u.id)).toEqual([g.id]);
    expect((await by(g.name.slice(0, 9)))[0]).toMatchObject({ id: g.id, name: g.name, guest: true, banned: false });
    expect((await by(g.name.slice(-5))).map((u) => u.id)).toContain(g.id);
    expect((await by(g.name.toLowerCase())).map((u) => u.id)).toContain(g.id);
    // somebody who is not an administrator learns nothing
    expect((await raw(app, "GET", `/api/v1/world/admin/users?q=${g.name}`, { jar: g.jar })).status).toBe(404);

    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: g.id, banned: true } })).status).toBe(200);
    expect((await by(g.name))[0]).toMatchObject({ banned: true, guest: true });
    const bans = (await raw(app, "GET", "/api/v1/world/admin/bans", { jar: boss.jar })).body.users;
    expect(bans[0]).toMatchObject({ id: g.id, name: g.name, banned: true, guest: true });
    expect((await build(app, clock, g, 1, 1, 0, "red_brick")).body.error.code).toBe("WORLD_BLOCKED");
    // somebody who does not exist cannot be banned
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: "f".repeat(32), banned: true } })).status).toBe(404);

    // the guest signs in: the account is stopped from the first moment of the merge, and after it only the account's row is left
    await signInByEmail(app, clock, "griefer@example.test", g.jar);
    const account = await userIdOf("griefer@example.test");
    const stopped = async (id: string) => (await db.prepare("SELECT 1 AS yes FROM world_blocked WHERE owner_id = ?1").bind(id).first()) !== null;
    expect(await stopped(account)).toBe(true);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar: g.jar });
    expect(await stopped(g.id)).toBe(false);
    expect(await stopped(account)).toBe(true);
    expect((await build(app, clock, { jar: g.jar }, 1, 1, 0, "red_brick")).body.error.code).toBe("WORLD_BLOCKED");
    // the blocks went with the merge: the account is the creator of the guest's block, and the ban window finds it by its name
    expect((await blockAt(0, 1, 0))!.creator_id).toBe(account);
    // an unban lets the account build again
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: account, banned: false } })).status).toBe(200);
    await give(account, 100);
    expect((await build(app, clock, { jar: g.jar }, 1, 1, 0, "red_brick")).status).toBe(201);
  });

  it("an account that is banned stays banned when a guest merges into it; an administrator cannot be banned as a guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const a = await player(app, clock, "a@example.test");
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: a.id, banned: true } })).status).toBe(200);
    const g = await guest(app, clock);
    await signInByEmail(app, clock, "a@example.test", g.jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar: g.jar });
    expect((await db.prepare("SELECT owner_id FROM world_blocked").all()).results.map((r: any) => r.owner_id)).toEqual([a.id]);
    // a guest that was merged away is nobody for the ban window
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: g.id, banned: true } })).status).toBe(404);
  });
});

describe("an administrator removes every block of a person (D209)", () => {
  it("only on request, only an administrator, through the ordinary change feed; blocks others stand on stay", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const victim = await player(app, clock, "victim@example.test", 5000);
    const g = await guest(app, clock, 5000);
    const other = await player(app, clock, "other@example.test", 5000);
    // the guest throws blocks over the victim's wall (the island of the first migration is the land under them)
    expect((await build(app, clock, victim, 0, 1, 0, "red_brick")).status).toBe(201);
    // on top of somebody else's block a block costs twice (D151)
    expect((await build(app, clock, g, -1, 1, 0, "red_brick")).status).toBe(201);
    expect((await build(app, clock, g, 1, 1, 0, "red_brick")).status).toBe(201);
    // another person builds on the guest's block: it must stay (and the one under it)
    expect((await build(app, clock, other, 1, 2, 0, "red_brick", { price: 2 * blockType("red_brick")!.cost })).status).toBe(201);
    const before = (await raw(app, "GET", "/api/v1/world/changes?since=0", { jar: other.jar })).body.revision as number;

    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: victim.jar, body: { userId: g.id } })).status).toBe(404);
    // a count never removes anything
    const counted = (await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id, count: true } })).body;
    expect(counted).toEqual({ blocks: 2, removed: 0, kept: 0, next: null });
    expect(await blockAt(-1, 1, 0)).not.toBeNull();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: boss.id } })).status).toBe(403);

    const res = (await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body;
    // (-1,1,0) goes; (1,1,0) has a block of somebody else on top
    expect(res).toEqual({ blocks: 1, removed: 1, kept: 1, next: null });
    expect(await blockAt(-1, 1, 0)).toBeNull();
    expect(await blockAt(1, 1, 0)).not.toBeNull();
    expect(await blockAt(0, 1, 0)).not.toBeNull();
    // the other pages see the removal as a change, and the history keeps it
    const feed = (await raw(app, "GET", `/api/v1/world/changes?since=${before}`, { jar: other.jar })).body;
    expect(feed.changes.map((c: any[]) => [c[1], c[2], c[3], c[4]])).toEqual([["destroy", -1, 1, 0]]);
    const action = await db.prepare("SELECT owner_id, block_creator, kind, community FROM world_actions WHERE kind = 'destroy'").first<Record<string, any>>();
    expect(action).toMatchObject({ owner_id: boss.id, block_creator: g.id, community: 1 });
    // nothing is in the way of what the person did not place
    const again = (await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body;
    expect(again).toEqual({ blocks: 1, removed: 0, kept: 1, next: null });
    // once the block on top goes, the rest can be cleared
    await db.prepare("DELETE FROM world_blocks WHERE x = 1 AND y = 2 AND z = 0").run();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toEqual({ blocks: 0, removed: 1, kept: 0, next: null });
    expect(await blockAt(1, 1, 0)).toBeNull();
  });
});

describe("what a bulk removal leaves alone (D209)", () => {
  it("keeps blocks held sideways by a block of somebody else, and blocks in a monument zone or a home's fixtures", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock, 5000);
    const other = await player(app, clock, "other@example.test", 5000);
    // a column of the guest's, and a block of somebody else beside its top
    expect((await build(app, clock, g, 0, 1, 0, "red_brick")).status).toBe(201);
    expect((await build(app, clock, g, 0, 2, 0, "red_brick")).status).toBe(201);
    expect((await build(app, clock, other, 1, 2, 0, "red_brick")).status).toBe(201);
    // (0,2,0) has a neighbour of somebody else at its level: kept, and so is the block under it
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 0, kept: 2 });
    // the column of a reserved monument cell is not touched either (the trigger would have refused a removal there)
    await db.prepare("DELETE FROM world_blocks WHERE x = 1 AND y = 2 AND z = 0").run();
    await db.prepare("INSERT INTO community_reserved(x, z, slug) VALUES (0, 0, 'test')").run();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 0, kept: 2 });
    await db.prepare("DELETE FROM community_reserved WHERE slug = 'test'").run();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 2, kept: 0 });
  });

  it("removes blocks put on top of somebody else's building, even beside its walls", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock, 5000);
    const other = await player(app, clock, "other@example.test", 5000);
    // somebody's building two wide and three high; the guest puts a block on each top, and one more on top of that
    for (const x of [5, 6]) for (const y of [1, 2, 3, 4]) if (x === 6 || y < 4) expect((await build(app, clock, other, x, y, 5, "red_brick")).status).toBe(201);
    // building on somebody else's block costs twice the price
    const twice = { price: 2 * (blockType("yellow_brick")?.cost ?? 10) };
    expect((await build(app, clock, g, 5, 4, 5, "yellow_brick", twice)).status).toBe(201);
    expect((await build(app, clock, g, 5, 5, 5, "yellow_brick")).status).toBe(201);
    // the block under it and the wall beside it (which stands on its own) never keep it
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 2, kept: 0 });
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE x IN (5, 6) AND z = 5 AND y > 0").first<{ c: number }>())!.c).toBe(7);
  });

  it("an overhang that a step of 500 cuts in two goes whole, and stays whole when something of somebody else stands on its far half", { timeout: 30_000 }, async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock, 0);
    const other = await player(app, clock, "other@example.test");
    // a pillar at x = 1000 and a floor at level 3 from it, 20 deep and 30 long: 600 blocks with nothing under them, more than one step
    const put = async (rows: Array<[number, number, number]>, by: string, from: number) => {
      const values = rows.map(([x, y, z], i) => `(${from + i}, ${x}, ${y}, ${z}, ${Math.floor(x / 16)}, ${Math.floor(z / 16)}, 'red_brick', 0, '${by}', 'x')`);
      for (let i = 0; i < values.length; i += 200) await db.prepare(`INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES ${values.slice(i, i + 200).join(",")}`).run();
    };
    const floor = Array.from({ length: 600 }, (_, i): [number, number, number] => [1000 + (i % 30), 3, 1000 + Math.floor(i / 30)]);
    const structure: Array<[number, number, number]> = [[1000, 1, 1000], [1000, 2, 1000], ...floor];
    const clearAll = async () => {
      let after: { y: number; id: number } | null = null;
      let removed = 0;
      for (let k = 0; k < 5; k++) {
        const r: any = (await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id, ...(after ? { after } : {}) } })).body;
        removed += r.removed;
        if (!(after = r.next)) break;
      }
      return removed;
    };
    await put(structure, g.id, 500_000);
    expect(await clearAll()).toBe(602);
    // somebody else's block on the far corner: the floor it needs and the pillar under that stay, nothing is left in the air
    await put(structure, g.id, 510_000);
    await put([[1029, 4, 1019]], other.id, 520_000);
    expect(await clearAll()).toBe(0);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE x BETWEEN 1000 AND 1029 AND z BETWEEN 1000 AND 1019").first<{ c: number }>())!.c).toBe(603);
  });

  it("keeps what a piece of somebody else hangs from further out: it leans on the removed block and reaches past the columns read first", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock, 5000);
    const other = await player(app, clock, "other@example.test", 5000);
    // the guest's pillar with an arm at its top; somebody else's block leans on the arm, one hangs under it and one more reaches out from that
    for (const y of [1, 2, 3, 4, 5]) expect((await build(app, clock, g, 0, y, 2, "red_brick")).status).toBe(201);
    expect((await build(app, clock, g, 1, 5, 2, "red_brick")).status).toBe(201);
    expect((await build(app, clock, other, 2, 5, 2, "red_brick")).status).toBe(201);
    expect((await build(app, clock, other, 2, 4, 2, "red_brick")).status).toBe(201);
    expect((await build(app, clock, other, 3, 4, 2, "red_brick")).status).toBe(201);
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 0, kept: 6 });
    // a support of their own: nothing of the guest's is needed any more
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (900001, 3, 1, 2, 0, 0, 'red_brick', 0, ?1, 'x'), (900002, 3, 2, 2, 0, 0, 'red_brick', 0, ?1, 'x'), (900003, 3, 3, 2, 0, 0, 'red_brick', 0, ?1, 'x')").bind(other.id).run();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 6, kept: 0 });
  });

  it("a cell with two wall pieces: the person's own goes, the wall somebody else's hangs on stays", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock);
    const other = await player(app, clock, "other@example.test");
    // two walls of the person meet at a corner cell: their ivy (turn 2) hangs on one, somebody else's lantern (turn 3) on the other
    const put = (id: number, x: number, z: number, type: string, rot: number, by: string, slot = 0) =>
      db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot) VALUES (?1, ?2, 1, ?3, 0, 0, ?4, ?5, ?6, 'x', ?7)").bind(id, x, z, type, rot, by, slot).run();
    await put(900001, 10, 11, "red_brick", 0, g.id);
    await put(900002, 11, 10, "red_brick", 0, g.id);
    await put(900003, 10, 10, "ivy", 2, g.id, 3);
    await put(900004, 10, 10, "wall_lantern", 3, other.id, 4);
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 2, kept: 1 });
    expect((await db.prepare("SELECT id FROM world_blocks WHERE id > 900000 ORDER BY id").all()).results.map((r: any) => r.id)).toEqual([900002, 900004]);
  });

  it("keeps the whole beam and pillar a block of somebody else stands on at the far end, so nothing is left floating", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock, 5000);
    const other = await player(app, clock, "other@example.test", 5000);
    // the guest's pillar at x = 0 and a beam out from its top to x = 2; somebody else's block on the beam's far end
    for (const y of [1, 2, 3]) expect((await build(app, clock, g, 0, y, 2, "red_brick")).status).toBe(201);
    for (const x of [1, 2]) expect((await build(app, clock, g, x, 3, 2, "red_brick")).status).toBe(201);
    expect((await build(app, clock, other, 2, 4, 2, "red_brick", { price: 2 * blockType("red_brick")!.cost })).status).toBe(201);
    // one pass from the top would keep (2,3) only and drop the rest of the beam and the pillar: (2,3) and the block on it would float
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 0, kept: 5 });
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE z = 2 AND x IN (0, 1, 2) AND y BETWEEN 1 AND 4").first<{ c: number }>())!.c).toBe(6);
    // once that block goes, the whole structure goes
    await db.prepare("DELETE FROM world_blocks WHERE x = 2 AND y = 4 AND z = 2").run();
    expect((await raw(app, "POST", "/api/v1/world/admin/clear-blocks", { jar: boss.jar, body: { userId: g.id } })).body).toMatchObject({ removed: 5, kept: 0 });
  });
});

describe("more rules around the community build (D209, D211)", () => {
  it("an administrator signing in on a banned guest's browser is not banned; the island under an active idea is not taken down", async () => {
    const clock = start();
    const app = makeApp(clock);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const g = await guest(app, clock);
    expect((await raw(app, "POST", "/api/v1/world/admin/ban", { jar: boss.jar, body: { userId: g.id, banned: true } })).status).toBe(200);
    await signInByEmail(app, clock, "boss@example.test", g.jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar: g.jar });
    expect((await db.prepare("SELECT owner_id FROM world_blocked WHERE owner_id = ?1").bind(boss.id).all()).results).toEqual([]);
    // the island of the idea: its land is refused a removal (it could not be put back)
    const a = await player(app, clock, "a@example.test", 5000);
    const land = (await db.prepare("SELECT id, x, z FROM world_blocks WHERE id = -20001").first<{ id: number; x: number; z: number }>())!;
    const res = await raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body: { requestId: nextId(), blockId: land.id, x: land.x, y: 0, z: land.z, price: 1 } });
    expect(res.body.error.code).toBe("COMMUNITY_LAND");
    expect(await blockAt(land.x, 0, land.z)).not.toBeNull();
  });

  it("a home plot is not started on the island of an active idea", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
    const a = await player(app, clock, "a@example.test", 5000);
    clock.ms += 300;
    const res = await raw(app, "POST", "/api/v1/world/home/start", { jar: a.jar, body: { requestId: nextId(), recipe: defaultRecipe("cottage"), x: O.x, z: O.z } });
    expect(res.status).toBe(409);
    expect(await db.prepare("SELECT COUNT(*) AS c FROM world_homes").first<{ c: number }>()).toEqual({ c: 0 });
  });

  it("keeps the island's columns from a home plot, not the sea in the corners of its rectangle (the page's rule)", () => {
    const bp = communityBlueprint("lighthouse")!;
    const island = new Set(bp.island.map((l) => `${l.x},${l.z}`));
    const corner = [[bp.area.x0, bp.area.z0], [bp.area.x1, bp.area.z0], [bp.area.x0, bp.area.z1], [bp.area.x1, bp.area.z1]].find(([x, z]) => !island.has(`${x},${z}`))!;
    expect(corner).toBeDefined();
    const [cx, cz] = [corner[0]! + O.x, corner[1]! + O.z];
    expect(touchesShared([communityBuilding("lighthouse", O, "active")!], { x0: cx, z0: cz, x1: cx, z1: cz })).toBe(false);
    const land = bp.island[0]!;
    expect(touchesShared([communityBuilding("lighthouse", O, "active")!], { x0: land.x + O.x, z0: land.z + O.z, x1: land.x + O.x, z1: land.z + O.z })).toBe(true);
    expect(touchesShared([communityBuilding("lighthouse", O, "active")!], { x0: bp.area.x1 + O.x + 1, z0: O.z, x1: bp.area.x1 + O.x + 5, z1: O.z })).toBe(false);
  });
});

describe("community ideas (D211)", () => {
  it("the lighthouse is active on a fresh database with its island, and the same for everybody who has not left it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const row = await db.prepare("SELECT * FROM community_ideas WHERE id = 'lighthouse'").first<Record<string, any>>();
    expect(row).toMatchObject({ status: "active", x: O.x, z: O.z, placed: 0 });
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE id <= -20001 AND id > -21000").first<{ c: number }>())!.c).toBe(LIGHTHOUSE.island.length);
    const land = (await db.prepare("SELECT land FROM world_meta WHERE id = 1").first<{ land: number }>())!.land;
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE y = 0").first<{ c: number }>())!.c).toBe(land);
    // everybody gets it: a visitor, a guest and an account
    const visitor = (await raw(app, "GET", "/api/v1/world/community-ideas", { jar: new Jar() })).body;
    expect(visitor.ideas).toEqual([{ id: "lighthouse", x: O.x, z: O.z, total: LIGHTHOUSE.blocks.length, placed: 0, optedOut: false }]);
    const g = await guest(app, clock);
    const a = await player(app, clock, "a@example.test");
    expect((await raw(app, "GET", "/api/v1/world/community-ideas", { jar: g.jar })).body.ideas).toHaveLength(1);
    expect((await raw(app, "GET", "/api/v1/world/community-ideas", { jar: a.jar })).body.ideas).toHaveLength(1);
    expect(LIGHTHOUSE.blocks.length).toBeGreaterThanOrEqual(500);
  });

  it("a cell takes exactly the blueprint's block; any other cell of the area takes nothing; outside it everything is as before; admin mode may repair", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 5000);
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const corner = LIGHTHOUSE.blocks.find((b) => b.x === -5 && b.y === 1 && b.z === -5)!;
    expect(corner.type).toBe("stone_bricks");
    const wx = O.x + corner.x;
    const wz = O.z + corner.z;
    const columns = new Set(LIGHTHOUSE.blocks.map((b) => `${b.x},${b.z}`));
    const free = LIGHTHOUSE.island.find((l) => !columns.has(`${l.x},${l.z}`) && Math.abs(l.x) > 9)!;
    // another material in a blueprint cell (the answer names the block that is wanted), a cell of the island the blueprint leaves empty, and a limestone in a cell of limestone's own
    const wrong = await build(app, clock, a, wx, 1, wz, "red_brick");
    expect(wrong.body.error.code).toBe("COMMUNITY_BLUEPRINT");
    expect(wrong.body.error.details).toMatchObject({ type: "stone_bricks", x: wx, y: 1, z: wz });
    const empty = await build(app, clock, a, O.x + free.x, 1, O.z + free.z, "stone_bricks");
    expect(empty.body.error.code).toBe("COMMUNITY_BLUEPRINT");
    expect(empty.body.error.details.type).toBe("");
    expect((await build(app, clock, a, wx, 5, wz, "limestone")).body.error.code).toBe("COMMUNITY_BLUEPRINT");
    // the island's own land is not built on (nothing but the blueprint goes on it), but the sea beside it takes land like any shore
    const east = LIGHTHOUSE.island.filter((l) => l.z === 0).reduce((m, l) => Math.max(m, l.x), -99);
    expect((await build(app, clock, a, O.x + east + 1, 0, O.z, "grass")).status).toBe(201);
    // the right block of a cell that cannot be reached yet is refused by the ordinary rules, not by the blueprint
    expect((await build(app, clock, a, wx, 5, wz, "stone_bricks")).body.error.code).toBe("NO_SUPPORT");
    // the right block in the right cell goes in, and the stored progress follows it
    // (a wrong turn is no reason to refuse: the blueprint's own turn is stored)
    const ok = await build(app, clock, a, wx, 1, wz, "stone_bricks", { rot: 2, requestId: "replay-blueprint-rot" });
    expect(ok.status).toBe(201);
    // a retry with the client's own turn is the same request, not a reused id
    const again = await build(app, clock, a, wx, 1, wz, "stone_bricks", { rot: 2, requestId: "replay-blueprint-rot" });
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await db.prepare("SELECT rot FROM world_blocks WHERE x = ?1 AND y = 1 AND z = ?2").bind(wx, wz).first()).toEqual({ rot: corner.rot });
    expect((await db.prepare("SELECT placed FROM community_ideas WHERE id = 'lighthouse'").first<{ placed: number }>())!.placed).toBe(1);
    expect((await raw(app, "GET", "/api/v1/world/community-ideas", { jar: a.jar })).body.ideas[0].placed).toBe(1);
    // taking it back moves the progress back
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: ok.body.change[0] } })).status).toBe(201);
    expect((await db.prepare("SELECT placed FROM community_ideas WHERE id = 'lighthouse'").first<{ placed: number }>())!.placed).toBe(0);
    // far out in the sea the rules of land apply (nothing of the idea is in the answer)
    expect((await build(app, clock, a, O.x + LIGHTHOUSE.area.x1 + 5, 0, O.z, "grass")).body.error.code).toBe("NO_ADJACENT_LAND");
    // an administrator in admin mode is not held by the blueprint (repairs)
    expect((await build(app, clock, boss, O.x + free.x, 1, O.z + free.z, "stone_bricks", { admin: true })).status).toBe(201);
  });

  it("a person who leaves an idea never sees it again, as a guest and after the merge into the account", async () => {
    const clock = start();
    const app = makeApp(clock);
    const g = await guest(app, clock);
    const ideas = async (jar: Jar) => (await raw(app, "GET", "/api/v1/world/community-ideas", { jar })).body.ideas as unknown[];
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optout", { jar: g.jar, body: { id: "nothing" } })).status).toBe(404);
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optout", { jar: g.jar, body: { id: "lighthouse" } })).status).toBe(200);
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optout", { jar: g.jar, body: { id: "lighthouse" } })).status).toBe(200);
    // the list still has it, marked as declined (the Ideas window offers it back)
    expect(await ideas(g.jar)).toMatchObject([{ id: "lighthouse", optedOut: true }]);
    // somebody else still has it
    const other = await player(app, clock, "other@example.test");
    expect(await ideas(other.jar)).toMatchObject([{ optedOut: false }]);
    // a visitor with no cookie leaves it too: a guest is made for the choice
    const visitor = new Jar();
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optout", { jar: visitor, body: { id: "lighthouse" } })).status).toBe(200);
    expect(await ideas(visitor)).toMatchObject([{ optedOut: true }]);
    // the guest signs in: the choice goes with the person
    await signInByEmail(app, clock, "g@example.test", g.jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar: g.jar });
    const account = await userIdOf("g@example.test");
    expect((await db.prepare("SELECT owner_id FROM community_idea_optout WHERE owner_id IN (?1, ?2)").bind(g.id, account).all()).results.map((r: any) => r.owner_id)).toEqual([account]);
    expect(await ideas(g.jar)).toMatchObject([{ optedOut: true }]);
    // the way back: taking it again removes only this person's row (the owner comes from the session, nobody else's choice changes)
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optin", { jar: other.jar, body: { id: "lighthouse" } })).status).toBe(200);
    expect(await ideas(g.jar)).toMatchObject([{ optedOut: true }]);
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optin", { jar: g.jar, body: { id: "lighthouse" } })).status).toBe(200);
    expect(await ideas(g.jar)).toMatchObject([{ optedOut: false }]);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_idea_optout").first<{ c: number }>())!.c).toBe(1);
  });

  it("when the last block of the blueprint stands, the idea is done for everybody and its area opens", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 5000);
    const blocks = communityBlocks(LIGHTHOUSE, O);
    const last = blocks[blocks.length - 1]!;
    // everything but the last block stands (written straight into the map: building 900 blocks by hand is not what is tested here)
    const rows = blocks.slice(0, -1).map((b, i) => `(${700000 + i}, ${b.x}, ${b.y}, ${b.z}, ${Math.floor(b.x / 16)}, ${Math.floor(b.z / 16)}, '${b.type}', ${b.rot}, NULL, 'x')`);
    for (let i = 0; i < rows.length; i += 200) await db.prepare(`INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES ${rows.slice(i, i + 200).join(",")}`).run();
    // the count follows changes one by one, so what was written behind its back is told to it
    // (and a lost step of the count is repaired near the end: it is five short here, the last block still finishes the idea)
    await db.prepare("UPDATE community_ideas SET placed = ?1 WHERE id = 'lighthouse'").bind(blocks.length - 6).run();
    const wrong = await build(app, clock, a, last.x, last.y, last.z, last.type === "dome_marble" ? "marble" : "dome_marble");
    expect(wrong.body.error.code).toBe("COMMUNITY_BLUEPRINT");
    // the stored count is refreshed by a change in the area: the last block's own build
    const done = await build(app, clock, a, last.x, last.y, last.z, last.type, { rot: (last.rot + 1) & 3, requestId: "last-block" });
    expect(done.status).toBe(201);
    expect(await db.prepare("SELECT status, placed, finished_at FROM community_ideas WHERE id = 'lighthouse'").first()).toMatchObject({ status: "done", placed: blocks.length });
    // a retry after the idea is finished is still the same request
    const retry = await build(app, clock, a, last.x, last.y, last.z, last.type, { rot: (last.rot + 1) & 3, requestId: "last-block" });
    expect(retry.status).toBe(200);
    // the idea left everybody's list, the finished building stays, and the area is open land like any other
    const listed = (await raw(app, "GET", "/api/v1/world/community-ideas", { jar: a.jar })).body;
    // D215: the next building of the queue takes its place (the tower is passed by: a test database has no land under it)
    expect(listed.ideas.map((i: any) => i.id)).toEqual(["galleon"]);
    // the page learns of the locked building (it keeps sketches and plans off it)
    expect(listed.finished).toEqual([{ id: "lighthouse", x: O.x, z: O.z }]);
    expect(await blockAt(last.x, last.y, last.z)).not.toBeNull();
    // the finished building is locked like a finished monument: only an administrator in admin mode changes it (D228)
    expect((await build(app, clock, a, O.x + 2, 1, O.z + 1, "stone_bricks")).body.error.code).toBe("ZONE_RESERVED");
    const first = blocks[blocks.length - 2]!;
    const target = (await db.prepare("SELECT id FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(first.x, first.y, first.z).first<{ id: number }>())!;
    const boss = await player(app, clock, "boss@example.test");
    await makeAdmin(boss.id);
    const gone = await raw(app, "POST", "/api/v1/world/destroy", { jar: boss.jar, body: { requestId: nextId(), blockId: target.id, x: first.x, y: first.y, z: first.z, price: 50, admin: true } });
    expect(gone.status).toBe(201);
    expect((await build(app, clock, a, first.x, first.y, first.z, first.type)).body.error.code).toBe("ZONE_RESERVED");
    // the mode is asked for, not assumed: without it the administrator is refused like anybody
    expect((await build(app, clock, boss, O.x + 2, 1, O.z + 1, "stone_bricks")).body.error.code).toBe("ZONE_RESERVED");
    // the land round it is ordinary again: built on, and shore added beside it
    const finished = communityBuilding("lighthouse", O, "done")!;
    const free = LIGHTHOUSE.island.find((l) => !touchesShared([finished], { x0: l.x + O.x, x1: l.x + O.x, z0: l.z + O.z, z1: l.z + O.z }))!;
    // D237: but nothing beside its walls, at any height
    for (const y of [1, 14]) expect((await build(app, clock, a, -100, y, 102, "stone_bricks")).body.error.code).toBe("ZONE_RESERVED");
    expect((await build(app, clock, a, O.x + free.x, 1, O.z + free.z, "stone_bricks")).status).toBe(201);
  });

  it("D1 cost of the community routes: the list, the cells list (kept per version) and the opt-out read and write a handful of rows; a change in the area is a few rows too", async () => {
    const clock = start();
    const app = makeApp(clock);
    const { MeteredD1 } = await import("./d1meter.js");
    const meter = new MeteredD1(env.DB);
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    const a = await player(app, clock, "a@example.test", 5000);
    meter.reset();
    expect((await raw(app, "GET", "/api/v1/world/community-ideas", { jar: a.jar, vars })).status).toBe(200);
    const list = meter.reset();
    // D215: the queue is a table of eight rows, read whole
    expect(list.read).toBeLessThanOrEqual(16);
    expect(list.written).toBe(0);
    // the missing cells: made once per version of the idea, then served from the cache for a handful of rows; a build makes a new version
    const cellsAsk = async () => (await raw(app, "GET", "/api/v1/world/community-ideas/cells", { jar: a.jar, vars, headers: { "CF-Connecting-IP": "203.0.113.7" } })).status;
    expect(await cellsAsk()).toBe(200);
    const cellsFirst = meter.reset();
    expect(await cellsAsk()).toBe(200);
    const cellsAgain = meter.reset();
    expect(cellsAgain.read).toBeLessThanOrEqual(16);
    expect(cellsAgain.written).toBeLessThanOrEqual(4);
    expect((await raw(app, "POST", "/api/v1/world/community-ideas/optout", { jar: a.jar, vars, body: { id: "lighthouse" } })).status).toBe(200);
    const left = meter.reset();
    expect(left.written).toBeLessThanOrEqual(2);
    const corner = LIGHTHOUSE.blocks.find((b) => b.x === -5 && b.y === 1 && b.z === -5)!;
    clock.ms += 300;
    expect((await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, vars, body: { requestId: nextId(), x: O.x + corner.x, y: 1, z: O.z + corner.z, type: corner.type, rot: 0, price: blockType(corner.type)!.cost } })).status).toBe(201);
    const inside = meter.reset();
    console.log(`D1 of community routes: cells first ${cellsFirst.read} / again ${cellsAgain.read}; list ${list.read} read / ${list.written} written; opt-out ${left.read} / ${left.written}; a build in the area ${inside.read} / ${inside.written}`);
    // the progress follows a change by one (no read of the area), so a build in the area costs a handful of rows more than any build
    // (about one request in eight also sweeps expired counters, limits.ts: by the random id of the account, a few rows more)
    // (D259: the rows of the places kept for future wonders)
    expect(inside.read).toBeLessThanOrEqual(75);
    // the build made a new version: the list is made again, then served again
    expect(await cellsAsk()).toBe(200);
    meter.reset();
    expect(await cellsAsk()).toBe(200);
    expect(meter.reset().read).toBeLessThanOrEqual(16);
  });
});

describe("the demo profiles are removed by their exact ids (D210)", () => {
  it("deletes the 20 temporary accounts and everything of theirs, and nothing of anybody else", async () => {
    const demo = Array.from({ length: 20 }, (_, i) => `typeguru-temp-20261129-${String(i + 1).padStart(2, "0")}`);
    // a real account whose id only looks alike, and one that is real
    const real = ["typeguru-temp-20261129-21", "typeguru-temp-x", "real-1"];
    for (const id of [...demo, ...real]) {
      await db.batch([
        db.prepare('INSERT INTO "user"(id, name, email, emailVerified, createdAt, updatedAt) VALUES (?1, ?1, ?1 || \'@example.invalid\', 0, \'2026-11-29\', \'2026-11-29\')').bind(id),
        db.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', '2026-11-29', '2026-11-29')").bind(id),
        db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at, langs) VALUES (?1, ?1 || '-seed', 10, '2026-11-29', 0, '2026-11-29', 'en')").bind(id),
        db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, 5, 5, 'x')").bind(id),
      ]);
    }
    // a block of a demo account stays in the world without an author, and so does its history
    await db.prepare("INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES (900001, 400, 0, 400, 25, 25, 'grass', 0, ?1, 'x')").bind(demo[3]!).run();
    const migration = (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS.find((m) => m.name === "0059_remove_demo_profiles.sql")!;
    expect(migration).toBeDefined();
    for (const q of migration.queries) await db.prepare(q).run();
    expect((await db.prepare("SELECT id FROM \"user\" ORDER BY id").all()).results.map((r: any) => r.id)).toEqual([...real].sort());
    expect((await db.prepare("SELECT id FROM owners ORDER BY id").all()).results.map((r: any) => r.id)).toEqual([...real].sort());
    expect((await db.prepare("SELECT COUNT(*) AS c FROM leaderboard").first<{ c: number }>())!.c).toBe(3);
    expect((await db.prepare("SELECT owner_id FROM world_wallet ORDER BY owner_id").all()).results.map((r: any) => r.owner_id)).toEqual([...real].sort());
    expect(await blockAt(400, 0, 400)).toMatchObject({ id: 900001, creator_id: null });
    // run again: nothing changes
    for (const q of migration.queries) await db.prepare(q).run();
    expect((await db.prepare("SELECT COUNT(*) AS c FROM \"user\"").first<{ c: number }>())!.c).toBe(3);
  });
});

describe("community ideas, several builders at once (D211 round 4)", () => {
  it("two people placing the same blueprint cell at once: one block stands, the progress is +1, the other is told the cell is taken", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 5000);
    const b = await player(app, clock, "b@example.test", 5000);
    const corner = LIGHTHOUSE.blocks.find((x) => x.x === -5 && x.y === 1 && x.z === -5)!;
    const wx = O.x + corner.x;
    const wz = O.z + corner.z;
    const results = await Promise.all([build(app, clock, a, wx, 1, wz, corner.type), build(app, clock, b, wx, 1, wz, corner.type)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe("CELL_OCCUPIED");
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE x = ?1 AND y = 1 AND z = ?2").bind(wx, wz).first<{ c: number }>())!.c).toBe(1);
    expect((await db.prepare("SELECT placed FROM community_ideas WHERE id = 'lighthouse'").first<{ placed: number }>())!.placed).toBe(1);
    // the loser paid nothing: their balance is whole
    const loser = results[0]!.status === 409 ? a : b;
    expect((await db.prepare("SELECT balance FROM world_wallet WHERE owner_id = ?1").bind(loser.id).first<{ balance: number }>())!.balance).toBe(5000);
  });

  it("the cells route lists the blueprint's blocks that do not stand, wherever the caller looks from, and follows builds", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 5000);
    const empty = (await raw(app, "GET", "/api/v1/world/community-ideas/cells", { jar: new Jar() })).body;
    expect(empty.id).toBe("lighthouse");
    expect(empty.missing).toHaveLength(LIGHTHOUSE.blocks.length);
    const i = LIGHTHOUSE.blocks.findIndex((x) => x.x === -5 && x.y === 1 && x.z === -5);
    expect((await build(app, clock, a, O.x - 5, 1, O.z - 5, LIGHTHOUSE.blocks[i]!.type)).status).toBe(201);
    const after = (await raw(app, "GET", "/api/v1/world/community-ideas/cells", { jar: a.jar })).body;
    expect(after.missing).toHaveLength(LIGHTHOUSE.blocks.length - 1);
    expect(after.missing).not.toContain(i);
  });
});
