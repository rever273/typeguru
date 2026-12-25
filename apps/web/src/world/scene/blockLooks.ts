import { blockType, cellKey, isRoadway, type BlockType } from "@typeguru/core";
import { landShade, RING, warmCorners } from "../ambient";
import { groupOf, SIDES, solid, type Block, type BlockMap } from "./blockMap";
import { cornerOf, turnsCorners } from "../corners";
import type { Cutaway } from "./cutaway";
import { fitOf } from "../fittedPieces";
import { FLAT_REACH, flatFormOf } from "../flatForms";

/** What its neighbours make of each block (hidden, its form, its shade), and which meshes wait for a rebuild because a look may have changed. */

/** what its neighbours make of a block (see BlockLooks.of) */
export interface Look {
  /** closed on all sides by solid cubes: never drawn */
  hidden: boolean;
  /** "" plain, "buried" turf under a solid cap, or a roof/stairs corner "outer:1" etc.: the mesh it is drawn by */
  form: string;
  /** D162: drawn this much lower (street furniture resting on a pavement) */
  drop: number;
  /** contact darkening and land shade, the instance colour */
  tint: number;
  /** Low byte: solid neighbours above in RING order. Next four bits: warm corners. */
  sky: number;
  /** rock fields: the sides that meet the same rock (bits in SIDES order) */
  field: number;
  /** nothing on top (a grass tuft may grow there) */
  open: boolean;
}
const HIDDEN: Look = { hidden: true, form: "", drop: 0, tint: 1, sky: 0, field: 0, open: false };

export class BlockLooks {
  /** the groups (a type in a region, see groupOf) whose mesh is out of date */
  readonly dirty = new Set<string>();
  /** the kept looks of blocks (see of), keyed by the block object so a confirmed build's new id keeps its look */
  private readonly looks = new Map<Block, Look>();
  /** cells whose standing piece is out of the scene while an animated copy of it plays (a treasure chest opening) */
  private readonly suppressed = new Set<string>();

  constructor(
    private readonly map: BlockMap,
    private readonly cutaway: Cutaway,
  ) {}

  /** the look and the mesh of a block are out of date */
  private forget(b: Block): void {
    this.looks.delete(b);
    this.dirty.add(groupOf(b));
  }

  /** takes the piece of a cell out of the scene or puts it back; false when nothing stands there */
  suppress(spot: { x: number; y: number; z: number }, on: boolean): boolean {
    const key = cellKey(spot.x, spot.y, spot.z);
    if (on) this.suppressed.add(key);
    else this.suppressed.delete(key);
    const block = this.map.cells.get(key);
    if (!block) return false;
    this.forget(block);
    return true;
  }

  /**
   * the blocks of the old and the new top layer under something: a block closed in on all sides is not drawn, and the top layer
   * shown is open now (or no longer), so their looks are worked out again
   */
  cutMoves(from: number | null, to: number | null): void {
    const layers = new Set([from, to].filter((v): v is number => v !== null));
    for (const b of this.map.cells.values()) if (layers.has(b.y) && this.map.cells.has(cellKey(b.x, b.y + 1, b.z))) this.forget(b);
  }

  /** neighbours may become hidden or visible: their meshes are rebuilt too */
  touch(b: Block): void {
    // the same neighbours lose their kept look (see Look): these are all the cells a look reads
    this.dirty.add(groupOf(b));
    this.looks.delete(b);
    for (const [dx, dy, dz] of SIDES)
      for (const n of this.map.occupants(cellKey(b.x + dx, b.y + dy, b.z + dz))) {
        this.dirty.add(groupOf(n));
        this.looks.delete(n);
      }
    for (const [dx, dz] of RING)
      for (const n of this.map.occupants(cellKey(b.x + dx, b.y - 1, b.z + dz))) {
        this.dirty.add(groupOf(n));
        this.looks.delete(n);
      }
    // 2026-12-21: a flat piece reads its neighbours' neighbours too (a pavement reads the road beside it, which reads the tiles it meets at a
    // corner; a tile of a path at 45 degrees reads the bends beside it, flatForms.ts): the flat pieces up to
    // FLAT_REACH cells away lose their look as well; anything else closes a cut corner of the floors around it, diagonal ones too
    // (those wait for the next rebuild: a loaded street would otherwise look round each of its tiles, over the same cells again and again)
    if (blockType(b.type)?.shape === "floor") this.flatEdits.push([b.x, b.y, b.z]);
    // beside a road the change can join or part two tiles that meet at a corner, and the pavement on their other side reads that
    else if (this.dropFloors(b.x - 1, b.x + 1, b.y, b.z - 1, b.z + 1)) this.dropFloors(b.x - 2, b.x + 2, b.y, b.z - 2, b.z + 2);
  }

