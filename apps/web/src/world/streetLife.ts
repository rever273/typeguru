import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";
import { FLOOR_HEIGHT, isRoadway, WORLD } from "@typeguru/core";
import { roadBend, roadDiagonal, roadRamp } from "./flatForms";
import type { Block } from "./engine";

type Lookup = (x: number, y: number, z: number) => Block | undefined;
/** Check for an open exterior column and a clear take-off path before opening a window. */
export function windowFlightClear(w: Block, at: Lookup): boolean {
  const angle = w.rot * Math.PI / 2;
  const dx = Math.round(Math.sin(angle));
  const dz = Math.round(Math.cos(angle));
  for (let y = w.y; y <= WORLD.maxY; y++) {
    if (at(w.x + dx, y, w.z + dz)) return false;
  }
  for (let t = 0.15; t < 3.6; t += 0.15) {
    const distance = Math.round(0.46 + t * 1.45);
    const height = 0.46 + t * t * 0.37;
    for (let y = Math.floor(height - 0.15); y <= Math.floor(height + 0.22); y++) {
      if (at(w.x + dx * distance, w.y + y, w.z + dz * distance)) return false;
    }
  }
  return true;
}
const bridge = (b: Block) => b.type === "bridge_wood" || b.type === "bridge_stone";
const level = (b: Block) => bridge(b) ? b.y + 1 : b.y;
const road = (b: Block) => bridge(b) || (b.type !== "bike_lane" && isRoadway(b.type));
const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const colours = [0xffb230, 0x42c0c5, 0xf4776b, 0x9788db, 0xe7ecef];
const maxCars = 6;
type Lane = { tile: Block; dx: number; dz: number; x: number; z: number; width: number };
type Car = {
  from: Lane; to: Lane; progress: number; colour: number; age: number; exiting: boolean; turn?: Lane[];
  /** TG_013 stage 10: now and then one car is the postal van; it stops once by a mailbox beside its route and a letter flies in */
  van?: { stop: number; letter: number; mailbox?: Block; delivered: boolean };
  /** where it was drawn last (its middle), for a click; and the seconds left of a honk (it hops and flashes its lights) */
  at?: THREE.Vector3;
  honk?: number;
};
/** where a single-lane car drives, to the right of the middle of its tile (laneAt) */
const LANE = 0.216;
/** the lane on a 45 degree road: a little nearer to the middle, so the short curve between it and a straight road's lane turns no further than 45 degrees */
const DIAG_LANE = 0.16;
type Piece = { len: number; at: (f: number) => readonly [number, number, number] };
type Route = { pieces: Piece[]; length: number };

/**
 * 2026-12-21: a road tile that bends (flatForms.ts roadBend) is driven along its arc, not across its corner: the quarter circle round the
 * corner the two roads share, at the car's lane. A car entering by the road behind it (heading dx, dz) leaves by the other road. Gives the
 * lane's entry point, the exit direction and point, and the arc: x, z and the heading (an angle) at t, 0 at the entry and 1 at the exit.
 */
