// A shape by its name: the sets of all themes together (a new piece goes into the set of its theme).
import type * as THREE from "three";
import type { BlockShape, BlockType } from "@typeguru/core";
import { achievementShapes } from "./achievements";
import { ancientShapes } from "./ancient";
import { basicShapes, letterShape } from "./basic";
import { Builder, type ShapeSet } from "./builder";
import { furnitureShapes } from "./furniture";
import { gardenShapes } from "./garden";
import { plantShapes } from "./plants";
import { rareShapes } from "./rare";
import { streetShapes } from "./street";
import { uniqueShapes } from "./unique";
import { wallDecorShapes } from "./wallDecor";
import { wallPieceShapes } from "./wallPieces";

const SHAPES: ShapeSet = {
  ...basicShapes, ...plantShapes, ...furnitureShapes, ...gardenShapes, ...wallPieceShapes, ...wallDecorShapes, ...ancientShapes, ...streetShapes, ...uniqueShapes,
  ...achievementShapes, ...rareShapes,
};

/** the shapes of the catalog and those a piece takes in another place or moment */
type AnyShape = BlockShape | "canopy" | "portal" | "chestBase" | "chestLid" | "footbridgeWood" | "footbridgeStone";

export function draw(shape: AnyShape, glyph: NonNullable<BlockType["glyph"]> = [], letterPedestal = true): Builder {
  const b = new Builder();
  if (shape === "letter") letterShape(b, glyph, letterPedestal);
  else SHAPES[shape]?.(b, shape);
  return b;
}
export function make(shape: AnyShape, glyph: NonNullable<BlockType["glyph"]> = [], remap: readonly number[] = [], letterPedestal = true): THREE.BufferGeometry {
  return draw(shape, glyph, letterPedestal).build(remap);
}

/** for each face slot, the first slot with the same surface: a cube with one material on all sides draws in one call, not three */
export function slotsOf(t: BlockType): number[] {
  const keys = t.faces.map((f) => `${f.p}|${f.c}|${f.a ?? ""}`);
  return keys.map((k) => keys.indexOf(k));
}
