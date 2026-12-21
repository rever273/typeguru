import * as THREE from "three";
import { blockType, FLOOR_HEIGHT, isRoadway, type BlockType } from "@typeguru/core";
import { Builder } from "./shapeSets/builder";
import type { Placed } from "./corners";

/**
 * 2026-12-21: flat pieces turn their corners by themselves, as roof pieces do (corners.ts): only how they are drawn, the block, its type
 * and turn stay as built. A form is named in the piece's own frame (the turn of the block undone), so one geometry serves every turn.
 * - `curve:sx:sz`: a road (asphalt and its marked kinds) with a road on exactly two perpendicular sides, towards local sx·x and sz·z. It is
 *   drawn as a quarter of a disc round the corner those two sides share, and its centre line (white or yellow) follows the arc.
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

/** the world directions of the two roads a curving piece links, or null (not a curve: a straight, a T, a crossing, an end) */
/** how many cells away a changed flat piece can change another one's form (a bend reads its neighbours, which read the cells between their roads): the engine drops cached looks that far */
export const FLAT_REACH = 3;

export function roadBend(b: Placed, at: At): [readonly [number, number], readonly [number, number]] | null {
  if (!CURVED.has(b.type)) return null;
  const links = DIRS.filter(([dx, dz]) => {
    const n = at(b.x + dx, b.y, b.z + dz);
    return !!n && isFloor(blockType(n.type)) && isRoadway(n.type);
  });
  if (links.length !== 2) return null;
  const [u, v] = links as [readonly [number, number], readonly [number, number]];
  if (u[0] * v[0] + u[1] * v[1] !== 0) return null;
  // a true L: the cell between the two roads is no road (else it is the edge of a wider road or an unfinished end, and stays square)
  const between = at(b.x + u[0] + v[0], b.y, b.z + u[1] + v[1]);
  return between && isFloor(blockType(between.type)) && isRoadway(between.type) ? null : [u, v];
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

/** the form a flat piece takes from its neighbours: "" when it stays as it is */
export function flatFormOf(b: Placed, at: At): string {
  const bend = roadBend(b, at);
  if (bend) {
    const [sx, sz] = sides(b.rot, bend[0], bend[1]);
    if (roadDiagonal(b, at)) return `diag:${sx}:${sz}`;
    const ramp = roadRamp(b, at);
    // a ramp names which local side the diagonal piece lies on (1: the x side, 0: the z side)
    if (ramp) return `ramp:${sx}:${sz}:${local(b.rot, ramp)[0] ? 1 : 0}`;
    return `curve:${sx}:${sz}`;
  }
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

export const isFlatForm = (form: string): boolean => form.startsWith("curve:") || form.startsWith("join:") || form.startsWith("diag:") || form.startsWith("ramp:");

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
function curveGeometry(t: BlockType, sx: number, sz: number, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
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
  return b.build(remap);
}

/**
 * A piece of a 45 degree road (see roadDiagonal): the cell without the triangle at its far corner, cut along the line that makes the road
 * 1 wide across; its centre line (marked roads) runs at 45 degrees from the middle of the side towards one neighbour to the middle of the
 * side towards the other. The sides next to the neighbours are whole, so the pieces meet without a gap.
 */
function diagGeometry(t: BlockType, sx: number, sz: number, ramp: number | undefined, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
  const marked = t.faces[0]?.p === "line";
  // the corner the neighbours share and the ends of its two sides: half the cell, cut along its diagonal
  const poly = [[0.5 * sx, 0.5 * sz], [0.5 * sx, -0.5 * sz], [-0.5 * sx, 0.5 * sz]] as const;
  // the centre line from the middle of one side to the middle of the other: straight at 45 degrees, or (a ramp) leaving the straight road's
  // side square and easing into 45 degrees at the diagonal's side (a cubic curve with these tangents)
  const xSide = [0.5 * sx, 0] as const, zSide = [0, 0.5 * sz] as const;
  const [from, to] = ramp === undefined ? [xSide, zSide] : ramp ? [zSide, xSide] : [xSide, zSide];
  const inward = ramp === undefined ? null : ramp ? [0, -sz] : [-sx, 0];
  const outward = ramp === undefined ? null : ramp ? [sx, 0] : [0, sz];
  const k = Math.SQRT1_2;
  const head = inward && outward ? [(inward[0]! + outward[0]!) * k, (inward[1]! + outward[1]!) * k] : [to[0] - from[0], to[1] - from[1]];
  const hl = Math.hypot(head[0]!, head[1]!);
  const tail = [head[0]! / hl, head[1]! / hl] as const;
  const [t0, t1] = inward ? [inward, tail] : [tail, tail];
  const pull = ramp === undefined ? 0 : 0.25;
  const bez = (u: number): [number, number] => {
    const c0 = [from[0] + t0[0]! * pull, from[1] + t0[1]! * pull], c1 = [to[0] - t1[0]! * pull, to[1] - t1[1]! * pull];
    const w = [(1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3];
    return [w[0]! * from[0] + w[1]! * c0[0]! + w[2]! * c1[0]! + w[3]! * to[0], w[0]! * from[1] + w[1]! * c0[1]! + w[2]! * c1[1]! + w[3]! * to[1]];
  };
  // the centre line as points with their arc length
  const N = 24;
  const line: Array<{ p: [number, number]; s: number }> = [];
  for (let i = 0; i <= N; i++) {
    const p = ramp === undefined ? ([from[0] + (to[0] - from[0]) * i / N, from[1] + (to[1] - from[1]) * i / N] as [number, number]) : bez(i / N);
    line.push({ p, s: i ? line[i - 1]!.s + Math.hypot(p[0] - line[i - 1]!.p[0], p[1] - line[i - 1]!.p[1]) : 0 });
  }
  const length = line[N]!.s;
  const pointAt = (s: number): { p: [number, number]; n: [number, number] } => {
    let i = 1;
    while (i < N && line[i]!.s < s) i++;
    const [q, r] = [line[i - 1]!, line[i]!];
    const f = r.s > q.s ? (s - q.s) / (r.s - q.s) : 0;
    const dx = r.p[0] - q.p[0], dz = r.p[1] - q.p[1], dl = Math.hypot(dx, dz) || 1;
    return { p: [q.p[0] + dx * f, q.p[1] + dz * f], n: [-dz / dl, dx / dl] };
  };
  const d = (length - 4 * DASH_EDGE) / 2;
  const spans = marked ? [[DASH_EDGE, DASH_EDGE + d], [3 * DASH_EDGE + d, 3 * DASH_EDGE + 2 * d]] as const : [];
  // a dash: its left edge along the line, then back along its right edge
  const rect = ([u0, u1]: readonly [number, number]) => {
    const steps = Math.max(1, Math.ceil((u1 - u0) / 0.1));
    const marks = Array.from({ length: steps + 1 }, (_, i) => pointAt(u0 + ((u1 - u0) * i) / steps));
    return [...marks.map((m) => [m.p[0] + m.n[0] * DASH_HALF_WIDTH, m.p[1] + m.n[1] * DASH_HALF_WIDTH] as [number, number]),
      ...marks.reverse().map((m) => [m.p[0] - m.n[0] * DASH_HALF_WIDTH, m.p[1] - m.n[1] * DASH_HALF_WIDTH] as [number, number])];
  };
  const v2 = (q: readonly number[]) => new THREE.Vector2(q[0], q[1]);
  const contour = poly.map(v2);
  const holes = spans.map((s) => rect(s).map(v2));
  const points = [...contour, ...holes.flat()];
  for (const [i, j, k2] of THREE.ShapeUtils.triangulateShape(contour, holes) as number[][]) {
    const [p, q, r] = [i!, j!, k2!].map((n) => v3(points[n]!.x, TOP, points[n]!.y)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    face(b, 1, [p, q, r], UP);
  }
  spans.forEach((s, n) => {
    // a dash as a strip of quads (its two edges have as many points each)
    const pts = rect(s), m = pts.length / 2;
    for (let i = 0; i + 1 < m; i++) face(b, 0, [pts[i]!, pts[i + 1]!, pts[2 * m - 2 - i]!, pts[2 * m - 1 - i]!].map(([x, z]) => v3(x, TOP, z)), UP, () => DASH_UV[n]!);
  });
  for (const [i, j, k2] of THREE.ShapeUtils.triangulateShape(contour, []) as number[][])
    face(b, 1, [i!, j!, k2!].map((n) => v3(contour[n]!.x, 0, contour[n]!.y)), DOWN);
  // the side open to the air: the cut along the diagonal
  const wall = (p: readonly number[], q: readonly number[], out: THREE.Vector3) => face(b, 1, [v3(p[0]!, 0, p[1]!), v3(q[0]!, 0, q[1]!), v3(q[0]!, TOP, q[1]!), v3(p[0]!, TOP, p[1]!)], out);
  wall(poly[1], poly[2], v3(-sx, 0, -sz));
  return b.build(remap);
}

/** a paving tile in two halves cut along the diagonal through the corner of its two paving sides; a half whose stones lie across takes a quarter turn */
function joinGeometry(sx: number, sz: number, across: readonly [number, number], remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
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
  return b.build(remap);
}

/** draws a flat piece's form; `remap` joins the slots that share a surface (shapes.ts keeps one geometry per form and surfaces) */
export function buildFlat(t: BlockType, form: string, remap: readonly number[]): THREE.BufferGeometry {
  const [kind, sx, sz, ab = "00"] = form.split(":") as [string, string, string, string?];
  if (kind === "diag") return diagGeometry(t, Number(sx), Number(sz), undefined, remap);
  if (kind === "ramp") return diagGeometry(t, Number(sx), Number(sz), Number(ab[0]), remap);
  return kind === "curve"
    ? curveGeometry(t, Number(sx), Number(sz), remap)
    : joinGeometry(Number(sx), Number(sz), [Number(ab[0]), Number(ab[1])], remap);
}
