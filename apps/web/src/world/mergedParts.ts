import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { MERGED_MOTIONS, MERGED_TINT, motionOf } from "./sky";
import { underside } from "./shapes";
import { mergedMaterial, mergedSurface, surfaceLayer } from "./textures";

/**
 * 2026-12-23: a region holds a few pieces each of a hundred kinds (plants, letters, lamps, torches, furniture), and a mesh for each kind is a
 * draw call for each, twice with the shadows. A kind that is few in its region is written out block by block into one ordinary mesh of the
 * region instead, with what an instance would have told the shader beside every vertex: the block's place and turn, its shade, the layer of
 * its picture, its motion. Kinds that are many stay instanced (one call for all of them, and no copies of the shape in memory), and surfaces
 * the shared material cannot draw (glass, water, turning parts) keep the kind's own mesh.
 */

/** a kind goes into the region's joined mesh up to so many vertices; more are cheaper instanced */
export const MERGE_VERTICES = 9_000;
/** and the joined mesh takes no more than this (48 bytes each): an edit beside one of its pieces joins and sends it again */
export const MERGE_REGION_VERTICES = 60_000;

/** where and how one block stands */
export interface Pose {
  x: number;
  y: number;
  z: number;
  turn: number;
  sx: number;
  sy: number;
  sz: number;
  tint: number;
}

/** what the shared material can draw of a shape: vertices in the shape's own coordinates */
export interface Template {
  count: number;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  /** by vertex: the layer, 1 for a turf side */
  layer: Uint16Array;
  /** by vertex: the motion's number, 255 for a surface that is not lit */
  look: Uint8Array;
  /** the rest of the shape, and the face each of its groups shows */
  rest: { geometry: THREE.BufferGeometry; faces: number[] } | null;
}
const templates = new WeakMap<THREE.BufferGeometry, Map<string, Template | null>>();

/** the parts of `source` the shared material draws, or null when there are none; kept by geometry and surfaces */
export function mergeTemplate(t: BlockType, source: THREE.BufferGeometry): Template | null {
  let byType = templates.get(source);
  if (!byType) {
    templates.set(source, (byType = new Map()));
    const made = byType;
    const drop = () => {
      source.removeEventListener("dispose", drop);
      for (const one of made.values()) one?.rest?.geometry.dispose();
      templates.delete(source);
    };
    source.addEventListener("dispose", drop);
  }
  const key = `${t.shape}|${t.faces.map((f) => `${f.p}:${f.c}:${f.a ?? ""}`).join("|")}`;
  let made = byType.get(key);
  if (made === undefined) byType.set(key, (made = split(t, source)));
  return made;
}

function split(t: BlockType, source: THREE.BufferGeometry): Template | null {
  if (source.index) return null;
  const [position, normal, uv] = ["position", "normal", "uv"].map((name) => source.getAttribute(name)!) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
  const kept: Array<{ v: number; layer: number; turf: number; kind: number; unlit: number }> = [];
  const own: THREE.BufferGeometry["groups"] = [];
  for (const g of source.groups) {
    const face = t.faces[g.materialIndex!];
    const motion = face && motionOf(t.shape, g.materialIndex, face.p);
    const kind = motion ? MERGED_MOTIONS.indexOf(motion) + 1 : 0;
    const surface = face && (!motion || kind) ? mergedSurface(face) : null;
    const layer = surface ? surfaceLayer(face!) : -1;
    if (layer < 0) own.push(g);
    else
      for (let v = g.start; v < g.start + g.count; v++)
        if (!underside(normal.getY(v))) kept.push({ v, layer, turf: face!.p === "grassSide" ? 1 : 0, kind, unlit: surface === "unlit" ? 255 : 0 });
  }
  if (!kept.length) return null;
  return {
    count: kept.length,
    position: Float32Array.from(kept.flatMap(({ v }) => [position.getX(v), position.getY(v), position.getZ(v)])),
    normal: Float32Array.from(kept.flatMap(({ v }) => [normal.getX(v), normal.getY(v), normal.getZ(v)])),
    uv: Float32Array.from(kept.flatMap(({ v }) => [uv.getX(v), uv.getY(v)])),
    layer: Uint16Array.from(kept.flatMap(({ layer, turf }) => [layer, turf])),
    look: Uint8Array.from(kept.flatMap(({ kind, unlit }) => [kind, unlit])),
    rest: own.length ? { geometry: only(source, own), faces: own.map((g) => g.materialIndex!) } : null,
  };
}

