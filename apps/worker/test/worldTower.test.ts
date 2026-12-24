import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { TOWER, defaultRecipe, lessonText } from "@typeguru/core";
import { MONUMENTS } from "@typeguru/core/community";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const migration = (name: string) => (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS.find((m) => m.name === name)!.queries.join("\n");

async function lesson(app: App, clock: Clock, jar: Jar, finish = true): Promise<number> {
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
  if (!finish) return 0;
  const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) });
  expect(done.status).toBe(200);
  clock.ms += 60_000;
  return lessonText(plan.tokens).length;
}
const tower = (app: App) => raw(app, "GET", "/api/v1/world/tower");
const ground = (x0: number, z0: number, x1: number, z1: number) =>
  db.prepare(
    `WITH RECURSIVE xs(x) AS (SELECT ?1 UNION ALL SELECT x + 1 FROM xs WHERE x < ?3), zs(z) AS (SELECT ?2 UNION ALL SELECT z + 1 FROM zs WHERE z < ?4)
     INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot) SELECT -(1000000 + (x + 500) * 1000 + (z + 500)), x, 0, z, x >> 4, z >> 4, 'grass', 0, NULL, 'x', 0 FROM xs, zs`,
  ).bind(x0, z0, x1, z1).run();

beforeEach(async () => {
  await resetDb();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
  await db.batch([db.prepare("DELETE FROM world_blocks"), db.prepare("DELETE FROM world_chunks"), db.prepare("UPDATE world_meta SET land = 0, blocks = 0 WHERE id = 1")]);
});

describe("TG_013 stage 11: the tower's site", () => {
  it("the migration's margin and footprint are the core's", () => {
    const sql = migration("0040_world_tower.sql");
    expect(sql.match(/- 12|\+ 12/g)!.length).toBeGreaterThan(10);
    expect(TOWER.margin).toBe(12);
    expect(sql).toContain("x1 - x0 = 4 AND z1 - z0 = 6");
    expect(TOWER.w).toBe(5);
    expect(TOWER.d).toBe(7);
  });

  it("the first read after a deployment finds a free site in open sea, keeps it for good, and shows the same one to everybody", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.batch([
      db.prepare("INSERT INTO world_chunks(cx, cz, revision, blocks, land) VALUES (0, 0, 1, 256, 256), (1, 0, 1, 256, 256), (0, 1, 1, 256, 256), (1, 1, 1, 256, 256)"),
    ]);
    await ground(0, 0, 31, 31);
    const first = await tower(app);
    expect(first.status).toBe(200);
    const site = first.body.site;
    expect(site).toMatchObject({ x1: site.x0 + 4, z1: site.z0 + 6 });
    // far from every block (12 cells), outside the five monument zones with the same margin, and no block was touched
    expect(site.x0 - 12 > 31 || site.x1 + 12 < 0 || site.z0 - 12 > 31 || site.z1 + 12 < 0).toBe(true);
    for (const m of MONUMENTS) expect(site.x0 - 12 <= m.zone.x1 && site.x1 + 12 >= m.zone.x0 && site.z0 - 12 <= m.zone.z1 && site.z1 + 12 >= m.zone.z0, m.slug).toBe(false);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks").first<{ c: number }>())!.c).toBe(1024);
    const again = await tower(app);
    expect(again.body.site).toEqual(site);
    expect(await db.prepare("SELECT COUNT(*) AS c FROM world_tower").first<{ c: number }>()).toEqual({ c: 1 });
  });

  it("nobody builds on the footprint or its ring, and an operator switch releases it", async () => {
    const clock = start();
    const app = makeApp(clock);
    await ground(0, 0, 31, 31);
    await db.prepare("INSERT INTO world_chunks(cx, cz, revision, blocks, land) VALUES (0, 0, 1, 256, 256), (1, 0, 1, 256, 256), (0, 1, 1, 256, 256), (1, 1, 1, 256, 256)").run();
    const site = (await tower(app)).body.site;
    const jar = await signInByEmail(app, clock, "a@example.test");
    const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("a@example.test").first<{ id: string }>())!.id;
    await db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, 500, 500, 'x')").bind(id).run();
    // land right next to the ring, then a build inside the ring
    await ground(site.x0 - 1, site.z0, site.x0 - 1, site.z0);
    await db.prepare("UPDATE world_meta SET land = 1025, blocks = 1025 WHERE id = 1").run();
    const build = (x: number, z: number) => {
      clock.ms += 300;
      return raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: `t-${clock.ms}`, x, y: 1, z, type: "red_brick", rot: 0, price: 15 } });
    };
    const refused = await build(site.x0 - 1, site.z0);
    expect(refused.body.error.code).toBe("TOWER_SITE");
    await db.prepare("UPDATE world_tower SET status = 'off' WHERE id = 1").run();
    const ok = await build(site.x0 - 1, site.z0); expect(ok.body, JSON.stringify(ok.body)).toBeTruthy(); expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const off = await tower(app);
    expect(off.body).toEqual({ site: null, summary: null });
    // re-enabling revalidates against the world as it is now: a block within the margin refuses it
    await expect(db.prepare("UPDATE world_tower SET status = 'active' WHERE id = 1").run()).rejects.toThrow(/TOWER_SITE_TAKEN/);
  });

  it("an occupied site is never accepted by the database, and nothing is cleared", async () => {
    await ground(0, 0, 10, 10);
    await expect(db.prepare("INSERT INTO world_tower(id, status, x0, z0, x1, z1, checked_ms) VALUES (1, 'active', 12, 0, 16, 6, 1)").run()).rejects.toThrow(/TOWER_SITE_TAKEN/);
    await db.prepare("INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z, core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms) VALUES ('k', 'o', 'r', 1, '{}', 100, 100, 100, 110, 100, 110, 101, 109, 101, 109, 6, 6, 6, 6, 'pending', 1, 1, 1, 9)").run();
    await expect(db.prepare("INSERT INTO world_tower(id, status, x0, z0, x1, z1, checked_ms) VALUES (1, 'active', 120, 100, 124, 106, 1)").run()).rejects.toThrow(/TOWER_SITE_TAKEN/);
    await expect(db.prepare("INSERT INTO world_tower(id, status, x0, z0, x1, z1, checked_ms) VALUES (1, 'active', 400, 400, 404, 406, 1)").run()).resolves.toBeTruthy();
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks").first<{ c: number }>())!.c).toBe(121);
  });
});

