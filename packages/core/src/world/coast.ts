/** The first view of the world: a real coast, preferring the less built side of the centre (spec §3.2). */
import { chunkKey, SIDES4, WORLD } from "./grid.js";
import type { MapView } from "./placement.js";

export interface LandChunk {
  cx: number;
  cz: number;
  land: number;
}

/** the eight sectors around (0,0); the centre chunk counts for none */
const sectorOf = (cx: number, cz: number): number => {
  const a = Math.atan2(cz + 0.5, cx + 0.5);
  return ((Math.floor(((a + Math.PI) / (2 * Math.PI)) * 8) % 8) + 8) % 8;
};

/**
 * Picks the chunk to look at first: the sector with the least land (ties by `seed`, so visitors spread over equal sides), and in it the
 * chunk nearest the centre that borders a chunk without land. A long thin island therefore opens at its side, near the middle.
 */
export function pickCoastChunk(chunks: readonly LandChunk[], seed: number): { cx: number; cz: number; dir: [number, number] } | null {
  const land = chunks.filter((c) => c.land > 0);
  if (!land.length) return null;
  const known = new Map(land.map((c) => [chunkKey(c.cx, c.cz), c.land]));
  // a chunk next to a chunk without land surely has a shore cell: the outermost land cell towards that side faces water
  const frontier = land.filter((c) => SIDES4.some(([dx, dz]) => !known.has(chunkKey(c.cx + dx, c.cz + dz))));
  const pool = frontier.length ? frontier : land;
  const outer = pool.filter((c) => c.cx !== 0 || c.cz !== 0);
  if (!outer.length) return { cx: 0, cz: 0, dir: [0, 1] };
  const sums = new Array<number>(8).fill(-1);
  for (const c of land) if (c.cx !== 0 || c.cz !== 0) sums[sectorOf(c.cx, c.cz)] = Math.max(0, sums[sectorOf(c.cx, c.cz)]!) + c.land;
  const present = [...new Set(outer.map((c) => sectorOf(c.cx, c.cz)))];
  const least = Math.min(...present.map((s) => sums[s]!));
  const ties = present.filter((s) => sums[s] === least).sort((a, b) => a - b);
  const sector = ties[Math.abs(seed) % ties.length]!;
  const inSector = outer.filter((c) => sectorOf(c.cx, c.cz) === sector);
  inSector.sort((a, b) => a.cx * a.cx + a.cz * a.cz - (b.cx * b.cx + b.cz * b.cz) || a.cx - b.cx || a.cz - b.cz);
  const best = inSector[0]!;
  const angle = ((sector + 0.5) / 8) * 2 * Math.PI - Math.PI;
  return { cx: best.cx, cz: best.cz, dir: [Math.cos(angle), Math.sin(angle)] };
}

/** a foundation cell of the chunk with an empty side, the outermost in direction `dir`; null when the chunk has none */
export function findShore(map: Pick<MapView, "has">, cx: number, cz: number, dir: readonly [number, number]): { x: number; z: number } | null {
  let best: { x: number; z: number; score: number } | null = null;
  for (let x = cx * WORLD.chunk; x < (cx + 1) * WORLD.chunk; x++) {
    for (let z = cz * WORLD.chunk; z < (cz + 1) * WORLD.chunk; z++) {
      if (!map.has(x, 0, z)) continue;
      if (map.has(x + 1, 0, z) && map.has(x - 1, 0, z) && map.has(x, 0, z + 1) && map.has(x, 0, z - 1)) continue;
      const score = x * dir[0] + z * dir[1];
      if (!best || score > best.score) best = { x, z, score };
    }
  }
  return best ? { x: best.x, z: best.z } : null;
}
