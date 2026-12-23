import { COMMUNITY_ISLAND_RUNS, COMMUNITY_TOTALS } from "./communityDesigns/islands.data.js";
import { castleKeep } from "./communityDesigns/castleKeep.js";
import type { CommunityDesign } from "./communityDesigns/draw.js";
import { galleon } from "./communityDesigns/galleon.js";
import { heavenHall } from "./communityDesigns/heavenHall.js";
import { opera } from "./communityDesigns/opera.js";
import { sailTower } from "./communityDesigns/sailTower.js";
import { station } from "./communityDesigns/station.js";
import { towerBridge } from "./communityDesigns/towerBridge.js";
/**
 * D211: community ideas. One shared blueprint that everybody sees as an extra idea in TypeWorld and builds together, layer by layer, until it
 * is complete. A blueprint is data: an id, its blocks (relative to the centre column of its place, y = 1 is the first level above the
 * ground) and the land it stands on (the island: placed once by a migration, not part of the idea). The place itself (the origin) and the
 * state of a blueprint (active, done) live in the database table community_ideas, so a blueprint can be put somewhere else for a test.
 *
 * The server decides what may be built inside the area of an active blueprint (`communityVerdict`): a cell of the blueprint takes exactly
 * its type and turn, any other cell of the area takes nothing. Progress is counted by the server from the blocks that really stand.
 *
 * D215: the blueprints form a queue (the order of this registry, stored as community_ideas.ord): the one being built is 'active', the next
 * ones are 'waiting' with their islands locked, and the finish of one activates the next. The lighthouse is drawn here; the others are in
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

type Put = (x: number, y: number, z: number, type: string, rot?: number) => void;

/** a tiny drawing helper: later pieces replace earlier ones in the same cell */
class Drawing {
  private readonly cells = new Map<string, CommunityBlock>();
  readonly put: Put = (x, y, z, type, rot = 0) => {
    this.cells.set(`${x},${y},${z}`, { x, y, z, type, rot });
  };
  has(x: number, y: number, z: number): boolean {
    return this.cells.has(`${x},${y},${z}`);
  }
  blocks(): CommunityBlock[] {
    return [...this.cells.values()].sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  }
}

/** the cells of a shape that have a neighbour outside it (the wall) and those inside (the floor) */
function outline(inside: (x: number, z: number) => boolean, half: number): { wall: Array<[number, number]>; floor: Array<[number, number]> } {
  const wall: Array<[number, number]> = [];
  const floor: Array<[number, number]> = [];
  for (let x = -half; x <= half; x++)
    for (let z = -half; z <= half; z++) {
      if (!inside(x, z)) continue;
      if (inside(x + 1, z) && inside(x - 1, z) && inside(x, z + 1) && inside(x, z - 1)) floor.push([x, z]);
      else wall.push([x, z]);
    }
  return { wall, floor };
}

/** the rotation of a stair that rises towards (dx, dz): rot 0 rises towards -z, and each quarter turn goes on towards -x, +z, +x */
const riseRot = (dx: number, dz: number): number => (Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 1 : 3) : dz < 0 ? 0 : 2);

/**
 * A spiral ledge round the inside of a tower: the cells of the ring along the wall, once round, rising from `y0` to `y1`. A step up is a
 * stairs block turned along the way, a level stretch is a block of polished stone; every cell touches the wall, so it can be built in any order.
 * `door` is the ring cell in front of the entrance (left free); the walk starts after it and goes clockwise.
 */
function spiral(d: Drawing, ring: Array<[number, number]>, y0: number, y1: number, door: [number, number]): void {
  const turn = (c: [number, number]): number => Math.atan2(c[1], c[0]);
  const from = turn(door);
  const path = ring
    .filter(([x, z]) => x !== door[0] || z !== door[1])
    .map((c) => ({ c, a: (from - turn(c) + 4 * Math.PI) % (2 * Math.PI) }))
    .sort((p, q) => p.a - q.a)
    .map((p) => p.c);
  const level = (k: number): number => y0 + Math.floor((k * (y1 - y0)) / (path.length - 1));
  path.forEach(([x, z], k) => {
    const y = level(k);
    const [px, pz] = path[Math.max(0, k - 1)]!;
    const [nx, nz] = path[Math.min(path.length - 1, k + 1)]!;
    if (k === 0 || y > level(k - 1)) d.put(x, y, z, "stairs_stone", k === 0 ? riseRot(nx - x, nz - z) : riseRot(x - px, z - pz));
    else d.put(x, y, z, "polished_stone");
  });
}

/**
 * The Lighthouse of Alexandria (the Pharos): a tall square tower with a hall, two storeys and a spiral stair inside, an octagonal middle tier
 * and a round upper tier with their own stairs and rooms, a lantern with a fire and a crown on top, on a small island with a walled terrace,
 * a gate, a path, palms and a well. Walls are one block thick; every floor is a block that the next level stands on. Everything uses ordinary
 * blocks that nobody has to unlock.
 */
