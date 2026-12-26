import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { blockType, isFlat, isTopless, lessonText, sharedRule, type SharedBuilding, restsOnFloor, WORLD } from "@typeguru/core";
import { COMMUNITY, KEPT_BUILDS, MONUMENTS, WONDER_PARTS, wonderParts, monumentCells, monumentFootprint, monumentOpening, monumentPrice, monumentStructure, monumentTypeAt } from "@typeguru/core/community";
import { checkSignText } from "@typeguru/core/bad-words";
import { guestOwnerId } from "../src/guest.js";
import { communityForgetStatements, runCommunity, sharedWorld } from "../src/community.js";
import { Store } from "../src/store.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, resetDb, typed, type App, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const orderSql = (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS.find((m) => m.name === "0050_community_order.sql")!.queries.join("\n");
const db = env.DB;
const store = () => new Store(env.DB, env);
const queueSql = (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS.find((m) => m.name === "0062_community_queue.sql")!.queries.join("\n");
const migrationSql = (env as unknown as { TEST_MIGRATIONS: Array<{ name: string; queries: string[] }> }).TEST_MIGRATIONS.find((m) => m.name === "0034_community_builds.sql")!.queries.join("\n");
const babelOnly = (slug: string) => slug === "babel";
const builds = (slug: string) => db.prepare("SELECT * FROM community_builds WHERE slug = ?1").bind(slug).first<Record<string, any>>();

async function lesson(app: App, clock: Clock, jar: Jar): Promise<number> {
  const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
  const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 150) });
  expect(done.status).toBe(200);
  clock.ms += 60_000;
  return lessonText(plan.tokens).length;
}

beforeEach(async () => {
  await resetDb();
  await db.prepare("UPDATE world_meta SET activation_at = '2026-12-01T00:00:00.000Z' WHERE id = 1").run();
});

it("migration 0061 reserved exactly the columns of the buildings kept by hand", async () => {
  for (const [slug, list] of Object.entries(KEPT_BUILDS)) {
    const rows = (await db.prepare("SELECT x, z FROM community_reserved WHERE slug = ?1").bind(slug).all<{ x: number; z: number }>()).results;
    expect(new Set(rows.map((r) => `${r.x},${r.z}`)), slug).toEqual(new Set(list.flatMap(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, i) => `${x0 + i},${z}`))));
  }
});

it("D263: a wonder this build does not know waits as it is: nothing is placed and it is not taken for finished", async () => {
  await db.prepare("UPDATE community_builds SET reserved_at = 'x', started_at = 'x', finished_at = 'x'").run();
  await db.prepare("INSERT INTO community_builds(slug, ord, x0, z0, x1, z1, total, price, placed, reserved_at, started_at) VALUES ('unknown', 99, 900, 900, 910, 910, 50, 1, 7, 'x', 'x')").run();
  await db.prepare("UPDATE world_meta SET community = 'unknown' WHERE id = 1").run();
  const before = await builds("unknown");
  expect(await runCommunity(store(), new Date(start().ms))).toEqual({ placed: 0, lessons: 0 });
  expect(await builds("unknown")).toEqual(before);
});

