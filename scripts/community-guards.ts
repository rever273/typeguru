// The conditions under which migration 0062 adds each place (D215), as SQL expressions over the database as it is at that moment. The
// migration's generator (community-queue-sql.ts) and the read-only look before a deploy (community-predeploy.ts) use the same text.
import { communityArea, communityBlocks, communityBlueprint, communityIslandRuns, COMMUNITY_HOME } from "../packages/core/src/communityIdeas.js";
import { PROTECTED_TYPES } from "../packages/core/src/world.js";

/** free sea round a new island: a boat's width between it and its neighbours */
const MARGIN = 3;
const floorDiv = (a: number): number => Math.floor(a / 16);
const range = (lo: number, hi: number): string => Array.from({ length: floorDiv(hi) - floorDiv(lo) + 1 }, (_, i) => floorDiv(lo) + i).join(", ");
interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
const inRect = (a: Rect): string => `cx IN (${range(a.x0, a.x1)}) AND cz IN (${range(a.z0, a.z1)}) AND x BETWEEN ${a.x0} AND ${a.x1} AND z BETWEEN ${a.z0} AND ${a.z1}`;
/** a home plot that still protects its ground (the same rule as the Worker's overlap check) */
const LIVE_HOME = "(h.expires_ms IS NULL OR h.expires_ms > CAST(strftime('%s', 'now') AS INTEGER) * 1000)";

/** a monument that is not begun keeps its whole rectangle; once its columns are written, they are in community_reserved */
const openMonument = (a: Rect): string => `SELECT 1 FROM community_builds WHERE reserved_at IS NULL AND x0 <= ${a.x1} AND x1 >= ${a.x0} AND z0 <= ${a.z1} AND z1 >= ${a.z0}`;
const activeTower = (a: Rect): string => `SELECT 1 FROM world_tower WHERE status = 'active' AND x0 - 12 <= ${a.x1} AND x1 + 12 >= ${a.x0} AND z0 - 12 <= ${a.z1} AND z1 + 12 >= ${a.z0}`;

/** a new island: the zone (its area and the margin round it) holds nothing of anybody */
function emptyZone(id: string): string {
  const o = COMMUNITY_HOME[id]!;
  const area = communityArea(communityBlueprint(id)!, o);
  const a = { x0: area.x0 - MARGIN, x1: area.x1 + MARGIN, z0: area.z0 - MARGIN, z1: area.z1 + MARGIN };
  return `NOT EXISTS (SELECT 1 FROM world_blocks WHERE ${inRect(a)})
    AND NOT EXISTS (${openMonument(a)})
    AND NOT EXISTS (SELECT 1 FROM community_reserved WHERE x BETWEEN ${a.x0} AND ${a.x1} AND z BETWEEN ${a.z0} AND ${a.z1})
    AND NOT EXISTS (SELECT 1 FROM world_homes WHERE min_x <= ${a.x1} AND max_x >= ${a.x0} AND min_z <= ${a.z1} AND max_z >= ${a.z0})
    AND NOT EXISTS (${activeTower(a)})`;
}

const RUN = "json_extract(r.value, '$[0]') AS z, json_extract(r.value, '$[1]') AS x0, json_extract(r.value, '$[2]') AS x1";
const columnsJson = (id: string, there: boolean): string => {
  const o = COMMUNITY_HOME[id]!;
  return JSON.stringify(communityBlueprint(id)!.island.filter((l) => !!l.there === there).map((l) => [l.x + o.x, l.z + o.z]));
};
const landAt = (json: string): string => `NOT EXISTS (SELECT 1 FROM json_each('${json}') c WHERE NOT EXISTS (SELECT 1 FROM world_blocks w WHERE w.x = json_extract(c.value, '$[0]') AND w.z = json_extract(c.value, '$[1]') AND w.y = 0))`;
const noHome = (runs: string): string => `NOT EXISTS (SELECT 1 FROM (SELECT ${RUN} FROM json_each('${runs}') r) s JOIN world_homes h ON s.z BETWEEN h.min_z AND h.max_z AND s.x0 <= h.max_x AND s.x1 >= h.min_x WHERE ${LIVE_HOME})`;
const noLock = (id: string, runs: string, area: Rect): string => `NOT EXISTS (SELECT 1 FROM (SELECT ${RUN} FROM json_each('${runs}') r) s JOIN community_reserved c ON c.x BETWEEN s.x0 AND s.x1 AND c.z = s.z WHERE c.slug <> '${id}')
    AND NOT EXISTS (${openMonument(area)})`;

