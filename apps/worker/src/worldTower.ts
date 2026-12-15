import type { Context, Hono } from "hono";
import type { WorldTower } from "@typeguru/contracts";
import { MONUMENTS } from "@typeguru/core/community";
import { WORLD, TOWER, chunkOf, pickTowerSite, towerFootprint, type TowerSite } from "@typeguru/core";
import { ApiError } from "./errors.js";
import { hit, LIMITS } from "./limits.js";
import type { Store } from "./store.js";
import type { AppEnv, Deps } from "./types.js";

/**
 * TG_013 stage 11: the typing tower (migrations 0039 and 0040). One public read gives its footprint and the site-wide practice figures; the
 * first read after a deployment chooses the site from the world as it is then (open sea far from every block, plot and monument zone) and
 * inserts it, revalidated by the database in the same transaction. Nothing is ever cleared or moved. The figures are two primary-key rows of
 * site_stats (one UTC day and the total): no scan of lesson history, shared by every viewer through a one-minute public cache.
 */
const n = (v: unknown): number => Number(v ?? 0);
const RETRY_NONE_MS = 3_600_000;

interface TowerRow {
  status: "active" | "none" | "off";
  x0: number | null;
  z0: number | null;
  x1: number | null;
  z1: number | null;
  checked_ms: number;
}

const siteOf = (r: TowerRow | null): WorldTower["site"] => (r && r.status === "active" && r.x0 !== null ? { x0: n(r.x0), z0: n(r.z0), x1: n(r.x1), z1: n(r.z1) } : null);

/** looks for a site in the world as it is now and tries to insert it; the trigger of world_tower is the authority */
async function activate(s: Store, nowMs: number): Promise<TowerRow | null> {
  const [chunks, homes, builds] = await s.batch([
    s.prepare("SELECT cx, cz, land FROM world_chunks WHERE blocks > 0 OR land > 0 LIMIT 20000"),
    s.prepare("SELECT min_x, max_x, min_z, max_z FROM world_homes LIMIT 20000"),
    s.prepare("SELECT x0, x1, z0, z1 FROM community_builds"),
  ]);
  const occupied = new Set(chunks!.results.map((r) => `${n(r.cx)},${n(r.cz)}`));
  // the anchor: the middle of the land (weighted), so the tower stands near everybody without touching anything
  let w = 0;
  let sx = 0;
  let sz = 0;
  for (const r of chunks!.results) {
    const land = Math.max(1, n(r.land));
    w += land;
    sx += (n(r.cx) * WORLD.chunk + WORLD.chunk / 2) * land;
    sz += (n(r.cz) * WORLD.chunk + WORLD.chunk / 2) * land;
  }
  const anchor: [number, number] = w ? [sx / w, sz / w] : [0, 0];
  const rects: TowerSite[] = [
    ...homes!.results.map((r) => ({ x0: n(r.min_x), x1: n(r.max_x), z0: n(r.min_z), z1: n(r.max_z) })),
    ...builds!.results.map((r) => ({ x0: n(r.x0), x1: n(r.x1), z0: n(r.z0), z1: n(r.z1) })),
    ...MONUMENTS.map((m) => ({ x0: m.zone.x0, x1: m.zone.x1, z0: m.zone.z0, z1: m.zone.z1 })),
  ];
  const bound = WORLD.maxXZ - 64;
  const blocked = (c: TowerSite): boolean => {
    if (Math.max(Math.abs(c.x0), Math.abs(c.x1), Math.abs(c.z0), Math.abs(c.z1)) > bound) return true;
    for (let cx = chunkOf(c.x0); cx <= chunkOf(c.x1); cx++) for (let cz = chunkOf(c.z0); cz <= chunkOf(c.z1); cz++) if (occupied.has(`${cx},${cz}`)) return true;
    return rects.some((r) => r.x0 <= c.x1 && r.x1 >= c.x0 && r.z0 <= c.z1 && r.z1 >= c.z0);
  };
  const site = pickTowerSite(anchor, blocked);
  if (site) {
    const f = towerFootprint(site.x0, site.z0);
    try {
      await s.batch([
        s.prepare("DELETE FROM world_tower WHERE id = 1 AND status = 'none'"),
        s.prepare("INSERT INTO world_tower(id, status, x0, z0, x1, z1, checked_ms) VALUES (1, 'active', ?1, ?2, ?3, ?4, ?5)", f.x0, f.z0, f.x1, f.z1, nowMs),
      ]);
    } catch {
      // somebody else activated first, or the database found the site taken meanwhile: whatever is stored now is the answer
    }
  } else {
    await s.prepare("INSERT OR REPLACE INTO world_tower(id, status, checked_ms) SELECT 1, 'none', ?1 WHERE NOT EXISTS (SELECT 1 FROM world_tower WHERE id = 1 AND status <> 'none')", nowMs).run();
  }
  return s.prepare("SELECT * FROM world_tower WHERE id = 1").first<TowerRow>();
}

export function towerRoutes(app: Hono<AppEnv>, deps: Deps, ruleError: (code: string) => ApiError): void {
  app.get("/api/v1/world/tower", async (c: Context<AppEnv>) => {
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldInfoPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
    const s = c.get("store");
    const now = deps.now();
    const nowMs = now.getTime();
    const day = now.toISOString().slice(0, 10);
    const [tower, stats] = await s.batch([s.prepare("SELECT * FROM world_tower WHERE id = 1"), s.prepare("SELECT day, chars, lessons FROM site_stats WHERE day IN (?1, 'total')", day)]);
    let row = (tower!.results[0] as TowerRow | undefined) ?? null;
    if (!row || (row.status === "none" && nowMs - n(row.checked_ms) > RETRY_NONE_MS)) row = await activate(s, nowMs);
    const today = stats!.results.find((r) => r.day === day);
    const total = stats!.results.find((r) => r.day === "total");
    const out: WorldTower = {
      site: siteOf(row),
      summary: row?.status === "active" ? { day, charsToday: n(today?.chars), charsTotal: n(total?.chars), lessonsToday: n(today?.lessons), asOf: now.toISOString() } : null,
    };
    return c.json(out, 200, { "Cache-Control": "public, max-age=60" });
  });
}
