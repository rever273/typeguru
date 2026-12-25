import { COMMUNITY_PARTS, COMMUNITY_TOTALS } from "./communityDesigns/islands.data.js";
import { castleKeep } from "./communityDesigns/castleKeep.js";
import type { CommunityDesign } from "./communityDesigns/draw.js";
import { galleon } from "./communityDesigns/galleon.js";
import { heavenHall } from "./communityDesigns/heavenHall.js";
import { lighthouse } from "./communityDesigns/lighthouse.js";
import { opera } from "./communityDesigns/opera.js";
import { sailTower } from "./communityDesigns/sailTower.js";
import { station } from "./communityDesigns/station.js";
import { towerBridge } from "./communityDesigns/towerBridge.js";
import { columnsOf, type SharedBuilding } from "./sharedBuildings.js";
import { cellKey } from "./world.js";

/**
 * D211: community ideas. One shared blueprint that everybody sees as an extra idea in TypeWorld and builds together, layer by layer, until it
 * is complete. A blueprint is data: an id, its blocks (relative to the centre column of its place, y = 1 is the first level above the
 * ground) and the land it stands on (the island: placed once by a migration, not part of the idea). The place itself (the origin) and the
 * state of a blueprint (active, done) live in the database table community_ideas, so a blueprint can be put somewhere else for a test.
 *
 * The server decides what may be built inside the area of an active blueprint (the one rule of sharedBuildings.ts): a cell of the blueprint takes exactly
 * its type and turn, any other cell of the area takes nothing. Progress is counted by the server from the blocks that really stand.
 *
 * D215: the blueprints form a queue (the order of this registry, stored as community_ideas.ord): the one being built is 'active', the next
 * ones are 'waiting' with their islands locked, and the finish of one activates the next. Their designs are drawn in
 * communityDesigns/.
 */

