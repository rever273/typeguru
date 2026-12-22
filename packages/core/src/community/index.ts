/**
 * Shared monuments of TypeWorld (TG_012, D168): everybody's lessons build them, block by block. Each monument is a deterministic list of
 * cells (land first, then layer by layer from the bottom), computed here so the Worker places exactly the same cells in the same order on
 * every run and a test can check them. Each design lives in its own file next to this one. Nobody may build or destroy inside a monument's zone (the zones are reserved by migration 0034).
 */
import { blockType } from "../world.js";
import { babel } from "./babel.js";
import { colosseum } from "./colosseum.js";
import { colossus } from "./colossus.js";
import { greatWall } from "./great-wall.js";
import { petra } from "./petra.js";
import { sagrada } from "./sagrada.js";
export { LAND_RUNS, MONUMENT_RUNS } from "./land.data.js";
export { KEPT_BUILDS } from "./kept.js";

export interface MonumentCell {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

export interface Monument {
  slug: string;
  /** the order of the campaign: the next starts when the previous is finished */
  ord: number;
  /**
   * Where it stands in the world: the bounds of its cells, inclusive (also in migration 0034). Until the design is approved the whole
   * rectangle is reserved; from then on only the columns of its own cells are (its land with everything on it), so the world may grow
   * right up to its shores.
   */
  zone: { x0: number; z0: number; x1: number; z1: number };
  /** how far it is moved from the coordinates it was designed at (placed a short channel off the existing world, D168) */
  shift: { x: number; z: number };
  /** how much longer than the first one it takes at the same typing volume */
  factor: number;
  /** false: designed but not approved by the owner yet; the campaign waits before it */
  ready: boolean;
  /**
   * the cell count the price is measured on when it is not the design's own: Babel keeps the price of its first, solid design (owner,
   * 2026-12-15: the rooms make fewer blocks, the building speed stays)
   */
  priceCells?: number;
}

/**
 * The pace (owner, 2026-12-13): the first monument takes about a week at the typing volume measured on 2026-12-13 (about 120 000 characters
 * a day), every next one longer by its factor; more typists simply build faster. A block costs that many characters.
 * Owner, 2026-12-14: about 40% slower (`slower`: the building speed × 0.6, a block costs 1/0.6 as much); blocks already placed stay, the
 * monument being built takes the new price from its next run (worker community.ts).
 * Owner, 2026-12-15: half as fast again (0.6 -> 0.3): Babel's rooms left fewer blocks, and the typing volume grew to about 150 000 a day.
 * Owner, 2026-12-18: 20% slower again (0.3 -> 0.24) and a new order and factors (migration 0050): Babel (being built) 1, Petra 1 (the same speed),
 * Colossus 1.3, the Great Wall 1.6 and the Colosseum 2, all against Babel's new pace.
 * Owner, 2026-12-21: half as fast (0.24 -> 0.12), every other coefficient unchanged (D212); the monument being built takes the new price from its next run.
 * Owner, 2026-12-22 (D214): Petra keeps its pace (about 3.5 weeks); factors Colossus 1.6, the Great Wall 1.8, the Colosseum 2.
 */
export const COMMUNITY = { dailyChars: 120_000, baseDays: 7, slower: 0.12 } as const;

export const MONUMENTS: readonly Monument[] = [
  { slug: "babel", ord: 1, zone: { x0: -173, z0: -35, x1: -92, z1: 49 }, shift: { x: 42, z: 160 }, factor: 1, ready: true, priceCells: 67_602 },
  { slug: "petra", ord: 2, zone: { x0: 73, z0: 112, x1: 127, z1: 178 }, shift: { x: 198, z: 40 }, factor: 1, ready: true },
  { slug: "colossus", ord: 3, zone: { x0: 78, z0: -24, x1: 174, z1: 61 }, shift: { x: 72, z: -177 }, factor: 1.6, ready: true },
  { slug: "great_wall", ord: 4, zone: { x0: -98, z0: -144, x1: 166, z1: -69 }, shift: { x: 69, z: 208 }, factor: 1.8, ready: true },
  { slug: "colosseum", ord: 5, zone: { x0: -77, z0: 89, x1: 12, z1: 164 }, shift: { x: -28, z: 312 }, factor: 2, ready: true },
  // D215, D220: approved by the owner on 2026-12-22
  { slug: "sagrada_familia", ord: 6, zone: { x0: -40, z0: 232, x1: 20, z1: 304 }, shift: { x: -10, z: 264 }, factor: 1.6, ready: true },
];
export const monument = (slug: string): Monument | undefined => MONUMENTS.find((m) => m.slug === slug);
export const inZone = (m: Monument, x: number, z: number): boolean => x >= m.zone.x0 && x <= m.zone.x1 && z >= m.zone.z0 && z <= m.zone.z1;

/** characters per block of a monument with `total` cells */
export const monumentPrice = (m: Monument, total: number): number =>
  Math.max(1, Math.round((COMMUNITY.dailyChars * COMMUNITY.baseDays * m.factor) / COMMUNITY.slower / Math.max(1, m.priceCells ?? total)));

/** each design and the bounds it was drawn in (in its own coordinates, before the shift) */
const DESIGNS: Record<string, { draw: () => MonumentCell[]; bounds: Monument["zone"] }> = {
  babel: { draw: babel, bounds: { x0: -225, z0: -200, x1: -129, z1: -104 } },
  colosseum: { draw: colosseum, bounds: { x0: -60, z0: -232, x1: 50, z1: -142 } },
  petra: { draw: petra, bounds: { x0: -132, z0: 66, x1: -61, z1: 142 } },
  colossus: { draw: colossus, bounds: { x0: -2, z0: 150, x1: 118, z1: 240 } },
  great_wall: { draw: greatWall, bounds: { x0: -170, z0: -360, x1: 100, z1: -270 } },
  sagrada_familia: { draw: sagrada, bounds: { x0: -30, z0: -32, x1: 30, z1: 40 } },
};

/** a design's cells where it was drawn (for placing it; the world uses monumentCells) */
export function designCells(slug: string): MonumentCell[] {
  const d = DESIGNS[slug];
  if (!d) return [];
  const b = d.bounds;
  return grounded(d.draw().filter((c) => c.x >= b.x0 && c.x <= b.x1 && c.z >= b.z0 && c.z <= b.z1 && blockType(c.type)));
}
const cache = new Map<string, MonumentCell[]>();

/** only the cells joined to the ground level through their faces (a broken edge may leave a piece touching only by a corner) */
function grounded(cells: MonumentCell[]): MonumentCell[] {
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const all = new Set(cells.map((c) => key(c.x, c.y, c.z)));
  const joined = new Set<string>();
  const stack: MonumentCell[] = [];
  const at = new Map(cells.map((c) => [key(c.x, c.y, c.z), c]));
  for (const c of cells) if (c.y === 0) (joined.add(key(c.x, 0, c.z)), stack.push(c));
  while (stack.length > 0) {
    const c = stack.pop()!;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const k = key(c.x + dx, c.y + dy, c.z + dz);
      if (all.has(k) && !joined.has(k)) {
        joined.add(k);
        stack.push(at.get(k)!);
      }
    }
  }
  return cells.filter((c) => joined.has(key(c.x, c.y, c.z)));
}

