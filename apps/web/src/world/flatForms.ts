import * as THREE from "three";
import { blockType, FLOOR_HEIGHT, isRoadway, type BlockType } from "@typeguru/core";
import { Builder, cubeSlots } from "./shapeSets/builder";
import type { Placed } from "./corners";

/**
 * 2026-12-21: flat pieces turn their corners by themselves, as roof pieces do (corners.ts): only how they are drawn, the block, its type
 * and turn stay as built. A form is named in the piece's own frame (the turn of the block undone), so one geometry serves every turn.
 * - `curve:sx:sz`: a road (asphalt and its marked kinds) with a road on exactly two perpendicular sides, towards local sx·x and sz·z. It is
 *   drawn as a quarter of a disc round the corner those two sides share, and its centre line (white or yellow) follows the arc.
 * - `diag:sx:sz`: a road or a pavement tile inside (or at the end of) a staircase of bends, drawn as a piece of a 45 degree strip that is as
 *   wide across as a straight one (2026-12-22, D221): it is cut at its far corner and grows a small triangle over the corner of the cell its two
 *   neighbours share. A pavement with something in that cell is `diagx`: without the triangle.
 * - `tip:sx:sz`: a pavement tile at the outer side of a pavement along a 45 degree road: only the corner that still belongs to the strip.
 * - `+` and 16 digits after a pavement's form (which may be empty): what a 45 degree road beside it changes, in the piece's own frame. Four
 *   corners taken by the road (NOTCH), four sides with a flap over the road's free corner (FLAP), four sides with a flap over the open ground
 *   (GROW), four corners cut along the pavement's outer edge (OUTER). A flap's digit names the end of the side it starts at: 1 the positive one, 2 the
 *   negative one.
 * - `join:sx:sz:ab`: a paving tile with paving on exactly two perpendicular sides whose stones lie across its own: the tile is cut along
 *   the diagonal, and each half carries the stones of the neighbour it meets (a = the x side lies across, b = the z side), like a mitred frame.
 */
type At = (x: number, y: number, z: number) => Placed | undefined;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** the road pieces that curve (a crossing, a bike lane and the rest stay straight) */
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
 * how many cells away a changed flat piece can change another one's form (a pavement reads the road beside it, which reads the diagonal
 * piece next to it, which reads its neighbours' bends, which read the cells between their roads): the engine drops cached looks that far
 */
export const FLAT_REACH = 4;

/**
 * The world directions of the two pieces a bending tile links, or null (not a bend: a straight, a T, a crossing, an end). A road links
 * with roads, a pavement with pavement.
 */
export function roadBend(b: Placed, at: At): [readonly [number, number], readonly [number, number]] | null {
  const linked = CURVED.has(b.type) ? isRoad : isPavement(b.type) ? isPavement : null;
  if (!linked) return null;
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
 * 2026-12-21 (round 3): a bend inside a staircase of bends is drawn as a piece of a smooth 45 degree road. A staircase is a chain of bends in
 * which each bend's two roads are bends too and the steps alternate (east, south, east, south...: both its neighbours' other roads lie
 * on the sides opposite to its own). The ends of a run of bends (and any change of step, a branch or a straight road) stay single bends.
 */
