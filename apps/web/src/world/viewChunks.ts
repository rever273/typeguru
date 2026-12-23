import { WORLD } from "@typeguru/core";

/**
 * 2026-12-23: which chunks a view needs. Before, it was a square round the middle of the screen, so a turned view asked for corners nobody sees and,
 * wide enough, missed corners everybody sees.
 */
type Point = readonly [x: number, z: number];

/** the outline round some points of the ground, in order (Andrew's monotone chain) */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return sorted.length < 3 ? sorted : [...half(sorted), ...half(sorted.reverse())];
}

/** the chunks that touch the outline of these points, widened by `margin` cells; unordered */
export function chunksWithin(points: readonly Point[], margin: number): Array<[number, number]> {
  const size = WORLD.chunk;
  const edge = hull(points);
  const out: Array<[number, number]> = [];
  if (!edge.length) return out;
  const zs = edge.map(([, z]) => z);
  for (let cz = Math.floor((Math.min(...zs) - margin) / size); cz <= Math.floor((Math.max(...zs) + margin) / size); cz++) {
    // the part of the outline in this row of chunks: its corners there, and where its sides cross the row's two edges
    const [z0, z1] = [cz * size - margin, (cz + 1) * size + margin];
    let x0 = Infinity;
    let x1 = -Infinity;
    const take = (x: number) => ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)));
    edge.forEach(([ax, az], i) => {
      const [bx, bz] = edge[(i + 1) % edge.length]!;
      if (az >= z0 && az <= z1) take(ax);
      for (const z of [z0, z1]) if (az < z !== bz < z) take(ax + ((z - az) / (bz - az)) * (bx - ax));
    });
    if (x0 > x1) continue;
    for (let cx = Math.floor((x0 - margin) / size); cx <= Math.floor((x1 + margin) / size); cx++) out.push([cx, cz]);
  }
  return out;
}

/** the chunks nearest the middle first, at most `max` */
export function nearestFirst(chunks: Array<[number, number]>, x: number, z: number, max: number): Array<[number, number]> {
  const [mx, mz] = [x / WORLD.chunk - 0.5, z / WORLD.chunk - 0.5];
  const far = ([cx, cz]: readonly [number, number]) => (cx - mx) ** 2 + (cz - mz) ** 2;
  return chunks.sort((a, b) => far(a) - far(b)).slice(0, max);
}
