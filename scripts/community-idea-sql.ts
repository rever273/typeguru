// SQL that puts a community idea's island into the world: the migration body of the idea's first place (D211), or a place of your own in the
// LOCAL database for a test (the idea is moved there and made active again). Never touches a remote database.
//   npx tsx scripts/community-idea-sql.ts lighthouse                       print the migration body for the idea's first place
//   npx tsx scripts/community-idea-sql.ts lighthouse --local <x> <z>       put it at (x, z) of the local database (the area must be empty there)
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMUNITY_HOME, communityBlueprint } from "../packages/core/src/communityIdeas.js";

const root = fileURLToPath(new URL("../", import.meta.url));
/** island blocks of a community idea get ids from -20001 down (the first island of D131 uses -1 to -476); a local test place gets ids of its own */
const MARGIN = 4;

const [id = "lighthouse", mode, mx, mz] = process.argv.slice(2);
const FIRST_ID = mode === "--local" ? -(100_000 + Math.floor(Math.random() * 800_000_000)) : -20001;
const bp = communityBlueprint(id);
if (!bp) throw new Error(`Unknown community idea "${id}"`);
const home = COMMUNITY_HOME[id]!;
const origin = mode === "--local" ? { x: Number(mx), z: Number(mz) } : home;
if (!Number.isInteger(origin.x) || !Number.isInteger(origin.z)) throw new Error("Pass whole numbers: --local <x> <z>");

const floorDiv = (a: number): number => Math.floor(a / 16);
const area = { x0: bp.area.x0 + origin.x - MARGIN, x1: bp.area.x1 + origin.x + MARGIN, z0: bp.area.z0 + origin.z - MARGIN, z1: bp.area.z1 + origin.z + MARGIN };
const range = (lo: number, hi: number): string => Array.from({ length: floorDiv(hi) - floorDiv(lo) + 1 }, (_, i) => floorDiv(lo) + i).join(", ");
const empty = `NOT EXISTS (SELECT 1 FROM world_blocks WHERE cx IN (${range(area.x0, area.x1)}) AND cz IN (${range(area.z0, area.z1)}) AND x BETWEEN ${area.x0} AND ${area.x1} AND z BETWEEN ${area.z0} AND ${area.z1})
    AND NOT EXISTS (SELECT 1 FROM community_builds WHERE x0 <= ${area.x1} AND x1 >= ${area.x0} AND z0 <= ${area.z1} AND z1 >= ${area.z0})
    AND NOT EXISTS (SELECT 1 FROM community_reserved WHERE x BETWEEN ${area.x0} AND ${area.x1} AND z BETWEEN ${area.z0} AND ${area.z1})
    AND NOT EXISTS (SELECT 1 FROM world_homes WHERE min_x <= ${area.x1} AND max_x >= ${area.x0} AND min_z <= ${area.z1} AND max_z >= ${area.z0})
    AND NOT EXISTS (SELECT 1 FROM world_tower WHERE status = 'active' AND x0 - 12 <= ${area.x1} AND x1 + 12 >= ${area.x0} AND z0 - 12 <= ${area.z1} AND z1 + 12 >= ${area.z0})`;

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const lastId = FIRST_ID - bp.island.length + 1;
const rows = bp.island.map((l, i) => {
  const x = l.x + origin.x;
  const z = l.z + origin.z;
  return `  (${FIRST_ID - i}, ${x}, 0, ${z}, ${floorDiv(x)}, ${floorDiv(z)}, '${l.type}')`;
});

const sql = `-- the idea "${id}" at (${origin.x}, ${origin.z}): active only when its zone (the area and ${MARGIN} cells round it) holds no block, monument, home or tower; otherwise
-- 'blocked': nothing is shown, nothing is enforced, nothing is built (move it with scripts/community-idea-sql.ts or by hand, then set the status)
${mode === "--local" ? `DELETE FROM community_ideas WHERE id = '${id}';\n` : ""}INSERT INTO community_ideas(id, x, z, status, placed, counted_rev, created_at)
SELECT '${id}', ${origin.x}, ${origin.z}, CASE WHEN ${empty} THEN 'active' ELSE 'blocked' END, 0, 0, ${now};

-- the island (${bp.island.length} land cells, ids ${FIRST_ID} to ${lastId}): blocks of nobody, written straight into the map like the first island (0021)
INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at)
SELECT v.column1, v.column2, v.column3, v.column4, v.column5, v.column6, v.column7, 0, NULL, ${now}
FROM (VALUES
${rows.join(",\n")}
) AS v
WHERE EXISTS (SELECT 1 FROM community_ideas WHERE id = '${id}' AND status = 'active' AND placed = 0 AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = ${FIRST_ID}));

-- the chunks and the world's figures follow (a chunk's block count is part of its tile's cache key, so the tiles round the island are fetched again)
INSERT INTO world_chunks(cx, cz, revision, blocks, land)
SELECT cx, cz, (SELECT revision FROM world_meta WHERE id = 1), COUNT(*), COUNT(*) FROM world_blocks WHERE id <= ${FIRST_ID} AND id >= ${lastId} GROUP BY cx, cz
ON CONFLICT(cx, cz) DO UPDATE SET blocks = blocks + excluded.blocks, land = land + excluded.land;

UPDATE world_meta SET
  land = land + (SELECT COUNT(*) FROM world_blocks WHERE id <= ${FIRST_ID} AND id >= ${lastId}),
  blocks = blocks + (SELECT COUNT(*) FROM world_blocks WHERE id <= ${FIRST_ID} AND id >= ${lastId})
WHERE id = 1;
`;

if (mode === "--local") {
  const dir = mkdtempSync(join(tmpdir(), "tg-idea-"));
  const file = join(dir, "idea.sql");
  writeFileSync(file, sql);
  // the local database only: this script never passes --remote
  const result = spawnSync(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", "typeguru", "--local", "--file", file, "--persist-to", resolve(root, ".wrangler", "state")], { cwd: root, stdio: "inherit" });
  process.exitCode = result.status ?? 1;
} else process.stdout.write(sql);
