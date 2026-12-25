import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { layeredSurface, shapeMaterial, surfaceLayer } from "./textures";
import { motionOf } from "./sky";
import { copyGroups, perSource } from "./sourceParts";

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
  const geometry = copyGroups(source, [...plain, ...own]);
  const layers = new Float32Array(geometry.getAttribute("position").count);
  let at = 0;
  plain.forEach((g, i) => layers.fill(picks[i]!, at, (at += g.count)));
  geometry.setAttribute("surfaceLayer", new THREE.BufferAttribute(layers, 1));
  geometry.addGroup(0, at, 0);
  own.forEach((g, i) => {
    geometry.addGroup(at, g.count, i + 1);
    at += g.count;
  });
  return { geometry, kept: own.map((g) => g.materialIndex!) };
}

const partsOf = perSource(join, (parts) => parts.geometry);

/** the geometry and materials a mesh of `t` is drawn with, made once per source geometry and surfaces */
export function layeredParts(t: BlockType, source: THREE.BufferGeometry, materials: THREE.Material[], corners: boolean): [THREE.BufferGeometry, THREE.Material | THREE.Material[]] {
  const parts = partsOf(t, source);
  if (!parts) return [source, materials];
  const layered = shapeMaterial(corners);
  return [parts.geometry, parts.kept.length ? [layered, ...parts.kept.map((i) => materials[i]!)] : layered];
}
