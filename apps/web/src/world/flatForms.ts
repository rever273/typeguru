import * as THREE from "three";
import { blockType, FLOOR_HEIGHT, isRoadway, type BlockType } from "@typeguru/core";
import { Builder, cubeSlots } from "./shapeSets/builder";
import type { Placed } from "./corners";

/**
 * 2026-12-21: flat pieces turn their corners by themselves, as roof pieces do (corners.ts): only how they are drawn, the block, its type
 * and turn stay as built. A form is named in the piece's own frame (the turn of the block undone), so one geometry serves every turn.
 * D225, the rule for all of them: a tile keeps its whole cell, and only straight lines at 45 degrees ever cut it. What a cut leaves of a cell is
 * either open ground or filled by the pavement beside it, so there is no gap between a road and its pavement. No arcs.
 * - `turn:sx:sz`: a marked road with a road on exactly two perpendicular sides, towards local sx·x and sz·z: a whole tile whose centre line runs
 *   straight from the middle of the one side to the middle of the other (an unmarked one is the plain tile).
 * - `x:links:cuts:sides`: a road tile that touches another one only by a corner: the two are one 45 degree road, one tile a step, as a pavement along
 *   it is laid. Four digits each: the corners it goes on over (in the order of CORNERS), the corners cut off along the road's edge, the sides
 *   with a road (in the order of DIRS; for the centre line).
 * - `diag:sx:sz`: a pavement tile inside (or at the end of) a staircase of bends, a path on its own, drawn as a piece of a 45 degree strip that is as
 *   wide across as a straight one (2026-12-22, D221): it is cut at its far corner and grows a small triangle over the corner of the cell its two
 *   neighbours share. With something in that cell it is `diagx`: without the triangle. A road built as a staircase stays a staircase of square turns
 *   (D229): a 45 degree road is laid corner to corner.
 * - `+` and 24 digits after a pavement's form (which may be empty): what a road laid corner to corner beside it changes, in the piece's own frame.
 *   Four corners taken by the road (NOTCH), four corners cut along the pavement's outer edge (OUTER), and for each side and its positive and negative
 *   end a flap over the corner the road's tile is cut by (1: half of it, the pavement on the other side draws the rest; 2: all of it), and likewise the
 *   ground beyond that corner (1).
 * - `join:sx:sz:ab`: a paving tile with paving on exactly two perpendicular sides whose stones lie across its own: the tile is cut along
 *   the diagonal, and each half carries the stones of the neighbour it meets (a = the x side lies across, b = the z side), like a mitred frame.
 */
type At = (x: number, y: number, z: number) => Placed | undefined;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** the road pieces that turn and run at 45 degrees (a crossing, a bike lane and the rest stay straight) */
const CURVED = new Set(["asphalt", "asphalt_line", "asphalt_yellow_line"]);

const isFloor = (t: BlockType | undefined): t is BlockType => t?.shape === "floor";
/** a stone of paving (its surface is the paving pattern: grey, red and a garden path) */
const isPaving = (typeId: string | undefined): boolean => {
  const t = blockType(typeId ?? "");
  return isFloor(t) && t.faces[0]?.p === "paving";
};

/** the floors the block list keeps for rooms: never cut, bent or widened */
const INDOOR = new Set(["oak_parquet", "walnut_parquet", "floorboards", "tatami", "slate_floor"]);
/** any other floor that is no roadway is pavement: it links with pavement of any kind, as roads link with roads */
const isPavement = (typeId: string): boolean => isFloor(blockType(typeId)) && !isRoadway(typeId) && !INDOOR.has(typeId);
const isRoad = (typeId: string): boolean => isFloor(blockType(typeId)) && isRoadway(typeId);

/**
 * how many cells away a changed flat piece can change another one's form (a path's end reads the bend beside it, which reads the bend beside that,
 * which reads the cell between its two neighbours): the engine drops cached looks that far
 */
export const FLAT_REACH = 2;

