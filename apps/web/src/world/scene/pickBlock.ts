import type * as THREE from "three";
import { blockType, cellKey, wallBehind, type BlockType } from "@typeguru/core";
import { WATER_Y, type Block, type BlockMap } from "./blockMap";
import { shapeGeometry } from "../shapes";

/** What a ray through the map hits: it walks the grid cell by cell (no per-instance ray tests). */

/** the height of the shapes lower than a cell, for picking (see shapes.ts) */
const PICK_HEIGHT: Partial<Record<string, number>> = { floor: 0.125, slab: 0.5, flowers: 0.3 };

export type Hover = { kind: "block"; block: Block; normal: [number, number, number] } | { kind: "water"; x: number; z: number } | null;

/** D154: how far wall decor reaches out from its wall (from its shape), for picking: a ray passing farther from the wall goes on */
const reachCache = new Map<string, number>();
const decorReach = (t: BlockType): number => {
  let v = reachCache.get(t.id);
  if (v === undefined) {
    const g = shapeGeometry(t);
    if (!g.boundingBox) g.computeBoundingBox();
    v = Math.min(1, Math.max(0.15, (g.boundingBox?.max.z ?? 0.5) + 0.5));
    reachCache.set(t.id, v);
  }
  return v;
};

/** the first block along the ray, else the water cell under it; `cutY`: the highest layer shown (null: all of them) */
export function pickBlock(ray: THREE.Ray, map: BlockMap, cutY: number | null): Hover {
  const o = ray.origin;
  const d = ray.direction;
  // a cutaway: the ray starts at the cut, so a block above it is never hit
  const top = cutY === null ? 64 : cutY + 1;
  let t = 0;
  if (o.y > top) {
    if (d.y >= 0) return null;
    t = (top - o.y) / d.y;
  }
  const tWater = d.y < 0 ? (WATER_Y - o.y) / d.y : Infinity;
  const water = (): Hover => (Number.isFinite(tWater) ? { kind: "water", x: Math.round(o.x + d.x * tWater), z: Math.round(o.z + d.z * tWater) } : null);
  const px = o.x + d.x * t + 0.5;
  const py = o.y + d.y * t;
  const pz = o.z + d.z * t + 0.5;
  let i = Math.floor(px);
  let j = Math.min(top - 1, Math.floor(py));
  let k = Math.floor(pz);
  const sx = Math.sign(d.x);
  const sy = Math.sign(d.y);
  const sz = Math.sign(d.z);
  const dx = Math.abs(1 / d.x);
  const dy = Math.abs(1 / d.y);
  const dz = Math.abs(1 / d.z);
  let tx = t + (sx > 0 ? i + 1 - px : px - i) * dx;
  let ty = t + (sy > 0 ? j + 1 - py : py - j) * dy;
  let tz = t + (sz > 0 ? k + 1 - pz : pz - k) * dz;
  let normal: [number, number, number] = [0, 1, 0];
  let tIn = t;
  for (let n = 0; n < 1500; n++) {
    if (j < 0) return water();
    const above = cutY !== null && j > cutY;
    const b = above ? undefined : map.cells.get(cellKey(i, j, k));
    const next = Math.min(tx, ty, tz);
    if (b) {
      // a low block is hit only by its own height: a ray passing over a road or flowers goes on to the cell behind it
      // D162: street furniture resting on a pavement is drawn in the cell below: in its own cell only its top is left
      const h = map.drop(b) ? 1 + map.drop(b) : (PICK_HEIGHT[blockType(b.type)?.shape ?? "cube"] ?? 1);
      if (h >= 1) return { kind: "block", block: b, normal };
      const yIn = o.y + d.y * tIn - j;
      // what rests on a floor tile is drawn in the tile's cell: it takes all of it above the tile, as a piece on the ground takes its own
      const resting = cutY !== null && j + 1 > cutY ? undefined : map.cells.get(cellKey(i, j + 1, k));
      if (yIn > h && resting && map.drop(resting)) return { kind: "block", block: resting, normal };
      if (Math.min(yIn, o.y + d.y * next - j) <= h) return { kind: "block", block: b, normal: yIn > h ? [0, 1, 0] : normal };
    } else {
      // D154: wall decor is hit only near its wall, so a ray past it reaches the other wall of an inner corner
      for (const p of above ? [] : map.decor.get(cellKey(i, j, k)) ?? []) {
        const bt = blockType(p.type);
        const [wx, wz] = wallBehind(p.rot);
        const out = (s: number) => 0.5 - (wx * (o.x + d.x * s - i) + wz * (o.z + d.z * s - k));
        if (!bt || Math.min(out(tIn), out(next)) <= decorReach(bt)) return { kind: "block", block: p, normal };
      }
    }
    tIn = next;
    if (next > tWater) return water();
    if (tx === next) {
      i += sx;
      tx += dx;
      normal = [-sx, 0, 0];
    } else if (ty === next) {
      j += sy;
      ty += dy;
      normal = [0, -sy, 0];
    } else {
      k += sz;
      tz += dz;
      normal = [0, 0, -sz];
    }
  }
  return water();
}