/**
 * D221: the bridge comes to land at both ends, so its own columns are looked at instead of a rectangle: its new land lies in open water, and
 * on the shore cells it goes on from (`there`) stands nothing yet.
 */
function bridgeConditions(): Array<[string, string]> {
  const id = "tower_bridge";
  const o = COMMUNITY_HOME[id]!;
  const area = communityArea(communityBlueprint(id)!, o);
  const runs = JSON.stringify(communityIslandRuns(id, o));
  const shore = columnsJson(id, true);
  return [
    ["its water is free", `NOT EXISTS (SELECT 1 FROM world_blocks w WHERE ${inRect(area)} AND EXISTS (SELECT 1 FROM json_each('${runs}') r WHERE json_extract(r.value, '$[0]') = w.z AND w.x BETWEEN json_extract(r.value, '$[1]') AND json_extract(r.value, '$[2]'))
      AND (w.y > 0 OR NOT EXISTS (SELECT 1 FROM json_each('${shore}') c WHERE json_extract(c.value, '$[0]') = w.x AND json_extract(c.value, '$[1]') = w.z)))`],
    ["the shore is there", landAt(shore)],
    ["no home plot", noHome(runs)],
    ["no other lock", `${noLock(id, runs, area)}
    AND NOT EXISTS (${activeTower(area)})`],
  ];
}

/**
 * The unfinished tower, taken on where it stands: all its land is still there, no home plot or other lock takes a column of it, and no piece
 * that only its owner may remove stands in a cell of the blueprint or right under one (any other block in the way can be removed by the usual
 * rules). Parts, so the look before a deploy can name the one that fails.
 */
function towerConditions(): Array<[string, string]> {
  const id = "sail_tower";
  const o = COMMUNITY_HOME[id]!;
  const bp = communityBlueprint(id)!;
  const area = communityArea(bp, o);
  const runs = JSON.stringify(communityIslandRuns(id, o));
  const cells = JSON.stringify(communityBlocks(bp, o).map((b) => [b.x, b.y, b.z, b.type]));
  const protectedTypes = [...PROTECTED_TYPES].map((t) => `'${t}'`).join(", ");
  return [
    ["its land is all there", landAt(columnsJson(id, false))],
    ["no home plot", noHome(runs)],
    ["no other lock", noLock(id, runs, area)],
    ["no protected piece in the way", `NOT EXISTS (SELECT 1 FROM world_blocks w WHERE ${inRect(area)} AND y > 0 AND type IN (${protectedTypes}) AND EXISTS (SELECT 1 FROM json_each('${cells}') c
      WHERE json_extract(c.value, '$[0]') = w.x AND json_extract(c.value, '$[2]') = w.z AND (json_extract(c.value, '$[1]') = w.y + 1 OR (json_extract(c.value, '$[1]') = w.y AND json_extract(c.value, '$[3]') <> w.type))))`],
  ];
}

/** the closed zone of the sixth monument, as migration 0062 has it (the wonders themselves are private, D263) */
export const SIXTH_ZONE: Rect = { x0: -40, z0: 232, x1: 20, z1: 304 };
/** it goes in only where nobody has built or settled */
export function sagradaConditions(): Array<[string, string]> {
  const zone = SIXTH_ZONE;
  return [
    ["no block stands in the zone", `NOT EXISTS (SELECT 1 FROM world_blocks WHERE ${inRect(zone)})`],
    ["no home plot", `NOT EXISTS (SELECT 1 FROM world_homes h WHERE h.min_x <= ${zone.x1} AND h.max_x >= ${zone.x0} AND h.min_z <= ${zone.z1} AND h.max_z >= ${zone.z0} AND ${LIVE_HOME})`],
  ];
}

/** the conditions of each place of the queue, in parts that have a name */
export const placeConditions = (id: string): Array<[string, string]> => (id === "sail_tower" ? towerConditions() : id === "tower_bridge" ? bridgeConditions() : [["its zone is free", emptyZone(id)]]);

export const all = (parts: ReadonlyArray<[string, string]>): string => parts.map((p) => p[1]).join("\n    AND ");