type Dir = readonly [number, number];
const CORNERS: readonly Dir[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * D225: the diagonal directions in which a road tile goes on to a road tile it touches only by a corner. The two cells beside that corner carry
 * a little of the road, so nothing but open ground or pavement may be there (a road there makes it a road along the sides).
 */
export function cornerLinks(b: Placed, at: At): Dir[] {
  if (!CURVED.has(b.type)) return [];
  return CORNERS.filter(([x, z]) => {
    const n = at(b.x + x, b.y, b.z + z);
    return !!n && CURVED.has(n.type) && yields(at(b.x + x, b.y, b.z)) && yields(at(b.x, b.y, b.z + z));
  });
}
/** a cell a 45 degree road may reach into: open ground or pavement */
const yields = (n: Placed | undefined): boolean => !n || isPavement(n.type);

/** the corners of a road laid corner to corner that lie outside its 45 degree edges: beside a linked corner, with no road next to them */
function cutCorners(b: Placed | undefined, at: At): Dir[] {
  const links = b ? cornerLinks(b, at) : [];
  if (!b || !links.length) return [];
  const linked = (x: number, z: number) => links.some(([lx, lz]) => lx === x && lz === z);
  return CORNERS.filter(([x, z]) => !linked(x, z) && (linked(-x, z) || linked(x, -z)) && yields(at(b.x + x, b.y, b.z)) && yields(at(b.x, b.y, b.z + z)));
}
const has = (list: readonly Dir[], x: number, z: number): boolean => list.some(([lx, lz]) => lx === x && lz === z);

/** the form of a road tile that goes on over its corners, "" for any other */
function chainForm(b: Placed, at: At): string {
  const links = cornerLinks(b, at);
  if (!links.length) return "";
  const digits = (order: readonly Dir[], world: readonly Dir[]) => {
    const own = world.map((d) => local(b.rot, d));
    return order.map(([x, z]) => (has(own, x, z) ? 1 : 0)).join("");
  };
  const sides = DIRS.filter(([x, z]) => { const n = at(b.x + x, b.y, b.z + z); return !!n && isRoad(n.type); });
  return `x:${digits(CORNERS, links)}:${digits(CORNERS, cutCorners(b, at))}:${digits(DIRS, sides)}`;
}

/**
 * The world directions of the two pieces a bending tile links, or null (not a bend: a straight, a T, a crossing, an end). A road links
 * with roads, a pavement with pavement.
 */
export function roadBend(b: Placed, at: At): [readonly [number, number], readonly [number, number]] | null {
  const linked = CURVED.has(b.type) ? isRoad : isPavement(b.type) ? isPavement : null;
  // a tile that goes on over a corner is a piece of that road, not a bend of its sides
  if (!linked || cornerLinks(b, at).length) return null;
  const links = DIRS.filter(([dx, dz]) => {
    const n = at(b.x + dx, b.y, b.z + dz);
    return !!n && linked(n.type);
  });
  if (links.length !== 2) return null;
  const [u, v] = links as [readonly [number, number], readonly [number, number]];
  if (u[0] * v[0] + u[1] * v[1] !== 0) return null;
  // a true L: the cell between the two is not of the kind (else it is the edge of a wider road or square, and stays square)
  const between = at(b.x + u[0] + v[0], b.y, b.z + u[1] + v[1]);
  return between && linked(between.type) ? null : [u, v];
}

/**
 * 2026-12-22 (D221): a bend of a path inside a staircase of bends is drawn as a piece of a smooth 45 degree strip. A staircase is a chain of
 * bends in which each bend's two neighbours are bends too and the steps alternate (east, south, east, south...: both its neighbours' other sides lie
 * opposite to its own). The ends of a run of bends (and any change of step, a branch or a straight piece) stay single bends. Pavement only (D229).
 */
function pathDiagonal(b: Placed, at: At): boolean {
  const bend = isPavement(b.type) ? roadBend(b, at) : null;
  if (!bend) return false;
  const [u, v] = bend;
  return staircase(b, at, u, v) !== null && staircase(b, at, v, u) !== null;
}

/** the neighbour of `b` towards `own` when it is a bend that links back and whose other road lies opposite to b's other road (a step of a staircase) */
function staircase(b: Placed, at: At, own: readonly [number, number], other: readonly [number, number]): Placed | null {
  const n = at(b.x + own[0], b.y, b.z + own[1]);
  const nb = n && roadBend(n, at);
  if (!n || !nb) return null;
  const back = nb.findIndex(([x, z]) => x === -own[0] && z === -own[1]);
  if (back < 0) return null;
  const away = nb[1 - back]!;
  return away[0] === -other[0] && away[1] === -other[1] ? n : null;
}

/** the end of a run of diagonal pieces, where a straight path (or a dead end, a T, another turn) meets it: drawn as the diagonal pieces are */
function pathEnd(b: Placed, at: At): boolean {
  const bend = isPavement(b.type) ? roadBend(b, at) : null;
  if (!bend) return false;
  const [u, v] = bend;
  return ([[u, v], [v, u]] as const).some(([own, other]) => {
    const n = staircase(b, at, own, other);
    return !!n && pathDiagonal(n, at);
  });
}

/** a world direction in the frame of a block turned `rot` quarter turns (the inverse of how an instance is turned) */
const local = (rot: number, [dx, dz]: readonly [number, number]): [number, number] => {
  const c = [1, 0, -1, 0][rot & 3]!, s = [0, 1, 0, -1][rot & 3]!;
  return [dx * c - dz * s, dx * s + dz * c];
};
/** the two sides of a corner as the signs of the local x side and the local z side */
function sides(rot: number, u: readonly [number, number], v: readonly [number, number]): [number, number] {
  const [a, b] = [local(rot, u), local(rot, v)];
  const x = a[0] ? a : b;
  const z = a[0] ? b : a;
  return [x[0], z[1]];
}

/** nothing at all beyond a corner (towards -u, -v and between them): a cut edge would open a hole against a floor, a wall, a pane, a fence or a door */
function openBeyond(b: Placed, at: At, u: readonly [number, number], v: readonly [number, number]): boolean {
  return [u, v, [u[0] + v[0], u[1] + v[1]] as const].every(([dx, dz]) => !at(b.x - dx, b.y, b.z - dz));
}

/**
 * A pavement's form. Beside a road laid corner to corner (D225) the road takes a corner of it, it fills what the road's own cell leaves free, and its
 * outer edge is cut, and filled over the open ground of the cells between, along one 45 degree line. It does not matter whether the pavement was laid
 * with one tile per step or with two: the second one then shows only the corner inside that line. A pavement staircase on its own is a strip (D221).
 * All of it only towards open ground: towards a floor, a wall or any piece the tile stays whole.
 */
function pavementForm(b: Placed, at: At): string {
  const cell = (dx: number, dz: number) => at(b.x + dx, b.y, b.z + dz);
  const paved = (dx: number, dz: number) => { const n = cell(dx, dz); return !!n && isPavement(n.type); };
  const notch = [0, 0, 0, 0], outer = [0, 0, 0, 0];
  const corner = (dx: number, dz: number) => {
    const [x, z] = local(b.rot, [dx, dz]);
    return CORNERS.findIndex(([px, pz]) => px === x && pz === z);
  };
  for (const [x, z] of CORNERS) {
    // a road laid corner to corner passes over this corner, from the tile on the one side to the one on the other
    const beside = cell(x, 0);
    if (beside && has(cornerLinks(beside, at), -x, z)) notch[corner(x, z)] = 1;
  }
  const chain = new Array<number>(16).fill(0);
  let strip = false;
  const mark = (from: number, d: Dir, end: Dir, value: number) => {
    const [x, z] = local(b.rot, d);
    const [ex, ez] = local(b.rot, end);
    chain[from + 2 * DIRS.findIndex(([px, pz]) => px === x && pz === z) + (ex + ez > 0 ? 0 : 1)] = value;
  };
  for (const d of DIRS) {
    const cuts = cutCorners(cell(d[0], d[1]), at);
    for (const e of [[d[1], d[0]], [-d[1], -d[0]]] as const) {
      // the corner of the road's tile at this side's end e: its other neighbour there is the cell beyond the road's tile
      if (!has(cuts, e[0] - d[0], e[1] - d[1])) continue;
      mark(0, d, e, paved(d[0] + e[0], d[1] + e[1]) ? 1 : 2);
      // the open cell at the side e, beyond that corner, between this tile and the pavement's next one
      if (!cell(e[0], e[1]) && paved(e[0] + d[0], e[1] + d[1])) mark(8, e, d, 1);
    }
  }
  for (const [x, z] of CORNERS) {
    // the second tile a step, over the open corner: only the part inside the pavement's edge
    if (!has(cutCorners(cell(x, z), at), -x, -z) || !paved(x, 0) || !paved(0, z) || !openBeyond(b, at, [x, 0], [0, z])) continue;
    outer[corner(-x, -z)] = 1;
    strip = true;
  }
  let base = "";
  const bend = strip ? null : roadBend(b, at);
  if (bend && openBeyond(b, at, bend[0], bend[1])) {
    const [sx, sz] = sides(b.rot, bend[0], bend[1]);
    if (pathDiagonal(b, at) || pathEnd(b, at)) base = `${cell(bend[0][0] + bend[1][0], bend[0][1] + bend[1][1]) ? "diagx" : "diag"}:${sx}:${sz}`;
  }
  const extra = [notch, outer, chain].flat();
  if (!extra.some(Boolean)) return base || joinForm(b, at);
  return `${base}+${extra.join("")}`;
}

/** a paving corner whose stones lie across those of a neighbour: the two halves take the neighbours' stones (see `join`) */
function joinForm(b: Placed, at: At): string {
  if (!isPaving(b.type)) return "";
  const links = DIRS.map(([dx, dz]) => [dx, dz, at(b.x + dx, b.y, b.z + dz)] as const).filter(([, , n]) => !!n && isPaving(n.type));
  if (links.length !== 2) return "";
  const [[ux, uz, un], [vx, vz, vn]] = links as [typeof links[number], typeof links[number]];
  if (ux * vx + uz * vz !== 0) return "";
  const [sx, sz] = sides(b.rot, [ux, uz], [vx, vz]);
  // which of the two lies on the local x side: the one whose local direction has an x part
  const first = local(b.rot, [ux, uz])[0] !== 0;
  const across = (n: Placed) => (n.rot - b.rot) & 1;
  const [ax, az] = first ? [across(un!), across(vn!)] : [across(vn!), across(un!)];
  return ax || az ? `join:${sx}:${sz}:${ax}${az}` : "";
}

/** the form a flat piece takes from its neighbours: "" when it stays as it is */
export function flatFormOf(b: Placed, at: At): string {
  if (isPavement(b.type)) return pavementForm(b, at);
  const chain = chainForm(b, at);
  if (chain) return chain;
  const bend = roadBend(b, at);
  if (!bend) return "";
  const [sx, sz] = sides(b.rot, bend[0], bend[1]);
  return blockType(b.type)?.faces[0]?.p === "line" ? `turn:${sx}:${sz}` : "";
}

export const isFlatForm = (form: string): boolean => form.startsWith("turn:") || form.startsWith("x:") || form.startsWith("join:") || form.startsWith("diag") || form.startsWith("+");

// ---- the geometry ----

const TOP = FLOOR_HEIGHT;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** a flat polygon, wound so that its normal points along `out` */
function face(b: Builder, slot: number, pts: THREE.Vector3[], out: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]): void {
  for (let i = 1; i + 1 < pts.length; i++) {
    const [p, q, r] = [pts[0]!, pts[i]!, pts[i + 1]!];
    const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(r, p));
    if (n.dot(out) >= 0) b.tri(slot, p, q, r, uv);
    else b.tri(slot, p, r, q, uv);
  }
}
const UP = v3(0, 1, 0);
const DOWN = v3(0, -1, 0);

