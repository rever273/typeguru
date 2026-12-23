import * as THREE from "three";
import { props, talents, type Reaction } from "./reactions";
import { freestandingLetterGeometry } from "./shapes";
import { BLOCK_TYPES, cellKey, FLOOR_HEIGHT, isRoadway, restsOnFloor } from "@typeguru/core";

const walkable = new Set(BLOCK_TYPES.filter(t =>
  t.cat === "roads" && t.shape === "floor" && (!isRoadway(t.id) || t.id === "crosswalk")
).map(t => t.id));
const narrowFixtures = new Set(BLOCK_TYPES.filter(t =>
  ["trafficLight", "mailbox", "roadSign", "lamp", "bollard", "signpost", "gardenLantern", "hydrant"].includes(t.shape)
).map(t => t.id));
const gestures = ["scratch", "stretch", "bend", "read", "type", "stumble"] as const;
type Gesture = typeof gestures[number] | "sit" | "knock" | "visit" | "wave" | "talk" | "clap" | Reaction;
type Fixture = Tile & { type: string; rot: number };
type Lookup = (x: number, y: number, z: number) => Fixture | undefined;
const doors = new Set(BLOCK_TYPES.filter(t => t.shape === "door").map(t => t.id));
const magicLetter = BLOCK_TYPES.find(t => t.id === "letter_t")!;
const directions = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
const LETTER_DURATION = 1.8;

type Tile = { x: number; y: number; z: number; axis?: "x" | "z" };
type Path = Tile & { neighbours: Path[]; bypass: boolean };
/** 2026-12-21: a footbridge deck is walked at the level of a pavement (one cell above its block) and only along its length, never through its rails */
const footbridges = new Set(["footbridge_wood", "footbridge_stone"]);
type WalkArea = { x: number; z: number; radius: number };
const BYPASS_OFFSET = 0.36;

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

