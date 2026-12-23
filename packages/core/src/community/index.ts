/**
 * Shared monuments of TypeWorld (TG_012, D168): everybody's lessons build them, block by block. Each monument is a deterministic list of
 * cells (land first, then layer by layer from the bottom), so the Worker places exactly the same cells in the same order on every run.
 * Each design is drawn in its own file (designs.ts lists them); drawing takes seconds of CPU, so the finished lists are kept in
 * cells.data.ts (`npm run community:land`; a test keeps the two equal) and the Worker never draws. Nobody may build or destroy inside a monument's zone (the zones are reserved by migration 0034).
 */
import { blockType } from "../world.js";
import { MONUMENT_CELLS } from "./cells.data.js";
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

const cache = new Map<string, MonumentCell[]>();

/** the columns a monument stands on (its land and everything on it): reserved once its design is approved */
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
export function monumentStructure(slug: string, cells = monumentCells(slug)): Array<[number, number]> {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (const c of cells) {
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
    const kept = MONUMENT_CELLS[slug];
    list = m && kept ? unpackCells(m.zone, kept) : [];
    cache.set(slug, list);
  }
  return list;
}

/**
 * A list of cells as cells.data.ts keeps it: how many there are on each level (the list goes level by level from 0), then for every cell its
 * place in the zone (two bytes) and its type and turn (one byte), both in base64.
 */
export interface PackedCells {
  types: readonly string[];
  levels: readonly number[];
  places: string;
  kinds: string;
}
type Zone = Monument["zone"];

export function packCells(zone: Zone, cells: readonly MonumentCell[]): PackedCells {
  const width = zone.x1 - zone.x0 + 1;
  const types = [...new Set(cells.map((c) => c.type))];
  const levels: number[] = [];
  const places = new Uint8Array(cells.length * 2);
  const kinds = new Uint8Array(cells.length);
  if (width * (zone.z1 - zone.z0 + 1) > 65_536 || types.length > 64) throw new Error("a monument too large for the packed form");
  let level = 0;
  cells.forEach((c, i) => {
    if (c.y < level) throw new Error("the cells must go level by level");
    level = c.y;
    while (levels.length <= level) levels.push(0);
    levels[level]!++;
    const place = (c.z - zone.z0) * width + (c.x - zone.x0);
    places[i * 2] = place & 255;
    places[i * 2 + 1] = place >> 8;
    kinds[i] = types.indexOf(c.type) * 4 + c.rot;
  });
  const text = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  return { types, levels, places: text(places), kinds: text(kinds) };
}

export function unpackCells(zone: Zone, packed: PackedCells): MonumentCell[] {
  const width = zone.x1 - zone.x0 + 1;
  const places = atob(packed.places);
  const kinds = atob(packed.kinds);
  const out: MonumentCell[] = [];
  packed.levels.forEach((count, y) => {
    for (const end = out.length + count; out.length < end; ) {
      const i = out.length;
      const place = places.charCodeAt(i * 2) + places.charCodeAt(i * 2 + 1) * 256;
      const kind = kinds.charCodeAt(i);
      out.push({ x: zone.x0 + (place % width), y, z: zone.z0 + Math.floor(place / width), type: packed.types[kind >> 2]!, rot: kind & 3 });
    }
  });
  return out;
}

/**
 * The columns of every approved monument as runs along x, [z, x0, x1], sorted by z then x. The Worker serves the
 * copy in land.data.ts (written by `npm run community:land`; a test keeps the two equal).
 */
export function landRuns(cellsOf: (slug: string) => readonly MonumentCell[] = monumentCells): Array<[number, number, number]> {
  return runsOf(MONUMENTS.filter((m) => m.ready).flatMap((m) => monumentFootprint(m.slug, cellsOf(m.slug))));
}

/** D188: per approved monument, its whole footprint and the columns kept after it is finished, as runs (generated into land.data.ts) */
export function monumentRuns(cellsOf: (slug: string) => readonly MonumentCell[] = monumentCells): Record<string, { all: Array<[number, number, number]>; kept: Array<[number, number, number]> }> {
  return Object.fromEntries(MONUMENTS.filter((m) => m.ready).map((m) => [m.slug, { all: runsOf(monumentFootprint(m.slug, cellsOf(m.slug))), kept: runsOf(monumentStructure(m.slug, cellsOf(m.slug))) }]));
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