/** the columns a monument stands on (its land and everything on it): reserved once its design is approved */
export function monumentFootprint(slug: string): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const c of monumentCells(slug)) {
    const key = `${c.x},${c.z}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([c.x, c.z]);
    }
  }
  return out;
}

/**
 * D205 (owner, 2026-12-20): plants and stones standing on a monument's land are part of the land, not of the structure: they open with it
 * when the monument is finished (trees and flowers around Babel stayed locked).
 */
const LAND_SHAPES: ReadonlySet<string> = new Set(["treeOak", "treePine", "treeBirch", "treePalm", "deadTree", "flowers", "bush", "cactus", "boulder", "mushroom"]);

/**
 * D188: the columns that stay kept once a monument is finished: those with a block above the ground (the structure, and the ground under
 * it, which carries it), plants and stones aside (D205). The land around it (columns with only ground and such plants) opens for building
 * and removing.
 */
export function monumentStructure(slug: string): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const c of monumentCells(slug)) {
    const key = `${c.x},${c.z}`;
    if (c.y >= 1 && !LAND_SHAPES.has(blockType(c.type)?.shape ?? "") && !seen.has(key)) {
      seen.add(key);
      out.push([c.x, c.z]);
    }
  }
  return out;
}

/** the columns of a monument that open when it is finished (its footprint without the structure's columns) */
export function monumentOpening(slug: string): Array<[number, number]> {
  const keep = new Set(monumentStructure(slug).map(([x, z]) => `${x},${z}`));
  return monumentFootprint(slug).filter(([x, z]) => !keep.has(`${x},${z}`));
}

/** the cells of a monument in the order they are placed (empty for one not designed yet) */
export function monumentCells(slug: string): readonly MonumentCell[] {
  let list = cache.get(slug);
  if (!list) {
    const m = monument(slug);
    list = m ? designCells(slug).map((c) => ({ ...c, x: c.x + m.shift.x, z: c.z + m.shift.z })).filter((c) => inZone(m, c.x, c.z)) : [];
    cache.set(slug, list);
  }
  return list;
}


/**
 * The columns of every approved monument as runs along x, [z, x0, x1], sorted by z then x. Computing them draws every design (about two
 * seconds of CPU), so the Worker serves the copy in land.data.ts (written by `npm run community:land`; a test keeps the two equal).
 */
export function landRuns(): Array<[number, number, number]> {
  return runsOf(MONUMENTS.filter((m) => m.ready).flatMap((m) => monumentFootprint(m.slug)));
}

/** D188: per approved monument, its whole footprint and the columns kept after it is finished, as runs (generated into land.data.ts) */
export function monumentRuns(): Record<string, { all: Array<[number, number, number]>; kept: Array<[number, number, number]> }> {
  return Object.fromEntries(MONUMENTS.filter((m) => m.ready).map((m) => [m.slug, { all: runsOf(monumentFootprint(m.slug)), kept: runsOf(monumentStructure(m.slug)) }]));
}

function runsOf(columns: Array<[number, number]>): Array<[number, number, number]> {
  const rows = new Map<number, number[]>();
  for (const [x, z] of columns) (rows.get(z) ?? rows.set(z, []).get(z)!).push(x);
  const runs: Array<[number, number, number]> = [];
  for (const [z, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    let start = xs[0]!;
    for (let i = 1; i <= xs.length; i++)
      if (i === xs.length || xs[i]! > xs[i - 1]! + 1) {
        runs.push([z, start, xs[i - 1]!]);
        start = xs[i]!;
      }
  }
  return runs;
}