/** the dashes of the centre line in the texture of a marked road (textures.ts "line"): both 24/64 long, 6/64 wide, 4/64 from the tile's edge, 8/64 apart */
const DASH_EDGE = 4 / 64;
const DASH_HALF_WIDTH = 3 / 64;
/** a point inside each dash of the texture: the dash's colour on a turned line (the road's own surface is the side surface, slot 1) */
const DASH_UV = [[0.5, 0.3], [0.5, 0.7]] as const;

/**
 * The measures. CORNER: a path of pavement at 45 degrees, 1 wide, its centre line through the middles of the sides its pieces share, is √2 wide along
 * an axis: it reaches this far past the corner two neighbours share, and a piece keeps its cell but for a corner of 1 - CORNER.
 * A road laid corner to corner has its centre line through the middles of its cells: OVER is how far it reaches along the sides of the two cells
 * beside a linked corner, CUT what its edge takes off a tile's own corner. Its pavement ends on the diagonal of the next cells (0.91 across): any
 * farther, and it would reach slivers of a third row of cells.
 */
const CORNER = Math.SQRT1_2 - 0.5;
const OVER = Math.SQRT1_2;
const CUT = 1 - OVER;

type P2 = readonly [number, number];
/** a flat piece of the floor's thickness with these corners; `uv` places the surface's picture */
function slab(b: Builder, top: number, pts: readonly P2[], uv?: (v: THREE.Vector3) => readonly [number, number]): void {
  face(b, top, pts.map(([x, z]) => v3(x, TOP, z)), UP, uv);
  face(b, 1, pts.map(([x, z]) => v3(x, 0, z)), DOWN);
  walls(b, pts);
}
function walls(b: Builder, pts: readonly P2[]): void {
  const mx = pts.reduce((n, p) => n + p[0], 0) / pts.length, mz = pts.reduce((n, p) => n + p[1], 0) / pts.length;
  pts.forEach(([x0, z0], i) => {
    const [x1, z1] = pts[(i + 1) % pts.length]!;
    if (Math.hypot(x1 - x0, z1 - z0) < 1e-6) return;
    face(b, 1, [v3(x0, 0, z0), v3(x1, 0, z1), v3(x1, TOP, z1), v3(x0, TOP, z0)], v3((x0 + x1) / 2 - mx, 0, (z0 + z1) / 2 - mz));
  });
}
/** the cell with a triangle cut off its corners: `legs` along the two sides, by corner in the order of CORNERS (cuts may meet) */
function cutCell(legs: readonly number[]): P2[] {
  let poly: P2[] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  legs.forEach((leg, i) => {
    if (!leg) return;
    const [x, z] = CORNERS[i]!;
    // inside: at most this far towards the corner (which is at 1)
    const past = (p: P2) => p[0] * x + p[1] * z - (1 - leg);
    const kept: P2[] = [];
    poly.forEach((p, n) => {
      const q = poly[(n + 1) % poly.length]!;
      const [a, b] = [past(p), past(q)];
      if (a <= 1e-9) kept.push(p);
      if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) kept.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
    });
    poly = kept;
  });
  return poly;
}
/** the picture of this tile carried on over the neighbouring cell (dx, dz) */
const carried = (dx: number, dz: number) => (v: THREE.Vector3) => [v.x + 0.5 - dx, v.z + 0.5 - dz] as const;
/** the triangle of a strip over the corner of the cell at (sx, sz) */
const cornerBit = (sx: number, sz: number): P2[] => [[0.5 * sx, 0.5 * sz], [(0.5 + CORNER) * sx, 0.5 * sz], [0.5 * sx, (0.5 + CORNER) * sz]];

