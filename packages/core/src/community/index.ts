/**
 * Shared monuments of TypeWorld (TG_012, D168): everybody's lessons build them, block by block. Each monument is a deterministic list of
 * cells (land first, then layer by layer from the bottom), so the Worker places exactly the same cells in the same order on every run.
 * What is built, its drawings and its cells are in the private folder (D262, D263; wonders.ts finds them). Drawing takes seconds of CPU, so the
 * finished lists are kept there too (`npm run community:land`; a test keeps the two equal) and the Worker never draws. Nobody may build or destroy inside a monument's zone (the zones are reserved by migration 0034).
 */
import { buildingParts, columnsOf, ringColumns, runsOf, wallColumns, type BuildingParts } from "../sharedBuildings.js";
import { KEPT_BUILDS } from "./kept.js";
import { KEPT_PARTS } from "./land.data.js";
import { packedTypeAt, unpackCells, type PackedCells } from "./packed.js";
import { WONDERS } from "./wonders.js";
export { KEPT_BUILDS } from "./kept.js";
export { packCells, unpackCells, type PackedCells } from "./packed.js";

/** the parts of every shared wonder and of the buildings kept by hand */
export const WONDER_PARTS: Readonly<Record<string, BuildingParts>> = { ...WONDERS.parts, ...KEPT_PARTS };

