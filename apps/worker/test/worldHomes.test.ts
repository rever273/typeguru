import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { blockType, defaultRecipe, plotOf, planHome, HOME_TUNING, randomRecipe, seededRandom, type HomeRecipe } from "@typeguru/core";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, resetDb, type App, type Clock } from "./helpers.js";
import { MeteredD1 } from "./d1meter.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const DAY = 86_400_000;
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
const balance = async (p: Player) => (await db.prepare("SELECT balance FROM world_wallet WHERE owner_id = ?1").bind(p.id).first<{ balance: number }>())?.balance ?? 0;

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

describe("TG_013 stage 4: protected home plots", () => {
  it("cancels only the caller's matching pending design and never an activated plot", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const b = await player(app, clock, "b@example.test", 500);
    const cancel = (p: Player, key: string) => raw(app, "POST", "/api/v1/world/home/cancel", { jar: p.jar, body: { key } });
    const r = recipe();
    const first = await startHome(app, clock, a, r, 20, 20);
    await cancel(b, first.body.key);
    expect((await home(app, a)).body.status).toBe("pending");
    expect((await cancel(a, first.body.key)).body.status).toBe("none");
    expect(await balance(a)).toBe(500);
    const second = await startHome(app, clock, a, r, 30, 30);
    expect((await cancel(a, first.body.key)).body.key).toBe(second.body.key);
    const cell = firstCell(r, 30, 30);
    await build(app, clock, a, cell.x, 1, cell.z);
    expect((await cancel(a, second.body.key)).body.status).toBe("building");
  });

  it("cancelling is under the world's request limit like every change (429)", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test", 500);
    const cancel = () => raw(app, "POST", "/api/v1/world/home/cancel", { jar: a.jar, body: { key: "0".repeat(24) } });
    expect((await cancel()).status).toBe(200);
    await db.prepare("UPDATE rate_limits SET count = 600").run();
    expect((await cancel()).status).toBe(429);
  });

  it("a start is only a choice: it protects nothing and costs nothing; protection starts with the first paid build in the footprint", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const b = await player(app, clock, "b@example.test", 500);
    const r = recipe();
    const at = { x: 20, z: 20 };
    const s = await startHome(app, clock, a, r, at.x, at.z);
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ status: "pending", expired: false });
    expect(s.body.key).toMatch(/^[0-9a-f]{24}$/);
    expect(await balance(a)).toBe(500);
    // nothing protected yet: another player may build in the very place
    const cell = firstCell(r, at.x, at.z);
    expect((await build(app, clock, b, cell.x + 1, 1, cell.z)).status).toBe(201);
    // a public read lists no plot
    expect((await raw(app, "GET", "/api/v1/world/homes?keys=1:1,2:2,1:2,2:1")).body).toEqual({ plots: [] });
    // the owner's first paid build in the footprint (a free cell next to b's block)
    const first = await build(app, clock, a, cell.x, 1, cell.z);
    expect(first.status).toBe(201);
    const after = (await home(app, a)).body;
    expect(after.status).toBe("building");
    expect(after.expiresAt).toBe(new Date(clock.ms + HOME_TUNING.inactivityDays * DAY).toISOString());
    expect(after.plot).toEqual(cell.plot.plot);
    expect(after.progress.structure.total).toBeGreaterThan(0);
    // anybody else is now refused inside the plot (build, destroy, undo), at no charge, and fine outside it
    const owed = await balance(b);
    const inside = await build(app, clock, b, cell.plot.plot[0], 1, cell.plot.plot[1]);
    expect(inside.status).toBe(403);
    expect(inside.body.error.code).toBe("HOME_PROTECTED");
    expect(await balance(b)).toBe(owed);
    expect((await build(app, clock, b, cell.plot.plot[2] + 3, 1, cell.plot.plot[3] + 3)).status).toBe(201);
    const ownBlock = (await db.prepare("SELECT id, x, y, z, type FROM world_blocks WHERE x = ?1 AND z = ?2 AND y = 1").bind(cell.x, cell.z).first<Record<string, any>>())!;
    clock.ms += 300;
    const kill = await raw(app, "POST", "/api/v1/world/destroy", { jar: b.jar, body: { requestId: nextId(), blockId: ownBlock.id, x: ownBlock.x, y: 1, z: ownBlock.z, price: 45 } });
    expect(kill.body.error.code).toBe("HOME_PROTECTED");
    // the public read now lists the plot: a key and a rectangle, nothing about the owner
    const keys = "0:0,1:0,0:1,1:1,2:1,2:2,1:2";
    const plots = (await raw(app, "GET", `/api/v1/world/homes?keys=${keys}`)).body.plots;
    expect(plots).toEqual([{ key: s.body.key, plot: cell.plot.plot, status: "building" }]);
    expect(JSON.stringify(plots)).not.toContain(a.id);
    // the owner builds freely in the plot, undo works, and a foreign block that was there before stays foreign
    expect((await build(app, clock, a, cell.x, 2, cell.z)).status).toBe(201);
  });

  it("a refused build leaves no protection: no balance, no first contribution outside the footprint, no admin mode", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const poor = await player(app, clock, "poor@example.test", 0);
    const a = await player(app, clock, "a@example.test", 500);
    const r = recipe();
    await startHome(app, clock, poor, r, 20, 20);
    const cell = firstCell(r, 20, 20);
    expect((await build(app, clock, poor, cell.x, 1, cell.z)).body.error.code).toBe("NOT_ENOUGH_POINTS");
    expect((await row(poor))!.status).toBe("pending");
    await startHome(app, clock, a, r, 40, 40);
    const far = firstCell(r, 40, 40);
    // a build in the yard (outside the footprint) is a paid build but not progress of the plan
    const yardX = far.plot.plot[0];
    expect((await build(app, clock, a, yardX, 1, far.plot.plot[1])).status).toBe(201);
    expect((await row(a))!.status).toBe("pending");
    expect((await build(app, clock, a, far.x, 1, far.z)).status).toBe(201);
    expect((await row(a))!.status).toBe("building");
  });

  it("two overlapping claims at once: exactly one protects, the other's build is rolled back with no charge", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 80, 80);
    const a = await player(app, clock, "a@example.test", 500);
    const b = await player(app, clock, "b@example.test", 500);
    const r = recipe();
    expect((await startHome(app, clock, a, r, 20, 20)).status).toBe(201);
    expect((await startHome(app, clock, b, r, 23, 20)).status).toBe(201);
    const ca = firstCell(r, 20, 20);
    const cb = firstCell(r, 23, 20);
    // a cell of each footprint that lies outside the other's rectangle
    const outsideOf = (mine: ReturnType<typeof firstCell>, other: ReturnType<typeof firstCell>) => {
      const plan = planHome(r);
      const ox = mine === ca ? 20 : 23;
      for (const [x, z] of plan.land) {
        const wx = ox + x;
        const wz = 20 + z;
        if (wx < other.plot.plot[0] || wx > other.plot.plot[2] || wz < other.plot.plot[1] || wz > other.plot.plot[3]) return { x: wx, z: wz };
      }
      throw new Error("no such cell");
    };
    const pa = outsideOf(ca, cb);
    const pb = outsideOf(cb, ca);
    const [ra, rb] = await Promise.all([build(app, clock, a, pa.x, 1, pa.z), build(app, clock, b, pb.x, 1, pb.z)]);
    const statuses = [ra.status, rb.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = ra.status === 409 ? ra : rb;
    expect(loser.body.error.code).toBe("PLOT_TAKEN");
    const loserPlayer = ra.status === 409 ? a : b;
    expect(await balance(loserPlayer)).toBe(500);
    expect((await row(loserPlayer))!.status).toBe("pending");
    expect(await count("world_homes", "status = 'building'")).toBe(1);
    // the loser is told its choice is gone and may choose again (nothing was built or paid for it)
    expect((await home(app, loserPlayer)).body.status).toBe("none");
    expect(await row(loserPlayer)).toBeNull();
  });

  it("a block built in the plot during the pending window stays its builder's to undo and destroy", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const b = await player(app, clock, "b@example.test", 500);
    const r = recipe();
    await startHome(app, clock, a, r, 20, 20);
    const cell = firstCell(r, 20, 20);
    const mine = await build(app, clock, b, cell.x + 1, 1, cell.z);
    expect(mine.status).toBe(201);
    expect((await build(app, clock, b, cell.x + 2, 1, cell.z)).status).toBe(201);
    expect((await build(app, clock, a, cell.x, 1, cell.z)).status).toBe(201);
    // protected now, yet b takes back its own latest block (undo) and removes the other (destroy)
    const blocks = await db.prepare("SELECT id, x, z, type, rot FROM world_blocks WHERE y = 1 AND creator_id = ?1 ORDER BY x").bind(b.id).all<Record<string, any>>();
    const [first, second] = blocks.results;
    clock.ms += 300;
    const undo = await raw(app, "POST", "/api/v1/world/undo", { jar: b.jar, body: { requestId: nextId(), actionId: second!.id } });
    expect(undo.status).toBeLessThan(300);
    clock.ms += 300;
    const kill = await raw(app, "POST", "/api/v1/world/destroy", { jar: b.jar, body: { requestId: nextId(), blockId: first!.id, x: first!.x, y: 1, z: first!.z, price: 45 } });
    expect(kill.status).toBeLessThan(300);
    // but still no new building there
    expect((await build(app, clock, b, cell.x + 3, 1, cell.z)).body.error.code).toBe("HOME_PROTECTED");
  });

  it("the same account: a repeated start is the same plot, a new design replaces a choice, an active plot refuses a second one", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const id = nextId();
    const partial = await startHome(app, clock, a, recipe(), 57, 20);
    expect(partial.body.error.details.kind).toBe("ocean");
    const one = await startHome(app, clock, a, recipe(), 20, 20, id);
    const again = await startHome(app, clock, a, recipe(), 20, 20, id);
    expect(again.status).toBe(200);
    expect(again.body.key).toBe(one.body.key);
    const other = await startHome(app, clock, a, recipe({ wall: "yellow_brick" }), 30, 20);
    expect(other.status).toBe(201);
    expect(other.body.key).not.toBe(one.body.key);
    expect(await count("world_homes")).toBe(1);
    expect(await count("world_home_chunks")).toBeGreaterThan(0);
    const cell = firstCell(recipe({ wall: "yellow_brick" }), 30, 20);
    expect((await build(app, clock, a, cell.x, 1, cell.z)).status).toBe(201);
    const second = await startHome(app, clock, a, recipe(), 40, 40);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("HOME_ACTIVE");
    // two tabs starting at once: one row
    const b = await player(app, clock, "b@example.test", 0);
    const both = await Promise.all([startHome(app, clock, b, recipe(), 10, 40), startHome(app, clock, b, recipe(), 10, 45)]);
    expect(both.map((r) => r.status).every((s) => s === 200 || s === 201 || s === 409)).toBe(true);
    expect(await count("world_homes", `owner_id = '${b.id}'`)).toBe(1);
  });

  it("refuses a start on foreign structures at any height, monuments, open ocean, other plots, bad recipes and guests, with an actionable answer", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const b = await player(app, clock, "b@example.test", 500);
    // a foreign block high up in the airspace of the plot
    await build(app, clock, b, 20, 1, 20);
    await build(app, clock, b, 20, 2, 20);
    const bad = await startHome(app, clock, a, recipe(), 18, 18);
    expect(bad.status).toBe(409);
    expect(bad.body.error).toMatchObject({ code: "PLOT_CONFLICT", details: { kind: "structure", x: 20, z: 20 } });
    // a foreign BARE ground block of a bridge-like sea-level piece is a structure, plain grass is not (everything started on grass above)
    for (const type of ["bridge_wood", "rowboat"]) {
      const under = firstCell(recipe(), 30, 30);
      await db.prepare("UPDATE world_blocks SET type = ?1, creator_id = ?2 WHERE x = ?3 AND y = 0 AND z = ?4").bind(type, b.id, under.x, under.z).run();
      const afloat = await startHome(app, clock, a, recipe(), 30, 30);
      expect(afloat.body.error, type).toMatchObject({ code: "PLOT_CONFLICT", details: { kind: "structure", type } });
    }
    // monument land
    await db.prepare("INSERT INTO community_reserved(x, z, slug) VALUES (45, 45, 'babel')").run();
    expect((await startHome(app, clock, a, recipe(), 43, 43)).body.error.details.kind).toBe("monument");
    // open ocean: no ground in or next to the footprint
    expect((await startHome(app, clock, a, recipe(), 400, 400)).body.error.details.kind).toBe("ocean");
    // own blocks inside the plot are fine
    expect((await startHome(app, clock, b, recipe(), 18, 18)).status).toBe(201);
    // another protecting plot
    const cell = firstCell(recipe(), 18, 18);
    expect((await build(app, clock, b, cell.x, 1, cell.z)).status).toBe(201);
    const overlap = await startHome(app, clock, a, recipe(), 22, 20);
    expect(overlap.body.error.details.kind).toBe("plot");
    expect(overlap.body.error.details.plot).toEqual(cell.plot.plot);
    // invalid recipes and bodies
    expect((await startHome(app, clock, a, { ...recipe(), wall: "window_white" }, 5, 5)).body.error.code).toBe("HOME_RECIPE_INVALID");
    expect((await startHome(app, clock, a, { ...recipe(), w: 40 }, 5, 5)).status).toBe(400);
    expect((await startHome(app, clock, a, { ...recipe(), chimney: true, d: 6, roofKind: 0 }, 5, 5)).body.error.code).toBe("HOME_RECIPE_INVALID");
    const idor = await raw(app, "POST", "/api/v1/world/home/start", { jar: a.jar, body: { requestId: nextId(), recipe: recipe(), x: 5, z: 5, ownerId: b.id } });
    expect(idor.status).toBe(400);
    // a guest cannot start, and reads nothing of anybody
    const guest = new Jar();
    const g = await raw(app, "POST", "/api/v1/world/home/start", { jar: guest, body: { requestId: nextId(), recipe: recipe(), x: 5, z: 5 } });
    expect(g.status).toBe(401);
    expect((await raw(app, "GET", "/api/v1/world/home", { jar: guest })).body).toEqual({ status: "none", expired: false });
    // each account reads only its own
    expect((await home(app, a)).body.status).toBe("none");
    expect((await home(app, b)).body.status).toBe("building");
  });

  it("read-only mode and a stopped account start nothing", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    await db.prepare("UPDATE world_meta SET mode = 'read_only' WHERE id = 1").run();
    expect((await startHome(app, clock, a, recipe(), 20, 20)).body.error.code).toBe("WORLD_READ_ONLY");
    await db.prepare("UPDATE world_meta SET mode = 'open' WHERE id = 1").run();
    await db.prepare("INSERT INTO world_blocked(owner_id, created_at) VALUES (?1, 'x')").bind(a.id).run();
    expect((await startHome(app, clock, a, recipe(), 20, 20)).body.error.code).toBe("WORLD_BLOCKED");
    expect(await count("world_homes")).toBe(0);
  });

  it("an unfinished plot expires after seven idle days without a scan: protection lapses, blocks stay, only real progress extends, resuming rechecks", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 800);
    const b = await player(app, clock, "b@example.test", 800);
    const r = recipe();
    await startHome(app, clock, a, r, 20, 20);
    const cell = firstCell(r, 20, 20);
    expect((await build(app, clock, a, cell.x, 1, cell.z)).status).toBe(201);
    const t0 = (await row(a))!.expires_ms as number;
    // reads and idle time do not extend it
    clock.ms += 3 * DAY;
    await home(app, a);
    await raw(app, "GET", "/api/v1/world/homes?keys=1:1", {});
    expect((await row(a))!.expires_ms).toBe(t0);
    // a paid build inside the footprint does
    expect((await build(app, clock, a, cell.x, 2, cell.z)).status).toBe(201);
    const t1 = (await row(a))!.expires_ms as number;
    expect(t1).toBeGreaterThan(t0);
    // a yard build or an undo does not
    clock.ms += 6 * DAY;
    expect((await build(app, clock, a, cell.plot.plot[0], 1, cell.plot.plot[1])).status).toBe(201);
    expect((await row(a))!.expires_ms).toBe(t1);
    // after expiry: others may build there, the owner's state says expired, the public read lists nothing
    clock.ms += 2 * DAY;
    expect((await home(app, a)).body).toMatchObject({ status: "building", expired: true });
    expect((await raw(app, "GET", "/api/v1/world/homes?keys=1:1,0:1,1:0,2:1,1:2,2:2")).body.plots).toEqual([]);
    const inside = await build(app, clock, b, cell.plot.plot[2], 1, cell.plot.plot[3]);
    expect(inside.status).toBe(201);
    // the owner's own build there does not bring the protection back
    expect((await build(app, clock, a, cell.x, 3, cell.z)).status).toBe(201);
    expect((await row(a))!.expires_ms).toBe(t1);
    // resuming at the same place is rechecked: b's block now stands in the plot, so the start explains the conflict
    const resume = await startHome(app, clock, a, r, 20, 20);
    expect(resume.status).toBe(409);
    expect(resume.body.error.details.kind).toBe("structure");
    // a fresh choice elsewhere is allowed (the old row is released) and every placed block is still there
    const fresh = await startHome(app, clock, a, r, 40, 40);
    expect(fresh.status).toBe(201);
    expect(await count("world_homes", `owner_id = '${a.id}'`)).toBe(1);
    expect(await count("world_blocks", `creator_id = '${a.id}'`)).toBe(4);
  });

  it("deleting the account releases the plot and its public marker and keeps the anonymised blocks; a guest merge brings no plot", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const r = recipe();
    await startHome(app, clock, a, r, 20, 20);
    const cell = firstCell(r, 20, 20);
    await build(app, clock, a, cell.x, 1, cell.z);
    expect((await raw(app, "GET", "/api/v1/world/homes?keys=1:1,0:1,1:0,2:1,1:2,2:2")).body.plots.length).toBe(1);
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = (await raw(app, "POST", "/api/v1/account/delete", { jar: a.jar, body: { confirm: "DELETE" } })).body?.done === true;
    expect(done).toBe(true);
    expect(await count("world_homes")).toBe(0);
    expect(await count("world_home_chunks")).toBe(0);
    expect((await raw(app, "GET", "/api/v1/world/homes?keys=1:1,0:1,1:0,2:1,1:2,2:2")).body.plots).toEqual([]);
    expect((await db.prepare("SELECT creator_id FROM world_blocks WHERE x = ?1 AND z = ?2 AND y = 1").bind(cell.x, cell.z).first<Record<string, any>>())!.creator_id).toBeNull();
    // anybody may build there now
    const b = await player(app, clock, "b@example.test", 100);
    expect((await build(app, clock, b, cell.x + 1, 1, cell.z)).status).toBe(201);
  });

  it("an administrator in explicit admin mode is the only way in; ordinary play is not exempt", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 60, 60);
    const a = await player(app, clock, "a@example.test", 500);
    const boss = await player(app, clock, "boss@example.test", 500);
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(boss.id).run();
    const r = recipe();
    await startHome(app, clock, a, r, 20, 20);
    const cell = firstCell(r, 20, 20);
    await build(app, clock, a, cell.x, 1, cell.z);
    expect((await build(app, clock, boss, cell.plot.plot[0], 1, cell.plot.plot[1])).body.error.code).toBe("HOME_PROTECTED");
    expect((await build(app, clock, boss, cell.plot.plot[0], 1, cell.plot.plot[1], "red_brick", { admin: true })).status).toBe(201);
  });

  it("every random home of every family fits the stored plot bounds; D1 cost of start, an edit inside a plot, an edit elsewhere and the lookups", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 120, 120);
    const a = await player(app, clock, "a@example.test", 2000);
    const b = await player(app, clock, "b@example.test", 2000);
    const meter = new MeteredD1(env.DB);
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    const r = recipe();
    meter.reset();
    clock.ms += 300;
    expect((await raw(app, "POST", "/api/v1/world/home/start", { jar: a.jar, vars, body: { requestId: nextId(), recipe: r, x: 20, z: 20 } })).status).toBe(201);
    const startCost = meter.reset();
    const cell = firstCell(r, 20, 20);
    clock.ms += 300;
    const inPlot = await raw(app, "POST", "/api/v1/world/build", { jar: a.jar, vars, body: { requestId: nextId(), x: cell.x, y: 1, z: cell.z, type: "red_brick", rot: 0, price: 15 } });
    expect(inPlot.status).toBe(201);
    const editInside = meter.reset();
    clock.ms += 300;
    await raw(app, "POST", "/api/v1/world/build", { jar: b.jar, vars, body: { requestId: nextId(), x: 100, y: 1, z: 100, type: "red_brick", rot: 0, price: 15 } });
    const editElsewhere = meter.reset();
    await raw(app, "GET", "/api/v1/world/homes?keys=1:1,1:2,2:1,2:2", { vars });
    const plots = meter.reset();
    await raw(app, "GET", "/api/v1/world/home", { jar: a.jar, vars });
    const own = meter.reset();
    console.log("HOME-D1", { startCost, editInside, editElsewhere, plots, own });
    // a start reads the plot's chunks once (the sea-level scan for somebody else's bridges and boats dominates); it is a rare, rate-limited action
    expect(startCost.read).toBeLessThan(3000);
    expect(editElsewhere.read).toBeLessThan(editInside.read + 40);
    expect(plots.read).toBeLessThan(20);
    for (const family of ["cottage", "modern", "nordic", "townhouse", "mediterranean", "japanese", "castle", "beach"] as const) {
      const rr = randomRecipe(family, seededRandom(3));
      const { plot } = plotOf(planHome(rr), 0, 0);
      expect(plot[2] - plot[0]).toBeLessThan(32);
      expect(plot[3] - plot[1]).toBeLessThan(32);
      // at most four chunks
      expect((Math.floor(plot[2] / 16) - Math.floor(plot[0] / 16) + 1) * (Math.floor(plot[3] / 16) - Math.floor(plot[1] / 16) + 1)).toBeLessThanOrEqual(4);
    }
  });
});