function lighthouse(): CommunityDesign {
  const d = new Drawing();
  // the island first: the details below stand on it (about 29 x 19, sand and gravel at the shore, rocky ground under the tower, grass and meadow)
  const island: CommunityLand[] = [];
  for (let x = -14; x <= 14; x++)
    for (let z = -9; z <= 9; z++) {
      const r = Math.hypot(x / 14.5, z / 9.5) + 0.07 * Math.sin(x * 0.9) + 0.06 * Math.cos(z * 1.3 + x * 0.3);
      if (r > 1) continue;
      const podium = Math.abs(x) <= 8 && Math.abs(z) <= 8 && Math.abs(x) + Math.abs(z) <= 13;
      island.push({ x, z, type: r > 0.9 ? "sand" : r > 0.8 && (x + 2 * z) % 3 === 0 ? "gravel" : podium ? "rocky_ground" : (x * 7 + z * 13) % 5 === 0 ? "meadow" : "grass" });
    }
  // no stray bit of shore: a cell needs two land neighbours
  const has = new Set(island.map((l) => `${l.x},${l.z}`));
  const near = (l: CommunityLand): number => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => has.has(`${l.x + dx!},${l.z + dz!}`)).length;
  const land = island.filter((l) => near(l) >= 2);
  const onLand = new Set(land.map((l) => `${l.x},${l.z}`));
  /** puts a block only where the island is (the edge of the terrace may reach the sea) */
  const ground = (x: number, y: number, z: number, type: string, rot = 0): void => {
    if (onLand.has(`${x},${z}`)) d.put(x, y, z, type, rot);
  };

  // the first tier: a square 11 wide, 14 high; a plinth of dressed stone, limestone above, lighter belts, corner posts
  const H1 = 5;
  const square = outline((x, z) => Math.abs(x) <= H1 && Math.abs(z) <= H1, H1);
  for (let y = 1; y <= 14; y++)
    for (const [x, z] of square.wall) {
      const corner = Math.abs(x) === H1 && Math.abs(z) === H1;
      const belt = y === 5 || y === 10 || y === 14;
      d.put(x, y, z, corner || y <= 2 ? "stone_bricks" : belt ? "travertine" : "limestone");
    }
  // the floors: the roof of the tier, and a wooden floor at the belts (y = 5 and 10) over the middle, so there are a hall and two storeys
  for (const [x, z] of square.floor) d.put(x, 14, z, "limestone");
  for (const y of [5, 10]) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) d.put(x, y, z, "parquet");
  // windows on the four faces, the door and its arch on the front (+z), three steps and two lamps before it
  for (const y of [3, 7, 12])
    for (const o of [-2, 2]) {
      d.put(o, y, H1, "window_wood");
      d.put(o, y, -H1, "window_wood");
      d.put(H1, y, o, "window_wood");
      d.put(-H1, y, o, "window_wood");
    }
  for (const y of [7, 12]) {
    d.put(0, y, -H1, "window_wood");
    d.put(H1, y, 0, "window_wood");
    d.put(-H1, y, 0, "window_wood");
  }
  d.put(0, 7, H1, "window_wood");
  d.put(0, 1, H1, "door_wood", 0);
  d.put(0, 2, H1, "arch_stone", 0);
  for (const x of [-1, 0, 1]) d.put(x, 1, H1 + 1, "stairs_stone", 0);
  // a railing round the top of the first tier, a column and a torch on each corner
  for (let k = -H1 + 1; k <= H1 - 1; k++) {
    d.put(k, 15, H1, "fence_iron", 0);
    d.put(k, 15, -H1, "fence_iron", 0);
    d.put(H1, 15, k, "fence_iron", 1);
    d.put(-H1, 15, k, "fence_iron", 1);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      d.put(sx * H1, 15, sz * H1, "column_white");
      d.put(sx * H1, 16, sz * H1, "torch");
    }
  // inside: the stair winds up along the wall (the cell before the door stays free), the hall has a fireplace and seats, the storeys a bed and a study
  const ring1: Array<[number, number]> = [];
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) if (Math.max(Math.abs(x), Math.abs(z)) === 4) ring1.push([x, z]);
  spiral(d, ring1, 1, 14, [0, 4]);
  // a post in each inner corner carries every floor, so the floors read as resting on something
  for (const sx of [-3, 3])
    for (const sz of [-3, 3]) for (const y of [1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13]) d.put(sx, y, sz, "column_white");
  d.put(0, 1, -3, "fireplace", 2);
  d.put(-2, 1, -2, "armchair", 3);
  d.put(2, 1, -2, "armchair", 1);
  d.put(0, 1, 0, "dining_table");
  d.put(-1, 1, 0, "chair", 3);
  d.put(1, 1, 0, "chair", 1);
  d.put(-3, 1, 1, "floor_lamp");
  d.put(3, 1, 1, "houseplant");
  d.put(3, 1, -1, "barrel");
  d.put(-3, 1, -1, "wooden_crate");
  d.put(-3, 6, 0, "bed", 2);
  d.put(3, 6, 0, "wardrobe", 2);
  d.put(2, 6, 2, "floor_lamp");
  d.put(0, 6, 0, "dining_table");
  d.put(0, 6, 1, "chair", 0);
  d.put(-3, 11, 0, "wardrobe", 2);
  d.put(0, 11, 0, "dining_table");
  d.put(-1, 11, 0, "armchair", 3);
  d.put(2, 11, 2, "sofa", 0);
  d.put(-2, 11, 2, "houseplant");
  d.put(2, 11, -2, "floor_lamp");

  // the second tier: an octagon 7 wide, 8 high, a lighter stone, a belt of dressed stone at its foot and head; a door from the terrace
  const octagon = outline((x, z) => Math.abs(x) <= 3 && Math.abs(z) <= 3 && Math.abs(x) + Math.abs(z) <= 4, 3);
  for (let y = 15; y <= 22; y++)
    for (const [x, z] of octagon.wall) d.put(x, y, z, y === 15 || y === 22 ? "stone_bricks" : "travertine");
  for (const [x, z] of octagon.floor) d.put(x, 22, z, "travertine");
  for (const [x, z] of [[0, -3], [3, 0], [-3, 0]] as Array<[number, number]>) {
    d.put(x, 18, z, "window_wood");
    d.put(x, 20, z, "window_wood");
  }
  d.put(0, 18, 3, "window_wood");
  d.put(0, 15, 3, "door_wood", 0);
  d.put(0, 16, 3, "arch_stone", 0);
  const ring2 = octagon.floor.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => octagon.wall.some(([wx, wz]) => wx === x + dx! && wz === z + dz!)));
  spiral(d, ring2, 15, 22, [0, 2]);
  d.put(0, 15, 0, "dining_table");
  d.put(-1, 15, 0, "chair", 3);
  d.put(1, 15, 0, "chair", 1);
  d.put(0, 15, -1, "floor_lamp");

  // the third tier: round, 5 wide, 6 high, white marble, with a gallery round its top; a door from the roof of the second
  const round = outline((x, z) => Math.abs(x) <= 2 && Math.abs(z) <= 2 && Math.abs(x) + Math.abs(z) <= 3, 2);
  for (let y = 23; y <= 28; y++) for (const [x, z] of round.wall) d.put(x, y, z, y === 23 || y === 28 ? "stone_bricks" : "marble");
  for (const [x, z] of round.floor) d.put(x, 28, z, "marble");
  for (const [x, z] of [[0, -2], [2, 0], [-2, 0]] as Array<[number, number]>) d.put(x, 25, z, "window_white");
  d.put(0, 25, 2, "window_white");
  d.put(0, 23, 2, "door_wood", 0);
  d.put(0, 24, 2, "arch_stone", 0);
  const ring3 = round.floor.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) === 1);
  spiral(d, ring3, 23, 28, [0, 1]);
  d.put(0, 23, 0, "floor_lamp");
  for (const [x, z] of round.wall) if (Math.abs(x) === 2 || Math.abs(z) === 2) d.put(x, 29, z, "fence_iron", Math.abs(x) === 2 ? 1 : 0);

  // the lantern: a glass cage with the fire inside, a marble roof, a column, the dome and a flame on the very top
  for (const [x, z] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as Array<[number, number]>) {
    d.put(x, 29, z, "glass_block");
    d.put(x, 30, z, "glass_block");
  }
  d.put(0, 29, 0, "fireplace", 2);
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) d.put(x, 31, z, "marble");
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) d.put(x, 32, z, "column_white");
  d.put(0, 32, 0, "column_white");
  d.put(0, 33, 0, "dome_marble");
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) d.put(x, 33, z, "torch");

  // the island: a terrace wall round the tower (a gate in front with two pillars and a lintel), a path to the shore, lamps, benches,
  // palms, bushes, a well and boulders at the shore
  for (let k = -7; k <= 7; k++)
    for (const [x, z] of [[k, 7], [k, -7], [7, k], [-7, k]] as Array<[number, number]>) {
      if (z === 7 && Math.abs(x) <= 1) continue;
      ground(x, 1, z, "stone_bricks");
      if (Math.abs(x) === 7 && Math.abs(z) === 7) ground(x, 2, z, "column_white");
      else if ((x + z) % 2 === 0) ground(x, 2, z, "fence_iron", z === 7 || z === -7 ? 0 : 1);
    }
  for (const sx of [-2, 2]) for (let y = 1; y <= 4; y++) ground(sx, y, 7, "column_white");
  for (const sx of [-2, 2]) ground(sx, 5, 7, "torch");
  for (let z = 6; z <= 9; z++) for (const x of [-1, 0, 1]) if (z > 6) ground(x, 1, z, "cobble_pavers");
  for (const x of [-3, 3]) {
    ground(x, 1, 6, "street_lamp");
    ground(x, 1, 8, "street_lamp");
    ground(x * 2, 1, 6, "bench", x < 0 ? 2 : 2);
  }
  for (const [x, z] of [[-11, -3], [11, 2], [-9, 6], [10, -5], [12, 5]] as Array<[number, number]>) ground(x, 1, z, "palm_tree");
  for (const [x, z] of [[-8, -6], [9, 6], [-11, 2], [8, -7], [-6, 8], [6, -8]] as Array<[number, number]>) ground(x, 1, z, "bush");
  ground(-9, 1, 3, "water_well");
  for (const [x, z] of [[-12, 0], [12, -1], [0, -9], [-5, 9], [4, 9]] as Array<[number, number]>) ground(x, 1, z, "boulder");
  for (const [x, z] of [[-10, 5], [10, 4], [-4, -8], [5, -8]] as Array<[number, number]>) ground(x, 1, z, "flower_bed");
  ground(0, 1, -8, "anchor");

  return { blocks: d.blocks(), island: land };
}