// D263: the wonders are in the private folder; a checkout without it has none to ask about
describe.skipIf(MONUMENTS.length === 0)("shared monuments (D168)", () => {
  it("the zones of the migration are the zones of the core, and every monument's cells lie in its zone, bottom-up, once each", async () => {
    const sql = migrationSql;
    for (const m of MONUMENTS.filter((m) => m.ord < 6)) expect(sql).toMatch(new RegExp(`\\('${m.slug}', \\d+, ${m.zone.x0}, ${m.zone.z0}, ${m.zone.x1}, ${m.zone.z1}\\)`));
    // D215: the sixth goes in only over untouched sea, so its row is a SELECT under conditions
    const sixth = MONUMENTS.find((m) => m.ord === 6)!;
    expect(queueSql).toContain(`SELECT '${sixth.slug}', 6, ${sixth.zone.x0}, ${sixth.zone.z0}, ${sixth.zone.x1}, ${sixth.zone.z1} WHERE NOT EXISTS`);
    // the order is the one of the later migration 0050 (community_builds.ord decides what is built next)
    const order = orderSql;
    // D215: the sixth joined with its place in the campaign
    for (const m of MONUMENTS.filter((m) => m.ord < 6)) expect(order).toContain(`WHEN '${m.slug}' THEN ${m.ord}`);
    // D262: from the seventh on they stand on the places of 0071 and go by the places' neutral names
    const rows = (await db.prepare("SELECT slug, ord, x0, z0, x1, z1 FROM community_builds ORDER BY ord").all()).results;
    expect(rows.slice(0, MONUMENTS.length)).toEqual(MONUMENTS.map((m) => ({ slug: m.slug, ord: m.ord, ...m.zone })));
    expect(MONUMENTS.slice(6).map((m) => m.slug)).toEqual(MONUMENTS.slice(6).map((m) => `site_${m.ord}`));
    for (const m of MONUMENTS.filter((m) => monumentCells(m.slug).length > 0)) {
    const cells = monumentCells(m.slug);
    expect(cells.length, m.slug).toBeGreaterThan(5_000);
    const seen = new Set<string>();
    let y = 0;
    for (const c of cells) {
      // D261: the name board comes after the top of the building
      if (c.type !== "name_board") expect(c.y).toBeGreaterThanOrEqual(y);
      // inside the world the rules allow (the run's batch would abort for good on a cell the table refuses)
      expect(c.y, m.slug).toBeLessThanOrEqual(WORLD.maxY);
      expect(Math.max(Math.abs(c.x), Math.abs(c.z)), m.slug).toBeLessThanOrEqual(WORLD.maxXZ);
      y = c.y;
      const key = `${c.x},${c.y},${c.z}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(blockType(c.type), c.type).toBeTruthy();
    }
    // D261: the last block is the name board: outside under the open sky, on land the drawing has, so nothing more is closed for it
    const boards = cells.filter((c) => c.type === "name_board");
    if (m.board) {
      const { name, ...at } = m.board;
      const board = cells.at(-1)!;
      expect(boards, m.slug).toEqual([{ ...at, type: "name_board", rot: 0 }]);
      expect(board, m.slug).toBe(boards[0]);
      expect(cells.filter((c) => c.x === board.x && c.z === board.z).map((c) => c.y), m.slug).toEqual(Array.from({ length: board.y + 1 }, (_, i) => i));
      expect(checkSignText(name), m.slug).toMatchObject({ ok: true, text: name });
    } else expect([m.slug, boards.length]).toEqual(["babel", 0]);
    // nothing stands on a piece that takes nothing on top, and only street furniture rests on a thin floor (the rest would hang above it)
    const typeAt = new Map(cells.map((c) => [`${c.x},${c.y},${c.z}`, c.type]));
    for (const c of cells) {
      const under = typeAt.get(`${c.x},${c.y - 1},${c.z}`);
      if (!under) continue;
      expect(isTopless(under), `${m.slug} ${c.type} on ${under} at ${c.x},${c.y},${c.z}`).toBe(false);
      if (isFlat(under)) expect(restsOnFloor(c.type, under), `${m.slug} ${c.type} on ${under} at ${c.x},${c.y},${c.z}`).toBe(true);
    }
    // nothing floats: every block is joined to the ground level through its neighbours
    const joined = new Set(cells.filter((c) => c.y === 0).map((c) => `${c.x},0,${c.z}`));
    const queue = [...joined];
    while (queue.length > 0) {
      const [x, y, z] = queue.pop()!.split(",").map(Number) as [number, number, number];
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const k = `${x + dx!},${y + dy!},${z + dz!}`;
        if (seen.has(k) && !joined.has(k)) {
          joined.add(k);
          queue.push(k);
        }
      }
    }
    expect(cells.filter((c) => !joined.has(`${c.x},${c.y},${c.z}`)).slice(0, 3), m.slug).toEqual([]);
    }
    // the parts served to the world and asked by the rule are the designs' own: the generated copy is current
    expect(WONDER_PARTS, "run npm run community:land").toEqual(wonderParts());
    for (const m of MONUMENTS) expect(WONDER_PARTS[m.slug]!.island.reduce((sum, [, x0, x1]) => sum + x1 - x0 + 1, 0), m.slug).toBe(monumentFootprint(m.slug).length);
    // the buildings kept by hand meet no monument
    const kept = Object.values(KEPT_BUILDS).flat();
    const monumentCols = new Set(MONUMENTS.filter((m) => m.ready).flatMap((m) => monumentFootprint(m.slug).map(([x, z]) => `${x},${z}`)));
    expect(kept.filter(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i).some((x) => monumentCols.has(`${x},${z}`)))).toEqual([]);
    // generating every design takes a few seconds under a full parallel run
  }, 60_000);

  it("nothing is queued or built before a monument starts; then lessons queue, a run places their blocks in order, signed by accounts only", async () => {
    const clock = start();
    const app = makeApp(clock);
    const guest = new Jar();
    await lesson(app, clock, guest);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_queue").first<{ c: number }>())!.c).toBe(0);
    expect((await raw(app, "GET", "/api/v1/community/land", { jar: guest })).body.runs.length).toBeGreaterThan(100);
    // no approved design: the run starts nothing
    expect((await runCommunity(store(), new Date(clock.ms), () => false)).started).toBeUndefined();
    expect((await raw(app, "GET", "/api/v1/community", { jar: guest })).body).toEqual({ active: null });

    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).started).toBe("babel");
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_reserved WHERE slug = 'babel'").first<{ c: number }>())!.c).toBe(monumentFootprint("babel").length);
    const b = (await builds("babel"))!;
    expect(b.total).toBe(monumentCells("babel").length);
    const price = b.price as number;
    expect(price).toBeGreaterThan(1);

    const user = await signInByEmail(app, clock, "a@example.test");
    const userId = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("a@example.test").first<{ id: string }>())!.id;
    let userChars = 0;
    for (let i = 0; i < 3; i++) userChars += await lesson(app, clock, user);
    const guestChars = await lesson(app, clock, guest);
    const g = await guestOwnerId(guest.get("tg_guest")!);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_queue").first<{ c: number }>())!.c).toBe(4);
    const walletBefore = await db.prepare("SELECT * FROM world_wallet WHERE owner_id = ?1").bind(userId).first<Record<string, any>>();
    const buildersBefore = (await db.prepare("SELECT builders FROM world_meta WHERE id = 1").first<{ builders: number }>())!.builders;

    const run = await runCommunity(store(), new Date(clock.ms), babelOnly);
    const userBlocks = Math.floor(userChars / price);
    const guestBlocks = Math.floor(guestChars / price);
    expect(run).toMatchObject({ lessons: 4, placed: userBlocks + guestBlocks });
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_queue").first<{ c: number }>())!.c).toBe(0);
    // the first cells of the list, in order, with their authors; the guest's have none
    const cells = monumentCells("babel");
    const placed = (await db.prepare("SELECT x, y, z, type, creator_id FROM world_blocks ORDER BY id DESC LIMIT ?1").bind(userBlocks + guestBlocks).all<Record<string, any>>()).results.reverse();
    placed.forEach((p, i) => expect(p).toMatchObject({ x: cells[i]!.x, y: cells[i]!.y, z: cells[i]!.z, type: cells[i]!.type, creator_id: i < userBlocks ? userId : null }));
    const shares = await db.prepare("SELECT * FROM community_shares WHERE owner_id = ?1").bind(userId).first<Record<string, any>>();
    expect(shares).toMatchObject({ slug: "babel", chars: userChars, blocks: userBlocks, carry: userChars % price });
    // the newest of the person's blocks is remembered, for "Look"
    const last = cells[userBlocks - 1]!;
    expect(shares).toMatchObject({ last_x: last.x, last_y: last.y, last_z: last.z });
    expect(await db.prepare("SELECT * FROM community_shares WHERE owner_id = ?1").bind(g).first<Record<string, any>>()).toMatchObject({ blocks: guestBlocks });
    // no points move and nobody's builder figures change
    expect(await db.prepare("SELECT * FROM world_wallet WHERE owner_id = ?1").bind(userId).first<Record<string, any>>()).toEqual(walletBefore);
    // the Builders figure counts only hand building: neither the account nor the guest joins it, and no wallet row appears for the guest
    expect((await db.prepare("SELECT builders FROM world_meta WHERE id = 1").first<{ builders: number }>())!.builders).toBe(buildersBefore);
    expect(await db.prepare("SELECT 1 FROM world_wallet WHERE owner_id = ?1 AND acted = 1").bind(g).first()).toBeNull();
    expect((await builds("babel"))!.placed).toBe(userBlocks + guestBlocks);

    const status = (await raw(app, "GET", "/api/v1/community", { jar: user })).body.active;
    expect(status).toMatchObject({ slug: "babel", ord: 1, count: MONUMENTS.length, placed: userBlocks + guestBlocks, total: b.total, mine: userBlocks, last: [last.x, last.y, last.z] });
    expect(status.charsToNext).toBe(price - (userChars % price));
    // the strip's block and the offer of a first bench: the next cell's type, the price, the points of somebody who has built nothing by hand
    expect(status).toMatchObject({ price, paid: userChars % price, next: cells.slice(userBlocks + guestBlocks, userBlocks + guestBlocks + 6).map((cell) => ({ type: cell.type, color: blockType(cell.type)!.color })), unspent: walletBefore!.balance });
    await db.prepare("UPDATE world_wallet SET built = 1 WHERE owner_id = ?1").bind(userId).run();
    expect((await raw(app, "GET", "/api/v1/community", { jar: user })).body.active.unspent).toBeNull();
    expect((await raw(app, "GET", "/api/v1/community")).body.active).toMatchObject({ ord: 1, mine: 0, last: null, charsToNext: price });
    const info = (await raw(app, "GET", `/api/v1/world/block/${(await db.prepare("SELECT id FROM world_blocks WHERE creator_id = ?1 LIMIT 1").bind(userId).first<{ id: number }>())!.id}`)).body;
    expect(info.community).toBe(true);
    // the community build's blocks are never shown as somebody building by hand
    expect((await raw(app, "GET", "/api/v1/world/changes?since=0")).body.who).toBeUndefined();
    // an empty queue costs one read and places nothing
    expect(await runCommunity(store(), new Date(clock.ms), babelOnly)).toEqual({ placed: 0, lessons: 0 });
  });

  it("a release that redraws the part not built yet moves the total (and so the price); one that leaves no cell to place finishes it", async () => {
    const clock = start();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).started).toBe("babel");
    const total = monumentCells("babel").length;
    await db.prepare("UPDATE community_builds SET total = ?1 WHERE slug = 'babel'").bind(total + 1000).run();
    expect(await runCommunity(store(), new Date(clock.ms), babelOnly)).toEqual({ placed: 0, lessons: 0 });
    expect((await builds("babel"))!.total).toBe(total);
    await db.prepare("UPDATE community_builds SET total = ?1, placed = ?2 WHERE slug = 'babel'").bind(total + 5, total).run();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).finished).toBe("babel");
    expect((await builds("babel"))!).toMatchObject({ total, placed: total });
    expect((await builds("babel"))!.finished_at).not.toBeNull();
    expect((await db.prepare("SELECT community FROM world_meta WHERE id = 1").first<{ community: string | null }>())!.community).toBeNull();
  });

  it("D188: a finished monument keeps only its structure's columns; the land around it opens for building and removing", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "boss2@example.test");
    const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("boss2@example.test").first<{ id: string }>())!.id;
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).started).toBe("babel");
    const kept = monumentStructure("babel");
    const opening = monumentOpening("babel");
    expect(kept.length).toBeGreaterThan(100);
    expect(opening.length).toBeGreaterThan(100);
    expect(kept.length + opening.length).toBe(monumentFootprint("babel").length);
    // D205: a palm or flowers standing alone on the land opens with it; the structure's columns stay
    const keptSet = new Set(kept.map(([x, z]) => `${x},${z}`));
    const plants = monumentCells("babel").filter((c) => c.y >= 1 && ["palm_tree", "flowers_yellow"].includes(c.type));
    expect(plants.some((c) => !keptSet.has(`${c.x},${c.z}`))).toBe(true);
    expect(monumentCells("babel").filter((c) => c.y >= 1 && c.type.startsWith("stone")).every((c) => keptSet.has(`${c.x},${c.z}`))).toBe(true);
    const reserved = () => db.prepare("SELECT COUNT(*) AS c FROM community_reserved WHERE slug = 'babel'").first<{ c: number }>().then((r) => r!.c);
    expect(await reserved()).toBe(monumentFootprint("babel").length);
    // (admin mode starts land anywhere, and since D228 it also passes the lock: the lock is asked without it)
    const build = (n: number, [x, z]: [number, number], admin = false) => raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: `req-open-${n}`, x, y: 0, z, type: "grass", rot: 0, price: 10, ...(admin ? { admin } : {}) } });
    expect((await build(1, opening[0]!)).body.error?.code).toBe("ZONE_RESERVED");
    // D215: the waiting community islands are outlined too; they have their own tests
    await db.prepare("UPDATE community_ideas SET status = 'done' WHERE status = 'waiting'").run();
    const outline = (await raw(app, "GET", "/api/v1/community/land")).body.runs;
    // D259: a place whose wonder this checkout does not have is outlined whole
    const places = (await db.prepare("SELECT slug, x0, z0, x1, z1 FROM community_builds").all<{ slug: string; x0: number; z0: number; x1: number; z1: number }>()).results.filter((p) => !MONUMENTS.some((m) => m.slug === p.slug));
    const whole = places.flatMap((p) => Array.from({ length: p.z1 - p.z0 + 1 }, (_, i): [number, number, number] => [p.z0 + i, p.x0, p.x1]));
    expect(outline).toEqual([...MONUMENTS.flatMap((m) => WONDER_PARTS[m.slug]!.island), ...Object.values(KEPT_BUILDS).flat(), ...whole].sort((p, q) => p[0] - q[0] || p[1] - q[1]));
    // a monument the migration left out (somebody had built there) keeps no land
    const last = await db.prepare("SELECT * FROM community_builds WHERE slug = 'sagrada_familia'").first<Record<string, unknown>>();
    await db.prepare("DELETE FROM community_builds WHERE slug = 'sagrada_familia'").run();
    expect((await raw(app, "GET", "/api/v1/community/land")).body.runs.length).toBeLessThan(outline.length);
    await db.prepare(`INSERT INTO community_builds(${Object.keys(last!).join(", ")}) VALUES (${Object.keys(last!).map(() => "?").join(", ")})`).bind(...Object.values(last!)).run();

    // the last block is placed: the columns of the structure stay, the others open
    const total = monumentCells("babel").length;
    await db.prepare("UPDATE community_builds SET placed = ?1, total = ?2 WHERE slug = 'babel'").bind(total, total + 5).run();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).finished).toBe("babel");
    expect(await reserved()).toBe(kept.length);
    expect((await build(2, kept[0]!)).body.error?.code).toBe("ZONE_RESERVED");
    expect((await build(3, opening[0]!, true)).status).toBe(201);
    const width = (runs: number[][]) => runs.reduce((sum, [, x0, x1]) => sum + x1! - x0! + 1, 0);
    // the outline served to the world follows: only the structure's columns are drawn for it now
    const after = (await raw(app, "GET", "/api/v1/community/land")).body.runs;
    expect(width(after)).toBe(width(outline) - opening.length);
    // D237: the row round its walls stays closed though the land there is open for the trigger; an administrator is not asked
    const inland = new Set(opening.map(String));
    const [rx, rz] = WONDER_PARTS.babel!.ring.flatMap(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, i): [number, number] => [x0 + i, z])).find((c) => inland.has(String(c)))!;
    expect((await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-ring-1", x: rx, y: 1, z: rz, type: "red_brick", rot: 0, price: 15 } })).body.error?.code).toBe("ZONE_RESERVED");
  });

  it("a repeated completion queues once; a guest's queue and share move to the account on sign-in; deleting the account removes them", async () => {
    const clock = start();
    const app = makeApp(clock);
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).started).toBe("babel");
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const body = typed(clock, plan, 150);
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body })).status).toBe(200);
    expect((await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body })).status).toBe(200);
    clock.ms += 60_000;
    const queued = () => db.prepare("SELECT owner_id, COUNT(*) AS c FROM community_queue GROUP BY owner_id").all<{ owner_id: string; c: number }>().then((r) => r.results);
    const g = await guestOwnerId(jar.get("tg_guest")!);
    expect(await queued()).toEqual([{ owner_id: g, c: 1 }]);
    await runCommunity(store(), new Date(clock.ms), babelOnly);
    const share = await db.prepare("SELECT * FROM community_shares WHERE owner_id = ?1").bind(g).first<Record<string, any>>();
    expect(share!.blocks).toBeGreaterThan(0);
    await lesson(app, clock, jar);

    await signInByEmail(app, clock, "ada@example.test", jar);
    const u = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("ada@example.test").first<{ id: string }>())!.id;
    for (let i = 0; i < 4; i++) await raw(app, "GET", "/api/v1/me", { jar });
    expect(await queued()).toEqual([{ owner_id: u, c: 1 }]);
    expect(await db.prepare("SELECT 1 FROM community_shares WHERE owner_id = ?1").bind(g).first()).toBeNull();
    expect(await db.prepare("SELECT chars, blocks, carry, last_x, last_y, last_z FROM community_shares WHERE owner_id = ?1").bind(u).first()).toEqual({
      chars: share!.chars, blocks: share!.blocks, carry: share!.carry, last_x: share!.last_x, last_y: share!.last_y, last_z: share!.last_z,
    });

    const r = await raw(app, "POST", "/api/v1/account/delete", { jar, body: { confirm: "DELETE" } });
    expect(r.body).toEqual({ done: true });
    expect(await queued()).toEqual([]);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_shares").first<{ c: number }>())!.c).toBe(0);
    // the placed blocks stay, signed by nobody now
    expect((await db.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE creator_id = ?1").bind(u).first<{ c: number }>())!.c).toBe(0);
  });

  it("nobody but an administrator in admin mode builds inside a zone (D228)", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "boss@example.test");
    const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("boss@example.test").first<{ id: string }>())!.id;
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    const m = MONUMENTS[0]!;
    const r = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-1", x: m.zone.x0, y: 0, z: m.zone.z0, type: "grass", rot: 0, price: 10 } });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("ZONE_RESERVED");
    const repair = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-1a", x: m.zone.x0 + 1, y: 0, z: m.zone.z0, type: "grass", rot: 0, price: 10, admin: true } });
    expect(repair.status).toBe(201);
    // the page asks the same rule with what the land route tells it
    const page = async (x: number, z: number) => sharedRule((await raw(app, "GET", "/api/v1/community/land")).body.wonders as SharedBuilding[], { kind: "build", x, y: 0, z, type: "grass" });
    expect(await page(m.zone.x0, m.zone.z0)).toEqual({ code: "ZONE_RESERVED" });
    expect((await sharedWorld(store())).buildings.filter((k) => !k.done).length).toBeGreaterThan(MONUMENTS.length);
    // just outside the zone an administrator still starts an island
    const outside = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-2", x: m.zone.x0 - 1, y: 0, z: m.zone.z0, type: "grass", rot: 0, price: 10, admin: true } });
    expect(outside.status).toBe(201);

    // once the design is approved only its own columns stay reserved: the rest of the rectangle opens, its land does not
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).reserved).toEqual(["babel"]);
    const corner = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-3", x: m.zone.x0, y: 0, z: m.zone.z0, type: "grass", rot: 0, price: 10, admin: true } });
    expect(corner.status).toBe(201);
    expect(await page(m.zone.x0, m.zone.z0)).toBeNull();
    const land = monumentCells("babel")[0]!;
    expect(await page(land.x, land.z)).toEqual({ code: "ZONE_RESERVED" });
    const onLand = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-4", x: land.x, y: 0, z: land.z, type: "grass", rot: 0, price: 10 } });
    expect(onLand.status).toBe(403);
    expect(onLand.body.error.code).toBe("ZONE_RESERVED");
    expect((await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-zone-5", x: land.x, y: 0, z: land.z, type: "grass", rot: 0, price: 10, admin: true } })).status).toBe(201);
  });

  it("the monument's blocks do not count in the typist's rate limit, and an account deletion stops a run that read before it", async () => {
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "boss@example.test");
    const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("boss@example.test").first<{ id: string }>())!.id;
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(id).run();
    await runCommunity(store(), new Date(clock.ms), babelOnly);
    const price = (await builds("babel"))!.price as number;
    await db.prepare("INSERT INTO community_queue(owner_id, chars, created_at) VALUES (?1, ?2, ?3)").bind(id, price * 12, new Date(clock.ms).toISOString()).run();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).placed).toBe(12);
    const m = MONUMENTS[0]!;
    const r = await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: "req-rate-1", x: m.zone.x0 - 1, y: 0, z: m.zone.z0, type: "grass", rot: 0, price: 10, admin: true } });
    expect(r.status).toBe(201);

    const run = (await builds("babel"))!.run as number;
    await db.batch(communityForgetStatements(store(), id));
    expect((await builds("babel"))!.run).toBe(run + 1);
    // a run that read the old counter cannot commit any more
    await expect(db.prepare("UPDATE community_builds SET run = ?2 WHERE slug = ?1").bind("babel", run + 1).run()).rejects.toThrow();
  });

  it("a slower pace in the core applies to the monument being built from its next run; blocks placed before keep their price", async () => {
    const clock = start();
    await signInByEmail(makeApp(clock), clock, "pace@example.test");
    const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("pace@example.test").first<{ id: string }>())!.id;
    await runCommunity(store(), new Date(clock.ms), babelOnly);
    const b = (await builds("babel"))!;
    const price = b.price as number;
    expect(price).toBe(monumentPrice(MONUMENTS[0]!, b.total as number));
    // the pace is slower than the first one (a block costs 1/0.12 as much)
    expect(COMMUNITY.slower).toBe(0.12);
    const before = Math.round((COMMUNITY.dailyChars * COMMUNITY.baseDays) / (MONUMENTS[0]!.priceCells ?? (b.total as number)));
    expect(Math.abs(price - (COMMUNITY.dailyChars * COMMUNITY.baseDays) / (MONUMENTS[0]!.priceCells ?? (b.total as number)) / 0.12)).toBeLessThanOrEqual(1);
    // a monument started at the earlier price: its blocks so far stay, the next run charges the current one and stores it
    await db.prepare("UPDATE community_builds SET price = ?2 WHERE slug = ?1").bind("babel", before).run();
    await db.prepare("INSERT INTO community_queue(owner_id, chars, created_at) VALUES (?1, ?2, ?3)").bind(id, before * 5, new Date(clock.ms).toISOString()).run();
    expect((await runCommunity(store(), new Date(clock.ms), babelOnly)).placed).toBe(Math.floor((before * 5) / price));
    expect((await builds("babel"))!.price).toBe(price);
    expect(await db.prepare("SELECT carry FROM community_shares WHERE owner_id = ?1").bind(id).first<{ carry: number }>()).toEqual({ carry: (before * 5) % price });
  });

  // D260: not every wonder has such water
  const wet = MONUMENTS.find((m) => m.water && monumentFootprint(m.slug).length > new Set(monumentCells(m.slug).map((c) => `${c.x},${c.z}`)).size);
  it.skipIf(!wet)("D260: the water inside a wonder is closed with its land and stays closed when it stands; its walls are told only then", { timeout: 60_000 }, async () => {
    const { slug, ord } = wet!;
    const clock = start();
    const app = makeApp(clock);
    const jar = await signInByEmail(app, clock, "canal@example.test");
    expect((await runCommunity(store(), new Date(clock.ms), (s) => s === slug)).reserved).toEqual([slug]);
    const cells = monumentCells(slug);
    const own = new Set(cells.map((c) => `${c.x},${c.z}`));
    const land = new Set(cells.filter((c) => c.y === 0).map((c) => `${c.x},${c.z}`));
    // a cell of water beside land
    const [x, z] = monumentFootprint(slug).find(([x, z]) => !own.has(`${x},${z}`) && land.has(`${x + 1},${z}`))!;
    const fill = async (n: number) => (await raw(app, "POST", "/api/v1/world/build", { jar, body: { requestId: `req-canal-${n}`, x, y: 0, z, type: "grass", rot: 0, price: 10 } })).body.error?.code;
    const locked = async () => !!(await db.prepare("SELECT 1 AS yes FROM community_reserved WHERE x = ?1 AND z = ?2 AND slug = ?3").bind(x, z, slug).first());
    const told = async () => (await raw(app, "GET", "/api/v1/community/land")).body.wonders.find((w: SharedBuilding) => w.id === slug) as SharedBuilding;
    expect([await fill(1), await locked()]).toEqual(["ZONE_RESERVED", true]);
    const parts = WONDER_PARTS[slug]!;
    const before = await told();
    expect([before.island, before.walls]).toEqual([parts.island, []]);
    // what the page is told closes the same cells as the Worker's own rule
    const at = (b: SharedBuilding, x: number, z: number) => sharedRule([b], { kind: "build", x, y: 1, z, type: "stone" })?.code;
    for (const [z, x0, x1] of [...parts.island, ...parts.ring]) for (let x = x0 - 1; x <= x1 + 1; x++) if (at(before, x, z) !== at({ id: slug, done: false, ...parts }, x, z)) expect.fail(`${x},${z}`);
    // the last block is placed: the shore opens, the water does not
    await db.prepare("UPDATE community_builds SET started_at = 'x', finished_at = 'x' WHERE ord < ?1").bind(ord).run();
    await db.prepare("UPDATE community_builds SET started_at = 'x', placed = ?1, total = ?1 + 5, price = 1 WHERE slug = ?2").bind(cells.length, slug).run();
    expect((await runCommunity(store(), new Date(clock.ms), () => false)).finished).toBe(slug);
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_reserved WHERE slug = ?1").bind(slug).first<{ c: number }>())!.c).toBe(monumentStructure(slug).length);
    expect([await fill(2), await locked()]).toEqual(["ZONE_RESERVED", true]);
    expect((await told()).walls).toEqual(parts.walls);
  });

  it("the type of the next block is read without unpacking the list", () => {
    for (const m of MONUMENTS) {
      const cells = monumentCells(m.slug);
      for (const i of [0, 1, 2, 3, 1000, cells.length - 2, cells.length - 1]) expect(monumentTypeAt(m.slug, i)).toBe(cells[i]!.type);
      expect(monumentTypeAt(m.slug, cells.length)).toBeUndefined();
    }
  });

  it("when every wonder stands there is no community build: the practice page shows neither the strip nor its corner button", async () => {
    const clock = start();
    const app = makeApp(clock);
    const user = await signInByEmail(app, clock, "last@example.test");
    // every design is reserved, the last one is being built and wants one more block
    await runCommunity(store(), new Date(clock.ms));
    const last = MONUMENTS.at(-1)!;
    const total = monumentCells(last.slug).length;
    const iso = new Date(clock.ms).toISOString();
    await db.prepare("UPDATE community_builds SET started_at = ?1, finished_at = ?1 WHERE ord < ?2").bind(iso, last.ord).run();
    await db.prepare("UPDATE community_builds SET started_at = ?1, total = ?3, placed = ?3 - 1, price = 1 WHERE slug = ?2").bind(iso, last.slug, total).run();
    await db.prepare("UPDATE world_meta SET community = ?1 WHERE id = 1").bind(last.slug).run();
    expect((await raw(app, "GET", "/api/v1/community", { jar: user })).body.active).toMatchObject({ slug: last.slug, placed: total - 1 });
    const price = monumentPrice(last, total);
    for (let chars = 0; chars < price; ) chars += await lesson(app, clock, user);
    expect((await runCommunity(store(), new Date(clock.ms))).finished).toBe(last.slug);
    expect((await raw(app, "GET", "/api/v1/community", { jar: user })).body).toEqual({ active: null });
    // D261: the last block was the name board, with the official name on it, which nobody changes or erases, an administrator included
    const board = (await db.prepare("SELECT id, type FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3").bind(last.board!.x, last.board!.y, last.board!.z).first<{ id: number; type: string }>())!;
    expect(board.type).toBe("name_board");
    expect((await raw(app, "GET", `/api/v1/world/signs?ids=${board.id}`)).body).toEqual({ signs: [[board.id, last.board!.name]] });
    const userId = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind("last@example.test").first<{ id: string }>())!.id;
    await db.prepare("INSERT INTO user_roles(user_id, role) VALUES (?1, 'admin')").bind(userId).run();
    expect((await raw(app, "GET", `/api/v1/world/sign/${board.id}`, { jar: user })).body).toEqual({ id: board.id, text: last.board!.name, author: null, mine: false, canWrite: false, canErase: false, reason: "SIGN_TAKEN", shared: true });
    for (const text of ["mine now", ""]) expect((await raw(app, "POST", "/api/v1/world/sign", { jar: user, body: { id: board.id, text } })).status).toBe(403);
    await db.prepare("DELETE FROM world_sign_texts").run();
    expect((await raw(app, "POST", "/api/v1/world/sign", { jar: user, body: { id: board.id, text: "mine now" } })).status).toBe(403);
    // the next runs start nothing, and lessons no longer queue
    await lesson(app, clock, user);
    expect((await runCommunity(store(), new Date(clock.ms))).started).toBeUndefined();
    expect((await db.prepare("SELECT COUNT(*) AS c FROM community_queue").first<{ c: number }>())!.c).toBe(0);
    expect((await raw(app, "GET", "/api/v1/community", { jar: user })).body).toEqual({ active: null });
  });

  it("two runs that read the same state cannot both commit", async () => {
    const clock = start();
    await runCommunity(store(), new Date(clock.ms), babelOnly);
    const run = (await builds("babel"))!.run as number;
    await db.prepare("UPDATE community_builds SET run = ?2 WHERE slug = ?1").bind("babel", run + 1).run();
    await expect(db.prepare("UPDATE community_builds SET run = ?2 WHERE slug = ?1").bind("babel", run + 1).run()).rejects.toThrow();
  });
});
