import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { layeredSurface, shapeMaterial, surfaceLayer } from "./textures";
import { motionOf } from "./sky";

/**
 * 2026-12-22: what the renderer pays for at a middle zoom is the number of draw calls, one per mesh and surface. The surfaces of a shape that
 * are plain (an ordinary opaque picture, nothing moving or glowing) are joined into one group with a layer per vertex, drawn by one material
 * shared by all shapes (textures.ts shapeMaterial); surfaces with a look of their own keep their group and material.
 */
interface Parts {
  geometry: THREE.BufferGeometry;
  /** the source materials still used, by the index in the source array */
  kept: number[];
}
const cache = new WeakMap<THREE.BufferGeometry, Map<string, Parts | null>>();

function join(t: BlockType, source: THREE.BufferGeometry): Parts | null {
  const plain: THREE.BufferGeometry["groups"] = [];
  const picks: number[] = [];
  const own: THREE.BufferGeometry["groups"] = [];
  for (const g of source.groups) {
    const face = t.faces[g.materialIndex!];
    // -1: not plain, or no room left in the shared array (textures.ts)
    const layer = face && !source.index && layeredSurface(face) && !motionOf(t.shape, g.materialIndex, face.p) ? surfaceLayer(face) : -1;
    if (layer < 0) own.push(g);
    else {
      plain.push(g);
      // +0.5: a turf side, held at its top and bottom edges (textures.ts)
      picks.push(layer + (face!.p === "grassSide" ? 0.5 : 0));
    }
  }
  if (!plain.length) return null;
  const order = [...plain, ...own];
  const count = order.reduce((n, g) => n + g.count, 0);
  const geometry = new THREE.BufferGeometry();
  for (const [name, from] of Object.entries(source.attributes)) {
    const data = new Float32Array(count * from.itemSize);
    let at = 0;
    for (const g of order)
      for (let v = g.start; v < g.start + g.count; v++) for (let k = 0; k < from.itemSize; k++) data[at++] = from.getComponent(v, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
  }
  const layers = new Float32Array(count);
  let at = 0;
  plain.forEach((g, i) => layers.fill(picks[i]!, at, (at += g.count)));
  geometry.setAttribute("surfaceLayer", new THREE.BufferAttribute(layers, 1));
  geometry.addGroup(0, at, 0);
  own.forEach((g, i) => {
    geometry.addGroup(at, g.count, i + 1);
    at += g.count;
  });
  geometry.boundingBox = source.boundingBox?.clone() ?? null;
  geometry.boundingSphere = source.boundingSphere?.clone() ?? null;
  return { geometry, kept: own.map((g) => g.materialIndex!) };
}

/** the geometry and materials a mesh of `t` is drawn with, made once per source geometry and surfaces */
export function layeredParts(t: BlockType, source: THREE.BufferGeometry, materials: THREE.Material[], corners: boolean): [THREE.BufferGeometry, THREE.Material | THREE.Material[]] {
  let byType = cache.get(source);
  if (!byType) {
    cache.set(source, (byType = new Map()));
    // the joined copies go when their source does (shapes.ts disposeShapes)
    const made = byType;
    const drop = () => {
      source.removeEventListener("dispose", drop);
      for (const parts of made.values()) parts?.geometry.dispose();
      cache.delete(source);
    };
    source.addEventListener("dispose", drop);
  }
  // pieces of one shape share a geometry but not their surfaces
  const key = `${t.shape}|${t.faces.map((f) => `${f.p}:${f.c}:${f.a ?? ""}`).join("|")}`;
  let parts = byType.get(key);
  if (parts === undefined) byType.set(key, (parts = join(t, source)));
  if (!parts) return [source, materials];
  const layered = shapeMaterial(corners);
  return [parts.geometry, parts.kept.length ? [layered, ...parts.kept.map((i) => materials[i]!)] : layered];
}