const inArea = (node: Tile, area?: WalkArea) =>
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
export interface HomeResident {
  key: string;
  plot: readonly [number, number, number, number];
  /** open pages of the owner: all of them are one person, shown once */
  pages: number;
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
interface VisitHome {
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
/** guests: knocking, the step through the door and the time inside (seconds) */
export const VISIT_KNOCK = 1.6;
export const VISIT_STEP = 0.5;
export const VISIT_INSIDE = 3;
/** the UTC day of a time: a walker goes into the same home at most once a day */
export const visitDay = (ms: number): number => Math.floor(ms / 86_400_000);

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

/** the look of a home's person: from the home's public key, never from the owner's own costume */
export const residentCode = (key: string): number => parseInt(key.slice(-2), 16) % 100;

const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;
const keyOf = (p: Tile) => cellKey(p.x, p.y, p.z);
const outfits = [
  { style: "wizard", coats: [0x6548ad, 0x34569b], trim: 0xffcb60, legs: 0x382956 },
  { style: "ranger", coats: [0x398065, 0x827835], trim: 0xd89b55, legs: 0x523b32 },
  { style: "punk", coats: [0x383348, 0x302e31], trim: 0xf45885, legs: 0x454b69 },
  { style: "knight", coats: [0x8897ae, 0x75898a], trim: 0xcc4143, legs: 0x414e62 },
  { style: "explorer", coats: [0xc07939, 0x49888b], trim: 0xffdd8f, legs: 0x58482f },
  { style: "pilot", coats: [0xe9e5d7, 0xf18445], trim: 0x50daec, legs: 0x44516a },
  { style: "poet", coats: [0x843d5f, 0x385372], trim: 0xe6ab62, legs: 0x312b41 },
  { style: "sailor", coats: [0x25588b, 0x247675], trim: 0xffead0, legs: 0x253952 },
  { style: "chef", coats: [0xfff3dc, 0xe6e3d5], trim: 0xb53340, legs: 0x393552 },
  { style: "bard", coats: [0x537a40, 0x995b37], trim: 0xffba3e, legs: 0x563947 },
] as const;
const skins = [0xffc798, 0xc98557, 0x874e36, 0xf1aa78];
const hair = [0x352732, 0x79442c, 0xd99747, 0x413b3b];
const parts = 12;
/** D173: at most this many walkers however many pages are online (each one is ~20 boxes a frame) */
export const MAX_WALKERS = 40;
/** TG_013 stage 9: at most this many of them are anchored to a home (they count inside MAX_WALKERS) */
const MAX_RESIDENTS = 12;
const accessories = 8;
/** D225: from this zoom on people gather in the view (farther out they are specks); how long one is out of it first, and the pavement each needs */
const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
const GATHER_ZOOM = 0.35;
const AWAY_S = 2;
/** D229: somebody just beyond the edge (so far from the middle, 1 being the edge) is left alone longer: the player may be going after them */
const NEAR_EDGE = 1.6;
const NEAR_EDGE_S = 15;
const TILES_PER_PERSON = 6;
function spawn(from: Path, code: number) {
  const outfit = outfits[code % 10]!;
  const palette = Math.floor(code / 10);
  const shirt = new THREE.Color(outfit.coats[palette % 2]!).offsetHSL(Math.floor(palette / 2) * 0.16, 0, 0).getHex();
  return {
    code, machine: false,
    from, to: pick(from.neighbours), progress: Math.random(), speed: 0.48 + Math.random() * 0.32,
    offsetX: 0, offsetZ: 0, lane: 0.2 + Math.random() * 0.05,
    outfit, shirt, skin: skins[code % skins.length]!, hair: hair[(palette + code) % hair.length]!,
    height: 0.88 + (code * 7 % 11) * 0.02, width: 0.9 + (code * 3 % 11) * 0.02,
    gesture: null as Gesture | null, elapsed: 0, duration: 0, cooldown: 0,
    fixture: null as Fixture | null, reply: false,
    facing: 0, heading: NaN, targetX: 0, targetZ: 0, seatHeight: 0,
  };
}

type Visit = { key: string; sx: number; sz: number; kx: number; kz: number; ix: number; iz: number; walk: number; fired: boolean };
type Person = ReturnType<typeof spawn> & {
  partner?: Person | null;
  home?: WalkArea & { key: string };
  route?: Path[];
  recent?: string[];
  /** this page's own walker: only its visits are reported */
  own?: boolean;
  visit?: Visit;
  /** a U-turn at a dead end: the walker circles the end of the path on its lane instead of side-stepping across it */
  turn?: { lx: number; lz: number; s: number; a: number };
  /** D225: seconds out of the view (somebody without a home then comes back into it), and seconds since such a return (it grows in) */
  away?: number;
  age?: number;
  /** out of the view and not drawn */
  unseen?: boolean;
  /** home key -> UTC day of this walker's last visit there */
  visited?: Map<string, number>;
};
const laneX = (p: Person) => (p.to.z - p.from.z) * p.lane;
const laneZ = (p: Person) => (p.from.x - p.to.x) * p.lane;
const arriveX = (p: Person) => p.to.bypass ? BYPASS_OFFSET : laneX(p);
const arriveZ = (p: Person) => p.to.bypass ? BYPASS_OFFSET : laneZ(p);
const turnAt = (p: Person) => {
  const t = p.turn!, c = Math.cos(t.s * t.a), n = Math.sin(t.s * t.a);
  return { x: t.lx * c - t.lz * n, z: t.lx * n + t.lz * c };
};
// At a narrow fixture the edge port is off-centre. The two halves of
// the segment join at that port instead of cutting diagonally through the post.
function bypassAxis(p: Person, axis: "x" | "z", startOffset: number, endOffset: number) {
  const from = p.from[axis], to = p.to[axis];
  const start = from + (p.from.bypass ? BYPASS_OFFSET : startOffset);
  const end = to + endOffset;
  const edge = from === to ? from + BYPASS_OFFSET : (from + to) / 2;
  return p.progress < 0.5 ? THREE.MathUtils.lerp(start, edge, p.progress * 2)
    : THREE.MathUtils.lerp(edge, end, p.progress * 2 - 1);
}
const worldX = (p: Person) => p.turn ? p.from.x + turnAt(p).x
  : p.from.bypass || p.to.bypass ? bypassAxis(p, "x", p.offsetX, arriveX(p)) : p.from.x + (p.to.x - p.from.x) * p.progress +
  THREE.MathUtils.lerp(p.offsetX, laneX(p), THREE.MathUtils.smoothstep(p.progress, 0, 0.36));
const worldZ = (p: Person) => p.turn ? p.from.z + turnAt(p).z
  : p.from.bypass || p.to.bypass ? bypassAxis(p, "z", p.offsetZ, arriveZ(p)) : p.from.z + (p.to.z - p.from.z) * p.progress +
  THREE.MathUtils.lerp(p.offsetZ, laneZ(p), THREE.MathUtils.smoothstep(p.progress, 0, 0.36));

function pause(p: Person, gesture: Gesture, duration: number, facing: number) {
  p.gesture = gesture;
  p.duration = duration;
  p.elapsed = 0;
  p.facing = facing;
  p.targetX = worldX(p);
  p.targetZ = worldZ(p);
}

function resume(p: Person) {
  const other = p.partner;
  p.partner = null;
  p.fixture = null;
  p.visit = undefined;
  p.gesture = null;
  p.cooldown = 8 + Math.random() * 6;
  if (other?.partner === p) resume(other);
}

/** where a visiting walker is at time t of the visit, which way it faces and whether it is inside (hidden), walking or knocking */
export function visitPose(v: Visit, t: number) {
  const lerp = THREE.MathUtils.lerp;
  const knockAt = v.walk, stepIn = knockAt + VISIT_KNOCK, inside = stepIn + VISIT_STEP, stepOut = inside + VISIT_INSIDE, back = stepOut + VISIT_STEP;
  const along = (ax: number, az: number, bx: number, bz: number, f: number) => ({ x: lerp(ax, bx, f), z: lerp(az, bz, f) });
  if (t < knockAt) return { ...along(v.sx, v.sz, v.kx, v.kz, THREE.MathUtils.smootherstep(t / v.walk, 0, 1)), moving: true, out: false, hidden: false, knock: -1 };
  if (t < stepIn) return { x: v.kx, z: v.kz, moving: false, out: false, hidden: false, knock: t - knockAt };
  if (t < inside) return { ...along(v.kx, v.kz, v.ix, v.iz, (t - stepIn) / VISIT_STEP), moving: true, out: false, hidden: false, knock: -1 };
  if (t < stepOut) return { x: v.ix, z: v.iz, moving: false, out: false, hidden: true, knock: -1 };
  if (t < back) return { ...along(v.ix, v.iz, v.kx, v.kz, (t - stepOut) / VISIT_STEP), moving: true, out: true, hidden: false, knock: -1 };
  return { ...along(v.kx, v.kz, v.sx, v.sz, THREE.MathUtils.smootherstep((t - back) / v.walk, 0, 1)), moving: true, out: true, hidden: false, knock: -1 };
}
const visitLength = (walk: number) => 2 * walk + VISIT_KNOCK + 2 * VISIT_STEP + VISIT_INSIDE;

export class Walkers {
  private at: Lookup = () => undefined;
  private houses: readonly VisitHome[] = [];
  private self?: { code: number; home?: string };
  private changed = false;
  /** home keys this page's own walker went into today (`day:key`): each is reported once */
  private readonly reported = new Set<string>();
  /** called when this page's own walker goes into a finished home */
  onVisit?: (key: string) => void;
  readonly group = new THREE.Group();
  private readonly tiles = new Set<Tile>();
  private readonly doorways = new Set<Tile & { rot: number }>();
  private paths = new Map<string, Path>();
  private people: Person[] = [];
  private dirty = false;
  private count = 0;
  private codes?: readonly number[];
  private homes?: readonly HomeResident[];
  private readonly magic = new THREE.MeshBasicMaterial({ color: 0xffdc71 });
  private readonly glyphs: Array<{ mesh: THREE.Mesh; turn: number }> = [];
  private mesh?: THREE.InstancedMesh;
  private readonly pose = new THREE.Object3D();
  private readonly root = new THREE.Matrix4();
  private readonly colour = new THREE.Color();
  private readonly size = new THREE.Vector3();

