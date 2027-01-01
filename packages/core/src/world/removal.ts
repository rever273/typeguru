/** May a block be taken away? What it carries, what hangs on it and what would be left in the air. */
import { cellKey, SIDES4 } from "./grid.js";
import type { MapView, WorldRuleCode } from "./placement.js";
import { isWallDecor, wallBehind } from "./traits.js";

/**
 * D129: would removing the block at (x, y, z) leave something hanging in the air? Every block above the ground must stay connected, through
 * blocks that touch by a face, to a block at level 1 (which always stands on land). A search from each neighbour, bounded: it stops as
 * connected after `limit` blocks or when it leaves `inside` (the part of the map that was read), so it never wrongly refuses.
 */
export function wouldFloat(map: Pick<MapView, "has">, x: number, y: number, z: number, inside: (x: number, z: number) => boolean = () => true, limit = 4000): boolean {
  return floatingAfter(map, x, y, z, inside, limit, true).length > 0;
}

/**
 * The blocks `wouldFloat` is about: those that would be left hanging (a whole detached piece at a time, at most `max` cells in all) if the
 * block at (x, y, z) went. The page shows them when a removal is refused, so the person sees what to take away first.
 */
export function floatingAfter(
  map: Pick<MapView, "has">,
  x: number,
  y: number,
  z: number,
  inside: (x: number, z: number) => boolean = () => true,
  limit = 4000,
  firstOnly = false,
  max = 60,
): Array<[number, number, number]> {
  if (y < 1) return [];
  const gone = cellKey(x, y, z);
  /** the cells reached from the start without touching level 1 or leaving the read part (null: it is grounded) */
  const hanging = (sx: number, sy: number, sz: number, without: boolean): Set<string> | null => {
    const occupied = (a: number, b: number, c: number): boolean => !(without && cellKey(a, b, c) === gone) && map.has(a, b, c);
    const seen = new Set<string>([cellKey(sx, sy, sz)]);
    const queue: Array<[number, number, number]> = [[sx, sy, sz]];
    for (let head = 0; head < queue.length; head++) {
      const [a, b, c] = queue[head]!;
      if (b <= 1 || !inside(a, c) || seen.size > limit) return null;
      for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const) {
        const n: [number, number, number] = [a + dx, b + dy, c + dz];
        // what stands beside the part that was read is not known: it may hold the piece
        if (!inside(n[0], n[2])) return null;
        const key = cellKey(...n);
        if (seen.has(key) || !occupied(...n)) continue;
        seen.add(key);
        queue.push(n);
      }
    }
    return seen;
  };
  const out = new Map<string, [number, number, number]>();
  for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]] as const) {
    const [a, b, c] = [x + dx, y + dy, z + dz];
    // only what stands now is protected: blocks already hanging (left from before this rule) may be taken away
    if (b < 2 || !map.has(a, b, c) || out.has(cellKey(a, b, c))) continue;
    const cells = hanging(a, b, c, true);
    if (!cells || hanging(a, b, c, false) !== null) continue;
    for (const key of cells) {
      const [kx, ky, kz] = key.split(",").map(Number) as [number, number, number];
      if (out.size < max) out.set(key, [kx, ky, kz]);
    }
    if (firstOnly) break;
  }
  return [...out.values()];
}

/** D144: does a decoration hang on the block at (x, y, z)? (a neighbour on its level whose wall is this cell) */
export function holdsDecor(map: Required<Pick<MapView, "typeAt" | "rotAt">> & Pick<MapView, "decorRots">, x: number, y: number, z: number): boolean {
  for (const [dx, dz] of SIDES4) {
    const rots = map.decorRots ? map.decorRots(x + dx, y, z + dz) : isWallDecor(map.typeAt(x + dx, y, z + dz)) ? [map.rotAt(x + dx, y, z + dz) ?? 0] : [];
    for (const r of rots) {
      const [bx, bz] = wallBehind(r);
      if (bx === -dx && bz === -dz) return true;
    }
  }
  return false;
}

/** a foundation block cannot go while anything stands above it in its column; a wall cannot go while decor hangs on it */
export function removalError(map: MapView, x: number, y: number, z: number): WorldRuleCode | null {
  if (y !== 0 && map.typeAt && map.rotAt && holdsDecor({ typeAt: map.typeAt, rotAt: map.rotAt, decorRots: map.decorRots }, x, y, z)) return "HOLDS_DECOR";
  // D154: one of two pieces of decor in a cell: the other keeps the cell taken, nothing can come loose
  if (y !== 0 && (map.decorRots?.(x, y, z).length ?? 0) > 1) return null;
  if (y !== 0) return wouldFloat(map, x, y, z) ? "WOULD_FLOAT" : null;
  // 63: the database's own bound, so blocks built before the 25-level limit still count
  for (let h = 1; h <= 63; h++) if (map.has(x, h, z)) return "FOUNDATION_IN_USE";
  return null;
}
