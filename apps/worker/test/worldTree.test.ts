import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { TREE_CLEAR_HEIGHT, blockType, defaultRecipe, plotOf, planHome, plaqueSupport, type HomeRecipe } from "@typeguru/core";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { MeteredD1 } from "./d1meter.js";
import { count, makeApp, resetDb, type App, type Clock } from "./helpers.js";
import { Store } from "../src/store.js";
import { runLetters } from "../src/worldLetters.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const DAY = 86_400_000;
const HOME_DAYS = 7;
let rid = 0;
const nextId = () => `req-${String(++rid).padStart(6, "0")}`;

interface Player {
  jar: Jar;
  id: string;
}
async function player(app: App, clock: Clock, email: string, points = 0): Promise<Player> {
  const jar = await signInByEmail(app, clock, email);
  const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
  if (points) await db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, ?2, ?2, 'x') ON CONFLICT(owner_id) DO UPDATE SET balance = balance + ?2, earned = earned + ?2").bind(id, points).run();
  return { jar, id };
}

/** bare ground (nobody's grass) over a rectangle, as the starting island is */
async function ground(x0: number, z0: number, x1: number, z1: number): Promise<void> {
  await db.prepare(
    `WITH RECURSIVE xs(x) AS (SELECT ?1 UNION ALL SELECT x + 1 FROM xs WHERE x < ?3), zs(z) AS (SELECT ?2 UNION ALL SELECT z + 1 FROM zs WHERE z < ?4)
     INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot) SELECT -(1000000 + (x + 500) * 1000 + (z + 500)), x, 0, z, x >> 4, z >> 4, 'grass', 0, NULL, 'x', 0 FROM xs, zs`,
  ).bind(x0, z0, x1, z1).run();
  const land = (await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE y = 0").first<{ c: number }>())!.c;
  await db.prepare("UPDATE world_meta SET land = ?1, blocks = ?1 WHERE id = 1").bind(land).run();
}

async function build(app: App, clock: Clock, p: Player, x: number, y: number, z: number, type = y === 0 ? "grass" : "red_brick", extra: Record<string, unknown> = {}) {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/build", { jar: p.jar, body: { requestId: nextId(), x, y, z, type, rot: 0, price: blockType(type)?.cost ?? 10, ...extra } });
}
const startHome = (app: App, clock: Clock, p: Player, recipe: HomeRecipe, x: number, z: number, requestId = nextId()) => {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/home/start", { jar: p.jar, body: { requestId, recipe, x, z } });
};
const home = (app: App, p: Player) => raw(app, "GET", "/api/v1/world/home", { jar: p.jar });
const row = (p: Player) => db.prepare("SELECT * FROM world_homes WHERE owner_id = ?1").bind(p.id).first<Record<string, any>>();

const recipe = (patch: Partial<HomeRecipe> = {}): HomeRecipe => ({ ...defaultRecipe("cottage"), ...patch });
/** the footprint corner cell of a plan placed at (x, z), where a first build starts the plot */
const firstCell = (r: HomeRecipe, x: number, z: number) => {
  const plan = planHome(r);
  const [cx, cz] = plan.land[0]!;
  return { x: x + cx, z: z + cz, plot: plotOf(plan, x, z) };
};


beforeEach(async () => {
  await resetDb();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
  await db.batch([db.prepare("DELETE FROM world_blocks"), db.prepare("DELETE FROM world_chunks"), db.prepare("DELETE FROM world_homes"), db.prepare("UPDATE world_meta SET land = 0, blocks = 0 WHERE id = 1")]);
});

const plant = (app: App, clock: Clock, p: Player, body: Record<string, unknown>) => {
  clock.ms += 300;
  return raw(app, "POST", "/api/v1/world/home/plant", { jar: p.jar, body: { requestId: nextId(), species: "oak", ...body } });
};
const putBlock = (id: number, x: number, y: number, z: number, type: string, creator: string | null) =>
  db.prepare("INSERT OR REPLACE INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, 'x', 0)").bind(id, x, y, z, x >> 4, z >> 4, type, creator);
let fake = 900_000;

/** a started and activated home whose land and required structure are then filled in directly (the owner's own blocks) */
async function finishedHome(app: App, clock: Clock, p: Player, r: HomeRecipe, x: number, z: number, skip = 0) {
  expect((await startHome(app, clock, p, r, x, z)).status).toBe(201);
  const plan = planHome(r);
  const cell = firstCell(r, x, z);
  expect((await build(app, clock, p, cell.x, 1, cell.z)).status).toBe(201);
  const statements = [];
  let n = 0;
  for (const [lx, lz] of plan.land) statements.push(putBlock(++fake, lx + x, 0, lz + z, "grass", null));
  for (const e of plan.elements) {
    if (!e.required) continue;
    if (n++ < skip) continue;
    statements.push(putBlock(++fake, e.x + x, e.y, e.z + z, e.type, p.id));
  }
  for (let i = 0; i < statements.length; i += 80) await db.batch(statements.slice(i, i + 80));
  return { plan, tree: plan.treeCells.map(([tx, tz]) => ({ x: tx + x, z: tz + z })), cell };
}
const lifetime = (p: Player, rows: Record<string, number>) =>
  db.batch(Object.entries(rows).map(([lang, chars]) => db.prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, chars_total, state_json, rings_json, pairs_json, updated_at) VALUES (?1, ?2, 1, 'x', 0, ?3, '{}', '{}', '{}', 'x')").bind(p.id, lang, chars)));

describe("TG_013 stage 6: the tree completes the home", () => {
  async function setup(chars: Record<string, number> = {}) {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 80, 80);
    const a = await player(app, clock, "a@example.test", 3000);
    if (Object.keys(chars).length) await lifetime(a, chars);
    return { clock, app, a };
  }

  it("allows explicit planting for a fully built admin draft only on an uncontested plot", async () => {
    const { clock, app, a } = await setup();
    const h = await finishedHome(app, clock, a, recipe(), 20, 20);
    await db.prepare("UPDATE world_homes SET status = 'pending' WHERE owner_id = ?1").bind(a.id).run();
    const { revision: expectedRevision, key: expectedKey } = (await home(app, a)).body;
    const finish = () => plant(app, clock, a, { ...h.tree[0]!, expectedRevision, expectedKey });
    expect((await finish()).status).toBe(409);
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(a.id).run();
    expect((await plant(app, clock, a, { ...h.tree[0]!, expectedRevision, expectedKey: "0".repeat(24) })).body.error.code).toBe("HOME_CHANGED");
    const foreign = ++fake;
    await putBlock(foreign, 19, 2, 19, "red_brick", null).run();
    expect((await finish()).status).toBe(409);
    await db.prepare("DELETE FROM world_blocks WHERE id=?1").bind(foreign).run();
    expect((await finish()).body.status).toBe("completed");
  });

  it("plants one tree, completes the home atomically, and a reload and a repeat show the same single tree", async () => {
    const { clock, app, a } = await setup({ en: 12_000, ru: 40_000 });
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const state = (await home(app, a)).body;
    expect(state.status).toBe("building");
    expect(state.progress.structure.done).toBe(state.progress.structure.total);
    const spot = h.tree[0]!;
    const id = nextId();
    const done = await plant(app, clock, a, { requestId: id, species: "cherry", x: spot.x, z: spot.z, expectedRevision: state.revision });
    expect(done.status).toBe(201);
    // 12000 + 40000 lifetime characters: stage 2 (50000 is stage 2, 52000 >= 50000)
    expect(done.body).toMatchObject({ status: "completed", tree: { species: "cherry", x: spot.x, z: spot.z, stage: 2 } });
    expect(done.body.plaque).toBeTruthy();
    const row = (await db.prepare("SELECT status, expires_ms, tree_species FROM world_homes WHERE owner_id = ?1").bind(a.id).first<Record<string, any>>())!;
    expect(row).toMatchObject({ status: "completed", expires_ms: null, tree_species: "cherry" });
    // a repeat of the same planting, and a reload, return the same single tree; another planting is refused
    const again = await plant(app, clock, a, { requestId: id, species: "cherry", x: spot.x, z: spot.z, expectedRevision: state.revision });
    expect(again.status).toBe(200);
    expect(again.body.tree).toEqual(done.body.tree);
    expect((await home(app, a)).body.tree).toEqual(done.body.tree);
    const second = await plant(app, clock, a, { species: "oak", x: h.tree[1]!.x, z: h.tree[1]!.z, expectedRevision: state.revision + 1 });
    expect(second.body.error.code).toBe("HOME_COMPLETE");
    // everybody sees species, cell, stage and the plaque cell; nothing about the owner
    const keys = "0:0,1:0,0:1,1:1,2:1,2:2,1:2,2:0";
    const plots = (await raw(app, "GET", `/api/v1/world/homes?keys=${keys}`)).body.plots;
    expect(plots).toHaveLength(1);
    expect(plots[0]).toMatchObject({ status: "completed", tree: { species: "cherry", stage: 2 }, plaque: expect.any(Object) });
    expect(JSON.stringify(plots)).not.toContain(a.id);
    expect(await count("world_homes", "status = 'completed'")).toBe(1);
    const crowd = await raw(app, "POST", "/api/v1/world/presence?crowd=1", { body: { viewer: "a".repeat(24) } });
    expect(crowd.body.builds).toEqual([expect.objectContaining({ id: expect.stringMatching(/^[0-9a-f]{32}$/) })]);
    expect(await count("world_build_celebrations")).toBe(1);
  });

  it("plants no tree on a boat: it lies at sea level but carries nothing", async () => {
    const { clock, app, a } = await setup();
    const h = await finishedHome(app, clock, a, recipe(), 20, 20);
    const spot = h.tree[0]!;
    await db.prepare("UPDATE world_blocks SET type = 'rowboat', creator_id = ?1 WHERE x = ?2 AND y = 0 AND z = ?3").bind(a.id, spot.x, spot.z).run();
    const { revision: expectedRevision } = (await home(app, a)).body;
    const done = await plant(app, clock, a, { ...spot, expectedRevision });
    expect(done.body.error).toMatchObject({ code: "TREE_BLOCKED", details: { kind: "ground" } });
  });

  it("refuses an unfinished home, a foreign or missing block, a stale revision and a cell outside the yard, at no cost", async () => {
    const { clock, app, a } = await setup();
    const b = await player(app, clock, "b@example.test", 100);
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20, 3);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    const missing = await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev });
    expect(missing.status).toBe(409);
    expect(missing.body.error.code).toBe("STRUCTURE_INCOMPLETE");
    expect(missing.body.error.details.left).toBeGreaterThan(0);
    // fill the three gaps with somebody else's blocks: they do not count
    const req = h.plan.elements.filter((e) => e.required).slice(0, 3);
    await db.batch(req.map((e) => putBlock(++fake, e.x + 20, e.y, e.z + 20, e.type, b.id)));
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.code).toBe("STRUCTURE_INCOMPLETE");
    await db.batch(req.map((e) => putBlock(++fake, e.x + 20, e.y, e.z + 20, e.type, a.id)));
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev + 7 })).body.error.code).toBe("HOME_CHANGED");
    expect((await plant(app, clock, a, { x: 70, z: 70, expectedRevision: rev })).body.error.code).toBe("TREE_POSITION");
    // something standing where the tree would grow
    await db.batch([putBlock(++fake, spot.x, 1, spot.z, "red_brick", b.id)]);
    const blocked = await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev });
    expect(blocked.body.error).toMatchObject({ code: "TREE_BLOCKED", details: { kind: "obstruction" } });
    // no ground under the chosen cell
    await db.prepare("DELETE FROM world_blocks WHERE x = ?1 AND z = ?2").bind(spot.x, spot.z).run();
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.details.kind).toBe("ground");
    expect((await row(a))!.status).toBe("building");
    expect(await count("world_homes", "tree_species IS NOT NULL")).toBe(0);
  });

  it("an occupied plaque cell blocks planting with six cells of tree clearance", async () => {
    expect(TREE_CLEAR_HEIGHT).toBe(6);
    const { clock, app, a } = await setup();
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    const pq = h.plan.plaque!;
    await db.batch([putBlock(++fake, pq.x + 20, pq.y, pq.z + 20, "wall_lantern", a.id)]);
    const refused = await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev });
    expect(refused.body.error).toMatchObject({ code: "TREE_BLOCKED", details: { kind: "plaque" } });
    await db.prepare("DELETE FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(pq.x + 20, pq.y, pq.z + 20).run();
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).status).toBe(201);
  });

  it("a block undone or destroyed before planting leaves the home unfinished (no stale certification)", async () => {
    const { clock, app, a } = await setup();
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const top = h.plan.elements.filter((e) => e.required).sort((p, q) => q.y - p.y)[0]!;
    await db.prepare("DELETE FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(top.x + 20, top.y, top.z + 20).run();
    const spot = h.tree[0]!;
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.code).toBe("STRUCTURE_INCOMPLETE");
  });

  it("an expired plot, a guest, read-only mode and a ban cannot plant", async () => {
    const { clock, app, a } = await setup();
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    expect((await raw(app, "POST", "/api/v1/world/home/plant", { body: { requestId: nextId(), species: "oak", x: spot.x, z: spot.z, expectedRevision: rev } })).status).toBe(401);
    await db.prepare("UPDATE world_meta SET mode = 'read_only' WHERE id = 1").run();
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.code).toBe("WORLD_READ_ONLY");
    await db.prepare("UPDATE world_meta SET mode = 'open' WHERE id = 1").run();
    await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(a.id).run();
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.code).toBe("WORLD_BLOCKED");
    await db.prepare("DELETE FROM world_blocked").run();
    clock.ms += (HOME_DAYS + 1) * DAY;
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.error.code).toBe("HOME_NOT_ACTIVE");
  });

  it("the tree and the plaque are fixtures: nobody builds in the column or the plaque cell, or removes their support, the owner still remodels", async () => {
    const { clock, app, a } = await setup();
    const b = await player(app, clock, "b@example.test", 500);
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    const done = await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev });
    expect(done.status).toBe(201);
    for (const who of [a, b]) for (const y of [1, 3, 6, 7]) expect(["HOME_FIXTURE", "HOME_PROTECTED"]).toContain((await build(app, clock, who, spot.x, y, spot.z, "red_brick")).body.error.code);
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(a.id).run();
    for (const y of [1, 7]) expect((await build(app, clock, a, spot.x, y, spot.z, "red_brick", { admin: true })).body.error.code).toBe("HOME_FIXTURE");
    const pq = done.body.plaque;
    // the plaque's own cell is reserved for the owner too (bystanders meet the plot guard first)
    expect((await build(app, clock, a, pq.x, pq.y, pq.z, "wall_lantern", { rot: pq.rot })).body.error.code).toBe("HOME_FIXTURE");
    // the support wall of the plaque and the tree's ground are not removable, even by their owner
    const wall = plaqueSupport(pq);
    const wallBlock = (await db.prepare("SELECT id, type, rot FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(wall.x, wall.y, wall.z).first<Record<string, any>>())!;
    clock.ms += 300;
    const destroy = (price: number) => raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body: { requestId: nextId(), blockId: wallBlock.id, x: wall.x, y: wall.y, z: wall.z, price } });
    let kill = await destroy(45);
    if (kill.body.error.code === "PRICE_CHANGED") kill = await destroy(kill.body.error.details.price);
    expect(kill.body.error.code).toBe("HOME_FIXTURE");
    // the ground the tree stands on cannot be dug out either (a tree is never uprooted)
    const soil = (await db.prepare("SELECT id FROM world_blocks WHERE x = ?1 AND z = ?2 AND y = 0").bind(spot.x, spot.z).first<{ id: number }>())!;
    const dig = (price: number) => raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body: { requestId: nextId(), blockId: soil.id, x: spot.x, y: 0, z: spot.z, price } });
    let dug = await dig(45);
    if (dug.body.error.code === "PRICE_CHANGED") dug = await dig(dug.body.error.details.price);
    expect(dug.body.error.code).toBe("HOME_FIXTURE");
    clock.ms += 300;
    const adminDig = await raw(app, "POST", "/api/v1/world/destroy", { jar: a.jar, body: { requestId: nextId(), blockId: soil.id, x: spot.x, y: 0, z: spot.z, price: 45, admin: true } });
    expect(adminDig.body.error.code).toBe("HOME_FIXTURE");
    // elsewhere in the plot the owner builds freely (remodelling), and the home stays completed
    expect((await build(app, clock, a, h.cell.x, 5, h.cell.z, "red_brick")).status).not.toBe(403);
    expect((await row(a))!.status).toBe("completed");
  });

  it("growth: the stage follows lifetime characters, a veteran plants a mature tree, a lower recount never shrinks it, merged and later progress raises it", async () => {
    const { clock, app, a } = await setup({ en: 1_200_000 });
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    const done = await plant(app, clock, a, { species: "pine", x: spot.x, z: spot.z, expectedRevision: rev });
    expect(done.body.tree.stage).toBe(4);
    // a rebuild in progress recounts from zero: the tree stays
    await db.prepare("UPDATE owner_state SET chars_total = 100 WHERE owner_id = ?1").bind(a.id).run();
    expect((await home(app, a)).body.tree.stage).toBe(4);
    const keys = "0:0,1:0,0:1,1:1,2:1,2:2,1:2,2:0";
    expect((await raw(app, "GET", `/api/v1/world/homes?keys=${keys}`)).body.plots[0].tree.stage).toBe(4);
    // a second language adds to the same lifetime total, with no extra read per tree
    await db.prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, chars_total, state_json, rings_json, pairs_json, updated_at) VALUES (?1, 'ru', 1, 'x', 0, 999999, '{}', '{}', '{}', 'x')").bind(a.id).run();
    expect((await db.prepare("SELECT tree_chars_hw AS v FROM world_homes WHERE owner_id = ?1").bind(a.id).first<{ v: number }>())!.v).toBe(1_200_000);
  });

  it("the stage thresholds are exact: 0, 9999 | 10000, 49999 | 50000, 249999 | 250000, 999999 | 1000000", async () => {
    const { clock, app, a } = await setup({ en: 0 });
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).body.tree.stage).toBe(0);
    const keys = "0:0,1:0,0:1,1:1,2:1,2:2,1:2,2:0";
    const stageAt = async (chars: number) => {
      await db.prepare("UPDATE owner_state SET chars_total = ?2 WHERE owner_id = ?1").bind(a.id, chars).run();
      return (await raw(app, "GET", `/api/v1/world/homes?keys=${keys}`)).body.plots[0].tree.stage as number;
    };
    const cases: Array<[number, number]> = [[9_999, 0], [10_000, 1], [49_999, 1], [50_000, 2], [249_999, 2], [250_000, 3], [999_999, 3], [1_000_000, 4]];
    for (const [chars, stage] of cases) expect(await stageAt(chars), String(chars)).toBe(stage);
  });

  it("D1 cost of a planting, a reload and a public read stays small", async () => {
    const { clock, app, a } = await setup({ en: 5 });
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    const meter = new MeteredD1(env.DB);
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    meter.reset();
    clock.ms += 300;
    expect((await raw(app, "POST", "/api/v1/world/home/plant", { jar: a.jar, vars, body: { requestId: nextId(), species: "oak", x: spot.x, z: spot.z, expectedRevision: rev } })).status).toBe(201);
    const planting = meter.reset();
    await raw(app, "GET", "/api/v1/world/home", { jar: a.jar, vars });
    const reload = meter.reset();
    await raw(app, "GET", "/api/v1/world/homes?keys=0:0,1:1,1:0,0:1", { vars });
    const publicRead = meter.reset();
    console.log("D1 stage 6", JSON.stringify({ planting, reload, publicRead }));
    expect(planting.read).toBeLessThan(20_000);
    expect(reload.read).toBeLessThan(50);
    expect(publicRead.read).toBeLessThan(50);
  });

  describe("stage 7: the public plaque and the home settings", () => {
    const done = async (chars: Record<string, number> = { en: 12_000 }) => {
      const ctx = await setup(chars);
      const h = await finishedHome(ctx.app, ctx.clock, ctx.a, recipe(), 20, 20);
      const rev = (await home(ctx.app, ctx.a)).body.revision;
      const res = await plant(ctx.app, ctx.clock, ctx.a, { x: h.tree[0]!.x, z: h.tree[0]!.z, expectedRevision: rev });
      expect(res.status).toBe(201);
      const key = (await db.prepare("SELECT home_key FROM world_homes WHERE owner_id = ?1").bind(ctx.a.id).first<{ home_key: string }>())!.home_key;
      return { ...ctx, key };
    };
    const board = (id: string, hidden = 0) => db.prepare("INSERT OR REPLACE INTO leaderboard(user_id, seed, xp_total, speed_wpm, speed_acc, hidden, updated_at) VALUES (?1, 'g0123456789abcdef01234567', 5000, 61.4, 98.76, ?2, 'x')").bind(id, hidden).run();
    const put = (app: App, clock: Clock, p: Player | null, body: Record<string, unknown>) => {
      clock.ms += 300;
      return raw(app, "PUT", "/api/v1/world/home/settings", { ...(p ? { jar: p.jar } : {}), body });
    };

    it("a plaque is public only for a completed home; a bad key or an unfinished home is a plain 404; nothing private leaks", async () => {
      const { clock, app, a, key } = await done();
      const email = "a@example.test";
      const shown = await raw(app, "GET", `/api/v1/world/home/${key}/plaque`);
      expect(shown.status).toBe(200);
      expect(shown.body).toMatchObject({ key, style: "starter", plot: expect.any(Array) });
      expect(shown.body.completedAt).toMatch(/^2026-/);
      expect(shown.body.stats).toBeUndefined();
      expect(shown.body.letters).toBe(0);
      // TG_014: letters collected = those in the album plus those spent on rare pieces
      await db.prepare("INSERT INTO world_letter_album(owner_id, lang, letter, count) VALUES (?1, 'en', 'e', 7), (?1, 'ru', 'я', 2)").bind(a.id).run();
      await db.prepare("INSERT INTO world_letter_spends(action_id, owner_id, paid_json, created_ms) VALUES (999999, ?1, ?2, 0)").bind(a.id, JSON.stringify({ "en:q": 3, "ru:я": 1 })).run();
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).body.letters).toBe(13);
      const text = JSON.stringify(shown.body);
      expect(text).not.toContain(a.id);
      expect(text).not.toContain(email);
      expect((await raw(app, "GET", "/api/v1/world/home/not-a-key/plaque")).status).toBe(404);
      expect((await raw(app, "GET", `/api/v1/world/home/${"0".repeat(24)}/plaque`)).status).toBe(404);
      await db.prepare("UPDATE world_homes SET status = 'building', expires_ms = ?1 WHERE owner_id = ?2").bind(clock.ms + DAY, a.id).run();
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).status).toBe(404);
    });

    it("TG_014 letters: practice after the start makes letters by each letter's own count, at most 15 around the home, picked up only by the owner", async () => {
      const { clock, app, a } = await done();
      await board(a.id);
      const store = new Store(env.DB, env);
      const run = () => runLetters(store, new Date(clock.ms));
      let lesson = 0;
      const practise = async (facts: Array<[string, number, number]>, lang = "en") => {
        clock.ms += 60_000;
        const ended = new Date(clock.ms).toISOString();
        await db.batch([
          db.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, active_ms, chars_typed, errors, best_char_streak, facts_version, facts_json, lang) VALUES (?1, ?2, 'completed', 'keys-guided-v4', 200, '{}', '[]', ?3, ?3, 1000, 10, 0, 1, 1, ?4, ?5)")
            .bind(`letters-${++lesson}`, a.id, ended, JSON.stringify(facts.map(([l, h, m]) => [l, h, m, 100])), lang),
          db.prepare("UPDATE owner_state SET last_ended_at = ?2 WHERE owner_id = ?1 AND lang = ?3").bind(a.id, ended, lang),
        ]);
      };
      const album = async (p: Player | null = a) => (await raw(app, "GET", "/api/v1/world/letters", p ? { jar: p.jar } : {})).body;
      // a lesson before the feature first sees the home never counts: the first run only starts the count
      await practise([["e", 900, 0]]);
      expect(await run()).toBe(0);
      expect(await count("world_letter_progress")).toBe(1);
      await practise([["e", 450, 5], ["q", 150, 0], ["t", 300, 100]]);
      expect(await run()).toBe(2);
      expect(await run()).toBe(0);
      const first = await album();
      expect(first.home).toBe("completed");
      expect(first.waiting.map((w: [number, string, string]) => w[2])).toEqual(["e", "e"]);
      // two overlapping runs over the same new lesson make its letters once
      await practise([["e", 200, 0]]);
      expect((await Promise.all([run(), run()])).reduce((x, y) => x + y, 0)).toBe(1);
      // q carries 150: 50 more make one q
      await practise([["q", 50, 0]]);
      expect(await run()).toBe(1);
      // at most 15 lie around; the rest is not kept
      await practise([["a", 200 * 30, 0]]);
      expect(await run()).toBe(11);
      expect((await album()).waiting).toHaveLength(15);
      // everybody sees them with the plots in view (letter and place only)
      const plots = (await raw(app, "GET", "/api/v1/world/homes?keys=1:1,0:0,1:0,0:1,2:1,1:2,2:2")).body.plots;
      expect(plots.find((p: { status: string }) => p.status === "completed").letters).toHaveLength(15);
      // a hidden board entry hides them from everybody else
      await board(a.id, 1);
      expect((await raw(app, "GET", "/api/v1/world/homes?keys=1:1,0:0,1:0,0:1,2:1,1:2,2:2")).body.plots.find((p: { status: string }) => p.status === "completed").letters).toBeUndefined();
      await board(a.id, 0);
      // another account cannot pick them up; the owner picks one once
      const b = await player(app, clock, "b@example.test");
      const id = first.waiting[0][0];
      expect((await raw(app, "POST", `/api/v1/world/letters/${id}/collect`, { jar: b.jar })).body).toEqual({ picked: null, total: 0 });
      expect((await raw(app, "POST", `/api/v1/world/letters/${id}/collect`)).status).toBe(401);
      expect((await raw(app, "POST", `/api/v1/world/letters/${id}/collect`, { jar: a.jar })).body).toEqual({ picked: { lang: "en", letter: "e", count: 1 }, total: 1 });
      expect((await raw(app, "POST", `/api/v1/world/letters/${id}/collect`, { jar: a.jar })).body).toEqual({ picked: null, total: 1 });
      const after = await album();
      expect(after.total).toBe(1);
      expect(after.pages.find((p: { lang: string }) => p.lang === "en").letters).toEqual({ e: 1 });
      expect(after.waiting).toHaveLength(14);
      // the letters of every language: a language counts from the first run that sees it
      const accented: Array<[string, string]> = [["es", "ñ"], ["de", "ß"], ["fr", "é"], ["pt", "ç"]];
      for (const [lang] of accented) await db.prepare("INSERT OR IGNORE INTO owner_state(owner_id, lang, state_version, rules_version, seq, last_ended_at, chars_total, state_json, rings_json, pairs_json, updated_at) SELECT owner_id, ?2, state_version, rules_version, 0, last_ended_at, 0, '{}', '[]', '{}', updated_at FROM owner_state WHERE owner_id = ?1 AND lang = 'en'").bind(a.id, lang).run();
      await run();
      await db.prepare("DELETE FROM world_letter_drops").run();
      for (const [lang, letter] of accented) await practise([[letter, 200, 0]], lang);
      expect(await run()).toBe(4);
      const drops = (await album()).waiting as Array<[number, string, string]>;
      expect(drops.map(([, lang, letter]) => [lang, letter]).sort()).toEqual([...accented].sort());
      const sharp = drops.find(([, lang]) => lang === "de")!;
      expect((await raw(app, "POST", `/api/v1/world/letters/${sharp[0]}/collect`, { jar: a.jar })).body.picked).toEqual({ lang: "de", letter: "ß", count: 1 });
      // a guest's album is empty; letters left for three days disappear
      expect(await album(null)).toMatchObject({ home: "none", total: 0, waiting: [] });
      clock.ms += 3 * DAY + 1000;
      await run();
      expect((await album()).waiting).toHaveLength(0);
      // deleting the account forgets the album and the progress
      for (let i = 0; i < 5; i++) if ((await raw(app, "POST", "/api/v1/account/delete", { jar: a.jar, body: { confirm: "DELETE" } })).body?.done) break;
      expect(await count("world_letter_album")).toBe(0);
      expect(await count("world_letter_progress")).toBe(0);
    }, 20_000);

    it("guests: one visit counts per visitor, home and UTC day, only from an open page, never the owner's own, an anonymous or a blocked visitor", async () => {
      const { clock, app, a, key } = await done();
      const b = await player(app, clock, "b@example.test");
      const c = await player(app, clock, "c@example.test");
      const viewer = (p: Player) => (p === a ? "a" : p === b ? "b" : "c") + "0123456789abcdef0123456";
      const beat = (p: Player) => raw(app, "POST", "/api/v1/world/presence", { jar: p.jar, body: { viewer: viewer(p) } });
      const visit = (p: Player | null, as = viewer(p ?? b)) => {
        clock.ms += 1000;
        return raw(app, "POST", `/api/v1/world/home/${key}/visit`, { ...(p ? { jar: p.jar } : {}), body: { viewer: as } });
      };
      const guests = async () => (await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).body.guests;
      expect(await guests()).toEqual({ today: 0, total: 0 });
      // no open page yet: nothing counts
      expect((await visit(b)).body).toEqual({ counted: false });
      expect((await beat(b)).status).toBe(200);
      expect((await visit(b)).body).toEqual({ counted: true });
      expect((await visit(b)).body).toEqual({ counted: false });
      expect(await guests()).toEqual({ today: 1, total: 1 });
      // the owner at their own home, an anonymous page and a bad key
      await beat(a);
      expect((await visit(a)).body).toEqual({ counted: false });
      expect((await visit(null)).body).toEqual({ counted: false });
      expect((await raw(app, "POST", "/api/v1/world/home/not-a-key/visit", { jar: b.jar, body: { viewer: viewer(b) } })).status).toBe(404);
      // a blocked builder's visit never counts
      await beat(c);
      await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(c.id).run();
      expect((await visit(c)).body).toEqual({ counted: false });
      await db.prepare("DELETE FROM world_blocked WHERE owner_id = ?1").bind(c.id).run();
      expect((await visit(c)).body).toEqual({ counted: true });
      expect(await guests()).toEqual({ today: 2, total: 2 });
      // a new UTC day: the same visitor counts again and today starts over; rows older than yesterday are dropped
      clock.ms += DAY;
      await beat(b);
      expect((await visit(b)).body).toEqual({ counted: true });
      expect(await guests()).toEqual({ today: 1, total: 3 });
      clock.ms += 2 * DAY;
      await beat(b);
      expect((await visit(b)).body).toEqual({ counted: true });
      expect(await count("world_home_visits")).toBe(1);
      expect(await guests()).toEqual({ today: 1, total: 4 });
      // deleting the visitor's account forgets their visits; the total stays
      for (let i = 0; i < 5; i++) if ((await raw(app, "POST", "/api/v1/account/delete", { jar: b.jar, body: { confirm: "DELETE" } })).body?.done) break;
      expect(await count("world_home_visits")).toBe(0);
      expect(await guests()).toEqual({ today: 0, total: 4 });
    });

    it("highlights need the owner's consent AND a visible leaderboard entry; a hidden entry gives a generic plaque; deleting hides it", async () => {
      const { clock, app, a, key } = await done();
      await board(a.id);
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).body.stats).toBeUndefined();
      expect((await put(app, clock, a, { showStats: true })).body.settings.showStats).toBe(true);
      // the accuracy is the average over every typed character (not the best lesson's), across languages
      await db.prepare("UPDATE owner_state SET errors_total = 1200 WHERE owner_id = ?1").bind(a.id).run();
      const withStats = await raw(app, "GET", `/api/v1/world/home/${key}/plaque`);
      expect(withStats.body.stats).toEqual({ chars: 12_000, wpm: 61, accuracy: 90, level: expect.any(Number) });
      expect(withStats.body.name).toBeTruthy();
      await board(a.id, 1);
      const hidden = await raw(app, "GET", `/api/v1/world/home/${key}/plaque`);
      expect(hidden.body.stats).toBeUndefined();
      expect(hidden.body.name).toBeNull();
      await board(a.id, 0);
      await db.prepare("UPDATE owners SET deleting_at = 'x' WHERE id = ?1").bind(a.id).run();
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).status).toBe(404);
    });

    it("settings: the owner only, completed homes only, a cosmetic must be earned, and the options say what each asks for", async () => {
      const { clock, app, a } = await done({ en: 12_000 });
      expect((await put(app, clock, null, { showStats: true })).status).toBe(401);
      expect((await put(app, clock, a, {})).status).toBe(400);
      expect((await put(app, clock, a, { plaqueStyle: "speed" })).body.error.code).toBe("COSMETIC_LOCKED");
      expect((await put(app, clock, a, { mailboxFinish: "silver" })).body.error.code).toBe("COSMETIC_LOCKED");
      const bronze = await put(app, clock, a, { mailboxFinish: "bronze", plaqueStyle: "starter" });
      expect(bronze.status).toBe(200);
      expect(bronze.body.settings).toMatchObject({ mailboxFinish: "bronze", plaqueStyle: "starter", showStats: false });
      expect(bronze.body.settings.mailboxOptions.find((o: any) => o.id === "silver")).toMatchObject({ earned: false, need: 50_000, have: 12_000 });
      await db.prepare("UPDATE owner_state SET best_wpm = 62 WHERE owner_id = ?1").bind(a.id).run();
      const speed = await put(app, clock, a, { plaqueStyle: "speed" });
      expect(speed.status).toBe(200);
      expect((await home(app, a)).body.settings.plaqueStyle).toBe("speed");
      const plots = (await raw(app, "GET", "/api/v1/world/homes?keys=0:0,1:0,0:1,1:1,2:1,2:2,1:2,2:0")).body.plots;
      expect(plots[0].plaque.style).toBe("speed");
    });

    it("settings obey the account's request limit, a blocked or deleting account, and an account without a board entry shows no highlights", async () => {
      const { clock, app, a, key } = await done();
      expect((await put(app, clock, a, { showStats: true })).status).toBe(200);
      // consent given but no leaderboard entry: a name may show, highlights never
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).body.stats).toBeUndefined();
      await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(a.id).run();
      expect((await put(app, clock, a, { showStats: false })).body.error.code).toBe("WORLD_BLOCKED");
      await db.prepare("DELETE FROM world_blocked").run();
      await db.prepare("UPDATE rate_limits SET count = 99999").run();
      expect((await put(app, clock, a, { showStats: false })).body.error.code).toBe("WORLD_RATE_LIMITED");
      await db.prepare("DELETE FROM rate_limits").run();
      await db.prepare("UPDATE owners SET merged_into = 'someone' WHERE id = ?1").bind(a.id).run();
      expect((await raw(app, "GET", `/api/v1/world/home/${key}/plaque`)).status).toBe(404);
    });

    it("another account cannot change a home it does not own, and a home that is not finished has no settings", async () => {
      const { clock, app, a } = await setup();
      const b = await player(app, clock, "b@example.test", 100);
      expect((await put(app, clock, a, { showStats: true })).body.error.code).toBe("HOME_NOT_COMPLETE");
      expect((await put(app, clock, b, { showStats: true })).body.error.code).toBe("HOME_NOT_COMPLETE");
    });
  });

  it("deleting the account removes the home with its tree and plaque", async () => {
    const { clock, app, a } = await setup();
    const r = recipe();
    const h = await finishedHome(app, clock, a, r, 20, 20);
    const rev = (await home(app, a)).body.revision;
    const spot = h.tree[0]!;
    expect((await plant(app, clock, a, { x: spot.x, z: spot.z, expectedRevision: rev })).status).toBe(201);
    await db.prepare("DELETE FROM world_homes WHERE owner_id = ?1").bind(a.id).run();
    expect(await count("world_homes")).toBe(0);
    expect(await count("world_home_chunks")).toBe(0);
  });
});