  /** the walking tile of each footbridge block (one cell above it, so a pavement beside its end joins it) */
  private readonly decks = new Map<object, Tile>();

  edit(block: Tile & { type: string; rot?: number }, added: boolean, at: (x: number, y: number, z: number) => { type: string } | undefined) {
    if (footbridges.has(block.type)) {
      const deck = this.decks.get(block);
      if (deck) {
        this.tiles.delete(deck);
        this.decks.delete(block);
      }
      if (added) {
        const tile = { x: block.x, y: block.y + 1, z: block.z, axis: (block.rot ?? 0) % 2 === 0 ? "z" as const : "x" as const };
        this.decks.set(block, tile);
        this.tiles.add(tile);
      }
    } else if (walkable.has(block.type)) {
      if (added) this.tiles.add(block);
      else this.tiles.delete(block);
    } else if (doors.has(block.type)) {
      const door = block as Tile & { type: string; rot?: number };
      if (added) this.doorways.add({ x: door.x, y: door.y, z: door.z, rot: door.rot ?? 0 });
      else for (const d of this.doorways) if (d.x === door.x && d.y === door.y && d.z === door.z) this.doorways.delete(d);
    } else if (block.type !== "bench" && !isRoadway(block.type) &&
      (this.dirty || !this.tiles.size || !walkable.has(at(block.x, block.y - 1, block.z)?.type ?? ""))) return;
    this.dirty = true;
  }

  private camera?: THREE.OrthographicCamera;
  private gather = 0;
  private readonly spot = new THREE.Vector3();
  /** D225: the view: the people without a home walk where it is, and whoever is out of it is not drawn */
  setView(camera: THREE.OrthographicCamera) {
    this.camera = camera;
  }
  /** how far a place is from the middle of the view: 1 at its edge */
  private reach(x: number, y: number, z: number): number {
    const p = this.spot.set(x, y + 0.4, z).project(this.camera!);
    return Math.max(Math.abs(p.x), Math.abs(p.y));
  }
  private readonly shown = (t: Tile): boolean => this.reach(t.x, t.y, t.z) < 0.95;

  /**
   * D225: people without a home who have been out of the view for a while come back into it: from a pavement just beyond its edge, so they walk
   * in; where no pavement leads into the view, on one inside it. Never more of them than the pavement in view has room for. Their number in
   * the world does not change: before, they walked about the whole loaded map, mostly where nobody was looking.
   */
  private bring(dt: number): void {
    if (!this.camera || this.camera.zoom < GATHER_ZOOM) return;
    let inside = 0;
    const lost: Person[] = [];
    for (const p of this.people) {
      const reach = this.reach(worldX(p), p.from.y, worldZ(p));
      if (reach < 1.05) {
        p.away = 0;
        inside++;
      } else if (!p.home && !p.gesture && (p.away = (p.away ?? 0) + dt) > (reach < NEAR_EDGE ? NEAR_EDGE_S : AWAY_S)) lost.push(p);
    }
    this.gather -= dt;
    if (!lost.length || this.gather > 0) return;
    this.gather = 0.5;
    const edge: Path[] = [], middle: Path[] = [];
    for (const t of this.paths.values()) {
      if (!t.neighbours.length || t.bypass) continue;
      const r = this.reach(t.x, t.y, t.z);
      if (r < 0.95) middle.push(t);
      else if (r > 1.05 && r < 1.3) edge.push(t);
    }
    const inward = (t: Path) => t.neighbours.reduce((a, b) => (this.reach(b.x, b.y, b.z) < this.reach(a.x, a.y, a.z) ? b : a));
    const ways = edge.filter((t) => { const n = inward(t); return this.reach(n.x, n.y, n.z) < this.reach(t.x, t.y, t.z) - 0.005; });
    const room = Math.max(2, Math.floor(middle.length / TILES_PER_PERSON)) - inside;
    // a few at a time, so a crowd does not march in as one
    for (const p of lost.slice(0, Math.min(3, room))) {
      if (!middle.length) return;
      const free = (ways.length ? ways : middle).filter((t) => !this.people.some((o) => o.from === t));
      if (!free.length) return;
      const from = pick(free);
      p.from = from;
      p.to = ways.length ? inward(from) : pick(from.neighbours);
      p.route = p.turn = undefined;
      p.progress = p.away = 0;
      p.age = ways.length ? undefined : 0;
      p.heading = NaN;
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
    }
  }

  /** the finished homes in view that passing walkers may visit */
  setHouses(houses: readonly VisitHome[]) {
    this.houses = houses;
  }

  /** this page's own walker: its look code, and its home when it lives at one (then the home's person is this page's walker) */
  setSelf(code: number | undefined, home?: string) {
    const next = code === undefined ? undefined : { code, home };
    if (next?.code === this.self?.code && next?.home === this.self?.home) return;
    this.self = next;
    this.changed = true;
  }

