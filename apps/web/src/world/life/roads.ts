import { isRoadway } from "@typeguru/core";
import type { Block } from "../scene/blockMap";
import { cornerLinks, roadBend } from "../flatForms";

/** The roads as cars see them: lanes of a street, bends driven along their arc, junctions, ends, and the way on from each. */

export type Lookup = (x: number, y: number, z: number) => Block | undefined;

const bridge = (b: Block) => b.type === "bridge_wood" || b.type === "bridge_stone";
export const level = (b: Block) => bridge(b) ? b.y + 1 : b.y;
export const road = (b: Block) => bridge(b) || (b.type !== "bike_lane" && isRoadway(b.type));
export const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export type Lane = { tile: Block; dx: number; dz: number; x: number; z: number; width: number };
/** where a single-lane car drives, to the right of the middle of its tile (laneAt) */
const LANE = 0.216;
type Piece = { len: number; at: (f: number) => readonly [number, number, number] };
type Route = { pieces: Piece[]; length: number };

/**
 * 2026-12-21: a road tile that bends (flatForms.ts roadBend) is driven along its arc, not across its corner: the quarter circle round the
 * corner the two roads share, at the car's lane. A car entering by the road behind it (heading dx, dz) leaves by the other road. Gives the
 * lane's entry point, the exit direction and point, and the arc: x, z and the heading (an angle) at t, 0 at the entry and 1 at the exit.
 */
function bendArc(tile: Block, dx: number, dz: number, at: Lookup) {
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
  return { exit: [ex, ez] as const, entry, out: arc(1), first: part(arc, r, 0, 0.5), second: part(arc, r, 0.5, 1) };
}

/** a straight run from one point to another at a heading */
const run = (x0: number, z0: number, x1: number, z1: number, heading: number, to = heading): Piece =>
  ({ len: Math.hypot(x1 - x0, z1 - z0), at: (f) => [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, heading + Math.atan2(Math.sin(to - heading), Math.cos(to - heading)) * f] });
/** the part of an arc between t0 and t1 */
const part = (arc: (t: number) => readonly [number, number, number], r: number, t0: number, t1: number): Piece =>
  ({ len: r * Math.PI / 2 * (t1 - t0), at: (f) => arc(t0 + (t1 - t0) * f) });

/** the path of a car between two lanes when it enters a bending tile, leaves one, or both; otherwise none (the straight line between the lanes) */
export function routeOf(car: { from: Lane; to: Lane }, at: Lookup): Route | undefined {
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
  // a short link between two pieces turns from the one's heading to the other's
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

/** D225: the road tiles this one goes on to over its corners (flatForms.ts cornerLinks), as lanes at 45 degrees */
function cornerLanes(tile: Block, at: Lookup): Lane[] {
  const y = level(tile);
  return cornerLinks(tile, at).flatMap(([kx, kz]) => {
    const next = surface(tile.x + kx, y, tile.z + kz, at);
    if (!next) return [];
    const [dx, dz] = [kx * Math.SQRT1_2, kz * Math.SQRT1_2];
    return [{ tile: next, dx, dz, width: 1, x: next.x - dz * LANE, z: next.z + dx * LANE }];
  });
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
    for (const { tile: next } of cornerLanes(queue[i]!, at)) if (!seen.has(next)) {
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size;
}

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

export function surface(x: number, y: number, z: number, at: Lookup) {
  const b = at(x, y, z) ?? (y === 1 ? at(x, 0, z) : undefined);
  return b && road(b) && level(b) === y && !at(x, b.y + 1, z) ? b : undefined;
}

export function along(b: Block, dx: number, dz: number, at: Lookup) {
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

export function roadEnd({ tile, width, dx, dz }: Lane, at: Lookup) {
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
  if (bridge(tile) || cornerLinks(tile, at).length) return;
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
  const over = cornerLanes(tile, at);
  if (over.length) {
    // on a road laid corner to corner: the way on that turns least, never back (a right angle is still a way on)
    const sides = dirs.flatMap(([sx, sz]) => {
      const next = along(tile, sx, sz, at);
      if (!next) return [];
      // capped as below: a street that wide across has no lane to slide over to
      const side = laneAt(next, sx, sz, at);
      return [side.width > 3 ? { tile: next, dx: sx, dz: sz, width: 1, x: next.x, z: next.z } : side];
    });
    const straight = (l: Lane) => l.dx * dx + l.dz * dz;
    const best = [...over, ...sides].reduce((a, l) => (straight(l) > straight(a) + 1e-9 ? l : a));
    return straight(best) > -0.1 ? best : undefined;
  }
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