/** a piece of a path at 45 degrees (see pathDiagonal): the cell without the triangle at its far corner, and the triangle over the corner its neighbours share */
function diag(b: Builder, sx: number, sz: number, bit: boolean): void {
  if (bit) slab(b, 0, cornerBit(sx, sz), carried(sx, sz));
  slab(b, 0, cutCell(CORNERS.map(([x, z]) => (x === -sx && z === -sz ? 1 - CORNER : 0))));
}
/** the slot of a floor's own surface: a road's is its second (the first is its painted line), a pavement's top is its first */
const topOf = (t: BlockType): number => (isRoadway(t.id) ? 1 : 0);

/** a stretch of the centre line: from, to, and how many dashes it holds */
type Line = readonly [P2, P2, number];
/** a flat piece with these corners and, on a marked road, the dashes of its centre line; the dashes keep the straight road's gaps at every end */
function marked(b: Builder, t: BlockType, poly: readonly P2[], lines: readonly Line[]): void {
  const top = topOf(t);
  if (t.faces[0]?.p !== "line") return slab(b, top, poly);
  const holes: THREE.Vector2[][] = [];
  for (const [from, to, count] of lines) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const dir = [(to[0] - from[0]) / length, (to[1] - from[1]) / length] as const;
    for (let i = 0; i < count; i++) {
      const [u0, u1] = [(length * i) / count + DASH_EDGE, (length * (i + 1)) / count - DASH_EDGE];
      holes.push(([[u0, 1], [u1, 1], [u1, -1], [u0, -1]] as const).map(([u, side]) =>
        new THREE.Vector2(from[0] + dir[0] * u - dir[1] * DASH_HALF_WIDTH * side, from[1] + dir[1] * u + dir[0] * DASH_HALF_WIDTH * side)));
    }
  }
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  const points = [...contour, ...holes.flat()];
  const up = (p: THREE.Vector2) => v3(p.x, TOP, p.y);
  for (const corners of THREE.ShapeUtils.triangulateShape(contour, holes) as number[][]) face(b, top, corners.map((n) => up(points[n]!)), UP);
  holes.forEach((hole, n) => face(b, 0, hole.map(up), UP, () => DASH_UV[n % 2]!));
  face(b, 1, poly.map(([x, z]) => v3(x, 0, z)), DOWN);
  walls(b, poly);
}