export function bendArc(tile: Block, dx: number, dz: number, at: Lookup) {
  const bend = roadBend(tile, at);
  if (!bend) return;
  const behind = bend.findIndex(([x, z]) => x === -dx && z === -dz);
  if (behind < 0) return;
  const [ex, ez] = bend[1 - behind]!;
  const rx = -dz, rz = dx;
  const sign = Math.sign(dx * ez - dz * ex);
  const r = 0.5 + (ex === rx && ez === rz ? -LANE : LANE);
  const px = tile.x - 0.5 * dx + 0.5 * ex, pz = tile.z - 0.5 * dz + 0.5 * ez;
  const entry = [tile.x - 0.5 * dx + LANE * rx, tile.z - 0.5 * dz + LANE * rz] as const;
  const a0 = Math.atan2(entry[1] - pz, entry[0] - px);
  const heading = Math.atan2(dz, dx);
  const arc = (t: number) => [px + r * Math.cos(a0 + sign * t * Math.PI / 2), pz + r * Math.sin(a0 + sign * t * Math.PI / 2), heading + sign * t * Math.PI / 2] as const;
  // round 3: inside a staircase of bends the road is a straight 45 degree line (flatForms.ts roadDiagonal), the lane at the car's right of it
  if (roadDiagonal(tile, at)) {
    const k = Math.SQRT1_2;
    const hx = (dx + ex) * k, hz = (dz + ez) * k;
    const e0 = [tile.x - 0.5 * dx - DIAG_LANE * hz, tile.z - 0.5 * dz + DIAG_LANE * hx];
    // where that line crosses the side the car comes in by and the side it leaves by
    const tIn = (-0.5 - ((e0[0]! - tile.x) * dx + (e0[1]! - tile.z) * dz)) / (hx * dx + hz * dz);
    const tOut = (0.5 - ((e0[0]! - tile.x) * ex + (e0[1]! - tile.z) * ez)) / (hx * ex + hz * ez);
    const at2 = (t: number) => [e0[0]! + hx * t, e0[1]! + hz * t, Math.atan2(hz, hx)] as const;
    const mid = (tIn + tOut) / 2;
    const [a, m, z] = [at2(tIn), at2(mid), at2(tOut)];
    return { exit: [ex, ez] as const, entry: [a[0], a[1]] as const, out: z, first: run(a[0], a[1], m[0], m[1], a[2], a[2]), second: run(m[0], m[1], z[0], z[1], a[2], a[2]) };
  }
  // round 5: where a straight road meets a run of diagonal pieces the turn is 45 degrees: a curve from the straight road's lane (square to
  // its side) into the diagonal's lane (at 45 degrees), the heading easing between them
  const ramp = roadRamp(tile, at);
  if (ramp) {
    const k = Math.SQRT1_2;
    const hx = (dx + ex) * k, hz = (dz + ez) * k;
    const off = [-hz * DIAG_LANE, hx * DIAG_LANE];
    // the diagonal's lane crosses the side it shares with the diagonal piece (the one the car leaves by, or comes in by) at this point
    const side = ramp[0] === ex && ramp[1] === ez ? [ex, ez] : [-dx, -dz];
    const cross = (off[0]! * side[0]! + off[1]! * side[1]!) / (hx * side[0]! + hz * side[1]!);
    const [sx, sz] = side;
    const onDiag = [tile.x + 0.5 * sx! + off[0]! - hx * cross, tile.z + 0.5 * sz! + off[1]! - hz * cross] as const;
    const onStraight = side[0] === ex && side[1] === ez ? [tile.x - 0.5 * dx + LANE * rx, tile.z - 0.5 * dz + LANE * rz] as const : [tile.x + 0.5 * ex + LANE * -ez, tile.z + 0.5 * ez + LANE * ex] as const;
    const h0 = Math.atan2(dz, dx), h1 = Math.atan2(hz, hx);
    const [p0, p1] = side[0] === ex && side[1] === ez ? [onStraight, onDiag] : [onDiag, onStraight];
    const [a0h, a1h] = side[0] === ex && side[1] === ez ? [h0, h1] : [h1, Math.atan2(ez, ex)];
    const pull = 0.2 * Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const c0 = [p0[0] + Math.cos(a0h) * pull, p0[1] + Math.sin(a0h) * pull], c1 = [p1[0] - Math.cos(a1h) * pull, p1[1] - Math.sin(a1h) * pull];
    const curve = (t: number) => {
      const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
      const x = w[0]! * p0[0] + w[1]! * c0[0]! + w[2]! * c1[0]! + w[3]! * p1[0];
      const z = w[0]! * p0[1] + w[1]! * c0[1]! + w[2]! * c1[1]! + w[3]! * p1[1];
      const vx = 3 * ((1 - t) ** 2 * (c0[0]! - p0[0]) + 2 * t * (1 - t) * (c1[0]! - c0[0]!) + t * t * (p1[0] - c1[0]!));
      const vz = 3 * ((1 - t) ** 2 * (c0[1]! - p0[1]) + 2 * t * (1 - t) * (c1[1]! - c0[1]!) + t * t * (p1[1] - c1[1]!));
      return [x, z, Math.atan2(vz, vx)] as const;
    };
    const piece = (t0: number, t1: number): Piece => {
      let len = 0, [px, pz] = curve(t0);
      for (let i = 1; i <= 12; i++) {
        const [x, z] = curve(t0 + ((t1 - t0) * i) / 12);
        len += Math.hypot(x - px, z - pz);
        [px, pz] = [x, z];
      }
      return { len, at: (f) => curve(t0 + (t1 - t0) * f) };
    };
    return { exit: [ex, ez] as const, entry: [p0[0], p0[1]] as const, out: curve(1), first: piece(0, 0.5), second: piece(0.5, 1) };
  }
  return { exit: [ex, ez] as const, entry, out: arc(1), first: part(arc, r, 0, 0.5), second: part(arc, r, 0.5, 1) };
}