export interface MonumentCell {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

export interface Monument {
  slug: string;
  /**
   * D261: the name board, its last block (not part of the drawing): outside, in open sight, on a column of its own land. The official name is
   * written on it when it is placed; the interface never tells it before. None: finished before there were boards.
   */
  board?: { x: number; y: number; z: number; name: string };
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
   * the cell count the price is measured on when it is not the design's own: the first one keeps the price of its first, solid design
   * (owner, 2026-12-15: the rooms make fewer blocks, the building speed stays)
   */
  priceCells?: number;
  /**
   * D260: its canals and pools are part of it. The open water between its parts (`innerWater`) is closed with its land, and stays closed when it
   * is finished, or anybody could fill them with earth.
   */
  water?: true;
}

/**
 * The pace (owner, 2026-12-13): the first monument takes about a week at the typing volume measured on 2026-12-13 (about 120 000 characters
 * a day), every next one longer by its factor; more typists simply build faster. A block costs that many characters.
 * Owner, 2026-12-14: about 40% slower (`slower`: the building speed × 0.6, a block costs 1/0.6 as much); blocks already placed stay, the
 * monument being built takes the new price from its next run (worker community.ts).
 * Owner, 2026-12-15: half as fast again (0.6 -> 0.3): the rooms of the first one left fewer blocks, and the typing volume grew to about 150 000 a day.
 * Owner, 2026-12-18: 20% slower again (0.3 -> 0.24), with a new order and factors (migration 0050).
 * Owner, 2026-12-21: half as fast (0.24 -> 0.12), every other coefficient unchanged (D212); the monument being built takes the new price from its next run.
 * The factors and their reasons are beside the list in the private folder (D214).
 */
export const COMMUNITY = { dailyChars: 120_000, baseDays: 7, slower: 0.12 } as const;

/** in the order of the campaign; none in a checkout without the private folder (wonders.ts) */
export const MONUMENTS: readonly Monument[] = WONDERS.monuments;
export const monument = (slug: string): Monument | undefined => MONUMENTS.find((m) => m.slug === slug);
export const inZone = (m: Monument, x: number, z: number): boolean => x >= m.zone.x0 && x <= m.zone.x1 && z >= m.zone.z0 && z <= m.zone.z1;

/** characters per block of a monument with `total` cells */
export const monumentPrice = (m: Monument, total: number): number =>
  Math.max(1, Math.round((COMMUNITY.dailyChars * COMMUNITY.baseDays * m.factor) / COMMUNITY.slower / Math.max(1, m.priceCells ?? total)));

const keptCells = (slug: string): PackedCells | undefined => WONDERS.cells[slug];
const cache = new Map<string, MonumentCell[]>();

/** the open water of a monument that keeps it: the empty columns with cells of the monument on both sides along x and along z */
function innerWater(slug: string, cells: readonly MonumentCell[]): Array<[number, number]> {
  if (!monument(slug)?.water) return [];
  const own = new Set<string>();
  const alongX = new Map<number, [number, number]>();
  const alongZ = new Map<number, [number, number]>();
  const widen = (ends: Map<number, [number, number]>, line: number, at: number) => {
    const e = ends.get(line);
    ends.set(line, e ? [Math.min(e[0], at), Math.max(e[1], at)] : [at, at]);
  };
  for (const c of cells) {
    own.add(`${c.x},${c.z}`);
    widen(alongX, c.z, c.x);
    widen(alongZ, c.x, c.z);
  }
  const out: Array<[number, number]> = [];
  for (const [z, [x0, x1]] of alongX)
    for (let x = x0; x <= x1; x++) {
      const e = alongZ.get(x);
      if (e && z > e[0] && z < e[1] && !own.has(`${x},${z}`)) out.push([x, z]);
    }
  return out;
}

/** the columns a monument stands on (its land and everything on it, and the water it keeps): reserved once its design is approved */
export function monumentFootprint(slug: string, cells = monumentCells(slug)): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const c of cells) {
    const key = `${c.x},${c.z}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([c.x, c.z]);
    }
  }
  return [...out, ...innerWater(slug, cells)];
}

/**
 * D188: the columns that stay kept once a monument is finished: those with a block above the ground (the structure, and the ground under
 * it, which carries it), plants and stones aside (D205). The land around it (columns with only ground and such plants) opens for building
 * and removing. The water it keeps stays closed too.
 */
export const monumentStructure = (slug: string, cells = monumentCells(slug)): Array<[number, number]> => [...wallColumns(cells), ...innerWater(slug, cells)];

/** the columns of a monument that open when it is finished (its footprint without the structure's columns) */
export function monumentOpening(slug: string): Array<[number, number]> {
  const keep = new Set(monumentStructure(slug).map(([x, z]) => `${x},${z}`));
  return monumentFootprint(slug).filter(([x, z]) => !keep.has(`${x},${z}`));
}

/** the drawn cells of a monument with its name board, if it has one, as the last */
export const withBoard = (m: Monument, drawn: readonly MonumentCell[]): MonumentCell[] => m.board ? [...drawn, { x: m.board.x, y: m.board.y, z: m.board.z, type: "name_board", rot: 0 }] : [...drawn];

/** the cells of a monument in the order they are placed (empty for one not designed yet) */
export function monumentCells(slug: string): readonly MonumentCell[] {
  let list = cache.get(slug);
  if (!list) {
    const m = monument(slug);
    const kept = keptCells(slug);
    list = m && kept ? withBoard(m, unpackCells(m.zone, kept)) : [];
    cache.set(slug, list);
  }
  return list;
}

/** the type of the block placed when `placed` blocks stand; undefined when none is left (cheap: the list is not unpacked) */
export const monumentTypeAt = (slug: string, placed: number): string | undefined => {
  const kept = keptCells(slug);
  if (!kept) return undefined;
  return packedTypeAt(kept, placed) ?? (monument(slug)?.board && placed === kept.levels.reduce((sum, n) => sum + n, 0) ? "name_board" : undefined);
};

/**
 * D237: the parts of every approved monument and of the buildings kept by hand (kept.ts: only their columns are known, and no land of their own).
 * The Worker serves the written copy (land.data.ts and the private data; by `npm run community:land`; a test keeps the two equal).
 */
export const wonderParts = (cellsOf: (slug: string) => readonly MonumentCell[] = monumentCells): Record<string, BuildingParts> => ({
  ...Object.fromEntries(
    MONUMENTS.filter((m) => m.ready).map((m) => {
      const cells = cellsOf(m.slug);
      return [m.slug, buildingParts(monumentFootprint(m.slug, cells), cells, innerWater(m.slug, cells))];
    }),
  ),
  ...Object.fromEntries(Object.entries(KEPT_BUILDS).map(([slug, walls]) => [slug, { island: [], walls: walls.map(([z, x0, x1]): [number, number, number] => [z, x0, x1]), ring: runsOf(ringColumns(columnsOf(walls))) }])),
});
