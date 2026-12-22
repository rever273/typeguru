/** D215: the tools of the community build designs: a sparse drawing in cells relative to the design's centre column, and the island under it */
import type { CommunityBlock, CommunityLand } from "../communityIdeas.js";

export interface CommunityDesign {
  blocks: CommunityBlock[];
  island: CommunityLand[];
}

/** the turn that makes stairs rise towards (dx, dz), and the turn of wall decor whose wall is at that offset (0 rises to -z, then -x, +z, +x) */
export const riseRot = (dx: number, dz: number): number => (Math.abs(dx) >= Math.abs(dz) ? (dx < 0 ? 1 : 3) : dz < 0 ? 0 : 2);

export class Drawing {
  private readonly cells = new Map<string, CommunityBlock>();

  /** later pieces replace earlier ones in the same cell */
  put(x: number, y: number, z: number, type: string, rot = 0): void {
    this.cells.set(`${x},${y},${z}`, { x, y, z, type, rot });
  }
  /** puts a piece only into an empty cell */
  fill(x: number, y: number, z: number, type: string, rot = 0): void {
    if (!this.has(x, y, z)) this.put(x, y, z, type, rot);
  }
  del(x: number, y: number, z: number): void {
    this.cells.delete(`${x},${y},${z}`);
  }
  has(x: number, y: number, z: number): boolean {
    return this.cells.has(`${x},${y},${z}`);
  }
  typeAt(x: number, y: number, z: number): string | undefined {
    return this.cells.get(`${x},${y},${z}`)?.type;
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, type: string, rot = 0): void {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.put(x, y, z, type, rot);
  }
  /** the four walls of a rectangle */
  walls(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, type: string): void {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) (this.put(x, y, z0, type), this.put(x, y, z1, type));
      for (let z = z0; z <= z1; z++) (this.put(x0, y, z, type), this.put(x1, y, z, type));
    }
  }
  /** a flat round plate (or, with `inner`, a ring) of radius `r` round (cx, cz) at height y */
  disc(cx: number, cz: number, y: number, r: number, type: string, inner = -1): void {
    for (let x = Math.ceil(cx - r); x <= cx + r; x++)
      for (let z = Math.ceil(cz - r); z <= cz + r; z++) {
        const d = Math.hypot(x - cx, z - cz);
        if (d <= r && d > inner) this.put(x, y, z, type);
      }
  }
  /** the cells of a set of columns that have a neighbour outside it (its wall) at one height */
  outline(columns: ReadonlyArray<readonly [number, number]>, y: number, type: string): void {
    const set = new Set(columns.map(([x, z]) => `${x},${z}`));
    for (const [x, z] of columns) if (isEdge(set, x, z)) this.put(x, y, z, type);
  }
  blocks(): CommunityBlock[] {
    return [...this.cells.values()].sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  }
}

/** does a column of a set touch a column that is not in it (the corners count too, so a wall has no diagonal gaps) */
export const isEdge = (set: ReadonlySet<string>, x: number, z: number): boolean => {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if ((dx || dz) && !set.has(`${x + dx},${z + dz}`)) return true;
  return false;
};

/** the columns for which `inside` holds, within half widths (hx, hz) of the centre */
export function columns(hx: number, hz: number, inside: (x: number, z: number) => boolean): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let x = -hx; x <= hx; x++) for (let z = -hz; z <= hz; z++) if (inside(x, z)) out.push([x, z]);
  return out;
}

/** rectangle with rounded corners and a slightly wavy coast */
export const coast = (hx: number, hz: number, seed: number) => (x: number, z: number): number =>
  ((Math.abs(x) / (hx + 0.4)) ** 3 + (Math.abs(z) / (hz + 0.4)) ** 3) ** (1 / 3) + 0.035 * Math.sin(x * 0.7 + seed) + 0.03 * Math.cos(z * 0.9 + x * 0.25 + seed);

/**
 * An island under a design: the columns where `shape` is at most 1, sand on the shore, `ground` inside; a column that a block of the design
 * stands on is always land, and a stray bit of shore (fewer than two neighbours) is dropped.
 */
export function island(
  drawing: Drawing,
  hx: number,
  hz: number,
  shape: (x: number, z: number) => number,
  ground: (x: number, z: number) => string = (x, z) => ((x * 7 + z * 13) % 6 === 0 ? "meadow" : "grass"),
): CommunityLand[] {
  const used = new Set(drawing.blocks().map((b) => `${b.x},${b.z}`));
  const all = new Set(columns(hx + 2, hz + 2, (x, z) => used.has(`${x},${z}`) || shape(x, z) <= 1).map(([x, z]) => `${x},${z}`));
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  const out: CommunityLand[] = [];
  for (const key of all) {
    const [x, z] = key.split(",").map(Number) as [number, number];
    if (!used.has(key) && sides.filter(([dx, dz]) => all.has(`${x + dx},${z + dz}`)).length < 2) continue;
    const shore = shape(x, z) > 0.9 || sides.some(([dx, dz]) => !all.has(`${x + 2 * dx},${z + 2 * dz}`));
    out.push({ x, z, type: shore && !used.has(key) ? "sand" : ground(x, z) });
  }
  return out.sort((a, b) => a.z - b.z || a.x - b.x);
}

/** puts decorations on empty columns of the ground (level 1), only where the design leaves them empty */
export function plant(d: Drawing, spots: ReadonlyArray<readonly [number, number]>, type: string, rot = 0): void {
  for (const [x, z] of spots) d.fill(x, 1, z, type, rot);
}