  sync(count: number, occupied: Lookup, codes?: readonly number[], homes?: readonly HomeResident[]) {
    this.at = occupied;
    if (!this.dirty && !this.changed && this.count === count && this.codes === codes && this.homes === homes) return;
    this.changed = false;
    this.codes = codes;
    this.homes = homes;
    const changedPaths = this.dirty;
    if (changedPaths) this.paths = walkways(this.tiles, occupied, this.doorways);
    this.dirty = false;
    this.count = count;
    const available = [...this.paths.values()];
    // the homes of people who are here, with a real sidewalk: each one's open pages become a single person at the home
    const anchors: Array<{ key: string; anchor: Path; radius: number; pages: number }> = [];
    if (available.length) for (const h of homes ?? []) {
      if (anchors.length >= MAX_RESIDENTS || h.pages < 1) continue;
      const walk = homeSidewalk(h.plot, this.paths);
      if (walk) anchors.push({ key: h.key, ...walk, pages: h.pages });
    }
    let pool = codes ? [...codes] : undefined;
    let poolCount = count;
    for (const a of anchors) {
      poolCount = Math.max(0, poolCount - a.pages);
      for (let i = 0; i < a.pages && pool?.length; i++) {
        const at = pool.indexOf(residentCode(a.key));
        pool.splice(at < 0 ? pool.length - 1 : at, 1);
      }
    }
    if (!anchors.length) pool = codes ? [...codes] : undefined;
    const target = available.length ? Math.min(poolCount, MAX_WALKERS - anchors.length) : 0;
    // a crowd larger than the cap: an even sample of the codes ordered by kind, so every kind keeps its share
    const ordered = pool && pool.length > target ? pool.sort((a, b) => a % 10 - b % 10 || a - b) : pool;
    const needed = new Map<number, number>();
    for (let i = 0; i < target; i++) {
      const code = ordered?.length ? ordered[Math.floor(i * ordered.length / target)]! : i % 100;
      needed.set(code, (needed.get(code) ?? 0) + 1);
    }
    // this page's own walker is always in the crowd (a sample of a large crowd could leave it out): the most common look gives up one
    const self = this.self;
    const selfAnchored = self?.home !== undefined && anchors.some(a => a.key === self.home);
    if (self && !selfAnchored && target > 0 && !needed.has(self.code)) {
      let top = -1, most = 0;
      for (const [code, k] of needed) if (k > most) { most = k; top = code; }
      if (most === 1) needed.delete(top);
      else needed.set(top, most - 1);
      needed.set(self.code, 1);
    }
    const wanted = new Map(anchors.map(a => [a.key, a]));
    this.people = this.people.filter(p => {
      if (p.home) {
        const keep = wanted.has(p.home.key);
        if (!keep) resume(p);
        return keep;
      }
      const left = needed.get(p.code) ?? 0;
      if (!left) resume(p);
      else needed.set(p.code, left - 1);
      return left > 0;
    });
    const used = new Set<Path>();
    for (const person of this.people) {
      const f = person.fixture;
      if (f && occupied(f.x, f.y, f.z) !== f) resume(person);
      const from = this.paths.get(keyOf(person.from));
      const to = this.paths.get(keyOf(person.to));
      const a = person.home ? wanted.get(person.home.key) : undefined;
      if (a) {
        if (person.home?.x !== a.anchor.x || person.home.z !== a.anchor.z) person.route = undefined;
        person.home = { key: a.key, x: a.anchor.x, z: a.anchor.z, radius: a.radius };
        wanted.delete(a.key);
      }
      if (changedPaths) person.route = undefined;
      if (from && to && from.neighbours.includes(to) && inArea(from, person.home) && inArea(to, person.home)) {
        person.from = from;
        person.to = to;
        used.add(from);
      } else {
        resume(person);
        person.from = a ? a.anchor : pick(available);
        person.to = pick(person.from.neighbours);
        person.turn = undefined;
        person.route = undefined;
        person.progress = 0;
        person.offsetX = person.from.bypass ? BYPASS_OFFSET : laneX(person);
        person.offsetZ = person.from.bypass ? BYPASS_OFFSET : laneZ(person);
        used.add(person.from);
      }
    }
    for (const a of wanted.values()) {
      const p: Person = spawn(a.anchor, residentCode(a.key));
      p.home = { key: a.key, x: a.anchor.x, z: a.anchor.z, radius: a.radius };
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
      this.people.push(p);
      used.add(a.anchor);
    }
    const free = available.filter(p => !used.has(p));
    for (const [code, missing] of needed) for (let n = 0; n < missing; n++) {
      const i = Math.floor(Math.random() * free.length);
      const start = free[i] ?? pick(available);
      if (free.length) {
        free[i] = free[free.length - 1]!;
        free.pop();
      }
      const p = spawn(start, code);
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
      this.people.push(p);
    }
    const mine = (p: Person) => self !== undefined && (selfAnchored ? p.home?.key === self.home : !p.home && p.code === self.code);
    const own = this.people.find(p => p.own && mine(p)) ?? this.people.find(mine);
    for (const p of this.people) p.own = p === own;
    const total = target + anchors.length;
    if (!total) {
      if (this.mesh) this.mesh.count = 0;
      return;
    }
    const capacity = total * (parts + accessories);
    if (!this.mesh || this.mesh.instanceMatrix.count < capacity) {
      this.dispose();
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), capacity);
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.mesh.frustumCulled = false;
      this.group.add(this.mesh);
    }
    this.mesh.count = total * parts;
    this.step(0, true);
  }

  applaud() {
    const free = this.people.filter(p => !p.gesture && !p.cooldown);
    if (!free.length) return false;
    const p = pick(free);
    pause(p, "clap", 2.4, Math.atan2(p.to.x - p.from.x, p.to.z - p.from.z));
    return true;
  }

  greet(ray: THREE.Ray, limit: number, sound?: (voice: number) => void) {
    if (!this.mesh || !this.group.visible || !this.mesh.count) return false;
    const centre = new THREE.Vector3();
    let hit: Person | undefined;
    for (const [i, p] of this.people.entries()) {
      if (p.gesture === "visit") continue;
      centre.fromArray(this.mesh.instanceMatrix.array, i * parts * 16 + 12);
      const distance = centre.distanceTo(ray.origin);
      if (distance >= limit || ray.distanceSqToPoint(centre) > 0.081) continue;
      hit = p;
      limit = distance;
    }
    if (!hit) return false;
    resume(hit);
    pause(hit, "wave", 1.8, Math.atan2(-ray.direction.x, -ray.direction.z));
    sound?.(hit.code);
    return true;
  }

