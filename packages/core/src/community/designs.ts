/**
 * The monuments' designs, drawn: only for `npm run community:land`, which writes their cells into cells.data.ts, and for the test that keeps the
 * two equal. The Worker imports index.ts and never this file (drawing Babel alone takes seconds of CPU).
 */
import { blockType } from "../world.js";
import { babel } from "./babel.js";
import { colosseum } from "./colosseum.js";
import { colossus } from "./colossus.js";
import { greatWall } from "./great-wall.js";
import { inZone, monument, type Monument, type MonumentCell } from "./index.js";
import { petra } from "./petra.js";
import { sagrada } from "./sagrada.js";

/** each design and the bounds it was drawn in (in its own coordinates, before the shift) */
const DESIGNS: Record<string, { draw: () => MonumentCell[]; bounds: Monument["zone"] }> = {
  babel: { draw: babel, bounds: { x0: -225, z0: -200, x1: -129, z1: -104 } },
  colosseum: { draw: colosseum, bounds: { x0: -60, z0: -232, x1: 50, z1: -142 } },
  petra: { draw: petra, bounds: { x0: -132, z0: 66, x1: -61, z1: 142 } },
  colossus: { draw: colossus, bounds: { x0: -2, z0: 150, x1: 118, z1: 240 } },
  great_wall: { draw: greatWall, bounds: { x0: -170, z0: -360, x1: 100, z1: -270 } },
  sagrada_familia: { draw: sagrada, bounds: { x0: -30, z0: -32, x1: 30, z1: 40 } },
};

/** a design's cells where it was drawn (for placing it) */
export function designCells(slug: string): MonumentCell[] {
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