/** the island's land of a blueprint at a place, as runs along x (z, x0, x1) from the generated data: no drawing */
export const communityIslandRuns = (id: string, o: CommunityOrigin): Array<[number, number, number]> =>
  (COMMUNITY_ISLAND_RUNS[id] ?? []).map(([z, x0, x1]) => [z + o.z, x0 + o.x, x1 + o.x]);

/** the rectangle round the island's land (the blueprint's area for reading the world; what is kept is the land's columns) */
function islandArea(id: string): CommunityBlueprint["area"] {
  const runs = COMMUNITY_ISLAND_RUNS[id] ?? [];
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

const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
/** indexes made on first use: each blueprint's cells (draws it) and the columns of its island (what it keeps for itself; the sea round it stays free) */
const cellIndexes = new Map<string, Map<string, CommunityBlock>>();
function cellsOf(bp: CommunityBlueprint): Map<string, CommunityBlock> {
  let i = cellIndexes.get(bp.id);
  if (!i) cellIndexes.set(bp.id, (i = new Map(bp.blocks.map((c) => [cellKey(c.x, c.y, c.z), c]))));
  return i;
}
const columnIndexes = new Map<string, Set<string>>();
function columnsOf(bp: CommunityBlueprint): Set<string> {
  let i = columnIndexes.get(bp.id);
  if (!i) columnIndexes.set(bp.id, (i = new Set((COMMUNITY_ISLAND_RUNS[bp.id] ?? []).flatMap(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, k) => `${x0 + k},${z}`)))));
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
export const inCommunityArea = (bp: CommunityBlueprint, o: CommunityOrigin, x: number, z: number): boolean => columnsOf(bp).has(`${x - o.x},${z - o.z}`);

