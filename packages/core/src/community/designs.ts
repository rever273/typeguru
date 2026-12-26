/**
 * The monuments' designs (private/designs), drawn: only for `npm run community:land`, which keeps their cells as data, and for the test that keeps the
 * two equal. The Worker imports index.ts and never this file (one drawing alone may take seconds of CPU).
 */
import { blockType } from "../world.js";
import { inZone, monument, type Monument, type MonumentCell } from "./index.js";

/** each design and the bounds it was drawn in (in its own coordinates, before the shift) */
type Designs = Record<string, { draw: () => MonumentCell[]; bounds: Monument["zone"] }>;
// @ts-ignore -- see wonders.ts
const found: Record<string, { DESIGNS: Designs }> = import.meta.glob("../../../../private/designs/queue/designs.ts", { eager: true });
const DESIGNS: Designs = Object.values(found)[0]?.DESIGNS ?? {};
/** a design's cells where it was drawn (for placing it) */
function designCells(slug: string): MonumentCell[] {
  const d = DESIGNS[slug];
  if (!d) return [];
  const b = d.bounds;
  return grounded(d.draw().filter((c) => c.x >= b.x0 && c.x <= b.x1 && c.z >= b.z0 && c.z <= b.z1 && blockType(c.type)));
}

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

/** the cells of a monument where it stands in the world, in the order they are placed */
export function drawnCells(slug: string): MonumentCell[] {
  const m = monument(slug);
  return m ? designCells(slug).map((c) => ({ ...c, x: c.x + m.shift.x, z: c.z + m.shift.z })).filter((c) => inZone(m, c.x, c.z)) : [];
}
