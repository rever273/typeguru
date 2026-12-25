import type { Context, Hono } from "hono";
import { type WorldChunks, type WorldLastBuild, type WorldTile, type WorldTileIndex, WORLD_TILE_CHUNKS } from "@typeguru/contracts";
import { packChunk, WORLD, type PlacedBlock } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { LIMITS } from "../limits.js";
import { readOwner } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { AppEnv, Deps, TileCache } from "../types.js";
import { askedChunks, chunkKeys, gridKey, ipLimit } from "./worldRequest.js";

/** Reading the map of TypeWorld: the blocks of chunks, the cacheable tiles, the place of the last build. */

/** tiles one request for keys may ask for */
const TILES_PER_INDEX = 64;
/**
 * the first part of every tile key. A tile key is (last action id in the tile, its block count): unique as long as action ids only grow. After
 * a whole-world rollback (D1 Time Travel) ids are given again, so raise this number in the same deploy: every cached tile is then left behind.
 */
const WORLD_TILE_EPOCH = 1;
/** how long a browser and the edge keep a tile under its key (it never changes under that key; the epoch covers a rollback) */
const WORLD_TILE_MAX_AGE = 7 * 86_400;
/** the per-data-centre cache of tiles (the Cache API of Cloudflare; tests replace it) */
const cloudflareTileCache: TileCache = {
  async match(key) {
    try {
      const hit = await caches.default.match(new Request(key));
      return hit ? new Response(hit.body, hit) : undefined;
    } catch {
      return undefined;
    }
  },
  async put(key, res) {
    try {
      await caches.default.put(new Request(key), res);
    } catch {
      /* unavailable cache: the next request reads D1 */
    }
  },
};

/**
 * "Last build": the newest hand-built blocks looked at, the half width of the square round one, and how many hand-built blocks that square
 * must hold (the block itself included), so one block stuck in the ground never counts
 */
const LAST_BUILD = { candidates: 30, reach: 3, together: 5, maxAge: 60 } as const;
const around = (column: string): string => Array.from({ length: 2 * LAST_BUILD.reach + 1 }, (_, i) => `${column} + ${i - LAST_BUILD.reach}`).join(", ");
/**
 * one statement, bounded: the newest hand builds by their partial index (0044), the block of each by its id, the square round it by the cell
 * index (7 columns of 7), stopped at the fifth block
 */
const LAST_BUILD_SQL = `SELECT b.x, b.z FROM (SELECT id FROM world_actions WHERE kind = 'build' AND community = 0 ORDER BY id DESC LIMIT ${LAST_BUILD.candidates}) c
  CROSS JOIN world_blocks b ON b.id = c.id
  WHERE (SELECT COUNT(*) FROM (SELECT 1 FROM world_blocks o JOIN world_actions h ON h.id = o.id AND h.kind = 'build' AND h.community = 0
    WHERE o.x IN (${around("b.x")}) AND o.z BETWEEN b.z - ${LAST_BUILD.reach} AND b.z + ${LAST_BUILD.reach} LIMIT ${LAST_BUILD.together})) >= ${LAST_BUILD.together}
  ORDER BY c.id DESC LIMIT 1`;

/** the chunk keys of a tile, as the JSON the joins below read */
const tileChunks = (tx: number, tz: number): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < WORLD_TILE_CHUNKS; i++) for (let j = 0; j < WORLD_TILE_CHUNKS; j++) out.push([tx * WORLD_TILE_CHUNKS + i, tz * WORLD_TILE_CHUNKS + j]);
  return out;
};
const TILE_LIMIT = Math.ceil((WORLD.maxXZ / WORLD.chunk + 1) / WORLD_TILE_CHUNKS) + 1;
const tileOf = (k: string): readonly [number, number] => gridKey(k, TILE_LIMIT, "tile");
/** a tile's key from its chunks' rows: the last action in it and its block count (a hand restore changes the count) */
const tileKey = (rev: unknown, blocks: unknown): string => `${WORLD_TILE_EPOCH}.${n(rev)}.${n(blocks)}`;

