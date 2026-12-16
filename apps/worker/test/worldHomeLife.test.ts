import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { makeApp, resetDb, type App, type Clock } from "./helpers.js";

const db = env.DB;
const start = (): Clock => ({ ms: Date.parse("2026-12-02T12:00:00Z") });
const KEY = "0123456789abcdef01234567";

beforeEach(async () => {
  await resetDb();
  await db.batch([db.prepare("DELETE FROM world_homes"), db.prepare("DELETE FROM world_presence")]);
});

interface Player {
  jar: Jar;
  id: string;
}
async function owner(app: App, clock: Clock, email = "a@example.test", opts: { hidden?: 0 | 1 | null; status?: string; lessonAgoMs?: number | null } = {}): Promise<Player> {
  const jar = await signInByEmail(app, clock, email);
  const id = (await db.prepare('SELECT id FROM "user" WHERE email = ?1').bind(email).first<{ id: string }>())!.id;
  const status = opts.status ?? "completed";
  await db.prepare(
    `INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z, core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms, completed_ms)
     VALUES (?1, ?2, 'r', 1, '{}', 20, 20, 18, 28, 18, 28, 19, 27, 19, 27, 1, 1, 1, 1, ?3, 1, 1, 1, ?4, ?5)`,
  ).bind(KEY, id, status, status === "completed" ? null : clock.ms + 1e9, status === "completed" ? clock.ms : null).run();
  const homeId = (await db.prepare("SELECT id FROM world_homes WHERE home_key = ?1").bind(KEY).first<{ id: number }>())!.id;
  await db.prepare("INSERT INTO world_home_chunks(home_id, cx, cz) VALUES (?1, 1, 1)").bind(homeId).run();
  if (opts.hidden !== null) await db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at) VALUES (?1, 'seedzzzz', 1, 'x', ?2, 'x')").bind(id, opts.hidden ?? 0).run();
  if (opts.lessonAgoMs !== null) {
    await db.prepare("INSERT INTO owner_state(owner_id, lang, state_version, rules_version, seq, last_ended_at, chars_total, state_json, rings_json, pairs_json, updated_at) VALUES (?1, 'en', 1, 'x', 0, ?2, 10, '{}', '{}', '{}', 'x')")
      .bind(id, new Date(clock.ms - (opts.lessonAgoMs ?? 300_000)).toISOString()).run();
  }
  return { jar, id };
}
const beat = (app: App, p: Player | null, viewer: string) => raw(app, "POST", "/api/v1/world/presence?crowd=1", { jar: p?.jar, body: { viewer } });
const plots = async (app: App) => (await raw(app, "GET", "/api/v1/world/homes?keys=1:1")).body.plots as Array<Record<string, unknown>>;
const V1 = "a".repeat(32);
const V2 = "b".repeat(32);

describe("TG_013 stage 9: people at their homes", () => {
  it("an open page of a visible owner shows as one person at the finished home, with how recently a lesson ended, and nothing private", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await owner(app, clock);
    expect((await beat(app, a, V1)).status).toBe(200);
    const [plot] = await plots(app);
    expect(plot).toMatchObject({ key: KEY, status: "completed", residents: 1, practisedAgo: 300 });
    const text = JSON.stringify(plot);
    expect(text).not.toContain(a.id);
    expect(Object.keys(plot!).sort()).toEqual(["key", "plot", "practisedAgo", "residents", "status"]);
    // the crowd response still carries the whole crowd and no home key
    const crowd = await beat(app, a, V1);
    expect(crowd.body.online).toBe(1);
    expect(JSON.stringify(crowd.body)).not.toContain(KEY);
  });

  it("two tabs of one account are two open pages of one person; a guest page and a stale heartbeat anchor nobody", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await owner(app, clock);
    await beat(app, a, V1);
    await beat(app, a, V2);
    expect((await plots(app))[0]!.residents).toBe(2);
    await db.prepare("DELETE FROM world_presence").run();
    await beat(app, null, V1);
    expect((await plots(app))[0]).not.toHaveProperty("residents");
    await beat(app, a, V2);
    clock.ms += 151_000;
    expect((await plots(app))[0]).not.toHaveProperty("residents");
  });

  it("a hidden or unknown board entry, a deleting owner and an unfinished home show neither a person nor practice", async () => {
    for (const opts of [{ hidden: 1 as const }, { hidden: null }, { status: "building" }]) {
      await resetDb();
      await db.batch([db.prepare("DELETE FROM world_homes"), db.prepare("DELETE FROM world_presence")]);
      const clock = start();
      const app = makeApp(clock);
      const a = await owner(app, clock, "a@example.test", opts);
      await beat(app, a, V1);
      const [plot] = await plots(app);
      expect(plot).not.toHaveProperty("residents");
      expect(plot).not.toHaveProperty("practisedAgo");
    }
    await resetDb();
    await db.batch([db.prepare("DELETE FROM world_homes"), db.prepare("DELETE FROM world_presence")]);
    const clock = start();
    const app = makeApp(clock);
    const a = await owner(app, clock);
    await beat(app, a, V1);
    await db.prepare("UPDATE owners SET deleting_at = 'x' WHERE id = ?1").bind(a.id).run();
    expect((await plots(app))[0]).not.toHaveProperty("practisedAgo");
    expect((await plots(app))[0]).not.toHaveProperty("residents");
  });

  it("the owner hiding their entry clears the person at the next heartbeat, and an old lesson shows no practice", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await owner(app, clock, "a@example.test", { lessonAgoMs: 16 * 60_000 });
    await beat(app, a, V1);
    expect((await plots(app))[0]).toMatchObject({ residents: 1 });
    expect((await plots(app))[0]).not.toHaveProperty("practisedAgo");
    await db.prepare("UPDATE leaderboard SET hidden = 1 WHERE user_id = ?1").bind(a.id).run();
    expect((await plots(app))[0]).not.toHaveProperty("residents");
    await beat(app, a, V1);
    expect((await db.prepare("SELECT home_key FROM world_presence WHERE viewer = ?1").bind(V1).first<{ home_key: string | null }>())!.home_key).toBeNull();
  });
});

describe("TG_013 stage 10: mailbox finishes", () => {
  it("a finished home shows its earned finish to everybody; plain and unfinished homes show none", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await owner(app, clock);
    expect((await plots(app))[0]).not.toHaveProperty("mailbox");
    await db.prepare("UPDATE world_homes SET mailbox_finish = 'gold' WHERE owner_id = ?1").bind(a.id).run();
    expect((await plots(app))[0]).toMatchObject({ mailbox: "gold" });
    // like the residents and the lesson signs, an owner hidden from the board shows no finish
    await db.prepare("UPDATE leaderboard SET hidden = 1 WHERE user_id = ?1").bind(a.id).run();
    expect((await plots(app))[0]).not.toHaveProperty("mailbox");
    await db.prepare("UPDATE leaderboard SET hidden = 0 WHERE user_id = ?1").bind(a.id).run();
    await db.prepare("UPDATE world_homes SET status = 'building', completed_ms = NULL, expires_ms = ?2 WHERE owner_id = ?1").bind(a.id, clock.ms + 1e9).run();
    expect((await plots(app))[0]).not.toHaveProperty("mailbox");
  });
});
