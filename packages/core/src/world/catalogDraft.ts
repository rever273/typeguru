/** The tools the catalog is written with: the list being filled, the default prices and the two ways to add a block. */
import type { BlockCategory, BlockShape, BlockType, Face, Pattern } from "./blockTypes.js";

export const f = (p: Pattern, c: string, a?: string): Face => (a ? { p, c, a } : { p, c });
/** build prices (D127: a tenth of the spec's defaults, so one lesson of about 150 characters buys about ten blocks) */
export const COST: Record<BlockCategory, number> = { terrain: 10, roads: 10, colors: 10, wood: 12, stone: 15, construction: 15, architecture: 15, decor: 15, nature: 20, letters: 25, fantasy: 20, space: 20, street: 15, harbor: 15, winter: 15, unique: 30, rare: 30, interior: 15 };

export const list: BlockType[] = [];
// every block may be turned (D128): sides, grain, markings and decorations differ by direction
export const add = (id: string, cat: BlockCategory, shape: BlockShape, faces: Face[]): void => {
  list.push({ id, cat, shape, cost: COST[cat], terrain: cat === "terrain", rotatable: true, faces, color: faces[0]!.c, tab: "terrain" });
};
/** a cube-like block: top, sides, bottom */
export const box = (id: string, cat: BlockCategory, side: Face, top: Face = side, bottom: Face = side, shape: BlockShape = "cube") => add(id, cat, shape, [top, side, bottom]);