  /** flat pieces that came or went since the last rebuild (see touch) */
  private flatEdits: Array<readonly [number, number, number]> = [];
  /** true when one of them is a road */
  private dropFloors(x0: number, x1: number, y: number, z0: number, z1: number): boolean {
    let road = false;
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++)
        for (const n of this.map.occupants(cellKey(x, y, z)))
          if (blockType(n.type)?.shape === "floor") {
            this.dirty.add(groupOf(n));
            this.looks.delete(n);
            road ||= isRoadway(n.type);
          }
    return road;
  }
  /** a few edits look round each piece; a loaded area goes by squares of 8 cells, each with its surroundings once */
  dropFlatEdits(): void {
    if (!this.flatEdits.length) return;
    const squares = new Map<string, readonly [number, number, number]>();
    const size = this.flatEdits.length > 16 ? 8 : 1;
    for (const [x, y, z] of this.flatEdits) {
      const square = [Math.floor(x / size) * size, y, Math.floor(z / size) * size] as const;
      squares.set(square.join(), square);
    }
    this.flatEdits = [];
    for (const [x, y, z] of squares.values()) this.dropFloors(x - FLAT_REACH, x + size - 1 + FLAT_REACH, y, z - FLAT_REACH, z + size - 1 + FLAT_REACH);
  }

  /**
   * What its neighbours make of a block, kept until one of them changes (touch drops it), so rebuilding a region mesh after an edit
   * recomputes only the blocks next to the edit. A look may read only the block's 6 side cells, the cell above and the ring of 8 cells
   * around that one (the cells touch() drops it for); anything else per block that is fixed by its place (plant pose, land shade of the
   * column) may be read here too.
   */
  of(b: Block, t: BlockType): Look {
    let look = this.looks.get(b);
    if (look) return look;
    if (this.hidden(b)) {
      look = HIDDEN;
    } else {
      const upKey = cellKey(b.x, b.y + 1, b.z);
      // a cutaway: the top layer shown looks as if nothing stood on it
      const capped = this.cutaway.over(b.y + 1);
      const above = capped ? undefined : this.map.cells.get(upKey);
      const covered = !capped && (!!above || this.map.decor.has(upKey));
      // D162: roof pieces and stairs at a corner, and turf under a solid cap, are drawn by their own meshes (`form`)
      let form = "";
      if (t.faces[1]?.p === "grassSide") {
        if (above && solid(above.type)) form = "buried";
      } else if (turnsCorners(t.id)) {
        const c = cornerOf(b, this.map.blockAt);
        if (c) form = `${c.kind}:${c.side}`;
      } else if (t.shape === "floor") {
        // a road that bends and a paving tile that joins across its neighbours are drawn by their own meshes (flatForms.ts)
        form = flatFormOf(b, this.map.blockAt);
      } else {
        // a chimney on a slope, a balcony on a window
        form = fitOf(b, this.map.blockAt);
      }
      // soft contact darkening: a block with others close above it gets less sky; solid ones also darken the corners under solid cubes
      let near = covered ? 2 : 0;
      let sky = 0;
      let warm = above ? warmCorners(above.type, 8) : 0;
      for (let j = 0; j < (capped ? 0 : RING.length); j++) {
        const [dx, dz] = RING[j]!;
        const key = cellKey(b.x + dx, b.y + 1, b.z + dz);
        const neighbour = this.map.cells.get(key);
        if (neighbour || this.map.decor.has(key)) near++;
        if (neighbour && solid(neighbour.type)) sky |= 1 << j;
        if (neighbour) warm |= warmCorners(neighbour.type, j);
      }
      sky |= warm << 8;
      // D161: land in soft patches of lighter and darker colour
      const land = t.cat === "terrain" && t.faces[0]?.p !== "rockfield";
      const tint = (1 - Math.min(0.32, near * 0.045)) * (land ? landShade(b.x, b.z) : 1);
      // rock fields: which sides meet the same rock (one byte, in SIDES order; see fieldFaces)
      let field = 0;
      if (t.faces[0]?.p === "rockfield")
        for (let j = 0; j < SIDES.length; j++) {
          const [dx, dy, dz] = SIDES[j]!;
          if (this.map.cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz))?.type === b.type) field |= 1 << j;
        }
      look = { hidden: false, form, drop: this.map.drop(b), tint, sky, field, open: !covered };
    }
    this.looks.set(b, look);
    return look;
  }

  /** a block closed on all six sides by solid cubes is never seen (the bottom of the ground level faces the sea floor) */
  private hidden(b: Block): boolean {
    if (this.suppressed.size && this.suppressed.has(cellKey(b.x, b.y, b.z))) return true;
    for (const [dx, dy, dz] of SIDES) {
      if (dy === -1 && b.y === 0) continue;
      // a cutaway: what stands above the cut covers nothing (the top of the layer is open to view)
      if (dy === 1 && this.cutaway.over(b.y + 1)) return false;
      const n = this.map.cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz));
      if (!n || !solid(n.type)) return false;
    }
    return true;
  }
}
