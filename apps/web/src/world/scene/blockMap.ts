import { blockType, cellKey, chunkKey, chunkOf, FLOOR_HEIGHT, restsOnFloor, slotOf } from "@typeguru/core";

/** The blocks of TypeWorld that are loaded in the page: by cell, by id, by chunk and by the unit of a mesh (a type in a region). No drawing here. */

export interface Block {
  id: number;
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** the level of the sea's surface */
export const WATER_Y = 0.85;
/** cells per side of a mesh region (4Г—4 chunks) */
export const REGION = 64;
export const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/** the region of `REGION` cells a side a cell belongs to */
export const regionOf = (b: { x: number; z: number }): string => `${Math.floor(b.x / REGION)}:${Math.floor(b.z / REGION)}`;
/** a block type and a region of REGIONГ—REGION cells: the unit of a mesh, so the camera skips regions out of view */
export function groupOf(b: { x: number; z: number; type: string }): string {
  // A portal may straddle a region boundary. Regroup only this rare type on edits.
  if (b.type === "magic_portal") return "magic_portal|0:0";
  return `${b.type}|${regionOf(b)}`;
}

/** the chunks a rectangle of cells touches */
export function* chunkRange(x0: number, x1: number, z0: number, z1: number): Generator<[number, number]> {
  for (let cx = chunkOf(x0); cx <= chunkOf(x1); cx++) for (let cz = chunkOf(z0); cz <= chunkOf(z1); cz++) yield [cx, cz];
}

/** a full opaque cube hides what it touches */
const solidCache = new Map<string, boolean>();
export const solid = (type: string): boolean => {
  let v = solidCache.get(type);
  if (v === undefined) {
    const t = blockType(type);
    v = !!t && t.shape === "cube" && !t.faces.some((f) => f.p === "glass" || f.p === "light");
    solidCache.set(type, v);
  }
  return v;
};

export class BlockMap {
  /** the blocks that take a whole cell */
  readonly cells = new Map<string, Block>();
  /** D154: wall decor, up to one per wall of a cell (a cell holds either a whole-cell block or decor) */
  readonly decor = new Map<string, Block[]>();
  readonly byId = new Map<number, Block>();
  readonly byGroup = new Map<string, Set<Block>>();
  readonly byChunk = new Map<string, Set<Block>>();

  readonly has = (x: number, y: number, z: number): boolean => this.cells.has(cellKey(x, y, z)) || this.decor.has(cellKey(x, y, z));
  /** the block in a cell: the whole-cell one, else a piece of its decor */
  readonly blockAt = (x: number, y: number, z: number): Block | undefined => this.cells.get(cellKey(x, y, z)) ?? this.decor.get(cellKey(x, y, z))?.[0];
  readonly blockInSlot = (x: number, y: number, z: number, decorRot?: number): Block | undefined => {
    if (decorRot === undefined) return this.blockAt(x, y, z);
    const key = cellKey(x, y, z);
    return this.cells.get(key) ?? this.decor.get(key)?.find(b => b.rot === decorRot);
  };
  /** D154: the turns of the decor in a cell */
  readonly decorRots = (x: number, y: number, z: number): number[] => this.decor.get(cellKey(x, y, z))?.map((b) => b.rot) ?? [];
  occupants(key: string): Block[] {
    const whole = this.cells.get(key);
    return whole ? [whole] : (this.decor.get(key) ?? []);
  }
  readonly blockById = (id: number): Block | undefined => this.byId.get(id);

  /** puts a block in its cell; whatever clashes with it was taken out before */
  put(b: Block): void {
    const key = cellKey(b.x, b.y, b.z);
    if (slotOf(b.type, b.rot) === 0) this.cells.set(key, b);
    else this.decor.set(key, [...(this.decor.get(key) ?? []), b]);
    this.byId.set(b.id, b);
    const g = groupOf(b);
    let set = this.byGroup.get(g);
    if (!set) this.byGroup.set(g, (set = new Set()));
    set.add(b);
    const ck = chunkKey(chunkOf(b.x), chunkOf(b.z));
    let inChunk = this.byChunk.get(ck);
    if (!inChunk) this.byChunk.set(ck, (inChunk = new Set()));
    inChunk.add(b);
  }

  take(b: Block): void {
    this.byId.delete(b.id);
    const key = cellKey(b.x, b.y, b.z);
    if (this.cells.get(key) === b) this.cells.delete(key);
    const rest = this.decor.get(key)?.filter((o) => o !== b);
    if (rest?.length) this.decor.set(key, rest);
    else this.decor.delete(key);
    this.byGroup.get(groupOf(b))?.delete(b);
    this.byChunk.get(chunkKey(chunkOf(b.x), chunkOf(b.z)))?.delete(b);
  }

  /**
   * 2026-12-22: the loaded blocks of some chunks. What is looked for again and again (in view, on the monument's land) goes through these,
   * not through every loaded block: its cost follows the view, not the size of the world.
   */
  *ofChunks(keys: Iterable<readonly [number, number]>): Generator<Block> {
    for (const [cx, cz] of keys) yield* this.byChunk.get(chunkKey(cx, cz)) ?? [];
  }

  /** D162: street furniture on a road, a pavement or a floor is drawn resting on its top, in the cell below its own */
  drop(b: { x: number; y: number; z: number; type: string }): number {
    return restsOnFloor(b.type, this.cells.get(cellKey(b.x, b.y - 1, b.z))?.type) ? FLOOR_HEIGHT - 1 : 0;
  }

  /** the highest layer with a block in the loaded area (where a cutaway starts) */
  topLayer(): number {
    let top = 0;
    for (const b of this.cells.values()) if (b.y > top) top = b.y;
    return top;
  }
}