/** a road tile that goes on over its corners (see cornerLinks): its cell without the cut corners, and over each linked corner its half of the road there */
function chain(b: Builder, t: BlockType, links: readonly boolean[], cuts: readonly boolean[], sides: readonly boolean[]): void {
  const over = CORNERS.filter((_, i) => links[i]);
  const ends: P2[] = over.map(([x, z]) => [0.5 * x, 0.5 * z]);
  const through = over.length === 2 && over[0]![0] === -over[1]![0] && over[0]![1] === -over[1]![1] && !sides.some(Boolean);
  const lines: Line[] = through ? [[ends[0]!, ends[1]!, 3]]
    : [...ends.map((end): Line => [[0, 0], end, 2]), ...DIRS.filter((_, i) => sides[i]).map(([x, z]): Line => [[0, 0], [0.5 * x, 0.5 * z], 1])];
  marked(b, t, cutCell(cuts.map((c) => (c ? CUT : 0))), lines);
  for (const [x, z] of over) {
    flap(b, x, 0, z, OVER, topOf(t));
    flap(b, 0, z, x, OVER, topOf(t));
  }
}

/**
 * The part of a pavement over the neighbouring cell beyond its side (dx, dz): half of the triangle at that cell's corner (`legs` long along
 * both sides; the tile on the other side draws the other half, unless `whole`). `end` is the end of the side where the corner is.
 */