export function roadDiagonal(b: Placed, at: At): boolean {
  const bend = roadBend(b, at);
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

/**
 * 2026-12-21 (round 5): the end of a run of diagonal pieces, where a straight road (or a dead end, a T, another turn) meets it: a bend that
 * is no diagonal itself but has a diagonal piece on one side. Gives the direction of that diagonal piece, else null. It is drawn as a
 * transition: the straight road's side stays whole and the road turns 45 degrees, not 90, into the diagonal.
 */
export function roadRamp(b: Placed, at: At): readonly [number, number] | null {
  const bend = roadBend(b, at);
  if (!bend || roadDiagonal(b, at)) return null;
  const [u, v] = bend;
  for (const [own, other] of [[u, v], [v, u]] as const) {
    const n = staircase(b, at, own, other);
    if (n && roadDiagonal(n, at)) return own;
  }
  return null;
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

/** a road piece drawn as part of a 45 degree road: inside a staircase or at its end */
const slanted = (b: Placed, at: At): boolean => isRoad(b.type) && (roadDiagonal(b, at) || roadRamp(b, at) !== null);

/** nothing at all beyond a corner (towards -u, -v and between them): a cut edge would open a hole against a floor, a wall, a pane, a fence or a door */
function openBeyond(b: Placed, at: At, u: readonly [number, number], v: readonly [number, number]): boolean {
  return [u, v, [u[0] + v[0], u[1] + v[1]] as const].every(([dx, dz]) => !at(b.x - dx, b.y, b.z - dz));
}

/** the corner a piece of a 45 degree road leaves free (the one away from its two neighbours), or null for any other tile */
function freeCorner(b: Placed | undefined, at: At): readonly [number, number] | null {
  const bend = b && slanted(b, at) ? roadBend(b, at) : null;
  return bend && [-bend[0][0] - bend[1][0], -bend[0][1] - bend[1][1]];
}

/**
 * the second tile per step of a pavement along a 45 degree road, at its outer side: a bend of pavement round the road's free corner with open
 * ground beyond. Gives the direction of the road's piece (the corner that is left of the tile), else null.
 */
function tipOf(b: Placed | undefined, at: At): readonly [number, number] | null {
  const bend = b && isPavement(b.type) ? roadBend(b, at) : null;
  if (!b || !bend || !openBeyond(b, at, bend[0], bend[1])) return null;
  const [x, z] = [bend[0][0] + bend[1][0], bend[0][1] + bend[1][1]];
  const free = freeCorner(at(b.x + x, b.y, b.z + z), at);
  return free && free[0] === -x && free[1] === -z ? [x, z] : null;
}

const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * A pavement's form (2026-12-22, D221). Beside a 45 degree road it keeps the width it has beside a straight one: the road is 1 wide across,
 * the pavement the next 1. So the road takes a small corner of it; it fills what the road's own cell leaves free; and its outer edge is cut, and
 * filled over the open ground of the cells between, along one 45 degree line. It does not matter whether the pavement was laid with one tile per
 * step or with two: the second one then shows only the corner inside that line. A pavement staircase on its own is a strip like a road. All
 * of it only towards open ground: towards a floor, a wall or any piece the tile stays whole.
 */
function pavementForm(b: Placed, at: At): string {
  const cell = (dx: number, dz: number) => at(b.x + dx, b.y, b.z + dz);
  const paved = (dx: number, dz: number) => { const n = cell(dx, dz); return !!n && isPavement(n.type); };
  const notch = [0, 0, 0, 0], flap = [0, 0, 0, 0], grow = [0, 0, 0, 0], outer = [0, 0, 0, 0];
  const corner = (dx: number, dz: number) => {
    const [x, z] = local(b.rot, [dx, dz]);
    return CORNERS.findIndex(([px, pz]) => px === x && pz === z);
  };
  const side = (list: number[], d: readonly [number, number], end: readonly [number, number]) => {
    const [x, z] = local(b.rot, d);
    const [ex, ez] = local(b.rot, end);
    list[DIRS.findIndex(([px, pz]) => px === x && pz === z)] = ex + ez > 0 ? 1 : 2;
  };
  for (const [x, z] of CORNERS) {
    // the road's piece beyond the corner turns round it: its neighbours are the two cells beside this tile
    const free = freeCorner(cell(x, z), at);
    if (free && free[0] === x && free[1] === z) notch[corner(x, z)] = 1;
  }
  for (const d of DIRS) {
    const free = freeCorner(cell(d[0], d[1]), at);
    if (!free || free[0] * d[0] + free[1] * d[1] >= 0) continue;
    // the way from this side towards the free corner
    const e = [free[0] + d[0], free[1] + d[1]] as const;
    side(flap, d, e);
    if (!cell(e[0], e[1]) && paved(e[0] + d[0], e[1] + d[1])) side(grow, e, d);
    const open = (n: Placed | undefined) => !n || tipOf(n, at) !== null;
    if (open(cell(e[0], e[1])) && open(cell(-d[0], -d[1])) && !cell(e[0] - d[0], e[1] - d[1])) outer[corner(e[0] - d[0], e[1] - d[1])] = 1;
  }
  let base = "";
  const bend = roadBend(b, at);
  if (bend && openBeyond(b, at, bend[0], bend[1])) {
    const [sx, sz] = sides(b.rot, bend[0], bend[1]);
    if (tipOf(b, at)) base = `tip:${sx}:${sz}`;
    else if (roadDiagonal(b, at) || roadRamp(b, at) !== null) base = `${cell(bend[0][0] + bend[1][0], bend[0][1] + bend[1][1]) ? "diagx" : "diag"}:${sx}:${sz}`;
  }
  const extra = [notch, flap, grow, outer].flat();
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
  const bend = roadBend(b, at);
  if (!bend) return "";
  const [sx, sz] = sides(b.rot, bend[0], bend[1]);
  // 2026-12-22: the end of a diagonal run is drawn as the diagonal pieces are: the 45 degree centre line, carried on, meets the straight
  // road's line exactly in the middle of the side they share, so an eased transition could only wobble around it
  // an indoor floor in the inner corner keeps its whole tile, so the road's triangle would lie in the same place
  const inner = at(b.x + bend[0][0] + bend[1][0], b.y, b.z + bend[0][1] + bend[1][1]);
  return slanted(b, at) ? `${inner && INDOOR.has(inner.type) ? "diagx" : "diag"}:${sx}:${sz}` : `curve:${sx}:${sz}`;
}

export const isFlatForm = (form: string): boolean => form.startsWith("curve:") || form.startsWith("join:") || form.startsWith("diag") || form.startsWith("tip:") || form.startsWith("+");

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
const DASH_LENGTH = 24 / 64;
const DASH_EDGE = 4 / 64;
const DASH_HALF_WIDTH = 3 / 64;
/** a point inside each dash of the texture: the dash's colour on the arc's marks (the road's own surface is the side surface, slot 1) */
const DASH_UV = [[0.5, 0.3], [0.5, 0.7]] as const;

/** a quarter of a disc of radius 1 round the corner (sx/2, sz/2), the road's top and bottom, its curved wall and its centre line */
function curve(b: Builder, t: BlockType, sx: number, sz: number): void {
  // the point at radius r and angle phi (0: along the x side towards the far end, pi/2: along the z side)
  const at = (r: number, phi: number, y: number) => v3(0.5 * sx - r * sx * Math.sin(phi), y, 0.5 * sz - r * sz * Math.cos(phi));
  const corner = (y: number) => v3(0.5 * sx, y, 0.5 * sz);
  const marked = t.faces[0]?.p === "line";
  // the angles where a dash starts or ends along the centre line (radius 0.5), and the rings round the line
  const arc = Math.PI / 4;
  const dash = (arc - 2 * DASH_EDGE - 2 * DASH_EDGE) / 2;
  const marks = [0, DASH_EDGE, DASH_EDGE + dash, 3 * DASH_EDGE + dash, 3 * DASH_EDGE + 2 * dash, arc].map((s) => s / 0.5);
  const rings = [0, 0.5 - DASH_HALF_WIDTH, 0.5 + DASH_HALF_WIDTH, 1];
  const steps: Array<{ from: number; to: number; dash: number }> = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const n = Math.max(1, Math.round((marks[i + 1]! - marks[i]!) / 0.17));
    for (let k = 0; k < n; k++)
      steps.push({ from: marks[i]! + ((marks[i + 1]! - marks[i]!) * k) / n, to: marks[i]! + ((marks[i + 1]! - marks[i]!) * (k + 1)) / n, dash: marked && (i === 1 || i === 3) ? (i === 1 ? 0 : 1) : -1 });
  }
  for (const { from, to, dash: d } of steps) {
    for (let ring = 0; ring < 3; ring++) {
      const [r0, r1] = [rings[ring]!, rings[ring + 1]!];
      const mark = ring === 1 && d >= 0;
      const slot = mark ? 0 : 1;
      const uv = mark ? () => DASH_UV[d]! : undefined;
      for (const [y, out] of [[TOP, UP], [0, DOWN]] as const) {
        if (r0 === 0) face(b, slot, [corner(y), at(r1, from, y), at(r1, to, y)], out, uv);
        else face(b, slot, [at(r0, from, y), at(r1, from, y), at(r1, to, y), at(r0, to, y)], out, uv);
      }
    }
    // the curved wall, the way out of the disc
    face(b, 1, [at(1, from, 0), at(1, to, 0), at(1, to, TOP), at(1, from, TOP)], v3(-sx * Math.sin((from + to) / 2), 0, -sz * Math.cos((from + to) / 2)));
  }
}

/**
 * The measures of a strip 1 wide laid at 45 degrees, its centre line through the middles of the sides its pieces share: along an axis it is
 * √2 wide. CORNER: how far it reaches past the corner two neighbours share; a piece keeps its cell but for a corner of 1 - CORNER. OUTER: what the
 * outer edge of a pavement beside such a road (1.5 from the centre line) cuts off the tile, and REST: what it leaves of the cell beyond.
 */
const CORNER = Math.SQRT1_2 - 0.5;
const REST = 1.5 * Math.SQRT2 - 1.5;
const OUTER = 1 - REST;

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
/** the cell with a triangle cut off its corners: `legs` along the two sides, by corner in the order of CORNERS */
function cutCell(legs: readonly number[]): P2[] {
  const out: P2[] = [];
  // round the cell; at each corner first the point on the side come from, then the one on the side gone to
  for (const [i, along] of [[0, "x"], [2, "z"], [3, "x"], [1, "z"]] as const) {
    const [x, z] = CORNERS[i]!;
    const l = legs[i]!;
    const [px, pz] = [0.5 * x, 0.5 * z];
    if (!l) out.push([px, pz]);
    else if (along === "x") out.push([px, pz - l * z], [px - l * x, pz]);
    else out.push([px - l * x, pz], [px, pz - l * z]);
  }
  return out;
}
/** the picture of this tile carried on over the neighbouring cell (dx, dz) */
const carried = (dx: number, dz: number) => (v: THREE.Vector3) => [v.x + 0.5 - dx, v.z + 0.5 - dz] as const;
/** the triangle of a strip over the corner of the cell at (sx, sz) */
const cornerBit = (sx: number, sz: number): P2[] => [[0.5 * sx, 0.5 * sz], [(0.5 + CORNER) * sx, 0.5 * sz], [0.5 * sx, (0.5 + CORNER) * sz]];

/**
 * A piece of a 45 degree road or pavement (see roadDiagonal): the cell without the triangle at its far corner, and the triangle over the
 * corner its neighbours share, so the strip is 1 wide across; the centre line of a marked road runs straight at 45 degrees from the middle of
 * the side towards one neighbour to the middle of the side towards the other.
 */
function diag(b: Builder, t: BlockType, sx: number, sz: number, bit: boolean): void {
  const marked = t.faces[0]?.p === "line";
  // a road's own surface is its second (the first is its painted line); a pavement's top is its first
  const top = isRoadway(t.id) ? 1 : 0;
  const poly = cutCell(CORNERS.map(([x, z]) => (x === -sx && z === -sz ? 1 - CORNER : 0)));
  if (bit) slab(b, top, cornerBit(sx, sz), top ? undefined : carried(sx, sz));
  if (!marked) return slab(b, top, poly);
  const from = [0.5 * sx, 0] as const, to = [0, 0.5 * sz] as const;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const dir = [(to[0] - from[0]) / length, (to[1] - from[1]) / length] as const;
  const dash = (length - 4 * DASH_EDGE) / 2;
  const spans = [[DASH_EDGE, DASH_EDGE + dash], [3 * DASH_EDGE + dash, 3 * DASH_EDGE + 2 * dash]] as const;
  const rect = ([u0, u1]: readonly [number, number]) =>
    ([[u0, 1], [u1, 1], [u1, -1], [u0, -1]] as const).map(([u, side]) =>
      new THREE.Vector2(from[0] + dir[0] * u - dir[1] * DASH_HALF_WIDTH * side, from[1] + dir[1] * u + dir[0] * DASH_HALF_WIDTH * side));
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  const holes = spans.map(rect);
  const points = [...contour, ...holes.flat()];
  const up = (p: THREE.Vector2) => v3(p.x, TOP, p.y);
  for (const corners of THREE.ShapeUtils.triangulateShape(contour, holes) as number[][]) face(b, top, corners.map((n) => up(points[n]!)), UP);
  holes.forEach((hole, n) => face(b, 0, hole.map(up), UP, () => DASH_UV[n]!));
  face(b, 1, poly.map(([x, z]) => v3(x, 0, z)), DOWN);
  walls(b, poly);
}

/**
 * The part of a pavement over the neighbouring cell beyond its side (dx, dz): half of the triangle at that cell's corner (`legs` long along
 * both sides; the tile on the other side draws the other half). `end` is the end of the side where the corner is.
 */
function flap(b: Builder, dx: number, dz: number, end: number, legs: number): void {
  // along the side: towards its positive or negative end
  const [ax, az] = [dz ? end : 0, dx ? end : 0];
  const c: P2 = [0.5 * (dx + ax), 0.5 * (dz + az)];
  slab(b, 0, [c, [c[0] - legs * ax, c[1] - legs * az], [c[0] + (legs / 2) * (dx - ax), c[1] + (legs / 2) * (dz - az)]], carried(dx, dz));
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
  const digits = (from: number) => [0, 1, 2, 3].map((i) => Number(extra[from + i] ?? 0));
  if (kind === "diag" || kind === "diagx") diag(b, t, Number(sx), Number(sz), kind === "diag");
  else if (kind === "curve") curve(b, t, Number(sx), Number(sz));
  else if (kind === "join") join(b, Number(sx), Number(sz), [Number(ab[0]), Number(ab[1])]);
  else if (kind === "tip") {
    const [x, z] = [0.5 * Number(sx), 0.5 * Number(sz)];
    slab(b, 0, [[x, z], [x - REST * Number(sx), z], [x, z - REST * Number(sz)]]);
  } else if (extra) {
    const [notch, outer] = [digits(0), digits(12)];
    slab(b, 0, cutCell(notch.map((n, i) => (n ? CORNER : outer[i] ? OUTER : 0))));
  } else b.box(-0.5, 0, -0.5, 0.5, TOP, 0.5, cubeSlots);
  DIRS.forEach(([dx, dz], i) => {
    for (const [from, legs] of [[4, 1 - CORNER], [8, REST]] as const) {
      const end = digits(from)[i];
      if (end) flap(b, dx, dz, end === 1 ? 1 : -1, legs);
    }
  });
  return b.build(remap);
}
