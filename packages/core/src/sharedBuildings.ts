import { blockType, isRoadway, isSeaLevel, type BlockShape } from "./world.js";
import { SIDES4 } from "./world/grid.js";

/**
 * D237: the ONE rule for every building that everybody shares: the wonders, the buildings kept by hand, the community buildings (waiting, being
 * built, finished). The Worker and the page ask the same `sharedRule`; a new shared building gets the rule by having its parts, nothing else.
 *
 *   walls   what stands (plants and stones are part of the island): closed for good, with the ground under it
 *   ring    one row of cells round the walls: closed for good; where it is water, land may be added (and is closed from then on)
 *   island  the rest of its land: closed while the building waits or is built, ordinary land once it is finished
 *
 * Everything else, the sea beside the island included, is ordinary world. An administrator in admin mode is not asked (D228). The database closes
 * walls and unfinished islands too (community_reserved, the world trigger); the ring and a community building in progress are this rule's alone.
 */

/** columns as runs along x: [z, x0, x1], inclusive */
export type Runs = ReadonlyArray<readonly [number, number, number]>;
export interface BuildingParts {
  island: Runs;
  walls: Runs;
  ring: Runs;
}
export interface SharedBuilding extends BuildingParts {
  id: string;
  done: boolean;
  /** where the parts are counted from (none: world columns) */
  at?: { x: number; z: number };
  /** a community building in progress: its own block of a cell, which is the one thing that may be built there */
  wants?: (x: number, y: number, z: number) => { type: string; rot: number } | undefined;
}

export type Restriction =
  | { code: "ZONE_RESERVED" }
  /** the island of a community building in progress: only its own block of the cell; `wanted` is that block ("" when the cell stays empty) */
  | { code: "COMMUNITY_BLUEPRINT"; wanted: string }
  /** the land of that island stays */
  | { code: "COMMUNITY_LAND" };

/** which part of the building a column belongs to, as far as it is closed (null: none of its business) */
export function placeIn(b: SharedBuilding, x: number, z: number): "walls" | "island" | "ring" | null {
  const dx = x - (b.at?.x ?? 0);
  const dz = z - (b.at?.z ?? 0);
  if (inRuns(b.walls, dx, dz)) return "walls";
  if (!b.done && inRuns(b.island, dx, dz)) return "island";
  return inRuns(b.ring, dx, dz) ? "ring" : null;
}

/** why an ordinary person may not make a change (null: no shared building says no). `type`: the block to build, or the one that stands there with its turn `rot` */
export function sharedRule(buildings: readonly SharedBuilding[], op: { kind: "build" | "destroy"; x: number; y: number; z: number; type: string; rot?: number }): Restriction | null {
  for (const b of buildings) {
    const place = placeIn(b, op.x, op.z);
    if (!place) continue;
    if (place === "ring") {
      if (op.kind === "build" && op.y === 0 && blockType(op.type)?.terrain && !isSeaLevel(op.type)) continue;
      return { code: "ZONE_RESERVED" };
    }
    if (b.done || !b.wants) return { code: "ZONE_RESERVED" };
    const own = b.wants(op.x, op.y, op.z);
    if (op.kind === "build") return own?.type === op.type ? null : { code: "COMMUNITY_BLUEPRINT", wanted: own?.type ?? "" };
    if (op.y === 0) return { code: "COMMUNITY_LAND" };
    // what is not the building's own (another block, or its block turned wrong, which does not count) only stands in its way
    if (own?.type === op.type && (op.rot === undefined || own.rot === op.rot)) return { code: "ZONE_RESERVED" };
  }
  return null;
}

/** does a rectangle (a home's plot) take any closed column */
export function touchesShared(buildings: readonly SharedBuilding[], r: { x0: number; z0: number; x1: number; z1: number }): boolean {
  for (let z = r.z0; z <= r.z1; z++) for (let x = r.x0; x <= r.x1; x++) if (buildings.some((b) => placeIn(b, x, z))) return true;
  return false;
}

/** D205: plants and stones are part of the land they stand on, not of the building */
const LAND_SHAPES: ReadonlySet<BlockShape> = new Set<BlockShape>(["treeOak", "treePine", "treeBirch", "treePalm", "deadTree", "flowers", "bush", "cactus", "boulder", "mushroom"]);
const ROUND = [...SIDES4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** the columns of the walls of a design */
export function wallColumns(blocks: Iterable<{ x: number; y: number; z: number; type: string }>): Array<[number, number]> {
  const out = new Map<string, [number, number]>();
  for (const b of blocks) if (b.y >= 1 && !LAND_SHAPES.has(blockType(b.type)!.shape)) out.set(`${b.x},${b.z}`, [b.x, b.z]);
  return [...out.values()];
}

/**
 * The row of cells round the walls, corners included. A road of the building may be carried on by anybody's road (Tower Bridge would lead nowhere
 * otherwise): the cell straight beside a road column stays open, unless something else of the building is straight beside it too.
 */
export function ringColumns(walls: ReadonlyArray<readonly [number, number]>, isRoad: (x: number, z: number) => boolean = () => false): Array<[number, number]> {
  const own = new Set(walls.map(([x, z]) => `${x},${z}`));
  const out = new Map<string, [number, number]>();
  for (const [wx, wz] of walls)
    for (const [dx, dz] of ROUND) {
      const [x, z] = [wx + dx, wz + dz];
      if (own.has(`${x},${z}`)) continue;
      const beside = SIDES4.map(([ax, az]) => [x + ax, z + az] as const).filter(([bx, bz]) => own.has(`${bx},${bz}`));
      if (beside.length && beside.every(([bx, bz]) => isRoad(bx, bz))) continue;
      out.set(`${x},${z}`, [x, z]);
    }
  return [...out.values()];
}

/** the parts of a design, for the generated data (npm run community:land); `water`: open water that stays closed like the walls (D260) */
export function buildingParts(island: ReadonlyArray<readonly [number, number]>, blocks: ReadonlyArray<{ x: number; y: number; z: number; type: string }>, water: ReadonlyArray<readonly [number, number]> = []): BuildingParts {
  const walls = [...wallColumns(blocks), ...water];
  const others = new Set([...blocks.filter((b) => b.y >= 1 && !(b.y === 1 && isRoadway(b.type))).map((b) => `${b.x},${b.z}`), ...water.map(([x, z]) => `${x},${z}`)]);
  return { island: runsOf(island), walls: runsOf(walls), ring: runsOf(ringColumns(walls, (x, z) => !others.has(`${x},${z}`))) };
}

export function runsOf(columns: ReadonlyArray<readonly [number, number]>): Array<[number, number, number]> {
  const runs: Array<[number, number, number]> = [];
  for (const [x, z] of [...columns].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    const last = runs[runs.length - 1];
    if (last && last[0] === z && last[2] >= x - 1) last[2] = Math.max(last[2], x);
    else runs.push([z, x, x]);
  }
  return runs;
}
export const columnsOf = (runs: Runs): Array<[number, number]> => runs.flatMap(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, i): [number, number] => [x0 + i, z]));

/** the rows of a list of runs, made once a list (the lists are constants) */
const rows = new WeakMap<Runs, Map<number, Array<readonly [number, number]>>>();
export function inRuns(runs: Runs, x: number, z: number): boolean {
  let byZ = rows.get(runs);
  if (!byZ) {
    rows.set(runs, (byZ = new Map()));
    for (const [rz, x0, x1] of runs) byZ.set(rz, [...(byZ.get(rz) ?? []), [x0, x1]]);
  }
  return byZ.get(z)?.some(([x0, x1]) => x >= x0 && x <= x1) ?? false;
}
