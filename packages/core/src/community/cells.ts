/** Shared tools of the monument designs (TG_012, D168): a cell set that keeps pieces from floating, noise and natural islands. */
import type { MonumentCell } from "./index.js";
import { blockType, isFlat, isRoadway, isTopless, WORLD } from "../world.js";

/** a small deterministic noise in [0, 1) for a cell (patches of grass, weathered stones) */
export const hash = (x: number, z: number, salt = 0): number => {
  let h = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(salt + 1, 83492791);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** stairs rise towards -z when not turned; the turn that makes them rise along (dx, dz) */
export const riseRot = (dx: number, dz: number): number => (Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 1 : 3) : dz < 0 ? 0 : 2);
/** the turn of wall decor hanging on the wall at offset (dx, dz) from its cell (world wallBehind) */
export const onWall = (dx: number, dz: number): number => riseRot(dx, dz);
/** how many cells each design's last drawing filled as enclosed (for the designer: a room cut off from its doorways gets filled) */
export const FILLED: Record<string, number> = {};
/** the four side neighbours of a cell */
export const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * D199: the designs keep the street furniture of D162/D163 as what rests on paving (a frozen list): a design started in production numbers
 * its cells in build order, so a wider floor rule must not move a dressed barrel or fountain up a level
 */
const DESIGN_ON_FLOOR = new Set(["bin", "mailbox", "trafficLight", "roadSign", "busStop", "hydrant", "cart", "lamp", "bench", "nameBoard"]);
const designRestsOnFloor = (type: string, under: string): boolean => {
  const t = blockType(type);
  return !!t && (!!t.vehicle || (DESIGN_ON_FLOOR.has(t.shape) && !isRoadway(under)));
};