  /** a walker that has just reached a tile by a finished home's door goes in, once a day for each home */
  private knockIn(p: Person) {
    const spot = findVisit(p.from.x, p.from.y, p.from.z, this.at, this.houses, p.home?.key);
    if (!spot) return false;
    const day = visitDay(Date.now());
    if (p.visited?.get(spot.key) === day || (p.own && this.reported.has(`${day}:${spot.key}`))) return false;
    if (this.people.some(other => other.fixture === spot.door)) return false;
    const { door, dx, dz } = spot;
    const sx = worldX(p), sz = worldZ(p);
    const kx = door.x - dx * 0.62, kz = door.z - dz * 0.62;
    const walk = Math.max(0.6, Math.hypot(kx - sx, kz - sz) / p.speed);
    pause(p, "visit", visitLength(walk), Math.atan2(dx, dz));
    p.fixture = door;
    p.visit = { key: spot.key, sx, sz, kx, kz, ix: door.x + dx * 0.15, iz: door.z + dz * 0.15, walk, fired: false };
    return true;
  }

  private stop(p: Person) {
    const { x, y, z } = p.from;
    for (const [dx, dz] of directions) {
      const base = this.at(x + dx, y, z + dz);
      const neighbour = this.at(x + dx, y + 1, z + dz);
      if (p.outfit.style === "explorer" && (doors.has(base?.type ?? "") || neighbour?.type.startsWith("window_") || base?.type.startsWith("window_"))) {
        pause(p, "photo", 2.5, Math.atan2(dx, dz));
        return;
      }
      const mailbox = base?.type === "mailbox" ? base : neighbour?.type === "mailbox" ? neighbour : null;
      if (mailbox && !this.people.some(other => other.fixture === mailbox)) {
        const [fx, fz] = directions[mailbox.rot]!;
        if (fx !== -dx || fz !== -dz) continue;
        pause(p, "post", 3.6, Math.atan2(dx, dz));
        p.fixture = mailbox;
        p.targetX = mailbox.x - dx * 0.55;
        p.targetZ = mailbox.z - dz * 0.55;
        return;
      }
      if (base?.type === "fountain") {
        pause(p, "coin", 1.6, Math.atan2(dx, dz));
        return;
      }
      if (base?.type === "keyboard_statue" || this.at(x + dx, y + 1, z + dz)?.type === "keyboard_statue") {
        pause(p, "photo", 2.5, Math.atan2(dx, dz));
        return;
      }
      const item = base?.type === "bench" || doors.has(base?.type ?? "") ? base : this.at(x + dx, y + 1, z + dz);
      if (!item || (item.type !== "bench" && !doors.has(item.type))) continue;
      const [fx, fz] = directions[item.rot]!;
      const seat = item.type === "bench";
      if (seat ? fx !== -dx || fz !== -dz : fx * dx + fz * dz === 0) continue;
      if (item.y > y && (!seat || !restsOnFloor(item.type, base?.type))) continue;
      if (this.people.some(other => other.fixture === item)) continue;
      pause(p, seat ? "sit" : "knock", seat ? 12 + Math.random() * 10 : 3.6, Math.atan2(dx, dz));
      p.fixture = item;
      p.machine = seat && Math.random() < 0.5;
      p.targetX = item.x - dx * (seat ? 0.055 : 0.26);
      p.targetZ = item.z - dz * (seat ? 0.055 : 0.26);
      p.seatHeight = 0.39 - (item.y === y ? FLOOR_HEIGHT : 0);
      return;
    }
    for (const other of this.people) {
      if (other === p || other.gesture || other.cooldown || other.from.y !== y) continue;
      const dx = worldX(other) - worldX(p), dz = worldZ(other) - worldZ(p);
      const distance = dx * dx + dz * dz;
      if (distance < 0.25 || distance > 1.44) continue;
      if (other.from !== p.from && !p.from.neighbours.includes(other.from)) continue;
      if (dx * (other.to.x - other.from.x) + dz * (other.to.z - other.from.z) >= 0) continue;
      const action = Math.random() < 0.5 ? "wave" : "talk";
      const duration = action === "wave" ? 1.8 : 4 + Math.random() * 3;
      pause(p, action, duration, Math.atan2(dx, dz));
      pause(other, action, duration, Math.atan2(-dx, -dz));
      p.partner = other;
      other.partner = p;
      p.reply = false;
      other.reply = true;
      return;
    }
    const action = Math.random() < 0.45 ? pick(talents[p.outfit.style]) : pick(gestures);
    pause(p, action, action === "letter" ? LETTER_DURATION : action === "type" || action === "read" ? 3.8 : 1.6 + Math.random() * 1.2,
      Math.atan2(p.to.x - x, p.to.z - z));
  }

