import { BLOCK_TYPES, cellKey, isRoadway } from "@typeguru/core";

/** Where the people of the world walk: joined pavement, the way planned over it, a home's own sidewalk and the doors beside it. */

export const walkable = new Set(BLOCK_TYPES.filter(t =>
  t.cat === "roads" && t.shape === "floor" && (!isRoadway(t.id) || t.id === "crosswalk")
).map(t => t.id));
const narrowFixtures = new Set(BLOCK_TYPES.filter(t =>
  ["trafficLight", "mailbox", "roadSign", "lamp", "bollard", "signpost", "gardenLantern", "hydrant"].includes(t.shape)
).map(t => t.id));
export type Fixture = Tile & { type: string; rot: number };
export type Lookup = (x: number, y: number, z: number) => Fixture | undefined;
export const doors = new Set(BLOCK_TYPES.filter(t => t.shape === "door").map(t => t.id));
export const directions = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

export type Tile = { x: number; y: number; z: number; axis?: "x" | "z" };
export type Path = Tile & { neighbours: Path[]; bypass: boolean };
export type WalkArea = { x: number; z: number; radius: number };

/** the fewest joined pavement tiles a walker uses: a smaller patch is a terrace or a porch, not a street */
const MIN_WALKWAY = 8;

export function walkways(tiles: Iterable<Tile>, occupied: (x: number, y: number, z: number) => unknown, doorways: Iterable<Tile & { rot: number }> = []) {
  const nodes = new Map<string, Path>();
  for (const { x, y, z, axis } of tiles) {
    const fixture = occupied(x, y + 1, z);
    const bypass = Boolean(fixture && typeof fixture === "object" && "type" in fixture && narrowFixtures.has(String(fixture.type)));
    if (!fixture || bypass) nodes.set(cellKey(x, y, z), { x, y, z, axis, neighbours: [], bypass });
  }
  const join = (node: Path, other: Path | undefined) => {
    if (!other) return;
    node.neighbours.push(other);
    other.neighbours.push(node);
  };
  for (const node of nodes.values()) {
    const { x, y, z } = node;
    for (const [axis, key] of [["x", cellKey(x + 1, y, z)], ["z", cellKey(x, y, z + 1)]] as const) {
      const other = nodes.get(key);
      if ((node.axis && node.axis !== axis) || (other?.axis && other.axis !== axis)) continue;
      join(node, other);
    }
    // D225: a pavement along a 45 degree road may be laid one tile a step: its tiles meet at a corner between the road and open ground, and
    // are drawn as one strip (flatForms.ts), so people walk on over that corner
    for (const side of [1, -1]) {
      const other = nodes.get(cellKey(x + side, y, z + 1));
      if (!other || node.axis || other.axis || node.bypass || other.bypass) continue;
      const beside = [[x + side, z], [x, z + 1]].map(([a, b]) => [occupied(a!, y, b!), occupied(a!, y + 1, b!)] as const);
      const road = beside.map(([floor, above]) => !above && !!floor && typeof floor === "object" && "type" in floor && isRoadway(String(floor.type)));
      if ((road[0] && !beside[1]![0]) || (road[1] && !beside[0]![0])) join(node, other);
    }
  }
  // a door is a way through its wall (D202): it joins the floor in front of it to the floor behind it, and nothing at its sides
  for (const { x, y, z, rot } of doorways) {
    const [dx, dz] = directions[rot & 3]!;
    const front = nodes.get(cellKey(x + dx, y, z + dz));
    const back = nodes.get(cellKey(x - dx, y, z - dz));
    if (!front || !back) continue;
    const door: Path = { x, y, z, neighbours: [], bypass: false };
    nodes.set(cellKey(x, y, z), door);
    join(door, front);
    join(door, back);
  }
  const seen = new Set<Path>();
  for (const start of nodes.values()) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (const node of group) for (const next of node.neighbours) {
      if (seen.has(next)) continue;
      seen.add(next);
      group.push(next);
    }
    if (group.length < MIN_WALKWAY) for (const p of group) nodes.delete(cellKey(p.x, p.y, p.z));
  }
  return nodes;
}

/** TG_013 stage 9: a home keeps a person of its own only when a real sidewalk runs by it: at least this many walkway tiles within two cells of its plot */
export const HOME_FRONT_MIN = 4;
/** the person stays within this many cells (each way) of the sidewalk tile nearest the home */
export const HOME_WALK_RADIUS = 100;

export const inArea = (node: Tile, area?: WalkArea) =>
  !area || (Math.abs(node.x - area.x) <= area.radius && Math.abs(node.z - area.z) <= area.radius);