export class Cells {
  private readonly map = new Map<string, MonumentCell>();
  put(x: number, y: number, z: number, type: string, rot = 0): void {
    if (y < 0 || y > WORLD.maxY) return;
    this.map.set(`${x},${y},${z}`, { x, y, z, type, rot });
  }
  has(x: number, y: number, z: number): boolean {
    return this.map.has(`${x},${y},${z}`);
  }
  typeAt(x: number, y: number, z: number): string | undefined {
    return this.map.get(`${x},${y},${z}`)?.type;
  }
  /** the highest cell of a column, -1 when it is empty */
  top(x: number, z: number): number {
    for (let y = WORLD.maxY; y >= 0; y--) if (this.map.has(`${x},${y},${z}`)) return y;
    return -1;
  }
  /**
   * puts a decoration on top of a column (never on water and never on a piece that takes nothing on top); on a thin floor (paving) only
   * street furniture rests, anything else takes the floor's place so it stands on the block below instead of hanging above the floor
   */
  dress(x: number, z: number, type: string, rot = 0, maxY = WORLD.maxY): boolean {
    const y = this.top(x, z);
    if (y < 0 || y >= maxY) return false;
    const under = this.map.get(`${x},${y},${z}`)!.type;
    if (isTopless(under)) return false;
    if (isFlat(under) && !(blockType(under)?.shape === "floor" && designRestsOnFloor(type, under))) this.put(x, y, z, type, rot);
    else this.put(x, y + 1, z, type, rot);
    return true;
  }
  remove(x: number, y: number, z: number): void {
    this.map.delete(`${x},${y},${z}`);
  }
  /** every cell within r of the segment a-b (a solid limb) */
  capsule(a: [number, number, number], b: [number, number, number], r0: number, r1: number, type: string): void {
    const [ax, ay, az] = a;
    const [bx, by, bz] = b;
    const lx = bx - ax, ly = by - ay, lz = bz - az;
    const len2 = lx * lx + ly * ly + lz * lz || 1;
    const R = Math.max(r0, r1);
    for (let x = Math.floor(Math.min(ax, bx) - R); x <= Math.ceil(Math.max(ax, bx) + R); x++)
      for (let y = Math.floor(Math.min(ay, by) - R); y <= Math.ceil(Math.max(ay, by) + R); y++)
        for (let z = Math.floor(Math.min(az, bz) - R); z <= Math.ceil(Math.max(az, bz) + R); z++) {
          const s = Math.max(0, Math.min(1, ((x - ax) * lx + (y - ay) * ly + (z - az) * lz) / len2));
          const d = Math.hypot(x - (ax + s * lx), y - (ay + s * ly), z - (az + s * lz));
          if (d <= r0 + (r1 - r0) * s) this.put(x, y, z, type);
        }
  }
  /** every cell inside the ellipsoid */
  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, type: string): void {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
          if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2 <= 1) this.put(x, y, z, type);
  }
  /**
   * Fills every empty cell that cannot be reached from the open air (six sides; the ground level is solid): a monument has no hollow
   * pockets, so nobody builds a shell with nothing inside. Its rooms are open to the air through doorways; `keep` names the empty cells a
   * design leaves empty on purpose behind a closed door (a house behind its door block). Returns how many cells were filled.
   */
  fillEnclosed(type: (x: number, y: number, z: number) => string, keep: (x: number, y: number, z: number) => boolean = () => false): number {
    const all = [...this.map.values()];
    if (all.length === 0) return 0;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = 0;
    for (const c of all) {
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); y1 = Math.max(y1, c.y);
    }
    x0--; x1++; z0--; z1++; y1++;
    const w = x1 - x0 + 1;
    const d = z1 - z0 + 1;
    const index = (x: number, y: number, z: number) => ((y - 1) * d + (z - z0)) * w + (x - x0);
    const open = new Uint8Array(w * d * y1);
    const stack: number[] = [];
    const visit = (x: number, y: number, z: number) => {
      if (x < x0 || x > x1 || z < z0 || z > z1 || y < 1 || y > y1) return;
      const i = index(x, y, z);
      if (open[i] || this.has(x, y, z)) return;
      open[i] = 1;
      stack.push(x, y, z);
    };
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) visit(x, y1, z);
    for (let y = 1; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) visit(x, y, z0), visit(x, y, z1);
      for (let z = z0; z <= z1; z++) visit(x0, y, z), visit(x1, y, z);
    }
    while (stack.length > 0) {
      const z = stack.pop()!, y = stack.pop()!, x = stack.pop()!;
      visit(x + 1, y, z); visit(x - 1, y, z); visit(x, y + 1, z); visit(x, y - 1, z); visit(x, y, z + 1); visit(x, y, z - 1);
    }
    let filled = 0;
    for (let y = 1; y < y1; y++)
      for (let z = z0 + 1; z < z1; z++)
        for (let x = x0 + 1; x < x1; x++)
          if (!open[index(x, y, z)] && !this.has(x, y, z) && this.has(x, 0, z) && !keep(x, y, z)) {
            this.put(x, y, z, type(x, y, z));
            filled++;
          }
    return filled;
  }
  /** land first (from the centre outwards), then every level from the bottom, each level around the centre by angle */
  list(cx: number, cz: number): MonumentCell[] {
    const angle = (c: MonumentCell) => Math.atan2(c.z - cz, c.x - cx);
    const dist = (c: MonumentCell) => Math.hypot(c.x - cx, c.z - cz);
    const swept = [...this.map.values()].sort((a, b) => a.y - b.y || (a.y === 0 ? dist(a) - dist(b) : angle(a) - angle(b)) || a.x - b.x || a.z - b.z);
    // the sweep is loosened within each level: a cell moves by up to about 6% of its level's length (24 at least), so the level fills
    // with a ragged edge and scattered blocks ahead of it, not row by row like a printer; still one level after another, and the same
    // order on every run
    const out: MonumentCell[] = [];
    for (let i = 0; i < swept.length; ) {
      let j = i;
      while (j < swept.length && swept[j]!.y === swept[i]!.y) j++;
      const spread = Math.max(24, (j - i) * 0.06);
      const level = swept.slice(i, j).map((c, k) => ({ c, key: k + hash(c.x, c.z, 91 + c.y) * spread }));
      level.sort((a, b) => a.key - b.key);
      for (const { c } of level) out.push(c);
      i = j;
    }
    return out;
  }
}

/** an island with a natural coastline: sand on the shore, grass inside with meadow and dry patches */
const GREEN = (inland: number, n: number): string => (inland < 2.5 ? "sand" : n < 0.18 ? "meadow" : n < 0.26 ? "dry_grass" : "grass");

export function island(c: Cells, cx: number, cz: number, radius: number, seed: number, stretchX = 1, ground = GREEN): (x: number, z: number) => number {
  const edge = (th: number) => radius + 3.2 * Math.sin(3 * th + seed) + 2.1 * Math.sin(5 * th + seed * 2) + 1.3 * Math.sin(9 * th + seed * 3);
  const depth = (x: number, z: number) => edge(Math.atan2(z - cz, (x - cx) / stretchX)) - Math.hypot((x - cx) / stretchX, z - cz);
  const r = Math.ceil((radius + 7) * stretchX);
  for (let x = cx - r; x <= cx + r; x++)
    for (let z = cz - r; z <= cz + r; z++) {
      const d = depth(x, z);
      if (d < 0) continue;
      const n = hash(x, z, seed);
      c.put(x, 0, z, ground(d, n));
    }
  return depth;
}
