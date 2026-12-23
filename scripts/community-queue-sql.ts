// Prints the body of migration 0062 (D215): the queue of community buildings, their islands and their locks, and the zone of the sixth
// monument. Only prints; never touches a database.
//   npx tsx scripts/community-queue-sql.ts > migrations/0062_community_queue.sql
// 0062 is on production since 2026-12-22: never write it again. A later change of a place or a design is a migration of its own (0063 moved the
// galleon, so this script prints another file now).
import { MONUMENTS } from "../packages/core/src/community/index.js";
import { COMMUNITY_BLUEPRINTS, COMMUNITY_HOME, communityIslandRuns } from "../packages/core/src/communityIdeas.js";
import { all, placeConditions, sagradaConditions } from "./community-guards.js";

/** island blocks of this migration get ids from -21000 down (0058 used -20001 to -20418) */
const FIRST_ID = -21000;

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** the columns of a waiting island are reserved: the world trigger refuses any change there until the queue reaches it */
function lock(id: string): string {
  const runs = communityIslandRuns(id, COMMUNITY_HOME[id]!);
  return `WITH RECURSIVE runs(z, x0, x1) AS (VALUES
    ${runs.map((r) => `(${r.join(", ")})`).join(", ")}
), cells(z, x, x1) AS (SELECT z, x0, x1 FROM runs UNION ALL SELECT z, x + 1, x1 FROM cells WHERE x < x1)
INSERT OR IGNORE INTO community_reserved(x, z, slug) SELECT x, z, '${id}' FROM cells WHERE EXISTS (SELECT 1 FROM community_ideas WHERE id = '${id}' AND status = 'waiting');
`;
}

const out: string[] = [];
out.push(`-- D215: the community buildings become a queue: one is 'active', the next ones are 'waiting' with their islands locked
-- (community_reserved, refused by the world trigger like a monument's land), and the finish of one activates the next (Worker).
-- community_ideas is made again for the new state and the column \`ord\` (its place in the queue); its rows are kept. No trigger changes.
-- Seven ideas join: the unfinished tower at (-13, -36), taken on as it stands (nothing of it is changed or removed), and six new islands in
-- free water (D221: at the owner's places). An island whose zone is no longer free is 'blocked' (as in 0058): nothing of it is written and
-- the queue passes it by. The bridge comes to land at both ends: only its own columns are looked at, and the shore cells it goes on from
-- have to be there, with nothing on them. The
-- tower is 'blocked' too when its land is not all there, a home plot or another lock took a column of it, or a protected piece stands in a
-- cell of the blueprint or under one. The sixth monument, the Sagrada Familia, gets its place in the campaign only where no block and no
-- home plot stands in its rectangle, which then stays closed until the campaign writes its columns; otherwise nothing is written for it.
-- The conditions are in scripts/community-guards.ts; scripts/community-predeploy.ts asks them of production before a deploy.
-- Rollback: DELETE FROM community_reserved WHERE slug IN (SELECT id FROM community_ideas WHERE status = 'waiting');
-- DELETE FROM community_ideas WHERE status = 'waiting'; DELETE FROM community_builds WHERE slug = 'sagrada_familia';
-- DELETE FROM community_reserved WHERE slug = 'sagrada_familia'; (only before that monument is begun); the islands are land
-- blocks with ids from ${FIRST_ID} down (creator NULL). An older Worker ignores 'waiting' rows.
-- Before a rollback of the Worker, when the queue has moved on: UPDATE community_ideas SET status = 'waiting' WHERE status = 'active' AND
-- id <> 'lighthouse'; and lock its columns again with the statement that follows its island below: an older Worker does not protect it.
-- A database made from nothing (not production) passes by the tower and the bridge, whose land is not there, and the hall, since the Great
-- Wall's columns are not written yet and its whole rectangle counts as taken.

CREATE TABLE community_ideas_new (
  id TEXT PRIMARY KEY NOT NULL,
  x INTEGER NOT NULL,
  z INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'active', 'done', 'blocked')),
  placed INTEGER NOT NULL DEFAULT 0 CHECK (placed >= 0),
  counted_rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  cells_ver INTEGER NOT NULL DEFAULT 0,
  ord INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
INSERT INTO community_ideas_new(id, x, z, status, placed, counted_rev, created_at, finished_at, cells_ver, ord)
SELECT id, x, z, status, placed, counted_rev, created_at, finished_at, cells_ver, 1 FROM community_ideas;
DROP TABLE community_ideas;
ALTER TABLE community_ideas_new RENAME TO community_ideas;
`);

