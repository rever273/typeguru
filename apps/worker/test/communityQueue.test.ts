import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { monument, MONUMENTS } from "@typeguru/core/community";
import { blockType, COMMUNITY_BLUEPRINTS, COMMUNITY_HOME, communityBlocks, communityBlueprint, destroyPrice, wallColumns } from "@typeguru/core";
import { SAIL_STANDING, SAIL_TYPES } from "../../../packages/core/src/communityDesigns/sailTower.data.js";
import { runCommunity } from "../src/community.js";
import { advanceIdeas } from "../src/worldCommunityIdeas.js";
import { guestOwnerId } from "../src/guest.js";
import { Store } from "../src/store.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { applyRest, makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

// behind the real clock: the sign-in library stamps its codes with real time, and the app sweeps those its own clock calls expired
const start = (): Clock => ({ ms: Date.parse("2026-12-15T12:00:00Z") });
const db = env.DB;

let rid = 0;
const nextId = () => `queue-${String(++rid).padStart(6, "0")}`;

async function player(app: App, clock: Clock, email: string) {
  const jar = await signInByEmail(app, clock, email);
  const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
  await db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, 5000, 5000, 'x')").bind(id).run();
  return { jar, id };
}
async function build(app: App, clock: Clock, p: { jar: Jar }, x: number, y: number, z: number, type: string, rot = 0) {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x, y, z, type, rot, price: blockType(type)?.cost ?? 10 } });
}
const statuses = async () => (await db.prepare("SELECT id, status, ord, placed FROM community_ideas ORDER BY ord").all<{ id: string; status: string; ord: number; placed: number }>()).results;
const reserved = async (slug: string) => (await db.prepare("SELECT COUNT(*) AS c FROM community_reserved WHERE slug = ?1").bind(slug).first<{ c: number }>())!.c;
const insertBlocks = async (rows: ReadonlyArray<{ x: number; y: number; z: number; type: string; rot: number }>, firstId: number) => {
  const values = rows.map((b, i) => `(${firstId + i}, ${b.x}, ${b.y}, ${b.z}, ${Math.floor(b.x / 16)}, ${Math.floor(b.z / 16)}, '${b.type}', ${b.rot}, NULL, 'x')`);
  for (let i = 0; i < values.length; i += 200) await db.prepare(`INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at) VALUES ${values.slice(i, i + 200).join(",")}`).run();
};

/** the lighthouse with all but its last two blocks standing */
const LIGHTHOUSE = communityBlueprint("lighthouse")!;
async function almostLit(): Promise<ReturnType<typeof communityBlocks>> {
  const blocks = communityBlocks(LIGHTHOUSE, COMMUNITY_HOME.lighthouse!);
  await insertBlocks(blocks.slice(0, -2), 700_000);
  await db.prepare("UPDATE community_ideas SET placed = ?1 WHERE id = 'lighthouse'").bind(blocks.length - 2).run();
  return blocks;
}

/** a home plot of one column, with an owner of its own */
const homeAt = (x: number, z: number) =>
  db.batch([
    db.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES ('h1', 'user', 'x', 'x')"),
    db.prepare(
      `INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z, core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms)
       VALUES ('k1', 'h1', 'r1', 1, '{}', ?1, ?2, ?1, ?1, ?2, ?2, ?1, ?1, ?2, ?2, 0, 0, 0, 0, 'completed', 1, 1, 1)`,
    ).bind(x, z),
  ]);
/** land of an idea's island in world cells: the shore a bridge comes to (`there`), or the whole of it */
const landOf = (id: string, shoreOnly = false) => {
  const o = COMMUNITY_HOME[id]!;
  return communityBlueprint(id)!.island.filter((l) => !shoreOnly || l.there).map((l) => ({ x: o.x + l.x, y: 0, z: o.z + l.z, type: l.type, rot: 0 }));
};
/** the migrations again, over a world where the unfinished tower's land stands (without it the tower is passed by) */
async function withTowerLand(): Promise<void> {
  await resetDb("0062");
  const o = COMMUNITY_HOME.sail_tower!;
  await insertBlocks(communityBlueprint("sail_tower")!.island.map((l) => ({ x: o.x + l.x, y: 0, z: o.z + l.z, type: l.type, rot: 0 })), 800_000);
  await applyRest();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
}