export interface CommunityBlock {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

export interface CommunityLand {
  x: number;
  z: number;
  type: string;
  /** D221: land that is in the world already (the shore a bridge comes to): the migration does not put it there, it only checks it */
  there?: boolean;
}

export interface CommunityBlueprint {
  id: string;
  /** the blocks of the idea, relative to the centre column */
  blocks: readonly CommunityBlock[];
  /** how many blocks that is, from the generated data: asking for it draws nothing */
  total: number;
  /** the land under the idea (y = 0), relative to the centre column; put there by the migration, never built by hand */
  island: readonly CommunityLand[];
  /** the area where only the blueprint may be built: the island's rectangle and a margin of sea around it, relative to the centre column */
  area: { x0: number; z0: number; x1: number; z1: number };
}

/** the places of the blueprints are in the database; this is where each one is first put (the migration that creates its island) */
export const COMMUNITY_HOME: Readonly<Record<string, { x: number; z: number }>> = {
  lighthouse: { x: -98, z: 96 },
  // D215: the unfinished tower stands where somebody began it; D221: the islands of the others lie where the owner chose them in production's
  // free water, and the bridge joins the ring road at (61, 76) to the end of the city's street at (53, 32)
  sail_tower: { x: -13, z: -36 },
  // moved from (-156, 82) by migration 0063
  galleon: { x: -201, z: 73 },
  heaven_hall: { x: 30, z: -146 },
  castle_keep: { x: 126, z: 80 },
  railway_station: { x: -134, z: -72 },
  tower_bridge: { x: 61, z: 55 },
  opera_house: { x: 137, z: -210 },
};

/** the island's land of a blueprint at a place, as runs along x (z, x0, x1) from the generated data: no drawing */
export const communityIslandRuns = (id: string, o: CommunityOrigin): Array<[number, number, number]> =>
  (COMMUNITY_PARTS[id]?.island ?? []).map(([z, x0, x1]) => [z + o.z, x0 + o.x, x1 + o.x]);

/** the rectangle round the island's land (the blueprint's area for reading the world; what is kept is the land's columns) */
function islandArea(id: string): CommunityBlueprint["area"] {
  const runs = COMMUNITY_PARTS[id]?.island ?? [];
  return { x0: Math.min(...runs.map((r) => r[1])), z0: Math.min(...runs.map((r) => r[0])), x1: Math.max(...runs.map((r) => r[2])), z1: Math.max(...runs.map((r) => r[0])) };
}

/**
 * A blueprint is drawn the first time its blocks are asked for (a page or a Worker needs one or two of them, not all). Where it stands and
 * how big it is come from the generated island runs, so the Worker's check of a cell outside an island draws nothing.
 */
function drawn(id: string, design: () => CommunityDesign): CommunityBlueprint {
  let made: CommunityDesign | null = null;
  const get = () => (made ??= design());
  return {
    id,
    get blocks() {
      return get().blocks;
    },
    get island() {
      return get().island;
    },
    total: COMMUNITY_TOTALS[id] ?? 0,
    area: islandArea(id),
  };
}

/** in queue order */
export const COMMUNITY_BLUEPRINTS: readonly CommunityBlueprint[] = [
  drawn("lighthouse", lighthouse),
  drawn("sail_tower", sailTower),
  drawn("galleon", galleon),
  drawn("heaven_hall", heavenHall),
  drawn("castle_keep", castleKeep),
  drawn("railway_station", station),
  drawn("tower_bridge", towerBridge),
  // the largest by far, so it comes last (owner, 2026-12-22)
  drawn("opera_house", opera),
];

const byId = new Map(COMMUNITY_BLUEPRINTS.map((b) => [b.id, b]));
export const communityBlueprint = (id: string): CommunityBlueprint | undefined => byId.get(id);

/** indexes made on first use: each blueprint's cells (draws it) and the columns of its island (what it keeps for itself; the sea round it stays free) */
const cellIndexes = new Map<string, Map<string, CommunityBlock>>();
function cellsOf(bp: CommunityBlueprint): Map<string, CommunityBlock> {
  let i = cellIndexes.get(bp.id);
  if (!i) cellIndexes.set(bp.id, (i = new Map(bp.blocks.map((c) => [cellKey(c.x, c.y, c.z), c]))));
  return i;
}
const columnIndexes = new Map<string, Set<string>>();
function islandOf(bp: CommunityBlueprint): Set<string> {
  let i = columnIndexes.get(bp.id);
  if (!i) columnIndexes.set(bp.id, (i = new Set(columnsOf(COMMUNITY_PARTS[bp.id]?.island ?? []).map(String))));
  return i;
}

/** the place of a blueprint in the world: the world cell its centre column stands on */
export interface CommunityOrigin {
  x: number;
  z: number;
}

/** the blueprint's blocks in world cells */
export const communityBlocks = (bp: CommunityBlueprint, o: CommunityOrigin): CommunityBlock[] => bp.blocks.map((b) => ({ ...b, x: b.x + o.x, z: b.z + o.z }));

/** the area of a blueprint in world cells */
export const communityArea = (bp: CommunityBlueprint, o: CommunityOrigin): { x0: number; z0: number; x1: number; z1: number } => ({
  x0: bp.area.x0 + o.x,
  z0: bp.area.z0 + o.z,
  x1: bp.area.x1 + o.x,
  z1: bp.area.z1 + o.z,
});

/** is the world column one of the blueprint's island (the land the blueprint keeps for itself while it is being built) */
export const inCommunityArea = (bp: CommunityBlueprint, o: CommunityOrigin, x: number, z: number): boolean => islandOf(bp).has(`${x - o.x},${z - o.z}`);

/** the block the blueprint wants in a world cell (type and turn), if it has one there */
export const communityWant = (bp: CommunityBlueprint, o: CommunityOrigin, x: number, y: number, z: number): CommunityBlock | undefined => {
  if (!inCommunityArea(bp, o, x, z)) return undefined;
  const b = cellsOf(bp).get(cellKey(x - o.x, y, z - o.z));
  return b && { ...b, x, z };
};

/** a blueprint at its place as one of the shared buildings (sharedBuildings.ts has the rule); nothing is drawn until a cell of its island is asked */
export function communityBuilding(id: string, o: CommunityOrigin, status: "waiting" | "active" | "done"): SharedBuilding | undefined {
  const bp = communityBlueprint(id);
  const parts = COMMUNITY_PARTS[id];
  if (!bp || !parts) return undefined;
  return { id, done: status === "done", at: { x: o.x, z: o.z }, ...parts, ...(status === "active" ? { wants: (x: number, y: number, z: number) => communityWant(bp, o, x, y, z) } : {}) };
}

/** the turn a blueprint wants for this block in this cell (null: not its block, or no blueprint's cell) */
export function communityRot(ideas: ReadonlyArray<{ blueprint: CommunityBlueprint; origin: CommunityOrigin }>, x: number, y: number, z: number, type: string): number | null {
  for (const i of ideas) {
    const want = communityWant(i.blueprint, i.origin, x, y, z);
    if (want?.type === type) return want.rot;
  }
  return null;
}

/** how many blocks of the blueprint stand, given what the world holds inside its area (`typeAt` gives type and turn of the block in a cell) */
export function communityPlaced(bp: CommunityBlueprint, o: CommunityOrigin, at: (x: number, y: number, z: number) => { type: string; rot: number } | undefined): number {
  let placed = 0;
  for (const b of bp.blocks) {
    const have = at(b.x + o.x, b.y, b.z + o.z);
    if (have && have.type === b.type && have.rot === b.rot) placed++;
  }
  return placed;
}