/** Plan only on connected, loaded pavement, to a place `seen` when there is one. Return the steps in pop order. */
export function planWalk(start: Path, previous: Path, recent: readonly string[], area?: WalkArea, seen?: (node: Tile) => boolean): Path[] {
  const first = start.neighbours.filter(node => inArea(node, area));
  const forward = first.filter(node => node !== previous);
  const queue: { node: Path; depth: number }[] = (forward.length ? forward : first).map(node => ({ node, depth: 1 }));
  const parents = new Map<Path, Path>([[start, start]]);
  for (const { node } of queue) parents.set(node, start);
  for (let i = 0; i < queue.length; i++) {
    const { node, depth } = queue[i]!;
    if (depth >= 24) continue;
    for (const next of node.neighbours) {
      if (queue.length >= 256) break;
      if (parents.has(next) || !inArea(next, area)) continue;
      parents.set(next, node);
      queue.push({ node: next, depth: depth + 1 });
    }
  }
  const far = queue.filter(({ depth }) => depth >= 4);
  const shown = seen ? far.filter(({ node }) => seen(node)) : far;
  const distant = shown.length ? shown : far;
  const unexplored = distant.filter(({ node }) => !recent.includes(keyOf(node)));
  const choices = unexplored.length ? unexplored : distant.length ? distant : queue.slice(-1);
  if (!choices.length) return [];
  const route: Path[] = [];
  for (let node = pick(choices).node; node !== start; node = parents.get(node)!) route.push(node);
  return route;
}

/**
 * The walkway a home's person uses, or null when the home has no suitable sidewalk (then nobody is anchored and the crowd is untouched).
 * `paths` holds only joined pavement of at least MIN_WALKWAY tiles, so a porch or a lone paving stone never qualifies.
 */
export function homeSidewalk(plot: readonly [number, number, number, number], paths: ReadonlyMap<string, Path>): { anchor: Path; radius: number } | null {
  const [x0, z0, x1, z1] = plot;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  let anchor: Path | null = null;
  let best = Infinity;
  let front = 0;
  for (const t of paths.values()) {
    if (t.x < x0 - 2 || t.x > x1 + 2 || t.z < z0 - 2 || t.z > z1 + 2) continue;
    // the owner's own paving inside the plot is a yard path, not the street: only pavement outside the plot counts
    if (t.x >= x0 && t.x <= x1 && t.z >= z0 && t.z <= z1) continue;
    front++;
    const d = (t.x - cx) ** 2 + (t.z - cz) ** 2;
    if (d < best) {
      best = d;
      anchor = t;
    }
  }
  return anchor && front >= HOME_FRONT_MIN ? { anchor, radius: HOME_WALK_RADIUS } : null;
}

/** a finished home a passing walker may visit: its public key and plot [x0, z0, x1, z1] */
export interface VisitHome {
  key: string;
  plot: readonly [number, number, number, number];
}
/** where a walker standing on a pavement tile can visit: a door of a finished home next to the tile, or behind one free cell */
interface VisitSpot {
  key: string;
  door: Fixture;
  dx: number;
  dz: number;
}

/**
 * The finished home whose door is beside the tile (x, y, z) or one free cell away from it, facing along that line, or null. A walker never
 * heads for a home: this is asked only for the tile it has just reached. `skip` is the walker's own home.
 */
export function findVisit(x: number, y: number, z: number, at: Lookup, homes: readonly VisitHome[], skip?: string): VisitSpot | null {
  if (!homes.length) return null;
  for (const [dx, dz] of directions) {
    for (const k of [1, 2]) {
      const door = at(x + dx * k, y, z + dz * k);
      if (k === 2) {
        // the cell between must let a person through: empty (or paving) at the feet, empty above, ground below
        const mid = at(x + dx, y, z + dz);
        if (mid && !walkable.has(mid.type)) break;
        if (at(x + dx, y + 1, z + dz) || !at(x + dx, y - 1, z + dz)) break;
      }
      if (!door || !doors.has(door.type)) continue;
      const [fx, fz] = directions[door.rot]!;
      if (fx * dx + fz * dz === 0) break;
      const home = homes.find(h => h.key !== skip && door.x >= h.plot[0] && door.x <= h.plot[2] && door.z >= h.plot[1] && door.z <= h.plot[3]);
      if (home) return { key: home.key, door, dx, dz };
      break;
    }
  }
  return null;
}

export const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;
export const keyOf = (p: Tile) => cellKey(p.x, p.y, p.z);