/** the block the blueprint wants in a world cell (type and turn), if it has one there */
export const communityWant = (bp: CommunityBlueprint, o: CommunityOrigin, x: number, y: number, z: number): CommunityBlock | undefined => {
  if (!inCommunityArea(bp, o, x, z)) return undefined;
  const b = cellsOf(bp).get(cellKey(x - o.x, y, z - o.z));
  return b && { ...b, x, z };
};

/** the world columns of the blueprint's own blocks (kept for good once it is finished) */
export const communityColumns = (bp: CommunityBlueprint, o: CommunityOrigin): Array<[number, number]> => {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const b of bp.blocks) {
    const k = `${b.x},${b.z}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([b.x + o.x, b.z + o.z]);
    }
  }
  return out;
};

/**
 * What a build at a world cell may be under an active blueprint: "outside" (not on its island: the blueprint has nothing to say), "ok" (its
 * block of that cell; the turn is set to the blueprint's by the server and by the page, so a wrong turn is not a reason to refuse) or "wrong"
 * (on its island, but not that block: another material, or a cell that is not in the blueprint).
 */
export function communityVerdict(bp: CommunityBlueprint, o: CommunityOrigin, x: number, y: number, z: number, type: string, _rot?: number): "outside" | "ok" | "wrong" {
  if (!inCommunityArea(bp, o, x, z)) return "outside";
  const want = cellsOf(bp).get(cellKey(x - o.x, y, z - o.z));
  return want && want.type === type ? "ok" : "wrong";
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