/** a straight run from one point to another at a heading */
const run = (x0: number, z0: number, x1: number, z1: number, heading: number, to = heading): Piece =>
  ({ len: Math.hypot(x1 - x0, z1 - z0), at: (f) => [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, heading + Math.atan2(Math.sin(to - heading), Math.cos(to - heading)) * f] });
/** the part of an arc between t0 and t1 */
const part = (arc: (t: number) => readonly [number, number, number], r: number, t0: number, t1: number): Piece =>
  ({ len: r * Math.PI / 2 * (t1 - t0), at: (f) => arc(t0 + (t1 - t0) * f) });

/** the path of a car between two lanes when it enters a bending tile, leaves one, or both; otherwise none (the straight line between the lanes) */
export function routeOf(car: Pick<Car, "from" | "to">, at: Lookup): Route | undefined {
  const { from, to } = car;
  if (from.tile === to.tile) return;
  const enter = bendArc(to.tile, to.dx, to.dz, at);
  const leave = bendArc(from.tile, from.dx, from.dz, at);
  const leaving = leave && leave.exit[0] === to.dx && leave.exit[1] === to.dz ? leave : undefined;
  if (!enter && !leaving) return;
  const pieces: Piece[] = [];
  let x = from.x, z = from.z;
  const lane = Math.atan2(to.dz, to.dx);
  let before = lane;
  if (leaving) {
    pieces.push(leaving.second);
    [x, z, before] = leaving.out;
  }
  const [tx, tz] = enter ? enter.entry : [to.x, to.z];
  // a short link between two pieces (the lanes of an arc and of a diagonal are a little apart) turns from the one's heading to the other's
  pieces.push(run(x, z, tx, tz, before, enter ? enter.first.at(0)[2] : lane));
  if (enter) pieces.push(enter.first);
  return { pieces, length: pieces.reduce((n, p) => n + p.len, 0) };
}

/** the position and heading of a car `s` along its route; before the start and past the end it goes on straight along its heading */
export function onRoute(route: Route, s: number): readonly [number, number, number] {
  let left = s;
  const last = route.pieces[route.pieces.length - 1]!;
  for (const piece of route.pieces) {
    if (left <= piece.len || piece === last) {
      const [x, z, h] = piece.at(piece.len > 0 ? Math.min(1, Math.max(0, left / piece.len)) : left > 0 ? 1 : 0);
      const over = left < 0 ? left : left > piece.len ? left - piece.len : 0;
      return [x + Math.cos(h) * over, z + Math.sin(h) * over, h];
    }
    left -= piece.len;
  }
  return [0, 0, 0];
}