let nextId = FIRST_ID;
for (const [i, bp] of COMMUNITY_BLUEPRINTS.entries()) {
  if (bp.id === "lighthouse") continue;
  const o = COMMUNITY_HOME[bp.id]!;
  // the tower stands where it was begun: its land is there already
  const built = bp.id === "sail_tower";
  out.push(`-- ${i + 1}. "${bp.id}" at (${o.x}, ${o.z})
INSERT INTO community_ideas(id, x, z, status, placed, counted_rev, created_at, ord)
SELECT '${bp.id}', ${o.x}, ${o.z}, CASE WHEN ${all(placeConditions(bp.id))} THEN 'waiting' ELSE 'blocked' END, 0, 0, ${now}, ${i + 1};
`);
  if (!built) {
    const rows = bp.island.filter((l) => !l.there).map((l) => ({ x: l.x + o.x, z: l.z + o.z, type: l.type }));
    // runs along x, one letter a cell: [cells before it, z, first x, letters]; a row a cell would make the file ten times as long
    const types = [...new Set(rows.map((r) => r.type))].sort();
    const runs: Array<[number, number, number, string]> = [];
    rows.forEach((r, k) => {
      const letter = String.fromCharCode(97 + types.indexOf(r.type));
      const last = runs[runs.length - 1];
      if (last && last[1] === r.z && last[2] + last[3].length === r.x) last[3] += letter;
      else runs.push([k, r.z, r.x, letter]);
    });
    out.push(`WITH RECURSIVE runs(k, z, x, cells) AS (VALUES
${runs.map(([k, z, x, cells]) => `  (${k}, ${z}, ${x}, '${cells}')`).join(",\n")}
), land(k, z, x, cells, i) AS (SELECT k, z, x, cells, 1 FROM runs UNION ALL SELECT k, z, x, cells, i + 1 FROM land WHERE i < length(cells))
INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at)
SELECT ${nextId} - (k + i - 1), x + i - 1, 0, z, (x + i - 1) >> 4, z >> 4, CASE substr(cells, i, 1) ${types.map((t, n) => `WHEN '${String.fromCharCode(97 + n)}' THEN '${t}'`).join(" ")} END, 0, NULL, ${now}
FROM land
WHERE EXISTS (SELECT 1 FROM community_ideas WHERE id = '${bp.id}' AND status = 'waiting') AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = ${nextId})
ORDER BY k, i;
`);
    nextId -= rows.length;
  }
  out.push(lock(bp.id));
}

const lastId = nextId + 1;
const written = `FROM world_blocks WHERE id <= ${FIRST_ID} AND id >= ${lastId}`;
out.push(`-- the chunks and the world's figures follow (a chunk's block count is part of its tile's cache key)
INSERT INTO world_chunks(cx, cz, revision, blocks, land)
SELECT cx, cz, (SELECT revision FROM world_meta WHERE id = 1), COUNT(*), COUNT(*) ${written} GROUP BY cx, cz
ON CONFLICT(cx, cz) DO UPDATE SET blocks = blocks + excluded.blocks, land = land + excluded.land;

UPDATE world_meta SET
  land = land + (SELECT COUNT(*) ${written}),
  blocks = blocks + (SELECT COUNT(*) ${written})
WHERE id = 1;

-- nothing is activated here, also when the lighthouse is finished already: the Worker that still runs knows no building of the queue and
-- would not protect it. The islands stay locked until the new Worker's cron (every minute) starts the next one.
`);

const sagrada = MONUMENTS.find((m) => m.slug === "sagrada_familia");
if (sagrada) {
  const { x0, z0, x1, z1 } = sagrada.zone;
  out.push(`-- the sixth monument: not reserved yet, so the world trigger closes its whole rectangle
INSERT OR IGNORE INTO community_builds(slug, ord, x0, z0, x1, z1)
SELECT 'sagrada_familia', 6, ${x0}, ${z0}, ${x1}, ${z1} WHERE ${all(sagradaConditions())};
`);
}

process.stdout.write(out.join("\n"));