/** a geometry of some of the groups, numbered from 0 */
function only(source: THREE.BufferGeometry, groups: THREE.BufferGeometry["groups"]): THREE.BufferGeometry {
  const count = groups.reduce((n, g) => n + g.count, 0);
  const geometry = new THREE.BufferGeometry();
  for (const [name, from] of Object.entries(source.attributes)) {
    const data = new Float32Array(count * from.itemSize);
    let at = 0;
    for (const g of groups) for (let v = g.start; v < g.start + g.count; v++) for (let k = 0; k < from.itemSize; k++) data[at++] = from.getComponent(v, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
  }
  let start = 0;
  groups.forEach((g, i) => {
    geometry.addGroup(start, g.count, i);
    start += g.count;
  });
  geometry.boundingBox = source.boundingBox?.clone() ?? null;
  geometry.boundingSphere = source.boundingSphere?.clone() ?? null;
  return geometry;
}

/** the attributes of the joined mesh: values per vertex (every one a multiple of four bytes) */
const PARTS = { position: 3, place: 4, uv: 2, normal: 4, look: 4, layerOf: 2 } as const;
type Part = keyof typeof PARTS;
/** vertices written out, ready to be joined with others */
export interface Written {
  count: number;
  box: THREE.Box3;
  data: Record<Part, Float32Array | Int8Array | Uint8Array | Uint16Array>;
}
const room = (count: number): Written => ({
  count,
  box: new THREE.Box3(),
  data: {
    position: new Float32Array(count * PARTS.position),
    place: new Float32Array(count * PARTS.place),
    uv: new Float32Array(count * PARTS.uv),
    normal: new Int8Array(count * PARTS.normal),
    look: new Uint8Array(count * PARTS.look),
    layerOf: new Uint16Array(count * PARTS.layerOf),
  },
});

/** writes a template out at every pose */
export function writeOut(template: Template, poses: readonly Pose[]): Written {
  const n = template.count;
  const out = room(n * poses.length);
  const { position, place, uv, normal, look, layerOf } = out.data;
  const { min, max } = out.box;
  poses.forEach((p, k) => {
    const from = k * n;
    const cos = Math.cos(p.turn), sin = Math.sin(p.turn);
    const tint = Math.max(0, Math.min(255, Math.round((p.tint / MERGED_TINT) * 255)));
    uv.set(template.uv, from * 2);
    layerOf.set(template.layer, from * 2);
    for (let v = 0; v < n; v++) {
      const [i, a, b] = [v * 3, (from + v) * 3, (from + v) * 4];
      const x = template.position[i]! * p.sx, z = template.position[i + 2]! * p.sz;
      position[a] = p.x + cos * x + sin * z;
      position[a + 1] = p.y + template.position[i + 1]! * p.sy;
      position[a + 2] = p.z + cos * z - sin * x;
      min.set(Math.min(min.x, position[a]!), Math.min(min.y, position[a + 1]!), Math.min(min.z, position[a + 2]!));
      max.set(Math.max(max.x, position[a]!), Math.max(max.y, position[a + 1]!), Math.max(max.z, position[a + 2]!));
      place[b] = p.x;
      place[b + 1] = p.y;
      place[b + 2] = p.z;
      place[b + 3] = p.turn;
      // a stretched shape's normals lean the other way (as the renderer turns an instance's)
      const nx = template.normal[i]! / p.sx, ny = template.normal[i + 1]! / p.sy, nz = template.normal[i + 2]! / p.sz;
      const size = 127 / (Math.hypot(nx, ny, nz) || 1);
      normal[b] = Math.round((cos * nx + sin * nz) * size);
      normal[b + 1] = Math.round(ny * size);
      normal[b + 2] = Math.round((cos * nz - sin * nx) * size);
      look[b] = tint;
      look[b + 1] = template.look[v * 2]!;
      look[b + 2] = template.look[v * 2 + 1]!;
    }
  });
  return out;
}

/** one kind in a region: drawn at any distance, or its full form near and its light form far */
export interface Piece {
  always: Written | null;
  near: Written | null;
  far: Written | null;
}
export const pieceVertices = (p: Piece): number => (p.always?.count ?? 0) + (p.near?.count ?? 0) + (p.far?.count ?? 0);

/**
 * The region's joined mesh. The full forms come first, then what is always drawn, then the light forms, so near and far are two ranges of one
 * buffer and changing between them costs nothing. The pieces give up their own copies: their data become views of the joined buffer.
 */
export function mergedMesh(pieces: Iterable<Piece>): THREE.Mesh {
  const list = [...pieces];
  const holders = (["near", "always", "far"] as const).map((when) => list.filter((p) => p[when]).map((p) => [p, when] as const));
  const all = holders.flat();
  const total = all.reduce((n, [p, when]) => n + p[when]!.count, 0);
  const joined = room(total);
  let at = 0;
  for (const [p, when] of all) {
    const from = p[when]!;
    const views = {} as Written["data"];
    for (const name of Object.keys(PARTS) as Part[]) {
      const size = PARTS[name];
      joined.data[name].set(from.data[name], at * size);
      views[name] = joined.data[name].subarray(at * size, (at + from.count) * size);
    }
    p[when] = { count: from.count, box: from.box, data: views };
    joined.box.union(from.box);
    at += from.count;
  }
  const geometry = new THREE.BufferGeometry();
  for (const name of Object.keys(PARTS) as Part[])
    geometry.setAttribute(name, new THREE.BufferAttribute(joined.data[name], PARTS[name], name === "normal" || name === "look"));
  geometry.boundingSphere = joined.box.getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(geometry, mergedMaterial());
  const count = (k: number) => holders[k]!.reduce((n, [p, when]) => n + p[when]!.count, 0);
  mesh.userData.near = [0, count(0) + count(1)];
  mesh.userData.far = [count(0), count(1) + count(2)];
  return mesh;
}

/** shows the full or the light forms */
export function showMerged(mesh: THREE.Mesh, far: boolean): void {
  const [start, count] = mesh.userData[far ? "far" : "near"] as [number, number];
  mesh.geometry.setDrawRange(start, count);
}