describe("TG_013 stage 11: homes keep off the tower", () => {
  it("a plot covering the footprint or its ring is refused by the start route and by the database", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.prepare("INSERT INTO world_tower(id, status, x0, z0, x1, z1, checked_ms) VALUES (1, 'active', 400, 400, 404, 406, 1)").run();
    await ground(390, 390, 420, 420);
    await db.prepare("UPDATE world_meta SET land = 961, blocks = 961 WHERE id = 1").run();
    const jar = await signInByEmail(app, clock, "a@example.test");
    clock.ms += 300;
    const r = await raw(app, "POST", "/api/v1/world/home/start", { jar, body: { requestId: "tower-home-1", recipe: defaultRecipe("cottage"), x: 400, z: 400 } });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("PLOT_CONFLICT");
    expect(await db.prepare("SELECT COUNT(*) AS c FROM world_homes").first<{ c: number }>()).toEqual({ c: 0 });
    await expect(
      db.prepare("INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z, core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms) VALUES ('k', 'o', 'r', 1, '{}', 398, 400, 398, 399, 400, 405, 398, 399, 400, 405, 24, 24, 25, 25, 'pending', 1, 1, 1, 9)").run(),
    ).rejects.toThrow(/TOWER_SITE/);
  });
});

describe("TG_013 stage 11: the practice figures", () => {
  it("count every finished lesson once, by UTC day; replays, interrupted lessons and merges change nothing; the rollover starts a new day", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = new Jar();
    const a = await lesson(app, clock, jar);
    const b = await lesson(app, clock, jar);
    // a replay of a finished lesson and a started-then-abandoned lesson are not counted
    await lesson(app, clock, jar, false);
    await lesson(app, clock, jar, false);
    const now = async () => (await tower(app)).body.summary;
    expect(await now()).toMatchObject({ day: "2026-12-02", charsToday: a + b, charsTotal: a + b, lessonsToday: 2 });
    // a guest signs in: the lessons move to the account, the site's figures do not move
    await signInByEmail(app, clock, "a@example.test", jar);
    expect(await now()).toMatchObject({ charsToday: a + b, charsTotal: a + b, lessonsToday: 2 });
    // the next UTC day: today starts from zero, the total keeps going
    clock.ms = Date.parse("2026-12-03T00:00:05Z");
    const c = await lesson(app, clock, jar);
    expect(await now()).toMatchObject({ day: "2026-12-03", charsToday: c, charsTotal: a + b + c, lessonsToday: 1 });
    // the table reconciles with the lessons themselves
    const sum = await db.prepare("SELECT SUM(chars_typed) AS c, COUNT(*) AS n FROM key_lessons WHERE status = 'completed'").first<{ c: number; n: number }>();
    const total = await db.prepare("SELECT chars, lessons FROM site_stats WHERE day = 'total'").first<{ chars: number; lessons: number }>();
    expect(total).toEqual({ chars: sum!.c, lessons: sum!.n });
    const byDay = await db.prepare("SELECT SUM(chars) AS c, SUM(lessons) AS n FROM site_stats WHERE day <> 'total'").first<{ c: number; n: number }>();
    expect(byDay).toEqual({ c: sum!.c, n: sum!.n });
  });

  it("large totals and an empty day are plain numbers; a day with nobody practising is zero, not missing", async () => {
    const clock = start();
    const app = makeApp(clock);
    await db.prepare("INSERT OR REPLACE INTO site_stats(day, chars, lessons) VALUES ('total', 9007199254, 123456789)").run();
    const s = (await tower(app)).body.summary;
    expect(s).toMatchObject({ charsToday: 0, charsTotal: 9007199254, lessonsToday: 0 });
    // the bar above the world shows the same number (D235)
    expect((await raw(app, "GET", "/api/v1/world/state")).body.figures.typed).toBe(9007199254);
  });

  it("the read costs two primary-key rows once the site is chosen", async () => {
    const clock = start();
    const app = makeApp(clock);
    await tower(app);
    const { MeteredD1 } = await import("./d1meter.js");
    const meter = new MeteredD1(env.DB);
    const vars = { DB: meter.binding } as unknown as Record<string, string>;
    meter.reset();
    const r = await raw(app, "GET", "/api/v1/world/tower", { vars });
    expect(r.status).toBe(200);
    const cost = meter.reset();
    console.log("D1 tower", JSON.stringify(cost));
    expect(cost.read).toBeLessThan(10);
    expect(cost.written).toBe(0);
  });
});