/** 2026-12-21 (owner): cars drive only on a connected road of at least this many tiles (before: any road with four tiles in a row) */
export const MIN_NETWORK = 8;
/** how many road tiles are joined to `tile` (counted up to MIN_NETWORK) */
export function connectedRoad(tile: Block, at: Lookup): number {
  const seen = new Set<Block>([tile]);
  const queue = [tile];
  for (let i = 0; i < queue.length && seen.size < MIN_NETWORK; i++) {
    for (const [dx, dz] of dirs) {
      const next = along(queue[i]!, dx, dz, at);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size;
}

/** how long a clicked car honks */
const HONK_S = 0.7;
/** the chance that a new car is the postal van (never two at once), how long it stops and how long the letter flies */
const VAN_CHANCE = 0.12;
const VAN_STOP = 1.6;
const LETTER_FLIGHT = 0.8;
const VAN_COLOUR = 0xd9352f;

/** a mailbox standing beside a street tile (one or two cells to either side across the lane), or none */
export function mailboxBeside(lane: Lane, at: Lookup): Block | undefined {
  const y = level(lane.tile);
  for (const reach of [1, 2]) for (const side of [-1, 1]) {
    const x = lane.tile.x - lane.dz * side * reach, z = lane.tile.z + lane.dx * side * reach;
    for (const h of [y, y + 1]) {
      const b = at(x, h, z);
      if (b?.type === "mailbox") return b;
    }
  }
  return undefined;
}

function surface(x: number, y: number, z: number, at: Lookup) {
  const b = at(x, y, z) ?? (y === 1 ? at(x, 0, z) : undefined);
  return b && road(b) && level(b) === y && !at(x, b.y + 1, z) ? b : undefined;
}

function along(b: Block, dx: number, dz: number, at: Lookup) {
  const next = surface(b.x + dx, level(b), b.z + dz, at);
  if (!next) return;
  for (const tile of [b, next]) {
    if (bridge(tile) && (tile.rot % 2 === 0 ? dx !== 0 : dz !== 0)) return;
  }
  return next;
}

export function roadExits(b: Block, previous: Block | undefined, at: Lookup) {
  const out: Block[] = [];
  for (const [dx, dz] of dirs) {
    const next = along(b, dx, dz, at);
    if (next && next !== previous) out.push(next);
  }
  return out;
}

// Looking along +X, the right kerb is at +Z. Keep a separate half-lane on a single tile.
export function laneAt(tile: Block, dx: number, dz: number, at: Lookup): Lane {
  let left = 0, right = 0;
  if (!bridge(tile)) {
    const y = level(tile);
    while (left < 3 && surface(tile.x + dz * (left + 1), y, tile.z - dx * (left + 1), at)) left++;
    while (right < 3 && surface(tile.x - dz * (right + 1), y, tile.z + dx * (right + 1), at)) right++;
  }
  const width = left + right + 1;
  const offset = width === 1 ? 0.216 : right - (width === 3 ? 0.12 : 0);
  const edge = right && width <= 3 ? surface(tile.x - dz * right, level(tile), tile.z + dx * right, at)! : tile;
  return { tile: edge, dx, dz, width, x: tile.x - dz * offset, z: tile.z + dx * offset };
}

function roadEnd({ tile, width, dx, dz }: Lane, at: Lookup) {
  const y = level(tile);
  for (let i = 0; i < width; i++) {
    const x = tile.x + dz * i, z = tile.z - dx * i;
    const previous = at(x - dx, y, z - dz) ?? (y === 1 ? at(x - dx, 0, z - dz) : undefined);
    if (previous && road(previous)) return false;
    if (!surface(x + dx, y, z + dz, at)) return false;
  }
  return true;
}

/** Plan the whole turn at the leading edge of a junction. The left turn crosses
 * the oncoming lanes before joining the right side of the outgoing street. */
export function junctionTurn(lane: Lane, at: Lookup, random = Math.random): Lane[] | undefined {
  const { tile, dx, dz, width } = lane;
  if (bridge(tile)) return;
  const options: Lane[][] = [];
  let span = 0;
  for (const sign of [1, -1]) {
    const tx = dz === 0 ? 0 : -dz * sign;
    const tz = dx === 0 ? 0 : dx * sign;
    const distance = sign === 1 ? 1 : width;
    const outside = surface(tile.x + distance * tx, level(tile), tile.z + distance * tz, at);
    if (!outside || along(outside, -dx, -dz, at)) continue;
    const exit = laneAt(outside, tx, tz, at);
    if (exit.width > 3 || !along(exit.tile, tx, tz, at)) continue;
    const path: Lane[] = [];
    let current: Block | undefined = tile;
    const across = sign === 1 ? 0 : exit.width - 1;
    for (let i = 1; i <= across && current; i++) {
      current = along(current, dx, dz, at);
      if (current) path.push({ ...lane, tile: current, x: lane.x + i * dx, z: lane.z + i * dz });
    }
    for (let i = 1; i <= distance && current; i++) {
      current = along(current, tx, tz, at);
      if (current) path.push({ ...exit, tile: current, x: exit.x - (distance - i) * tx, z: exit.z - (distance - i) * tz });
    }
    if (current !== exit.tile) continue;
    span = Math.max(span, exit.width);
    options.push(path);
  }
  if (!options.length) return;
  let straight: Block | undefined = tile;
  for (let i = 0; i < span && straight; i++) straight = along(straight, dx, dz, at);
  if (straight && random() < 0.6) return;
  return options[Math.floor(random() * options.length)];
}

/** Keep the heading through crossings. A wider cross-section lasting only a few cells is a junction. */
export function nextLane(lane: Lane, at: Lookup): Lane | undefined {
  const { tile, dx, dz, width } = lane;
  const ahead = along(tile, dx, dz, at);
  // On a wide right bend the near lane turns before the far edge. Through traffic
  // keeps priority whenever the incoming road continues beyond the junction.
  const right = along(tile, -dz, dx, at);
  if (ahead && right && !along(right, -dx, -dz, at)) {
    const branch = laneAt(right, -dz, dx, at);
    if (branch.width <= 3) {
      let straight: Block | undefined = tile;
      for (let i = 0; i < branch.width && straight; i++) straight = along(straight, dx, dz, at);
      if (!straight) return branch;
    }
  }
  if (ahead) {
    const next = laneAt(ahead, dx, dz, at);
    if (next.width > width) {
      let scan = ahead;
      for (let i = 0; i < 3; i++) {
        const further = along(scan, dx, dz, at);
        if (!further) return { ...lane, tile: ahead, x: lane.x + dx, z: lane.z + dz };
        scan = further;
        if (laneAt(scan, dx, dz, at).width <= width)
          return { ...lane, tile: ahead, x: lane.x + dx, z: lane.z + dz };
      }
    }
    if (next.width > 3) return { ...lane, tile: ahead, x: lane.x + dx, z: lane.z + dz };
    return next;
  }
  // A narrowing may leave the current row behind. Merge onto the continuing pavement.
  for (let distance = 1; distance < width; distance++) {
    for (const side of [-1, 1]) {
      const neighbour = surface(tile.x + dz * distance * side, level(tile), tile.z - dx * distance * side, at);
      if (!neighbour) continue;
      const forward = along(neighbour, dx, dz, at);
      if (forward) return laneAt(forward, dx, dz, at);
    }
  }
  for (const sign of [1, -1]) {
    const tx = -dz * sign, tz = dx * sign;
    const turn = along(tile, tx, tz, at);
    if (!turn) continue;
    // A bare road end also has neighbours across its width. Only turn onto an extending branch.
    let scan: Block | undefined = turn;
    for (let i = 1; i < width && scan && along(scan, -dx, -dz, at); i++)
      scan = along(scan, tx, tz, at);
    if (!scan) continue;
    if (along(scan, -dx, -dz, at) && !along(scan, tx, tz, at)) continue;
    // a bending tile has its own single lane: the road across its width is the next leg of the bend, not a second lane (else an S-bend's
    // second corner would take the lane of the tile beyond it and be driven sideways)
    if (roadBend(turn, at)) return { tile: turn, dx: tx, dz: tz, width: 1, x: turn.x - tz * LANE, z: turn.z + tx * LANE };
    const next = laneAt(turn, tx, tz, at);
    return next.width > 3 ? { tile: turn, dx: tx, dz: tz, width: 1, x: turn.x, z: turn.z } : next;
  }
  return undefined;
}

/** Decorative street traffic and an occasional parrot. Only visible props occupy the shared batch. */
export class StreetLife {
  readonly mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), maxCars * 10 + 24);
  private readonly streets = new Set<Block>();
  private readonly windows = new Set<Block>();
  private readonly cars: Car[] = [];
  private readonly pose = new THREE.Object3D();
  private readonly root = new THREE.Matrix4();
  private readonly colour = new THREE.Color();
  private readonly point = new THREE.Vector3();
  private window?: Block;
  private birdTime = -10;
  private spawnIn = 0;
  private count = 0;

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  edit(b: Block, added: boolean) {
    const set = road(b) ? this.streets : b.type.startsWith("window_") ? this.windows : null;
    if (added) set?.add(b);
    else set?.delete(b);
  }

  clear() {
    this.mesh.visible = false;
    this.cars.length = 0;
    this.window = undefined;
    this.birdTime = -10;
  }

  private visible(b: Block, camera: THREE.Camera) {
    const v = this.point.set(b.x, b.y + 0.4, b.z).project(camera);
    return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && Math.abs(v.z) <= 1;
  }

  private box(x: number, y: number, z: number, w: number, h: number, d: number, colour: number, tilt = 0) {
    this.pose.position.set(x, y, z);
    this.pose.scale.set(w, h, d);
    this.pose.rotation.set(tilt, 0, 0);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.count, this.pose.matrix.premultiply(this.root));
    this.mesh.setColorAt(this.count++, this.colour.setHex(colour));
  }

  private spawn(at: Lookup, camera: THREE.Camera) {
    let seen = 0;
    let route: { start: Lane; next: Lane; entering: boolean } | undefined;
    const known = new Map<Block, boolean>();
    const long = (tile: Block) => { let v = known.get(tile); if (v === undefined) known.set(tile, v = connectedRoad(tile, at) >= MIN_NETWORK); return v; };
    for (const from of this.streets) {
      if (!this.visible(from, camera) || at(from.x, from.y + 1, from.z)) continue;
      for (const [dx, dz] of dirs) {
        const behind = along(from, -dx, -dz, at);
        if (behind && this.visible(behind, camera)) continue;
        if (!along(from, dx, dz, at)) continue;
        const start = laneAt(behind ?? from, dx, dz, at);
        if (start.width > 3 || start.tile !== (behind ?? from)) continue;
        // The entire incoming cross-section must end here. A newly widened
        // shoulder, an inside corner or a parked vehicle is not an entrance.
        if (!behind && !roadEnd(start, at)) continue;
        if (this.cars.some(c => level(c.from.tile) === level(from) &&
          Math.hypot(c.from.x - start.x, c.from.z - start.z) < 4)) continue;
        const next = nextLane(start, at);
        if (!next || (behind && next.tile !== from)) continue;
        const third = nextLane(next, at);
        const fourth = third && nextLane(third, at);
        if (!third || !fourth || fourth.tile === start.tile) continue;
        if (start.width > 1 && (third.dx !== dx || third.dz !== dz || fourth.dx !== dx || fourth.dz !== dz)) continue;
        if (!long(from) || Math.random() * ++seen >= 1) continue;
        route = { start, next, entering: !!behind };
      }
    }
    if (!route) return;
    const van = !this.cars.some(c => c.van) && Math.random() >= 1 - VAN_CHANCE; // the top of the range, so the other random choices' low draws never make a van
    if (van) explorer.see("van");
    this.cars.push({ from: route.start, to: route.next, age: route.entering ? 1 : 0,
      progress: route.entering ? 0 : -0.12, colour: van ? VAN_COLOUR : colours[Math.floor(Math.random() * colours.length)]!, exiting: false,
      ...(van ? { van: { stop: 0, letter: 0, delivered: false } } : {}) });
  }

  update(dt: number, camera: THREE.Camera, at: Lookup) {
    this.count = 0;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.cars.length < maxCars) {
      this.spawnIn = 2.5;
      this.spawn(at, camera);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i]!;
      const { from, to } = car;
      if (!this.streets.has(from.tile) || !this.streets.has(to.tile) ||
          (!this.visible(from.tile, camera) && !this.visible(to.tile, camera))) {
        this.cars.splice(i, 1);
        continue;
      }
      car.age += dt;
      // a bending tile is driven along its arc (routeOf); elsewhere the car goes straight from lane to lane
      const route = routeOf(car, at);
      const step = dt * 1.45 / Math.max(0.6, route ? route.length : Math.hypot(to.x - from.x, to.z - from.z));
      const progress = car.progress + step;
      const [x, z] = route ? onRoute(route, progress * route.length) : [from.x + (to.x - from.x) * progress, from.z + (to.z - from.z) * progress];
      const blocked = this.cars.some((other, otherIndex) => {
        if (other === car || level(other.from.tile) !== level(from.tile)) return false;
        const way = routeOf(other, at);
        const [px, pz] = way ? onRoute(way, other.progress * way.length) : [other.from.x + (other.to.x - other.from.x) * other.progress, other.from.z + (other.to.z - other.from.z) * other.progress];
        const ox = px - x;
        const oz = pz - z;
        const ahead = ox * to.dx + oz * to.dz;
        if (ahead < 0 || ahead > 0.88 || Math.abs(ox * to.dz - oz * to.dx) > 0.39) return false;
        // Earlier arrivals have priority at crossings. Followers always yield.
        return (to.dx === other.to.dx && to.dz === other.to.dz) || i > otherIndex;
      });
      const van = car.van;
      if (van && van.stop > 0) {
        // stopped by the mailbox: the letter flies, then the van drives on (the box may go meanwhile: the letter simply vanishes)
        van.stop -= dt;
        van.letter += dt;
        if (van.mailbox && at(van.mailbox.x, van.mailbox.y, van.mailbox.z) !== van.mailbox) van.mailbox = undefined;
      } else if (!blocked) car.progress = progress;
      if (van && !van.delivered && van.stop <= 0 && car.progress >= 0.45 && car.progress < 0.6) {
        const box = mailboxBeside(car.to, at) ?? mailboxBeside(car.from, at);
        if (box && this.visible(box, camera)) {
          van.delivered = true;
          van.mailbox = box;
          van.stop = VAN_STOP;
          van.letter = 0;
        }
      }
      if (car.progress >= 1 && !car.exiting) {
        if (!car.turn?.length) car.turn = junctionTurn(to, at);
        const planned = car.turn?.shift();
        const valid = planned && surface(planned.tile.x, level(planned.tile), planned.tile.z, at) === planned.tile;
        if (!valid) car.turn = undefined;
        const next = valid ? planned : nextLane(to, at);
        if (next) {
          car.from = to;
          car.to = next;
          car.progress--;
        } else car.exiting = true;
      }
      if (car.progress >= 1.34) {
        this.cars.splice(i, 1);
        continue;
      }
      const turn = THREE.MathUtils.smoothstep(car.progress, 0, 0.55);
      // the route may have changed with this frame's progress (a car that has moved on): take it again for the final pose
      const now = routeOf(car, at);
      const at2 = now ? onRoute(now, car.progress * now.length) : undefined;
      const dx = at2 ? Math.cos(at2[2]) : THREE.MathUtils.lerp(car.from.dx, car.to.dx, turn);
      const dz = at2 ? Math.sin(at2[2]) : THREE.MathUtils.lerp(car.from.dz, car.to.dz, turn);
      const size = Math.min(1, car.age * 4, (1.34 - car.progress) / 0.34);
      this.root.makeRotationY(Math.atan2(-dz, dx));
      this.root.scale(this.point.setScalar(size));
      const honk = car.honk && car.honk > 0 ? (car.honk = Math.max(0, car.honk - dt)) : 0;
      const hop = honk ? Math.abs(Math.sin((HONK_S - honk) * Math.PI * 2 / HONK_S * 1.5)) * 0.08 : 0;
      this.root.setPosition(at2 ? at2[0] : THREE.MathUtils.lerp(car.from.x, car.to.x, car.progress), level(car.from.tile) + FLOOR_HEIGHT + hop,
        at2 ? at2[1] : THREE.MathUtils.lerp(car.from.z, car.to.z, car.progress));
      (car.at ??= new THREE.Vector3()).setFromMatrixPosition(this.root).y += 0.2;
      this.box(0, 0.124, 0, 0.69, 0.15, 0.34, car.colour);
      this.box(-0.035, 0.247, 0, 0.42, 0.11, 0.3, 0x2b435c);
      this.box(-0.045, 0.31, 0, 0.395, 0.035, 0.317, car.colour);
      for (const s of [-1, 1]) {
        for (const x of [-0.21, 0.21]) this.box(x, 0.068, s * 0.159, 0.13, 0.136, 0.054, 0x242534);
        this.box(0.347, 0.144, 0.107 * s, honk ? 0.05 : 0.018, honk ? 0.08 : 0.051, honk ? 0.11 : 0.08, honk && Math.sin(honk * 30) > 0 ? 0xffffff : 0xfff4b3);
      }
      this.box(-0.348, 0.131, 0, 0.018, 0.045, 0.27, 0xcc3844);
      if (van) {
        // the van: a white band and a yellow roof sign
        this.box(-0.05, 0.19, 0, 0.6, 0.03, 0.345, 0xf4f1ea);
        this.box(-0.05, 0.352, 0, 0.14, 0.05, 0.2, 0xffcf3f);
        if (van.stop > 0 && van.mailbox && van.letter < LETTER_FLIGHT) {
          const k = van.letter / LETTER_FLIGHT;
          const fromX = at2 ? at2[0] : THREE.MathUtils.lerp(car.from.x, car.to.x, car.progress), fromZ = at2 ? at2[1] : THREE.MathUtils.lerp(car.from.z, car.to.z, car.progress);
          const y0 = level(car.from.tile) + FLOOR_HEIGHT + 0.35;
          this.root.identity().setPosition(THREE.MathUtils.lerp(fromX, van.mailbox.x, k), THREE.MathUtils.lerp(y0, van.mailbox.y + 0.75, k) + Math.sin(Math.PI * k) * 0.6,
            THREE.MathUtils.lerp(fromZ, van.mailbox.z, k));
          this.box(0, 0, 0, 0.2, 0.02, 0.13, 0xfffdf6);
        }
      }
    }
    this.birdTime += dt;
    if (this.birdTime >= 0) this.parrot(camera, at);
    this.mesh.visible = this.count > 0;
    this.mesh.count = this.count;
    if (this.count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** how far the moving car nearest to (x, z) is (Infinity: none) */
  nearestCar(x: number, z: number): number {
    let best = Infinity;
    for (const car of this.cars) if (car.at) best = Math.min(best, Math.hypot(car.at.x - x, car.at.z - z));
    return best;
  }

  /** a click: the moving car the ray passes nearest (within its size, nearer than `limit`) honks; false when none is hit */
  honk(ray: THREE.Ray, limit = Infinity): boolean {
    let best: Car | undefined;
    let bestAlong = limit;
    for (const car of this.cars) {
      if (!car.at || ray.distanceSqToPoint(car.at) > 0.45 * 0.45) continue;
      const along = ray.origin.distanceTo(car.at);
      if (along < bestAlong) {
        best = car;
        bestAlong = along;
      }
    }
    if (!best) return false;
    best.honk = HONK_S;
    return true;
  }

  private parrot(camera: THREE.Camera, at: Lookup) {
    if (!this.window) {
      let seen = 0;
      for (const w of this.windows) {
        if (!this.visible(w, camera)) continue;
        if (!windowFlightClear(w, at)) continue;
        if (Math.random() * ++seen < 1) this.window = w;
      }
      if (this.window) {
        explorer.see("parrot");
        soundAt("squawk", this.window.x, this.window.z);
      }
    }
    const w = this.window;
    const t = this.birdTime;
    if (!w || t > 4 || !this.windows.has(w)) {
      this.window = undefined;
      this.birdTime = -20 - Math.random() * 35;
      return;
    }
    const a = w.rot * Math.PI / 2;
    this.root.makeRotationY(a);
    const opening = THREE.MathUtils.smoothstep(Math.min(t, 2.4 - t), 0, 0.42);
    if (opening > 0) {
      this.root.setPosition(w.x, w.y, w.z);
      this.box(0, 0.5, 0.506, 0.64, 0.59 * opening, 0.012, 0x222738);
      const tilt = opening * 1.32;
      // The sash copies the placed window: a frame in its own colour around four glass panes.
      const frame = w.type === "window_wood" ? 0x8a5a3b : w.type === "window_shutters" ? 0x3f7a5a : 0xf4f4f0;
      const cos = Math.cos(tilt), sin = Math.sin(tilt);
      const part = (lx: number, ly: number, pw: number, ph: number, depth: number, colour: number) =>
        this.box(lx, 0.795 + ly * cos + 0.015 * sin, 0.523 - ly * sin + 0.015 * cos, pw, ph, depth, colour, -tilt);
      part(0, -0.295, 0.655, 0.59, 0.02, frame);
      for (const [lx, ly] of [[-0.145, -0.1475], [0.145, -0.1475], [-0.145, -0.4425], [0.145, -0.4425]] as const)
        part(lx, ly, 0.24, 0.245, 0.034, 0x8fcbe6);
      part(0, -0.295, 0.05, 0.59, 0.04, frame);
      part(0, -0.295, 0.655, 0.05, 0.04, frame);
    }
    if (t < 0.42) return;
    const flight = t - 0.42;
    this.root.scale(this.point.setScalar(Math.min(1, 4 - t)));
    this.root.setPosition(w.x + Math.sin(a) * (0.46 + flight * 1.45), w.y + 0.46 + flight * flight * 0.37, w.z + Math.cos(a) * (0.46 + flight * 1.45));
    this.box(0, 0, 0, 0.15, 0.15, 0.25, 0xe63c32);
    this.box(0, 0.078, 0.11, 0.145, 0.143, 0.14, 0xfc5344);
    this.box(0, 0.061, 0.197, 0.09, 0.07, 0.075, 0xffc237);
    this.box(0, -0.025, -0.2, 0.103, 0.046, 0.22, 0x366cda);
    for (const s of [-1, 1]) {
      this.box(s * 0.073, 0.102, 0.133, 0.02, 0.028, 0.025, 0x151929);
      this.box(s * 0.16, 0.051 + 0.11 * Math.sin(18 * t), 0, 0.203, 0.048, 0.157, 0x22b5c1);
    }
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