function flap(b: Builder, dx: number, dz: number, end: number, legs: number, top = 0, whole = false): void {
  // along the side: towards its positive or negative end
  const [ax, az] = [dz ? end : 0, dx ? end : 0];
  const c: P2 = [0.5 * (dx + ax), 0.5 * (dz + az)];
  const far: P2 = whole ? [c[0] + legs * dx, c[1] + legs * dz] : [c[0] + (legs / 2) * (dx - ax), c[1] + (legs / 2) * (dz - az)];
  slab(b, top, [c, [c[0] - legs * ax, c[1] - legs * az], far], top ? undefined : carried(dx, dz));
}

/** a paving tile in two halves cut along the diagonal through the corner of its two paving sides; a half whose stones lie across takes a quarter turn */
function join(b: Builder, sx: number, sz: number, across: readonly [number, number]): void {
  const x = 0.5 * sx, z = 0.5 * sz;
  const straight = (p: THREE.Vector3) => [p.x + 0.5, p.z + 0.5] as const;
  const turned = (p: THREE.Vector3) => [p.z + 0.5, 0.5 - p.x] as const;
  const at = (px: number, pz: number, y = TOP) => v3(px, y, pz);
  // the half on the x side: the corner, the end of its side and the opposite corner; the half on the z side likewise
  face(b, 0, [at(x, z), at(x, -z), at(-x, -z)], UP, across[0] ? turned : straight);
  face(b, 0, [at(x, z), at(-x, z), at(-x, -z)], UP, across[1] ? turned : straight);
  face(b, 1, [at(-x, -z, 0), at(x, -z, 0), at(x, z, 0), at(-x, z, 0)], DOWN);
  face(b, 1, [at(-0.5, -0.5, 0), at(0.5, -0.5, 0), at(0.5, -0.5), at(-0.5, -0.5)], v3(0, 0, -1));
  face(b, 1, [at(-0.5, 0.5, 0), at(0.5, 0.5, 0), at(0.5, 0.5), at(-0.5, 0.5)], v3(0, 0, 1));
  face(b, 1, [at(-0.5, -0.5, 0), at(-0.5, 0.5, 0), at(-0.5, 0.5), at(-0.5, -0.5)], v3(-1, 0, 0));
  face(b, 1, [at(0.5, -0.5, 0), at(0.5, 0.5, 0), at(0.5, 0.5), at(0.5, -0.5)], v3(1, 0, 0));
}

