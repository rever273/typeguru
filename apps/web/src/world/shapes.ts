import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { disposeAnimParts } from "./animParts";
import { buildFlat } from "./flatForms";
import { Builder } from "./shapeSets/builder";
import { makeCorner } from "./shapeSets/corner";
import { farShape } from "./shapeSets/far";
import { make, slotsOf } from "./shapeSets/make";

export { animParts } from "./animParts";

/**
 * The shapes of TypeWorld, built from a few primitives. A cell is 1×1×1 with its origin at the bottom centre: x and z from -0.5 to 0.5,
 * y from 0 to 1. Every triangle carries a material slot that indexes the block type's `faces` (cube-like shapes: 0 top, 1 side,
 * 2 bottom). Texture coordinates are projected from the position, so every shape has the same texel size as a cube. One geometry per
 * shape is shared by all block types of that shape. The shapes are drawn in shapeSets/, one file per theme
 * (make.ts finds a shape by its name); here are the geometries made of them, kept until the page closes.
 */

const cache = new Map<string, THREE.BufferGeometry>();
/** one geometry per shape (a letter monument per letter) */
/**
 * a cube in one material group (the region cube meshes of engine.ts pick top and side pictures in their shader), without its underside: the
 * camera and the sun are always above
 */
export function plainCubeGeometry(): THREE.BufferGeometry {
  // a name of its own: the whole cube with one surface is kept as "cube|0,0,0" (shapeGeometry)
  const key = "regionCube";
  let g = cache.get(key);
  if (!g) {
    g = withoutUndersides(make("cube", [], [0, 0, 0]));
    cache.set(key, g);
  }
  return g;
}

/** whether a face looks (almost) straight down: the camera looks down by 20 degrees or more and the sun stands higher, so neither meets it */
export const underside = (ny: number): boolean => ny < -0.97;
function withoutUndersides(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = source.getAttribute("normal");
  const kept: number[] = [];
  for (let v = 0; v < normal.count; v++) if (!underside(normal.getY(v))) kept.push(v);
  const g = new THREE.BufferGeometry();
  for (const [name, from] of Object.entries(source.attributes))
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(kept.flatMap((v) => Array.from({ length: from.itemSize }, (_, k) => from.getComponent(v, k)))), from.itemSize));
  g.addGroup(0, kept.length, 0);
  g.boundingBox = source.boundingBox;
  g.boundingSphere = source.boundingSphere;
  source.dispose();
  return g;
}

export function shapeGeometry(t: BlockType): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const shape = t.id === "canvas" ? "canopy" : t.id === "magic_portal" ? "portal" : t.id === "footbridge_wood" ? "footbridgeWood" : t.id === "footbridge_stone" ? "footbridgeStone" : t.shape;
  const key = `${shape === "letter" ? `letter:${t.id}` : shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(shape, t.glyph, remap);
    cache.set(key, g);
  }
  return g;
}

/** 2026-12-23: the light form a heavy piece is drawn with when its cell is only a few pixels wide (shapeSets/far.ts), or null */
export function farGeometry(t: BlockType): THREE.BufferGeometry | null {
  if (t.id !== "canvas" && t.shape !== "flowers" && t.shape !== "column") return null;
  const remap = slotsOf(t);
  const key = `far:${t.id === "canvas" ? "canopy" : t.shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    const b = new Builder();
    farShape(b, t);
    g = b.build(remap);
    cache.set(key, g);
  }
  return g;
}

/** The wizard uses the same extruded glyph as the monument, without its pedestal. */
export function freestandingLetterGeometry(t: BlockType): THREE.BufferGeometry {
  const key = `freestanding-letter:${t.id}`;
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = make("letter", t.glyph, slotsOf(t), false);
    cache.set(key, geometry);
  }
  return geometry;
}

/** D162: the corner form of a roof piece or stairs (one geometry per shape, form and surfaces) */
export function cornerGeometry(t: BlockType, kind: "outer" | "inner", side: 1 | -1): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape}:${kind}:${side}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = makeCorner(t.shape, kind, side, remap);
    cache.set(key, g);
  }
  return g;
}

/** 2026-12-21: the form of a road that curves or of a paving tile that joins across (flatForms.ts) */
export function flatFormGeometry(t: BlockType, form: string): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape}:${form}|${t.faces[0]?.p}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = buildFlat(t, form, remap);
    cache.set(key, g);
  }
  return g;
}

/**
 * The two halves of a treasure chest for its opening animation: the body with a rim, and the lid, moved so that its back hinge is the
 * origin. The surfaces are the same as the whole chest's, so swapping the standing chest for these shows no seam.
 */
export function chestPartGeometry(t: BlockType, part: "base" | "lid"): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `chest:${part}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(part === "base" ? "chestBase" : "chestLid", t.glyph, remap);
    if (part === "lid") {
      g.translate(0, -0.34, 0.25);
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    cache.set(key, g);
  }
  return g;
}

export function disposeShapes(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
  disposeAnimParts();
}