describe("D215: the queue of community buildings", () => {
  beforeEach(async () => {
    await resetDb();
    await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
  });

  it("after the migration: the lighthouse is built, the others wait in order with their islands written and locked", async () => {
    // as on production: the Great Wall's columns are written, so the hall may lie beside it, inside its rectangle
    await resetDb("0062");
    await db.prepare("UPDATE community_builds SET reserved_at = 'x' WHERE slug = 'great_wall'").run();
    await applyRest();
    const rows = await statuses();
    expect(rows.map((r) => r.id)).toEqual(COMMUNITY_BLUEPRINTS.map((b) => b.id));
    // a test database has no land under the tower and no shores for the bridge, so both are passed by; with them they wait (the guards' tests)
    expect(rows.map((r) => r.status)).toEqual(COMMUNITY_BLUEPRINTS.map((b) => (b.id === "lighthouse" ? "active" : ["sail_tower", "tower_bridge"].includes(b.id) ? "blocked" : "waiting")));
    const islanders = COMMUNITY_BLUEPRINTS.slice(2).filter((b) => b.id !== "tower_bridge");
    for (const bp of islanders) expect(await reserved(bp.id), bp.id).toBe(bp.island.length);
    const islands = islanders.reduce((n, b) => n + b.island.length, 0);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE id <= -21000").first<{ c: number }>())!.c).toBe(islands);
    // the migration is a generated file: its places and its land are the registry's of today (0063 moved the galleon; a further change needs a migration of its own)
    const places = (await db.prepare("SELECT id, x, z FROM community_ideas").all<{ id: string; x: number; z: number }>()).results;
    for (const p of places) expect({ x: p.x, z: p.z }, p.id).toEqual(COMMUNITY_HOME[p.id]);
    const land = (await db.prepare("SELECT x, z, cx, cz, type FROM world_blocks WHERE id <= -21000 AND y = 0").all<{ x: number; z: number; cx: number; cz: number; type: string }>()).results;
    expect(land.map((l) => `${l.x},${l.z},${l.type}`).sort()).toEqual(islanders.flatMap((bp) => landOf(bp.id).map((l) => `${l.x},${l.z},${l.type}`)).sort());
    expect(land.every((l) => l.cx === Math.floor(l.x / 16) && l.cz === Math.floor(l.z / 16))).toBe(true);
    const meta = (await db.prepare("SELECT land, blocks FROM world_meta WHERE id = 1").first<{ land: number; blocks: number }>())!;
    expect(meta.land).toBe((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE y = 0").first<{ c: number }>())!.c);
    expect((await db.prepare("SELECT SUM(land) AS c FROM world_chunks").first<{ c: number }>())!.c).toBe(meta.land);
    // the sixth monument: in the campaign, its whole rectangle closed
    expect(await db.prepare("SELECT ord, reserved_at, started_at FROM community_builds WHERE slug = 'sagrada_familia'").first()).toEqual({ ord: 6, reserved_at: null, started_at: null });
  });

  it("a waiting island takes no change and is in the outlined land", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const galleon = communityBlueprint("galleon")!;
    const at = COMMUNITY_HOME.galleon!;
    const b = galleon.blocks.find((k) => k.y === 1)!;
    expect((await build(app, clock, a, at.x + b.x, 1, at.z + b.z, b.type, b.rot)).body.error.code).toBe("ZONE_RESERVED");
    expect((await raw(app, "GET", "/api/v1/world/community-ideas", { jar: a.jar })).body.ideas.map((i: any) => i.id)).toEqual(["lighthouse"]);
    const runs = (await raw(app, "GET", "/api/v1/community/land", { jar: a.jar })).body.runs as Array<[number, number, number]>;
    expect(runs.some(([z, x0, x1]) => z === at.z + b.z && x0 <= at.x + b.x && at.x + b.x <= x1)).toBe(true);
    expect((await build(app, clock, a, -10, 0, 264, "grass")).body.error.code).toBe("ZONE_RESERVED");
  });

  it("D259, D262: five places are closed whole until their wonders are reserved and passed by where somebody built or lives; the campaign waits before one whose wonder is not here", { timeout: 30_000 }, async () => {
    const sites = async () => (await db.prepare("SELECT slug, ord, x0, z0, x1, z1 FROM community_builds WHERE ord > 6 ORDER BY ord").all<{ slug: string; ord: number; x0: number; z0: number; x1: number; z1: number }>()).results;
    const all = await sites();
    expect(all.map((s) => [s.slug, s.ord])).toEqual([7, 8, 9, 10, 11].map((n) => [`site_${n}`, n]));
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    for (const s of all) expect((await build(app, clock, a, s.x0, 0, s.z1, "grass")).body.error.code, s.slug).toBe("ZONE_RESERVED");
    // the first six are finished: with the private folder the first run reserves the designs and starts the seventh, without it nothing starts or fails
    await db.prepare("UPDATE community_builds SET reserved_at = 'x', started_at = 'x', finished_at = 'x' WHERE ord <= 6").run();
    expect(await runCommunity(new Store(db, env), new Date(clock.ms))).toEqual({ ...(monument("site_7") ? { reserved: MONUMENTS.slice(6).map((m) => m.slug), started: "site_7" } : {}), placed: 0, lessons: 0 });
    expect(await sites()).toEqual(all);

    // a block two cells off the first, a home in the second: these two are left out, the others are kept
    await resetDb("0071");
    await insertBlocks([{ x: all[0]!.x0 - 2, y: 0, z: all[0]!.z0, type: "grass", rot: 0 }], 900_000);
    await homeAt(all[1]!.x1, all[1]!.z1);
    await applyRest();
    expect((await sites()).map((s) => s.slug)).toEqual(["site_9", "site_10", "site_11"]);
    // a wonder without a place is passed by
    await db.prepare("UPDATE community_builds SET reserved_at = 'x', started_at = 'x', finished_at = 'x' WHERE ord <= 6").run();
    expect((await runCommunity(new Store(db, env), new Date(clock.ms))).started).toBe(monument("site_9")?.slug);
  });

  it("two builders finishing at once activate the next building exactly once; the unfinished tower starts with what stands", async () => {
    await withTowerLand();
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    const blocks = await almostLit();
    // the tower as it was begun
    const o = COMMUNITY_HOME.sail_tower!;
    const sail = communityBlueprint("sail_tower")!;
    await insertBlocks(SAIL_STANDING.map(([x, y, z, t, r]) => ({ x: o.x + x, y, z: o.z + z, type: SAIL_TYPES[t]!, rot: r })), 900_000);
    const [p, q] = blocks.slice(-2);
    const done = await Promise.all([build(app, clock, a, p!.x, p!.y, p!.z, p!.type, p!.rot), build(app, clock, b, q!.x, q!.y, q!.z, q!.type, q!.rot)]);
    expect(done.map((r) => r.status)).toEqual([201, 201]);
    const rows = await statuses();
    expect(rows.slice(0, 3).map((r) => r.status)).toEqual(["done", "active", "waiting"]);
    expect(rows.filter((r) => r.status === "active")).toHaveLength(1);
    expect(rows[1]!.placed).toBe(SAIL_STANDING.length);
    // D237: land joins the island of the tower in progress, also where its wall is at the shore; there nothing stands on it and it stays
    const island = new Set(sail.island.map((l) => `${l.x},${l.z}`));
    const wall = wallColumns(sail.blocks).find(([x, z]) => !island.has(`${x + 1},${z}`))!;
    const [rx, rz] = [o.x + wall[0] + 1, o.z + wall[1]];
    expect((await build(app, clock, a, rx, 0, rz, "grass")).status).toBe(201);
    expect((await build(app, clock, a, rx, 1, rz, "grass")).body.error.code).toBe("ZONE_RESERVED");
    // one's own fresh land there still goes as an undo
    const added = (await db.prepare("SELECT id FROM world_blocks WHERE x = ?1 AND y = 0 AND z = ?2").bind(rx, rz).first<{ id: number }>())!;
    clock.ms += 300;
    expect((await raw(app, "POST", "/api/v1/world/undo", { jar: a.jar, body: { requestId: nextId(), actionId: added.id } })).status).toBe(201);
    // its own blocks are nobody's to take
    const [sx, sy, sz] = SAIL_STANDING[SAIL_STANDING.length - 1]!;
    const stood = (await db.prepare("SELECT id, type FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(o.x + sx, sy, o.z + sz).first<{ id: number; type: string }>())!;
    const taken = await raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body: { requestId: nextId(), blockId: stood.id, x: o.x + sx, y: sy, z: o.z + sz, price: destroyPrice(blockType(stood.type)!) } });
    expect(taken.body.error.code).toBe("ZONE_RESERVED");
    expect(await reserved("sail_tower")).toBe(0);
    expect(await reserved("galleon")).toBeGreaterThan(0);
    // and it can be built on now
    const next = sail.blocks.find((k) => k.y === 6 && !SAIL_STANDING.some(([x, y, z]) => x === k.x && y === k.y && z === k.z))!;
    expect((await build(app, clock, a, o.x + next.x, next.y, o.z + next.z, next.type, next.rot)).status).toBe(201);
    // a second look of the cron changes nothing
    await advanceIdeas(new Store(db, env), new Date(clock.ms).toISOString());
    expect((await statuses()).filter((r) => r.status === "active").map((r) => r.id)).toEqual(["sail_tower"]);
  });

  it("the migration itself starts nothing when the lighthouse is finished already: the old Worker could not protect it", async () => {
    await resetDb("0062");
    await insertBlocks(landOf("sail_tower"), 800_000);
    await db.prepare("UPDATE community_ideas SET status = 'done' WHERE id = 'lighthouse'").run();
    await applyRest();
    expect((await statuses()).filter((r) => r.status === "active")).toEqual([]);
    expect(await reserved("sail_tower")).toBe(communityBlueprint("sail_tower")!.island.length);
    await advanceIdeas(new Store(db, env), "2026-12-22T12:01:00.000Z");
    expect((await statuses()).filter((r) => r.status === "active").map((r) => r.id)).toEqual(["sail_tower"]);
  });

  it("migration 0067 opens the plants and stones of the lighthouse finished before it; the Worker reserves the walls alone", async () => {
    const at = COMMUNITY_HOME.lighthouse!;
    const all = [...new Set(LIGHTHOUSE.blocks.map((b) => `${b.x + at.x},${b.z + at.z}`))].map((k) => k.split(",").map(Number));
    await resetDb("0067");
    await db.batch([
      db.prepare("UPDATE community_ideas SET status = 'done' WHERE id = 'lighthouse'"),
      db.prepare("INSERT INTO community_reserved(x, z, slug) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), 'lighthouse' FROM json_each(?1)").bind(JSON.stringify(all)),
    ]);
    await applyRest();
    const rows = (await db.prepare("SELECT x, z FROM community_reserved WHERE slug = 'lighthouse'").all<{ x: number; z: number }>()).results;
    expect(rows.map((r) => `${r.x},${r.z}`).sort()).toEqual(wallColumns(LIGHTHOUSE.blocks).map(([x, z]) => `${x + at.x},${z + at.z}`).sort());
  });

  it("a count that fell far behind is put right within the hour", async () => {
    await withTowerLand();
    const blocks = communityBlocks(LIGHTHOUSE, COMMUNITY_HOME.lighthouse!);
    await insertBlocks(blocks, 700_000);
    await db.batch([db.prepare("UPDATE world_meta SET revision = 5 WHERE id = 1"), db.prepare("UPDATE community_ideas SET placed = ?1, counted_rev = 4 WHERE id = 'lighthouse'").bind(blocks.length - 100)]);
    await advanceIdeas(new Store(db, env), "2026-12-22T12:05:00.000Z");
    expect((await statuses())[0]).toMatchObject({ status: "active", placed: blocks.length - 100 });
    await advanceIdeas(new Store(db, env), "2026-12-22T13:00:00.000Z");
    expect((await statuses()).slice(0, 2).map((r) => r.status)).toEqual(["done", "active"]);
  });

  it("the cron starts the next building when the queue stands still", async () => {
    await withTowerLand();
    await db.prepare("UPDATE community_ideas SET status = 'done' WHERE id = 'lighthouse'").run();
    await advanceIdeas(new Store(db, env), "2026-12-22T12:00:00.000Z");
    expect((await statuses())[1]).toMatchObject({ id: "sail_tower", status: "active" });
    expect(await reserved("sail_tower")).toBe(0);
  });

  it("the cron counts a nearly finished building again, so a lost last count cannot stop the queue", async () => {
    await withTowerLand();
    const blocks = communityBlocks(LIGHTHOUSE, COMMUNITY_HOME.lighthouse!);
    await insertBlocks(blocks, 700_000);
    await db.batch([db.prepare("UPDATE world_meta SET revision = 5 WHERE id = 1"), db.prepare("UPDATE community_ideas SET placed = ?1, counted_rev = 4 WHERE id = 'lighthouse'").bind(blocks.length - 1)]);
    // between the looks it reads nothing of the area
    await advanceIdeas(new Store(db, env), "2026-12-22T12:01:00.000Z");
    expect((await statuses())[0]).toMatchObject({ status: "active" });
    await advanceIdeas(new Store(db, env), "2026-12-22T12:05:00.000Z");
    await advanceIdeas(new Store(db, env), "2026-12-22T12:10:00.000Z");
    const rows = await statuses();
    expect(rows.slice(0, 3).map((r) => r.status)).toEqual(["done", "active", "waiting"]);
    expect(rows.filter((r) => r.status === "active")).toHaveLength(1);
  });

  it("the tower is taken on only with its land whole, no home plot and no protected piece in the way; the closed zone only on untouched sea", { timeout: 30_000 }, async () => {
    const o = COMMUNITY_HOME.sail_tower!;
    const sail = communityBlueprint("sail_tower")!;
    const land = sail.island.map((l) => ({ x: o.x + l.x, y: 0, z: o.z + l.z, type: l.type, rot: 0 }));
    const cell = sail.blocks.find((b) => b.y === 6)!;
    const outcome = async (arrange: () => Promise<unknown>) => {
      await resetDb("0062");
      await arrange();
      await applyRest();
      return {
        tower: (await statuses()).find((r) => r.id === "sail_tower")!.status,
        sagrada: !!(await db.prepare("SELECT 1 AS yes FROM community_builds WHERE slug = 'sagrada_familia'").first()),
      };
    };
    const zone = { x: -10, z: 264 };
    expect(await outcome(() => insertBlocks(land, 800_000))).toEqual({ tower: "waiting", sagrada: true });
    expect(await outcome(() => insertBlocks(land.slice(1), 800_000))).toEqual({ tower: "blocked", sagrada: true });
    expect(await outcome(async () => (await insertBlocks(land, 800_000), await homeAt(land[0]!.x, land[0]!.z)))).toEqual({ tower: "blocked", sagrada: true });
    // another block in a cell of the blueprint can be removed by the usual rules; a name board cannot
    expect(await outcome(() => insertBlocks([...land, { x: o.x + cell.x, y: cell.y, z: o.z + cell.z, type: "red_brick", rot: 0 }], 800_000))).toEqual({ tower: "waiting", sagrada: true });
    expect(await outcome(() => insertBlocks([...land, { x: o.x + cell.x, y: cell.y, z: o.z + cell.z, type: "name_board", rot: 0 }], 800_000))).toEqual({ tower: "blocked", sagrada: true });
    expect(await outcome(async () => (await insertBlocks(land, 800_000), await insertBlocks([{ ...zone, y: 0, type: "grass", rot: 0 }], 900_000)))).toEqual({ tower: "waiting", sagrada: false });
    expect(await outcome(async () => (await insertBlocks(land, 800_000), await homeAt(zone.x, zone.z)))).toEqual({ tower: "waiting", sagrada: false });
  });

  it("D221: the bridge joins the shores that are there: only its own columns have to be free, and it writes no land over them", { timeout: 30_000 }, async () => {
    const o = COMMUNITY_HOME.tower_bridge!;
    const shore = landOf("tower_bridge", true);
    const own = communityBlueprint("tower_bridge")!.island.length - shore.length;
    expect(shore.length).toBe(7);
    const outcome = async (rows: ReadonlyArray<{ x: number; y: number; z: number; type: string; rot: number }>, sql?: string) => {
      await resetDb("0062");
      if (rows.length) await insertBlocks(rows, 600_000);
      if (sql) await db.prepare(sql).bind(o.x, o.z).run();
      await applyRest();
      const written = (await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE id <= -21000 AND x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4").bind(o.x - 9, o.x + 9, o.z - 29, o.z + 21).first<{ c: number }>())!.c;
      return [(await statuses()).find((r) => r.id === "tower_bridge")!.status, written, await reserved("tower_bridge")];
    };
    // the rest of the shore goes on beside it, with somebody's street on it
    const beside = [{ x: o.x + 5, y: 0, z: o.z + 21, type: "grass", rot: 0 }, { x: o.x + 5, y: 1, z: o.z + 21, type: "asphalt", rot: 0 }];
    expect(await outcome([...shore, ...beside])).toEqual(["waiting", own, own + shore.length]);
    expect((await db.prepare("SELECT SUM(land) AS c FROM world_chunks").first<{ c: number }>())!.c).toBe((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE y = 0 AND id < 600000").first<{ c: number }>())!.c);
    expect(await outcome(shore.slice(1))).toEqual(["blocked", 0, 0]);
    expect(await outcome([...shore, { ...shore[0]!, y: 1, type: "asphalt" }])).toEqual(["blocked", 0, 0]);
    expect(await outcome([...shore, { x: o.x, y: 0, z: o.z, type: "sand", rot: 0 }])).toEqual(["blocked", 0, 0]);
    expect(await outcome(shore, "INSERT INTO community_reserved(x, z, slug) VALUES (?1, ?2, 'colossus')")).toEqual(["blocked", 0, 0]);
    await resetDb("0062");
    await insertBlocks(shore, 600_000);
    await homeAt(o.x, o.z);
    await applyRest();
    expect((await statuses()).find((r) => r.id === "tower_bridge")!.status).toBe("blocked");
  });

  it("0063 moves the waiting galleon whole, or not at all when the new place or the island is taken", { timeout: 30_000 }, async () => {
    const at = COMMUNITY_HOME.galleon!;
    const island = communityBlueprint("galleon")!.island;
    const outcome = async (arrange?: () => Promise<unknown>) => {
      await resetDb("0063");
      // as on production: chunks are no longer at the revision 0062 gave them
      await db.prepare("UPDATE world_meta SET revision = 77 WHERE id = 1").run();
      const total = (await db.prepare("SELECT blocks FROM world_meta").first<{ blocks: number }>())!.blocks;
      await arrange?.();
      await applyRest();
      const place = (await db.prepare("SELECT x, z FROM community_ideas WHERE id = 'galleon'").first<{ x: number; z: number }>())!;
      const cells = (await db.prepare("SELECT b.x, b.z, b.type FROM world_blocks b JOIN community_reserved r ON r.x = b.x AND r.z = b.z AND r.slug = 'galleon' WHERE b.y = 0").all<{ x: number; z: number; type: string }>()).results;
      expect(cells.map((c) => `${c.x},${c.z},${c.type}`).sort()).toEqual(island.map((l) => `${place.x + l.x},${place.z + l.z},${l.type}`).sort());
      expect(await reserved("galleon")).toBe(island.length);
      expect((await db.prepare("SELECT blocks FROM world_meta").first<{ blocks: number }>())!.blocks).toBe(total);
      // every chunk's figures are its own (blocks a test puts in by hand are not counted by the world)
      const wrong = await db.prepare(
        "SELECT COUNT(*) AS c FROM world_chunks k WHERE k.blocks <> (SELECT COUNT(*) FROM world_blocks b WHERE b.cx = k.cx AND b.cz = k.cz AND b.id < 600000) OR k.land > k.blocks OR k.blocks = 0",
      ).first<{ c: number }>();
      expect(wrong!.c).toBe(0);
      return place;
    };
    expect(await outcome()).toEqual(at);
    expect((await db.prepare("SELECT DISTINCT revision FROM world_chunks WHERE cx BETWEEN -14 AND -12 AND cz BETWEEN 4 AND 5").all()).results).toEqual([{ revision: 77 }]);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_chunks WHERE cx BETWEEN -11 AND -9 AND cz BETWEEN 4 AND 5").first<{ c: number }>())!.c).toBe(0);
    const old = { x: -156, z: 82 };
    expect(await outcome(() => insertBlocks([{ x: at.x, y: 0, z: at.z, type: "grass", rot: 0 }], 600_000))).toEqual(old);
    expect(await outcome(() => db.prepare("UPDATE community_ideas SET status = 'active' WHERE id = 'galleon'").run())).toEqual(old);
  });

  it("an island whose zone was taken meanwhile is 'blocked': nothing of it is written and the queue passes it by", async () => {
    await resetDb("0062");
    // where 0062 puts it
    const o = { x: -156, z: 82 };
    // the hall lies beside the Great Wall, whose columns are written (as on production); before that its whole rectangle would be taken
    await db.prepare("UPDATE community_builds SET reserved_at = 'x' WHERE slug = 'great_wall'").run();
    await insertBlocks([{ x: o.x, y: 0, z: o.z, type: "grass", rot: 0 }], 600_000);
    await applyRest();
    const rows = await statuses();
    expect(rows.find((r) => r.id === "galleon")!.status).toBe("blocked");
    expect(rows.find((r) => r.id === "heaven_hall")!.status).toBe("waiting");
    expect(await reserved("galleon")).toBe(0);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4").bind(o.x - 19, o.x + 18, o.z - 9, o.z + 9).first<{ c: number }>())!.c).toBe(1);
  });
});

describe("D215: protected pieces and the last build", () => {
  beforeEach(async () => {
    await resetDb();
    await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
  });

  it("a name board is removed only by who put it there, or an administrator in admin mode", async () => {
    const clock = start();
    const app = makeApp(clock);
    const owner = await player(app, clock, "a@example.test");
    const other = await player(app, clock, "b@example.test");
    const boss = await player(app, clock, "boss@example.test");
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(boss.id).run();
    const destroy = async (p: { jar: Jar }, x: number, extra: Record<string, unknown> = {}, own = false) => {
      const t = (await db.prepare("SELECT id, type FROM world_blocks WHERE x = ?1 AND y = 1 AND z = 0").bind(x).first<{ id: number; type: string }>())!;
      clock.ms += 300;
      return raw(app, "POST", "/api/v1/world/destroy", { jar: p.jar, body: { requestId: nextId(), blockId: t.id, x, y: 1, z: 0, price: destroyPrice(blockType(t.type)!, own), ...extra } });
    };
    for (const x of [500, 501, 502]) {
      await insertBlocks([{ x, y: 0, z: 0, type: "grass", rot: 0 }], 600_000 + x);
      await insertBlocks([{ x, y: 1, z: 0, type: "name_board", rot: 0 }], 610_000 + x);
    }
    await db.prepare("UPDATE world_blocks SET creator_id = ?1 WHERE type = 'name_board' AND x IN (500, 501)").bind(owner.id).run();
    expect((await destroy(other, 500)).body.error.code).toBe("PROTECTED_BLOCK");
    // an administrator outside admin mode is an ordinary person; a board of nobody is the administrator's only
    expect((await destroy(boss, 500)).body.error.code).toBe("PROTECTED_BLOCK");
    expect((await destroy(other, 502)).body.error.code).toBe("PROTECTED_BLOCK");
    expect((await destroy(owner, 500, {}, true)).status).toBe(201);
    expect((await destroy(boss, 501, { admin: true })).status).toBe(201);
    expect((await destroy(boss, 502, { admin: true })).status).toBe(201);
  });

  it("D219: the owner of a building takes somebody else's name board off its roof, not off the street", async () => {
    const clock = start();
    const app = makeApp(clock);
    const host = await player(app, clock, "a@example.test");
    const guest = await player(app, clock, "b@example.test");
    const third = await player(app, clock, "c@example.test");
    const put = async (x: number, y: number, type: string, id: number, creator: string | null) => {
      await insertBlocks([{ x, y, z: 0, type, rot: 0 }], id);
      if (creator) await db.prepare("UPDATE world_blocks SET creator_id = ?1 WHERE x = ?2 AND y = ?3 AND z = 0").bind(creator, x, y).run();
    };
    const take = async (p: { jar: Jar }, x: number, y: number, factor: number) => {
      const t = (await db.prepare("SELECT id FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = 0").bind(x, y).first<{ id: number }>())!;
      clock.ms += 300;
      return raw(app, "POST", "/api/v1/world/destroy", { jar: p.jar, body: { requestId: nextId(), blockId: t.id, x, y, z: 0, price: blockType("name_board")!.cost * factor } });
    };
    // 500: on the host's wall; 502: on the host's paving tile in the street; 504: beside the host's walls, on the ground; 506: the wall came later
    for (const x of [500, 502, 503, 504, 505, 506]) await put(x, 0, "grass", 600_000 + x, null);
    await put(500, 1, "red_brick", 610_500, host.id);
    await put(500, 2, "name_board", 620_500, guest.id);
    await put(502, 1, "sidewalk", 610_502, host.id);
    await put(502, 2, "name_board", 620_502, guest.id);
    await put(503, 1, "red_brick", 610_503, host.id);
    await put(505, 1, "red_brick", 610_505, host.id);
    await put(504, 1, "name_board", 620_504, guest.id);
    await put(506, 1, "red_brick", 630_506, host.id);
    await put(506, 2, "name_board", 620_506, guest.id);
    expect((await take(third, 500, 2, 3)).body.error.code).toBe("PROTECTED_BLOCK");
    for (const [x, y] of [[502, 2], [504, 1], [506, 2]] as const) expect((await take(host, x, y, 1)).body.error.code).toBe("PROTECTED_BLOCK");
    // for the build price, like any other addition to one's building (D151)
    expect((await take(host, 500, 2, 1)).status).toBe(201);
    expect(await db.prepare("SELECT 1 FROM world_blocks WHERE x = 500 AND y = 2").first()).toBeNull();
  });

  it("a guest's name board is theirs after the merge into an account", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) })).status).toBe(200);
    const guest = await guestOwnerId(jar.get("tg_guest")!);
    await insertBlocks([{ x: 500, y: 0, z: 0, type: "grass", rot: 0 }, { x: 500, y: 1, z: 0, type: "name_board", rot: 0 }], 600_000);
    await db.prepare("UPDATE world_blocks SET creator_id = ?1 WHERE type = 'name_board'").bind(guest).run();
    await signInByEmail(app, clock, "g@example.test", jar);
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    await db.prepare("INSERT OR REPLACE INTO world_wallet(owner_id, balance, earned, updated_at) SELECT id, 5000, 5000, 'x' FROM \"user\"").run();
    clock.ms += 300;
    const res = await raw(app, "POST", "/api/v1/world/destroy", { jar, body: { requestId: nextId(), blockId: 600_001, x: 500, y: 1, z: 0, price: destroyPrice(blockType("name_board")!, true) } });
    expect(res.status).toBe(201);
  });

  it("the last build is the newest standing block with four more placed by people round it; a lone block and the machines' do not count", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const last = async () => (await raw(app, "GET", "/api/v1/world/last-build", { jar: a.jar })).body;
    expect(await last()).toBeNull();
    await insertBlocks([600, 601, 602, 603, 604, 640].map((x) => ({ x, y: 0, z: 0, type: "grass", rot: 0 })), 620_000);
    for (const x of [600, 601, 602, 603]) expect((await build(app, clock, a, x, 1, 0, "red_brick")).status).toBe(201);
    expect(await last()).toBeNull();
    expect((await build(app, clock, a, 604, 1, 0, "red_brick")).status).toBe(201);
    expect(await last()).toMatchObject({ x: expect.any(Number), z: 0 });
    const five = (await last()).x;
    expect(five).toBeGreaterThanOrEqual(601);
    // a lone block far away does not move the answer
    expect((await build(app, clock, a, 640, 1, 0, "red_brick")).status).toBe(201);
    expect((await last()).x).toBe(five);
    expect((await last()).others).toEqual([]);
  });

  it("the last builds are three different buildings, the newest first, not three blocks of one", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    // four buildings in a row, and the third gets one more block at its other end after the fourth
    const at = [700, 750, 800, 850];
    const cells = at.flatMap((x) => Array.from({ length: 6 }, (_, i) => x + i));
    await insertBlocks(cells.map((x) => ({ x, y: 0, z: 0, type: "grass", rot: 0 })), 625_000);
    for (const x of cells.filter((v) => v !== 805)) expect((await build(app, clock, a, x, 1, 0, "red_brick")).status).toBe(201);
    expect((await build(app, clock, a, 805, 1, 0, "red_brick")).status).toBe(201);
    const { x, others } = (await raw(app, "GET", "/api/v1/world/last-build", { jar: a.jar })).body;
    expect([x, ...others.map((o: { x: number }) => o.x)].map((v: number) => Math.floor(v / 50) * 50)).toEqual([800, 850, 750]);
  });
});