/** draws a flat piece's form; `remap` joins the slots that share a surface (shapes.ts keeps one geometry per form and surfaces) */
export function buildFlat(t: BlockType, form: string, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
  const [base = "", extra = ""] = form.split("+");
  const [kind, sx, sz, ab = "00"] = base.split(":") as [string, string, string, string?];
  const flags = (text: string) => [...text].map((c) => c === "1");
  const digits = (from: number) => [0, 1, 2, 3].map((i) => Number(extra[from + i] ?? 0));
  if (kind === "diag" || kind === "diagx") diag(b, Number(sx), Number(sz), kind === "diag");
  else if (kind === "turn") marked(b, t, cutCell([0, 0, 0, 0]), [[[0.5 * Number(sx), 0], [0, 0.5 * Number(sz)], 2]]);
  else if (kind === "x") chain(b, t, flags(sx), flags(sz), flags(ab));
  else if (kind === "join") join(b, Number(sx), Number(sz), [Number(ab[0]), Number(ab[1])]);
  else if (extra) {
    const [notch, outer] = [digits(0), digits(4)];
    slab(b, 0, cutCell(notch.map((n, i) => (n ? OVER : outer[i] ? 1 : 0))));
  } else b.box(-0.5, 0, -0.5, 0.5, TOP, 0.5, cubeSlots);
  DIRS.forEach(([dx, dz], i) => {
    for (const [n, end] of [1, -1].entries()) {
      const [cut, ground] = [extra[8 + 2 * i + n] ?? "0", extra[16 + 2 * i + n] ?? "0"];
      if (cut !== "0") flap(b, dx, dz, end, CUT, 0, cut === "2");
      if (ground === "1") flap(b, dx, dz, end, 1);
    }
  });
  return b.build(remap);
}