/** the blocks of the asked chunks as the page takes them, every chunk complete up to `revision` */
function packChunks(keys: ReadonlyArray<readonly [number, number]>, blocks: Row[], revision: number): WorldChunks["chunks"] {
  const byChunk = new Map<string, PlacedBlock[]>(keys.map(([cx, cz]) => [`${cx}:${cz}`, []]));
  for (const r of blocks) byChunk.get(`${n(r.cx)}:${n(r.cz)}`)?.push({ id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), type: String(r.type), rot: n(r.rot) });
  return keys.map(([cx, cz]) => ({ cx, cz, revision, ...packChunk(cx, cz, byChunk.get(`${cx}:${cz}`)!) }));
}

/** an answer that is the same for everybody: kept in the data centre's cache too, after the answer where the platform allows */
async function keptAnswer(c: Context<AppEnv>, cache: TileCache, cacheKey: string, out: unknown, cacheControl: string): Promise<Response> {
  const res = new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": cacheControl } });
  const put = cache.put(cacheKey, res.clone());
  try {
    c.executionCtx.waitUntil(put);
  } catch {
    await put;
  }
  return res;
}

export function mapRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // the blocks of the chunks in view: one consistent snapshot (one batch), every chunk complete up to `revision`
  app.get("/api/v1/world/chunks", async (c) => {
    const raw = askedChunks(c);
    // whole chunks are the dearest read of the world: limited per network (a page asks only when the view moves to new chunks)
    await ipLimit(c, LIMITS.worldChunksPerIp);
    const keys = chunkKeys(raw);
    const s = c.get("store");
    const json = JSON.stringify(keys);
    // D151: the signed-in person learns which of these blocks are theirs (prices depend on it); nobody learns anybody else's. The session
    // and the blocks are read side by side (one round trip less); the creator is compared here and never leaves the Worker
    const [owner, [meta, blocks]] = await Promise.all([
      readOwner(c),
      s.batch([
        s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
        s.prepare("SELECT b.id, b.x, b.y, b.z, b.cx, b.cz, b.type, b.rot, b.creator_id FROM json_each(?1) k JOIN world_blocks b ON b.cx = json_extract(k.value, '$[0]') AND b.cz = json_extract(k.value, '$[1]')", json),
      ]),
    ]);
    const revision = n(meta!.results[0]?.revision);
    const out: WorldChunks = { revision, chunks: packChunks(keys, blocks!.results, revision) };
    if (owner) out.mine = blocks!.results.filter((r) => String(r.creator_id) === owner).map((r) => n(r.id));
    return c.json(out);
  });

  // ---------- tiles: the cacheable way to read the map (2026-12-07, typeworld-performance-plan.md Phase 2) ----------

  // the keys of the asked tiles (never cached: it is what tells a page which cached tiles are still current) and the person's own blocks
  app.get("/api/v1/world/tiles", async (c) => {
    const raw = [...new Set((c.req.query("tiles") ?? "").split(",").filter(Boolean))];
    if (raw.length === 0 || raw.length > TILES_PER_INDEX) throw new ApiError(400, "VALIDATION_ERROR", `Ask for 1 to ${TILES_PER_INDEX} tiles`);
    const tiles = raw.map(tileOf);
    const chunks = tiles.flatMap(([tx, tz]) => tileChunks(tx, tz));
    const s = c.get("store");
    const txs = tiles.map(([tx]) => tx);
    const tzs = tiles.map(([, tz]) => tz);
    const asked = new Set(tiles.map(([tx, tz]) => `${tx}:${tz}`));
    // D151: the signed-in person learns which blocks of these tiles are theirs (prices depend on it); nobody learns anybody else's. Read by
    // the creator index (their own blocks only) within the bounds of the asked tiles, side by side with the keys
    const mineRead = readOwner(c).then((owner) =>
      owner
        ? s.batch([
            s.prepare(
              "SELECT id, cx, cz FROM world_blocks WHERE creator_id = ?1 AND cx BETWEEN ?2 AND ?3 AND cz BETWEEN ?4 AND ?5",
              owner,
              Math.min(...txs) * WORLD_TILE_CHUNKS,
              Math.max(...txs) * WORLD_TILE_CHUNKS + WORLD_TILE_CHUNKS - 1,
              Math.min(...tzs) * WORLD_TILE_CHUNKS,
              Math.max(...tzs) * WORLD_TILE_CHUNKS + WORLD_TILE_CHUNKS - 1,
            ),
          ])
        : null,
    );
    const [mineRows, [meta, rows]] = await Promise.all([
      mineRead,
      s.batch([
        s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
        s.prepare("SELECT c.cx, c.cz, c.revision, c.blocks FROM json_each(?1) k JOIN world_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')", JSON.stringify(chunks)),
      ]),
    ]);
    const byTile = new Map<string, { tx: number; tz: number; rev: number; blocks: number }>();
    for (const r of rows!.results) {
      const tx = Math.floor(n(r.cx) / WORLD_TILE_CHUNKS);
      const tz = Math.floor(n(r.cz) / WORLD_TILE_CHUNKS);
      const t = byTile.get(`${tx}:${tz}`) ?? { tx, tz, rev: Number.MIN_SAFE_INTEGER, blocks: 0 };
      t.rev = Math.max(t.rev, n(r.revision));
      t.blocks += n(r.blocks);
      byTile.set(`${tx}:${tz}`, t);
    }
    const out: WorldTileIndex = { revision: n(meta!.results[0]?.revision), tiles: [...byTile.values()].map((t) => [t.tx, t.tz, tileKey(t.rev, t.blocks)]) };
    if (mineRows) out.mine = mineRows[0]!.results.filter((r) => asked.has(`${Math.floor(n(r.cx) / WORLD_TILE_CHUNKS)}:${Math.floor(n(r.cz) / WORLD_TILE_CHUNKS)}`)).map((r) => n(r.id));
    return c.json(out);
  });

  /**
   * one tile under its key: the same answer for everybody and never different under that key, so the browser and the edge keep it (no
   * database read for a tile already seen). An old key is sent on to the tile's current key.
   */
  app.get("/api/v1/world/tile/:tx/:tz/:key", async (c) => {
    const [tx, tz] = tileOf(`${c.req.param("tx")}:${c.req.param("tz")}`);
    const key = c.req.param("key");
    if (!/^\d{1,4}\.-?\d{1,16}\.-?\d{1,9}$/.test(key)) throw new ApiError(400, "VALIDATION_ERROR", "A tile key is invalid");
    const cache = deps.tileCache ?? cloudflareTileCache;
    const url = new URL(c.req.url);
    const cacheKey = `https://world-tiles.typeguru.invalid${url.pathname}`;
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    // a tile not seen in this data centre: whole chunks are the dearest read of the world, limited per network
    await ipLimit(c, LIMITS.worldTilesPerIp);
    const s = c.get("store");
    const json = JSON.stringify(tileChunks(tx, tz));
    const [meta, keyRow, blocks] = await s.batch([
      s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
      s.prepare("SELECT MAX(c.revision) AS rev, SUM(c.blocks) AS blocks, COUNT(*) AS n FROM json_each(?1) k JOIN world_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')", json),
      s.prepare("SELECT b.id, b.x, b.y, b.z, b.cx, b.cz, b.type, b.rot FROM json_each(?1) k JOIN world_blocks b ON b.cx = json_extract(k.value, '$[0]') AND b.cz = json_extract(k.value, '$[1]')", json),
    ]);
    const k = keyRow!.results[0];
    const current = n(k?.n) > 0 ? tileKey(k!.rev, k!.blocks) : null;
    if (current === null) throw new ApiError(404, "NOT_FOUND", "This tile is empty");
    // the tile changed since the page read its key: the current one (that answer is cached under its own address)
    if (current !== key) return c.redirect(`/api/v1/world/tile/${tx}/${tz}/${current}`, 307);
    const revision = n(meta!.results[0]?.revision);
    const out: WorldTile = { tx, tz, key, revision, chunks: packChunks(tileChunks(tx, tz), blocks!.results, revision) };
    return keptAnswer(c, cache, cacheKey, out, `public, max-age=${WORLD_TILE_MAX_AGE}, immutable`);
  });

  // where people built last (the page's "Last build" button): a place only, the same for everybody, kept about a minute
  app.get("/api/v1/world/last-build", async (c) => {
    const cache = deps.tileCache ?? cloudflareTileCache;
    const cacheKey = "https://world-last.typeguru.invalid/last-build";
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    const row = await c.get("store").prepare(LAST_BUILD_SQL).first<Row>();
    const out: WorldLastBuild = row ? { x: n(row.x), z: n(row.z) } : null;
    return keptAnswer(c, cache, cacheKey, out, `public, max-age=${LAST_BUILD.maxAge}`);
  });
}
