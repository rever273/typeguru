/**
 * TG_013 stage 8: "While you were away". After more than RECAP.awayMs away from the world, the surviving hand-built blocks placed by other
 * people since the viewer's last visit are grouped into a few stops of a short tour. The server reads a bounded sample of the newest builds
 * (RECAP.scan rows at most however long the absence), this module groups them across chunk borders and ranks them: the viewer's own home
 * area first, then the biggest clusters. Nothing here stores anything per viewer.
 */
export const RECAP = {
  /** away for longer than this before the prompt is offered */
  awayMs: 24 * 3_600_000,
  /** at most this many newest hand builds are read for one recap (the response says when the read was cut short) */
  scan: 3000,
  stops: 5,
  /** cells highlighted per stop (an even sample of the stop's blocks) */
  cellsPerStop: 160,
  /** clustering grid: blocks in touching 8 x 8 squares are one stop */
  bucket: 8,
  /** a stop needs at least this many blocks, unless it is at the viewer's home */
  minBlocks: 3,
} as const;

export interface RecapBlock {
  x: number;
  y: number;
  z: number;
}
export interface RecapStop {
  /** where the camera goes */
  x: number;
  z: number;
  box: [number, number, number, number];
  /** new ground (y = 0) and blocks above it */
  land: number;
  builds: number;
  /** at or next to the viewer's own home plot */
  home: boolean;
  cells: Array<[number, number, number]>;
}

const key = (bx: number, bz: number) => `${bx},${bz}`;

export function recapStops(blocks: readonly RecapBlock[], home?: readonly [number, number, number, number] | null): RecapStop[] {
  const buckets = new Map<string, RecapBlock[]>();
  for (const b of blocks) {
    const k = key(Math.floor(b.x / RECAP.bucket), Math.floor(b.z / RECAP.bucket));
    let list = buckets.get(k);
    if (!list) buckets.set(k, (list = []));
    list.push(b);
  }
  // touching squares (including diagonals) are one cluster: a plain flood fill over the occupied squares
  const seen = new Set<string>();
  const clusters: RecapBlock[][] = [];
  for (const start of buckets.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const queue = [start];
    const members: RecapBlock[] = [];
    while (queue.length) {
      const k = queue.pop()!;
      members.push(...buckets.get(k)!);
      const [bx, bz] = k.split(",").map(Number) as [number, number];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const n = key(bx + dx, bz + dz);
        if (!seen.has(n) && buckets.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    clusters.push(members);
  }
  const near = (box: [number, number, number, number]) =>
    !!home && box[0] <= home[2] + RECAP.bucket && box[2] >= home[0] - RECAP.bucket && box[1] <= home[3] + RECAP.bucket && box[3] >= home[1] - RECAP.bucket;
  const stops: RecapStop[] = [];
  for (const members of clusters) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, land = 0;
    for (const b of members) {
      x0 = Math.min(x0, b.x);
      z0 = Math.min(z0, b.z);
      x1 = Math.max(x1, b.x);
      z1 = Math.max(z1, b.z);
      if (b.y === 0) land++;
    }
    const box: [number, number, number, number] = [x0, z0, x1, z1];
    const atHome = near(box);
    if (members.length < RECAP.minBlocks && !atHome) continue;
    const sorted = [...members].sort((a, b) => a.x - b.x || a.z - b.z || a.y - b.y);
    const step = Math.max(1, sorted.length / RECAP.cellsPerStop);
    const cells: Array<[number, number, number]> = [];
    for (let i = 0; i < sorted.length && cells.length < RECAP.cellsPerStop; i += step) {
      const b = sorted[Math.floor(i)]!;
      cells.push([b.x, b.y, b.z]);
    }
    stops.push({ x: Math.round((x0 + x1) / 2), z: Math.round((z0 + z1) / 2), box, land, builds: members.length - land, home: atHome, cells });
  }
  stops.sort((a, b) => Number(b.home) - Number(a.home) || b.land + b.builds - (a.land + a.builds) || a.x - b.x || a.z - b.z);
  return stops.slice(0, RECAP.stops);
}