  step(dt: number, paint = false) {
    const mesh = this.mesh;
    if (!mesh?.count || !this.group.visible && !paint) return;
    if (dt > 0) this.bring(dt);
    const pose = this.pose;
    let index = 0;
    let glyphCount = 0;
    const baseCount = this.people.length * parts;
    let tail = baseCount;
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number, angle = 0) => {
      pose.position.set(x, y, z);
      pose.rotation.set(angle, 0, 0);
      pose.scale.set(w, h, d);
      pose.updateMatrix();
      mesh.setMatrixAt(index, pose.matrix.premultiply(this.root));
      if (paint || index >= baseCount) mesh.setColorAt(index, this.colour.setHex(colour));
      index++;
    };
    for (const p of this.people) {
      if (p.gesture) {
        p.elapsed += dt;
        const v = p.visit;
        if (v && !v.fired && p.elapsed >= v.walk + VISIT_KNOCK + VISIT_STEP) {
          // inside: this walker has been here today; this page's own walker reports it (once a day for each home)
          v.fired = true;
          const day = visitDay(Date.now());
          (p.visited ??= new Map()).set(v.key, day);
          if (p.own && !this.reported.has(`${day}:${v.key}`)) {
            this.reported.add(`${day}:${v.key}`);
            this.onVisit?.(v.key);
          }
        }
        if (p.elapsed >= p.duration) resume(p);
      } else {
        p.cooldown = Math.max(0, p.cooldown - dt);
        if (p.turn) {
          p.turn.a += dt * p.speed / Math.hypot(p.turn.lx, p.turn.lz);
          if (p.turn.a >= Math.PI) {
            p.offsetX = -p.turn.lx;
            p.offsetZ = -p.turn.lz;
            p.turn = undefined;
            p.progress = 0;
          }
        } else p.progress += dt * p.speed / Math.hypot(p.to.x - p.from.x, p.to.z - p.from.z);
        if (p.age !== undefined && (p.age += dt) > 0.5) p.age = undefined;
      }
      if (p.progress >= 1) {
        p.progress--;
        const recent = (p.recent ??= []);
        recent.push(keyOf(p.to));
        if (recent.length > 14) recent.shift();
        if (!p.route?.length) p.route = planWalk(p.to, p.from, recent, p.home, this.camera && !p.home ? this.shown : undefined);
        const next = p.route.pop() ?? p.from;
        p.offsetX = arriveX(p);
        p.offsetZ = arriveZ(p);
        const dead = next === p.from;
        if (dead && !p.to.bypass) {
          // tangent at the start of the circle must point along the walking direction
          const lx = p.offsetX, lz = p.offsetZ;
          const along = (p.to.x - p.from.x) * -lz + (p.to.z - p.from.z) * lx;
          p.turn = { lx, lz, s: along >= 0 ? 1 : -1, a: 0 };
        }
        p.from = p.to;
        p.to = next;
        if (dead) p.progress = 0;
        if (this.knockIn(p)) p.progress = 0;
        else if (!dead && p.cooldown === 0 && Math.random() < 0.2) {
          p.progress = 0;
          this.stop(p);
        }
      }
    }
    for (const p of this.people) {
      // out of the view: the walk goes on, the picture of about twenty boxes is put away once and not made again until it is needed
      if (!paint && this.camera && this.reach(worldX(p), p.from.y, worldZ(p)) > 1.25) {
        if (!p.unseen) for (let i = 0; i < parts; i++) mesh.setMatrixAt(index + i, nowhere);
        p.unseen = true;
        index += parts;
        continue;
      }
      p.unseen = false;
      const dx = p.to.x - p.from.x, dz = p.to.z - p.from.z;
      const remaining = p.duration - p.elapsed;
      const edge = Math.min(p.elapsed, remaining);
      const visit = p.gesture === "visit" && p.visit ? visitPose(p.visit, p.elapsed) : null;
      const reach = p.fixture ? THREE.MathUtils.smoothstep(edge, 0, 0.85) : 0;
      const sit = p.gesture === "sit" ? THREE.MathUtils.smoothstep(edge, 0.65, 1) : 0;
      const walking = visit ? visit.moving : !p.gesture || (p.fixture && reach < 1);
      const swing = walking ? Math.sin((visit ? p.elapsed * p.speed : p.fixture ? reach : p.progress) * Math.PI * 4) * 0.48 : 0;
      const returning = p.fixture && remaining < 0.85;
      const stumble = p.gesture === "stumble" ? p.elapsed / p.duration : 0;
      const glance = stumble > 0.4 ? Math.sin((stumble - 0.4) * Math.PI / 0.6) * 2.35 : 0;
      // on the road the heading eases round the shortest way, so a turn at a corner or a dead end is a smooth turn, not a snap
      let wanted = Math.atan2(dx, dz);
      if (p.turn) {
        const o = turnAt(p);
        wanted = Math.atan2(-p.turn.s * o.z, p.turn.s * o.x);
      }
      if (!Number.isFinite(p.heading) || visit || p.gesture || p.turn) p.heading = wanted;
      else {
        const diff = Math.atan2(Math.sin(wanted - p.heading), Math.cos(wanted - p.heading));
        p.heading += diff * Math.min(1, dt * 9);
      }
      const angle = visit ? p.facing + (visit.out ? Math.PI : 0) : p.gesture ? p.facing + Math.PI * (returning ? 1 : sit) + glance : p.heading;
      this.root.makeRotationY(angle);
      this.root.scale(this.size.set(p.width, p.height, p.width));
      const lift = sit * (p.seatHeight - 0.17 * p.height);
      this.root.setPosition(visit ? visit.x : THREE.MathUtils.lerp(worldX(p), p.targetX, reach),
        p.from.y + FLOOR_HEIGHT + lift + p.height * (0.0525 * Math.abs(Math.sin(swing)) - 0.22 * (1 - Math.cos(swing))),
        visit ? visit.z : THREE.MathUtils.lerp(worldZ(p), p.targetZ, reach));
      // inside the home: nothing of the walker is seen until it steps out again
      if (visit?.hidden) this.root.scale(this.size.setScalar(0.001));
      else if (p.age !== undefined) this.root.scale(this.size.setScalar(Math.max(0.01, Math.min(1, p.age * 2))));
      const phase = p.gesture ? p.elapsed / p.duration : 0;
      if (p.gesture === "letter") {
        let glyph = this.glyphs[glyphCount];
        if (!glyph) {
          const mesh = new THREE.Mesh(freestandingLetterGeometry(magicLetter), this.magic);
          mesh.scale.setScalar(.75);
          glyph = { mesh, turn: 0 };
          this.glyphs.push(glyph);
          this.group.add(mesh);
        }
        glyphCount++;
        glyph.mesh.visible = true;
        glyph.mesh.position.setFromMatrixPosition(this.root);
        // Hold a slight three-quarter angle between the two halves of the spin.
        glyph.turn = .32 + Math.PI * (THREE.MathUtils.smoothstep(phase, 0, .27) + THREE.MathUtils.smoothstep(phase, .73, 1) - 1);
        this.root.scale(this.size.setScalar(0.001));
      }
      const amount = Math.sin(Math.PI * phase) ** 2;
      const beat = Math.sin(p.elapsed * 4 + (p.reply ? Math.PI : 0));
      const machine = sit === 1 && p.machine;
      const trip = stumble && stumble < 0.4 ? Math.sin(stumble * Math.PI / 0.4) : 0;
      const bend = p.gesture === "bow" ? amount * 1.04 : p.gesture === "headbang" ? amount * (0.36 + 0.37 * Math.sin(phase * 26)) :
        trip ? trip * 0.87 : p.gesture === "talk" ? 0.085 * beat : p.gesture === "sit" ? 0.04 * sit :
        amount * (p.gesture === "bend" ? 0.95 : p.gesture === "stretch" ? -0.16 : 0.22);
      const cos = Math.cos(bend), sin = Math.sin(bend);
      // Rotate the upper body about the hips, keeping both feet planted.
      box(0, 0.22 + 0.11 * cos, 0.11 * sin, 0.2, 0.23, 0.14, p.shirt, bend);
      box(0, 0.22 + 0.32 * cos - 0.01 * sin, 0.32 * sin + 0.01 * cos, 0.21, 0.2, 0.2, p.skin, bend);
      box(0, 0.22 + 0.407 * cos + 0.01 * sin, 0.407 * sin - 0.01 * cos, 0.23, 0.085, 0.23, p.hair, bend);
      for (const side of [-1, 1]) {
        const leg = -side * swing - sit * Math.PI / 2;
        box(side * 0.052, 0.22 - 0.11 * Math.cos(leg), -Math.sin(leg) * 0.11, 0.088, 0.22, 0.105, p.outfit.legs, leg);
        let arm = side * swing;
        let x = side * 0.135;
        const active = THREE.MathUtils.smoothstep(edge, 0, 0.35);
        if (p.gesture && talents[p.outfit.style].some(g => g === p.gesture)) {
          arm = -active * (1.25 + 0.2 * side * beat);
          if (p.gesture === "airGuitar" || p.gesture === "lute") {
            arm = side > 0 ? -1.12 + 0.48 * Math.sin(22 * p.elapsed) : -1.62;
            x *= 0.63;
          } else if (p.gesture === "salute" || p.gesture === "hatTip") {
            arm = side > 0 ? -2.63 * active : 0;
          } else if (p.gesture === "scope" || p.gesture === "binoculars" || p.gesture === "flute") {
            arm = -2.02 * active;
            x *= 0.6;
          } else if (p.gesture === "spell") arm = -2.4 + side * beat * 0.55;
          else if (p.gesture === "bow") arm = bend;
        }
        if ((p.gesture === "coin" || p.gesture === "post") && side > 0) arm = -2.15 * amount;
        if (p.gesture === "type" || machine) {
          arm = active * (-1.24 + side * 0.08 * Math.sin(22 * p.elapsed));
          x *= 1 - 0.45 * active;
        }
        if (p.gesture === "read" || p.gesture === "photo") {
          arm = active * (p.gesture === "photo" ? -2.14 : -1.4);
          x *= 1 - 0.38 * active;
        }
        if (p.gesture === "clap") {
          arm = -1.49 * active;
          x -= side * active * (0.06 + 0.04 * Math.cos(p.elapsed * 17));
        }
        if (trip) arm = -trip * (1.5 + side * 0.55);
        if (p.gesture === "wave" && side === 1) arm = active * (-2.65 + 0.34 * Math.sin(13 * p.elapsed));
        if (p.gesture === "talk" && side === 1) arm = -active * (0.3 + 0.95 * Math.max(0, beat));
        if (p.gesture === "knock" && side === 1) arm = THREE.MathUtils.smoothstep(edge, 0.7, 1) * (-1.55 + 0.65 * Math.cos(12 * p.elapsed));
        if (visit && visit.knock >= 0 && side === 1)
          arm = THREE.MathUtils.smoothstep(Math.min(visit.knock, VISIT_KNOCK - visit.knock), 0, 0.3) * (-1.55 + 0.65 * Math.cos(12 * p.elapsed));
        if (p.gesture === "stretch") arm = -Math.PI * amount;
        if (p.gesture === "scratch" && side === 1) {
          arm = amount * (0.78 + 0.22 * Math.sin(phase * Math.PI * 12));
          x -= 0.035 * amount;
        }
        box(x, 0.22 + 0.205 * cos - 0.095 * Math.cos(arm), 0.205 * sin - 0.095 * Math.sin(arm),
          0.067, 0.19, 0.09, p.shirt, arm);
      }
      // Local clothing coordinates follow the same hip pivot as the head and torso.
      const detail = (y: number, z: number, w: number, h: number, d: number, colour: number, x = 0) =>
        box(x, 0.22 + (y - 0.22) * cos - z * sin, (y - 0.22) * sin + z * cos, w, h, d, colour, bend);
      const { style, trim } = p.outfit;
      for (const x of [-0.05, 0.05]) detail(0.544, 0.112, 0.025, 0.034, 0.01, 0x292031, x);
      switch (style) {
        case "wizard":
          detail(0.64, 0, 0.35, 0.04, 0.33, trim);
          detail(0.71, 0, 0.2, 0.11, 0.2, p.shirt);
          detail(0.8, -0.025, 0.105, 0.09, 0.11, p.shirt);
          break;
        case "ranger":
          detail(0.624, -0.04, 0.26, 0.13, 0.26, p.shirt);
          detail(0.4, -0.113, 0.24, 0.39, 0.065, p.shirt);
          detail(0.443, 0, 0.235, 0.055, 0.195, trim);
          break;
        case "punk":
          detail(0.705, -0.015, 0.056, 0.115, 0.235, trim);
          detail(0.65, -0.142, 0.056, 0.13, 0.04, trim);
          detail(0.281, 0, 0.21, 0.035, 0.16, 0xc4cbce);
          break;
        case "knight":
          detail(0.621, 0, 0.25, 0.16, 0.26, p.shirt);
          detail(0.544, 0.12, 0.212, 0.049, 0.033, 0x303543);
          detail(0.738, -0.06, 0.057, 0.09, 0.19, trim);
          break;
        case "explorer":
          detail(0.633, 0, 0.35, 0.04, 0.31, trim);
          detail(0.688, 0, 0.21, 0.083, 0.2, trim);
          detail(0.338, -0.113, 0.17, 0.217, 0.1, 0x80432c);
          break;
        case "pilot":
          detail(0.596, -0.025, 0.272, 0.22, 0.245, p.shirt);
          detail(0.552, 0.108, 0.246, 0.107, 0.07, 0x25435f);
          detail(0.58, 0.144, 0.127, 0.018, 0.01, trim, -0.032);
          break;
        case "poet":
          if (p.gesture === "hatTip") {
            box(0.12 * amount, 0.646 + 0.14 * amount, 0.12 * amount, 0.308, 0.03, 0.292, 0x292334);
            box(0.12 * amount, 0.729 + 0.14 * amount, 0.12 * amount, 0.215, 0.15, 0.21, 0x292334);
            box(0.12 * amount, 0.682 + 0.14 * amount, 0.12 * amount, 0.225, 0.033, 0.22, trim);
            break;
          }
          detail(0.646, 0, 0.308, 0.03, 0.292, 0x292334);
          detail(0.729, 0, 0.215, 0.15, 0.21, 0x292334);
          detail(0.682, 0, 0.225, 0.033, 0.22, trim);
          break;
        case "chef":
          detail(0.67, 0, 0.22, 0.115, 0.22, 0xfff6df);
          detail(0.757, 0, 0.3, 0.09, 0.27, 0xfff6df);
          detail(0.432, 0, 0.222, 0.045, 0.18, trim);
          break;
        case "bard":
          detail(0.63, 0, 0.32, 0.045, 0.3, p.shirt);
          detail(0.692, 0, 0.214, 0.085, 0.215, p.shirt);
          detail(0.749, -0.04, 0.035, 0.17, 0.074, trim, 0.11);
          break;
        case "sailor":
          detail(0.656, 0, 0.265, 0.075, 0.247, trim);
          detail(0.717, 0, 0.071, 0.055, 0.071, 0xe24949);
          detail(0.424, 0, 0.22, 0.048, 0.19, trim);
          break;
      }
      if (!p.gesture) continue;
      const nextBody = index;
      index = tail;
      if (sit > 0) {
        for (const side of [-1, 1]) {
          box(side * 0.052, 0.22 - 0.09 * sit, 0.205, 0.088, 0.18 * sit, 0.09, p.outfit.legs);
          box(side * 0.052, 0.22 - 0.18 * sit, 0.228, 0.095, 0.05 * sit, 0.14, 0x302c32);
        }
      }
      if (machine) {
        box(0, 0.31, 0.19, 0.31, 0.061, 0.18, 0x285959);
        box(0, 0.35, 0.158, 0.247, 0.025, 0.083, 0xffdb98);
        box(0, 0.38, 0.242, 0.33, 0.06, 0.055, 0x293139);
        box(0, 0.44, 0.24, 0.202, 0.13, 0.014, 0xfff6dc);
      } else if (p.gesture === "read") {
        box(0, 0.396, 0.205, 0.29, 0.029, 0.16, 0xa54237, -0.48);
        for (const side of [-1, 1]) box(side * 0.069, 0.415, 0.196, 0.128, 0.02, 0.147, 0xffeace, -0.48);
      } else if (p.gesture === "photo") {
        box(0, 0.526, 0.165, 0.2, 0.111, 0.07, 0x252331);
        box(0, 0.526, 0.217, 0.075, 0.075, 0.052, 0x71a6ac);
        if (phase > 0.51 && phase < 0.61) box(0.066, 0.59, 0.215, 0.095, 0.095, 0.07, 0xffffff);
      } else if (p.gesture === "type") {
        const typing = Math.max(0.01, THREE.MathUtils.smoothstep(edge, 0, 0.35));
        const y = 0.33, z = 0.185 * typing;
        box(0, y, z, 0.29 * typing, 0.025, 0.15, 0x24334e);
        for (let row = -1; row <= 1; row++)
          box(0, y + 0.016, z + row * 0.042, (row === 1 ? 0.14 : 0.255) * typing, 0.012, 0.029, 0xb7e9ff);
      } else if (p.gesture === "post" && p.fixture && reach === 1) {
        const open = THREE.MathUtils.smoothstep(edge, 0.85, 1.34);
        const slide = THREE.MathUtils.smoothstep(p.elapsed, 1.28, 2.1);
        const slot = 0.696 - (p.fixture.y === p.from.y ? FLOOR_HEIGHT : 0);
        this.root.makeRotationY(p.facing);
        this.root.setPosition(p.targetX, p.from.y + FLOOR_HEIGHT, p.targetZ);
        box(0, slot, 0.312, 0.2, 0.045, 0.01, 0x30252c);
        box(0, slot + 0.024 - 0.024 * Math.cos(open * 1.5), 0.303 - 0.024 * Math.sin(open * 1.5),
          0.208, 0.048, 0.012, 0xcc3933, open * 1.5);
        if (slide < 1) box(0, slot - 0.1 * (1 - slide), 0.166 + slide * 0.225, 0.169, 0.012, 0.136, 0xffedba);
      } else props(p.gesture, phase, box);
      tail = index;
      index = nextBody;
    }
    for (let i = glyphCount; i < this.glyphs.length; i++) this.glyphs[i]!.mesh.visible = false;
    mesh.count = tail;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, tail * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if ((paint || tail > baseCount) && mesh.instanceColor) {
      const first = paint ? 0 : baseCount;
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(first * 3, (tail - first) * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  turnLetters(cameraYaw: number): void {
    for (const { mesh, turn } of this.glyphs) if (mesh.visible) mesh.rotation.y = cameraYaw + turn;
  }

  dispose() {
    for (const { mesh } of this.glyphs) this.group.remove(mesh);
    this.glyphs.length = 0;
    this.magic.dispose();
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.mesh = undefined;
  }
}
