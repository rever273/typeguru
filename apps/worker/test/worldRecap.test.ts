import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { RECAP } from "@typeguru/core";
import { raw, signInByEmail, type Jar } from "./authHelpers.js";
import { MeteredD1 } from "./d1meter.js";
import { makeApp, resetDb, type App, type Clock } from "./helpers.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });

beforeEach(async () => {
  await resetDb();
  await db.batch([db.prepare("DELETE FROM world_blocks"), db.prepare("DELETE FROM world_chunks"), db.prepare("DELETE FROM world_homes"), db.prepare("UPDATE world_meta SET land = 0, blocks = 0 WHERE id = 1")]);
});

interface Player {
  jar: Jar;
  id: string;
}
async function player(app: App, clock: Clock, email: string): Promise<Player> {
  const jar = await signInByEmail(app, clock, email);
  const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
  await db.batch([
    db.prepare("INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (?1, 100000, 100000, 'x')").bind(id),
    db.prepare("INSERT OR IGNORE INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id),
  ]);
  return { jar, id };
}
let ms = 1_000_000;
/** ground blocks along a row, as hand builds of `who` (operator rule, so no adjacency or price rules are in the way) */
const land = (who: string | null, x0: number, x1: number, z: number, community = 0) =>
  db.prepare(
    `WITH RECURSIVE xs(x) AS (SELECT ?2 UNION ALL SELECT x + 1 FROM xs WHERE x < ?3)
     INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms, rule, community, slot)
     SELECT ?1, 'r' || x || '-' || ?4 || '-' || ?6, 'build', x, 0, ?4, x >> 4, ?4 >> 4, 'grass', 0, 1, 'x', ?5 + (x - ?2) * 1000, CASE WHEN ?6 = 1 THEN NULL ELSE 'admin' END, ?6, 0 FROM xs`,
  ).bind(who, x0, x1, z, (ms += 10_000_000), community).run();
const recap = (app: App, p: Player | null, since: number) => raw(app, "GET", `/api/v1/world/recap?since=${since}`, { jar: p?.jar });
const revision = async () => (await db.prepare("SELECT revision FROM world_meta WHERE id = 1").first<{ revision: number }>())!.revision;

describe("TG_013 stage 8: while you were away", () => {
  it("an empty world and an up-to-date viewer get no stops", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    expect((await recap(app, a, 0)).body).toEqual({ revision: 0, stops: [], sampled: false });
    await land(a.id, 0, 9, 0);
    const now = await revision();
    expect((await recap(app, a, now)).body).toEqual({ revision: now, stops: [], sampled: false });
    expect((await recap(app, a, -1)).status).toBe(400);
    expect((await recap(app, a, 1.5)).status).toBe(400);
    expect((await recap(app, a, "x" as unknown as number)).status).toBe(400);
  });

  it("shows other people's surviving builds only: not the viewer's own, not monument work, not removed blocks", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    await land(a.id, 0, 9, 0);
    const since = await revision();
    await land(a.id, 0, 9, 1);
    await land(b.id, 0, 9, 2);
    await land(null, 200, 230, 200, 1);
    // b's block at x = 9 goes again
    const gone = (await db.prepare("SELECT id FROM world_blocks WHERE x = 9 AND z = 2").first<{ id: number }>())!.id;
    await db.prepare("DELETE FROM world_blocks WHERE id = ?1").bind(gone).run();
    const r = (await recap(app, a, since)).body;
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).toMatchObject({ land: 9, builds: 0, box: [0, 2, 8, 2], home: false });
    // positions and counts only: never an owner
    expect(Object.keys(r.stops[0]!).sort()).toEqual(["box", "builds", "cells", "home", "land", "x", "z"]);
    expect(JSON.stringify(r)).not.toContain(b.id);
    // the other way round b sees a's row, and a guest sees both
    expect((await recap(app, b, since)).body.stops[0]).toMatchObject({ land: 10, box: [0, 1, 9, 1] });
    expect((await recap(app, null, since)).body.stops[0]).toMatchObject({ land: 19 });
    expect(JSON.stringify(r)).not.toContain(b.id);
  });

  it("a long absence reads only the newest builds and says so; the read is bounded", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    for (let z = 0; z * 1000 <= RECAP.scan; z++) await land(b.id, 2000, 2999, 2000 + z * 2);
    // monument work after them must not cost anything to the read
    await land(null, 4000, 4999, 4000, 1);
    const meter = new MeteredD1(env.DB);
    meter.reset();
    const r = await raw(app, "GET", "/api/v1/world/recap?since=0", { jar: a.jar, vars: { DB: meter.binding } as unknown as Record<string, string> });
    const cost = meter.reset();
    console.log("D1 recap", JSON.stringify(cost));
    expect(r.body.sampled).toBe(true);
    expect(r.body.stops.length).toBeGreaterThan(0);
    expect(r.body.stops.length).toBeLessThanOrEqual(RECAP.stops);
    for (const s of r.body.stops) expect(s.cells.length).toBeLessThanOrEqual(RECAP.cellsPerStop);
    expect(cost.read).toBeLessThan(RECAP.scan * 3);
    expect(cost.written).toBeLessThanOrEqual(1);
  });

  it("puts the viewer's home area first", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await player(app, clock, "a@example.test");
    const b = await player(app, clock, "b@example.test");
    await db.prepare(
      `INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z, core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms)
       VALUES ('0123456789abcdef01234567', ?1, 'r', 1, '{}', 500, 500, 500, 510, 500, 510, 501, 509, 501, 509, 31, 31, 31, 31, 'building', 1, 1, 1, 9e15)`,
    ).bind(a.id).run();
    await land(b.id, 2000, 2099, 2000);
    await land(b.id, 505, 509, 512);
    const stops = (await recap(app, a, 0)).body.stops;
    expect(stops[0]).toMatchObject({ home: true, land: 5 });
    expect(stops[1]).toMatchObject({ home: false, land: 100 });
  });
});
